/**
 * Vite plugin for local `cf dev` with FateDB: starts local FateDB Worker(s) alongside your app
 * and exposes the full FateDB Control Plane (Console UI) and `/mcp` endpoint locally without
 * requiring Cloudflare Access setup.
 *
 * Dev-only (`apply: "serve"`): production `cf build` / `cf deploy` outputs are completely untouched.
 *
 * Usage in an app's `vite.config.ts`:
 *
 *   import { devInstance } from "fatedb/cloudflare";
 *   import { fatedbVite } from "fatedb/vite";
 *   import { defineConfig } from "vite";
 *
 *   export const localDb = devInstance({
 *     name: "my-db",
 *     grants: { "my-app": { "*": ["read", "write"] } },
 *   });
 *
 *   export default defineConfig({
 *     plugins: [fatedbVite(localDb)],
 *   });
 *
 * Usage in a standalone FateDB instance's `vite.config.ts`:
 *
 *   import { fatedbVite } from "fatedb/vite";
 *   import { defineConfig } from "vite";
 *
 *   export default defineConfig({
 *     plugins: [fatedbVite()],
 *   });
 */

import { randomBytes } from "node:crypto";
import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { resolve } from "node:path";
import { cloudflare, type PluginConfig as CloudflarePluginConfig } from "@cloudflare/vite-plugin";
import type { Plugin as VitePlugin, ViteDevServer } from "vite";
import {
  devBootstrapSpecOf,
  devInstance,
  toJsonValue,
  type DevInstance,
  type DevInstanceOptions,
  type DevSeed,
} from "./cloudflare.js";
import { buildDevBootstrap, type ResolvedDevSeed } from "./dev/bootstrap.js";
import { resolveDevBootstrapAsync } from "./dev/seed-loader.js";

export type { DevGraphSeed, DevInstance, DevInstanceOptions, DevSeed, GraphGrants, GraphPermission } from "./cloudflare.js";

/** Either raw local instance options or the return value of `devInstance(...)` from `fatedb/cloudflare`. */
export type FateDBViteInstanceInput = DevInstanceOptions | DevInstance;

/** Extra options accepted by `fatedbVite(...)`. */
export type FateDBViteExtraOptions = Readonly<{
  /** Optional `@cloudflare/vite-plugin` options to pass through. */
  cloudflare?: CloudflarePluginConfig;
  /**
   * Serve the local FateDB Control Plane and `/mcp` endpoint during `cf dev` without Cloudflare Access.
   * Defaults to `true`. Never enabled in production builds (`cf build` / `cf deploy`).
   */
  console?: boolean;
  /**
   * Starting loopback port for auxiliary FateDB Control Plane + `/mcp` servers (defaults to `8790`).
   * If busy, increments until a free loopback port is found. Ignored in standalone instance mode
   * (which serves directly on Vite's dev server port).
   */
  consolePort?: number;
  /** Client ID used by the local Control Plane and `/mcp`. Defaults to `"console"`. */
  consoleClientId?: string;
  /**
   * Automatically create graphs explicitly named in `grants` (excluding `"*"`) and `seed` on local
   * startup so they immediately appear in the Control Plane and `/mcp`. Defaults to `true`.
   */
  autoCreateGraphs?: boolean;
  /**
   * Seed facts per graph, applied idempotently when the graph is empty on first local startup
   * (standalone mode; in auxiliary mode you can also set `seed` directly on `devInstance(...)`).
   */
  seed?: DevSeed;
}>;

/** Options for `fatedbVite(...)`. */
export type FateDBViteOptions =
  | FateDBViteExtraOptions
  | (DevInstanceOptions & FateDBViteExtraOptions)
  | (Readonly<{
    /** One or more local FateDB instances to run beside your app during `cf dev`. */
    instances: readonly FateDBViteInstanceInput[];
  }> & FateDBViteExtraOptions);

const DEFAULT_CONSOLE_PORT = 8790;
const PROXY_SECRET_HEADER = "x-fatedb-dev-proxy";
const PROXY_TARGET_HEADER = "x-fatedb-dev-target";
const PROXY_ORIGIN_HEADER = "x-fatedb-dev-origin";
const VIRTUAL_PROXY_ID = "\0fatedb-dev-proxy-entry.js";

function isDevInstance(input: FateDBViteInstanceInput | FateDBViteOptions): input is DevInstance {
  return typeof input === "object" && input !== null && "devOnly" in input && input.devOnly === true && "config" in input;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeInstances(input: DevInstance | FateDBViteOptions | undefined): readonly DevInstance[] {
  if (input === undefined) return [];
  if (isDevInstance(input)) return [input];
  if ("instances" in input) {
    return input.instances.map((item) => (isDevInstance(item) ? item : devInstance(item)));
  }
  if ("name" in input && typeof input.name === "string") {
    const {
      cloudflare: _cf,
      console: _console,
      consolePort: _consolePort,
      consoleClientId: _consoleClientId,
      ...instanceOptions
    } = input;
    return [devInstance(instanceOptions)];
  }
  return [];
}

function extractExtra(input: DevInstance | FateDBViteOptions | undefined, extra?: FateDBViteExtraOptions): FateDBViteExtraOptions {
  if (input === undefined) return extra ?? {};
  if (isDevInstance(input)) return extra ?? {};
  return input;
}

function grantsWithLocalConsole(
  rawGrants: Record<string, Record<string, string[]>>,
  clientId: string,
): Record<string, Record<string, string[]>> {
  if (Object.prototype.hasOwnProperty.call(rawGrants, clientId)) {
    return rawGrants;
  }
  return {
    ...rawGrants,
    [clientId]: { "*": ["read", "write"] },
  };
}

function withLocalConsoleDevInstance(instance: DevInstance, clientId: string): DevInstance {
  const { config } = instance;
  const bucket = config.env.INDEX.name;
  return {
    devOnly: true,
    config: {
      ...config,
      env: {
        ...config.env,
        GRAPH_GRANTS: {
          type: "json",
          value: grantsWithLocalConsole(config.env.GRAPH_GRANTS.value, clientId),
        },
        CONSOLE: {
          type: "json",
          value: {
            mode: "local-dev",
            hostname: "localhost",
            clientId,
            name: config.name,
            bucket,
          },
        },
      },
    },
  };
}

function consoleBindingName(index: number): string {
  return `__FATEDB_DEV_CONSOLE_${index}__`;
}

function buildProxyEntryModule(originalEntrypoint: string, proxySecret: string): string {
  const escapedEntry = JSON.stringify(originalEntrypoint);
  const escapedSecret = JSON.stringify(proxySecret);
  return [
    `export * from ${escapedEntry};`,
    `import __fatedbOriginal from ${escapedEntry};`,
    `const __FATEDB_PROXY_SECRET = ${escapedSecret};`,
    `const __FATEDB_SECRET_HEADER = ${JSON.stringify(PROXY_SECRET_HEADER)};`,
    `const __FATEDB_TARGET_HEADER = ${JSON.stringify(PROXY_TARGET_HEADER)};`,
    `const __FATEDB_ORIGIN_HEADER = ${JSON.stringify(PROXY_ORIGIN_HEADER)};`,
    `function __fatedbIsProxyRequest(request) {`,
    `  return request.headers.get(__FATEDB_SECRET_HEADER) === __FATEDB_PROXY_SECRET;`,
    `}`,
    `function __fatedbForward(request, env) {`,
    `  const targetName = request.headers.get(__FATEDB_TARGET_HEADER);`,
    `  const binding = targetName && env ? env[targetName] : undefined;`,
    `  if (!binding || typeof binding.fetch !== "function") {`,
    `    return new Response("FateDB local dev control plane binding is unavailable\\n", { status: 502 });`,
    `  }`,
    `  const incomingUrl = new URL(request.url);`,
    `  const devOrigin = request.headers.get(__FATEDB_ORIGIN_HEADER) || incomingUrl.origin;`,
    `  const targetUrl = new URL(incomingUrl.pathname + incomingUrl.search, devOrigin);`,
    `  const headers = new Headers(request.headers);`,
    `  headers.delete(__FATEDB_SECRET_HEADER);`,
    `  headers.delete(__FATEDB_TARGET_HEADER);`,
    `  headers.delete(__FATEDB_ORIGIN_HEADER);`,
    `  const init = { method: request.method, headers, redirect: "manual" };`,
    `  if (request.method !== "GET" && request.method !== "HEAD" && request.body !== null) {`,
    `    init.body = request.body;`,
    `  }`,
    `  return binding.fetch(new Request(targetUrl.toString(), init));`,
    `}`,
    `const __fatedbWrapped = typeof __fatedbOriginal === "function"`,
    `  ? class FateDBDevProxyEntrypoint extends __fatedbOriginal {`,
    `      fetch(request) {`,
    `        if (__fatedbIsProxyRequest(request)) return __fatedbForward(request, this.env);`,
    `        return super.fetch(request);`,
    `      }`,
    `    }`,
    `  : {`,
    `      ...__fatedbOriginal,`,
    `      fetch(request, env, ctx) {`,
    `        if (__fatedbIsProxyRequest(request)) return __fatedbForward(request, env);`,
    `        return __fatedbOriginal.fetch(request, env, ctx);`,
    `      },`,
    `    };`,
    `export default __fatedbWrapped;`,
  ].join("\n");
}

function listenOnAvailablePort(server: Server, startPort: number): Promise<number> {
  return new Promise((resolvePort, rejectPort) => {
    let port = startPort;
    const onError = (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE" && port < startPort + 100) {
        port += 1;
        server.listen(port, "127.0.0.1");
        return;
      }
      server.off("listening", onListening);
      rejectPort(error);
    };
    const onListening = () => {
      server.off("error", onError);
      const address = server.address();
      if (typeof address === "object" && address !== null) {
        resolvePort(address.port);
      } else {
        resolvePort(port);
      }
    };
    server.on("error", onError);
    server.once("listening", onListening);
    server.listen(port, "127.0.0.1");
  });
}

function forwardNodeRequest(
  req: IncomingMessage,
  res: ServerResponse,
  options: Readonly<{
    viteHost: string;
    vitePort: number;
    consolePort: number;
    bindingName: string;
    proxySecret: string;
  }>,
): void {
  const headers: Record<string, string | string[] | undefined> = { ...req.headers };
  headers["host"] = `localhost:${options.vitePort}`;
  headers[PROXY_SECRET_HEADER] = options.proxySecret;
  headers[PROXY_TARGET_HEADER] = options.bindingName;
  headers[PROXY_ORIGIN_HEADER] = `http://localhost:${options.consolePort}`;

  const upstream = httpRequest(
    {
      hostname: options.viteHost,
      port: options.vitePort,
      method: req.method ?? "GET",
      path: req.url ?? "/",
      headers,
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    },
  );
  upstream.on("error", (error) => {
    if (!res.headersSent) {
      res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    }
    res.end(`FateDB dev control plane proxy error: ${error.message}\n`);
  });
  req.pipe(upstream);
}

function loopbackTargetHost(address: string | undefined): string {
  if (address === undefined || address === "" || address === "0.0.0.0") return "127.0.0.1";
  if (address === "::") return "::1";
  return address;
}

type StartedConsole = Readonly<{ name: string; port: number; server: Server }>;

function colorsEnabled(): boolean {
  const env = process.env;
  if (env["NO_COLOR"] !== undefined && env["NO_COLOR"] !== "") return false;
  if (env["FORCE_COLOR"] === "0") return false;
  if (env["FORCE_COLOR"] !== undefined) return true;
  return Boolean(process.stdout.isTTY);
}

function formatDevUrlLine(label: string, padding: string, url: string, suffix = ""): string {
  if (!colorsEnabled()) {
    return `  ➜  ${label}:${padding}${url}${suffix}`;
  }
  const green = (text: string) => `\x1b[32m${text}\x1b[39m`;
  const bold = (text: string) => `\x1b[1m${text}\x1b[22m`;
  const cyan = (text: string) => `\x1b[36m${text}\x1b[39m`;
  const dim = (text: string) => `\x1b[2m${text}\x1b[22m`;
  const coloredUrl = cyan(url.replace(/:(\d+)(\/|$)/, (_, port: string, slash: string) => `:${bold(port)}${slash}`));
  const coloredSuffix = suffix === "" ? "" : dim(suffix);
  return `  ${green("➜")}  ${bold(label)}:${padding}${coloredUrl}${coloredSuffix}`;
}

async function startSingleConsoleProxy(options: Readonly<{
  instanceName: string;
  bindingName: string;
  preferredPort: number;
  viteHost: string;
  vitePort: number;
  proxySecret: string;
}>): Promise<StartedConsole> {
  let assignedPort = options.preferredPort;
  const proxyServer = createServer((req, res) => {
    forwardNodeRequest(req, res, {
      viteHost: options.viteHost,
      vitePort: options.vitePort,
      consolePort: assignedPort,
      bindingName: options.bindingName,
      proxySecret: options.proxySecret,
    });
  });
  assignedPort = await listenOnAvailablePort(proxyServer, options.preferredPort);
  return { name: options.instanceName, port: assignedPort, server: proxyServer };
}

function attachAuxiliaryConsoles(
  server: ViteDevServer,
  auxInstances: readonly DevInstance[],
  startPort: number,
  proxySecret: string,
): void {
  const started: StartedConsole[] = [];
  let startPromise: Promise<void> | null = null;
  let printUrlsCalled = false;
  let urlsLogged = false;

  const logConsoleUrls = () => {
    if (urlsLogged || started.length === 0) return;
    urlsLogged = true;
    for (const entry of started) {
      const suffix = auxInstances.length > 1 ? ` (${entry.name})` : "";
      server.config.logger.info(formatDevUrlLine("FateDB Console", " ", `http://localhost:${entry.port}/`, suffix));
      server.config.logger.info(formatDevUrlLine("FateDB MCP", "     ", `http://localhost:${entry.port}/mcp`, suffix));
    }
  };

  const startAll = (): Promise<void> => {
    if (startPromise !== null) return startPromise;
    const addr = server.httpServer?.address();
    const viteHost = typeof addr === "object" && addr !== null ? loopbackTargetHost(addr.address) : "localhost";
    const vitePort = typeof addr === "object" && addr !== null ? addr.port : (server.config.server.port ?? 5173);
    startPromise = Promise.all(
      auxInstances.map((inst, index) => startSingleConsoleProxy({
        instanceName: inst.config.name,
        bindingName: consoleBindingName(index),
        preferredPort: startPort + index,
        viteHost,
        vitePort,
        proxySecret,
      })),
    ).then((results) => {
      started.push(...results);
      if (printUrlsCalled) logConsoleUrls();
    });
    return startPromise;
  };

  const originalPrintUrls = server.printUrls.bind(server);
  server.printUrls = () => {
    originalPrintUrls();
    printUrlsCalled = true;
    urlsLogged = false;
    logConsoleUrls();
  };

  server.httpServer?.once("listening", () => {
    void startAll();
  });

  server.httpServer?.once("close", () => {
    for (const entry of started) {
      entry.server.close();
    }
    started.length = 0;
  });
}

function attachStandaloneConsoleBanner(server: ViteDevServer): void {
  const originalPrintUrls = server.printUrls.bind(server);
  server.printUrls = () => {
    originalPrintUrls();
    const base = server.resolvedUrls?.local[0]?.replace(/\/$/, "");
    if (base !== undefined) {
      server.config.logger.info(formatDevUrlLine("FateDB Console", " ", `${base}/`));
      server.config.logger.info(formatDevUrlLine("FateDB MCP", "     ", `${base}/mcp`));
    }
  };
}

function readEntryBucketName(entryEnv: unknown, fallbackName: string): string {
  if (!isPlainRecord(entryEnv)) return `${fallbackName}-index`;
  const indexBinding = entryEnv["INDEX"];
  if (isPlainRecord(indexBinding) && typeof indexBinding["name"] === "string") {
    return indexBinding["name"];
  }
  return `${fallbackName}-index`;
}

function readEntryGrants(entryEnv: unknown): Record<string, Record<string, string[]>> {
  if (!isPlainRecord(entryEnv)) return {};
  const grantsBinding = entryEnv["GRAPH_GRANTS"];
  if (!isPlainRecord(grantsBinding) || !isPlainRecord(grantsBinding["value"])) return {};
  const out: Record<string, Record<string, string[]>> = {};
  for (const [client, graphs] of Object.entries(grantsBinding["value"])) {
    if (!isPlainRecord(graphs)) continue;
    const perGraph: Record<string, string[]> = {};
    for (const [graph, perms] of Object.entries(graphs)) {
      if (Array.isArray(perms)) {
        perGraph[graph] = perms.filter((p): p is string => typeof p === "string");
      }
    }
    out[client] = perGraph;
  }
  return out;
}

/**
 * Vite plugin that wraps `@cloudflare/vite-plugin`, starts local FateDB auxiliary Worker(s),
 * and exposes the live FateDB Control Plane (Console UI) + `/mcp` endpoint during `cf dev`.
 *
 * Accepts:
 * - no arguments (standalone FateDB instance project): enables Control Plane + `/mcp` directly on Vite's port
 * - a `devInstance(...)` shared with `vitest.config.ts`: `fatedbVite(localDb, extra?)`
 * - inline local instance options: `fatedbVite({ name: "my-db", grants: { ... } })`
 * - multiple instances: `fatedbVite({ instances: [dbA, dbB], ... })`
 */
export function fatedbVite(instance: DevInstance, extra?: FateDBViteExtraOptions): VitePlugin[];
export function fatedbVite(options?: FateDBViteOptions): VitePlugin[];
export function fatedbVite(
  input?: DevInstance | FateDBViteOptions,
  extra?: FateDBViteExtraOptions,
): VitePlugin[] {
  const rawInstances = normalizeInstances(input);
  const options = extractExtra(input, extra);
  const enableConsole = options.console ?? true;
  const consoleClientId = options.consoleClientId ?? "console";
  const startPort = options.consolePort ?? DEFAULT_CONSOLE_PORT;

  const seen = new Set<string>();
  for (const instance of rawInstances) {
    if (seen.has(instance.config.name)) {
      throw new RangeError(`fatedbVite: duplicate FateDB instance name ${JSON.stringify(instance.config.name)}`);
    }
    seen.add(instance.config.name);
  }

  const standaloneMode = rawInstances.length === 0;
  const auxSpecs = rawInstances.map((instance) => devBootstrapSpecOf(instance));
  const auxInstances = enableConsole
    ? rawInstances.map((instance) => withLocalConsoleDevInstance(instance, consoleClientId))
    : rawInstances;

  const proxySecret = randomBytes(24).toString("hex");
  let isServe = false;
  let resolvedRoot = process.cwd();
  let resolvedEntrypoint: string | null = null;
  let resolvedStandaloneSeed: ResolvedDevSeed | undefined;

  const userCf = options.cloudflare ?? {};
  const userConfigCustomizer = userCf.config;
  const existingAux = userCf.auxiliaryWorkers ?? [];

  const modePlugin: VitePlugin = {
    name: "fatedb:vite-mode",
    enforce: "pre",
    async config(userConfig, env) {
      isServe = env.command === "serve";
      if (typeof userConfig.root === "string") {
        resolvedRoot = resolve(userConfig.root);
      }
      if (!isServe) return;
      if (standaloneMode) {
        if (options.seed !== undefined) {
          const resolved = await resolveDevBootstrapAsync({ seed: options.seed, autoCreateGraphs: false }, resolvedRoot);
          resolvedStandaloneSeed = resolved?.seed;
        }
        return;
      }
      await Promise.all(
        auxInstances.map(async (inst, index) => {
          const spec = auxSpecs[index];
          if (spec === undefined) return;
          const bootstrap = await resolveDevBootstrapAsync(spec, resolvedRoot);
          if (bootstrap !== null) {
            inst.config.env.DEV_BOOTSTRAP = { type: "json", value: toJsonValue(bootstrap) };
          }
        }),
      );
    },
  };

  const cfPlugins = cloudflare({
    ...userCf,
    auxiliaryWorkers: [...existingAux, ...auxInstances],
    config(entryWorkerConfig) {
      const userResult = typeof userConfigCustomizer === "function"
        ? userConfigCustomizer(entryWorkerConfig)
        : userConfigCustomizer;
      const mergedBase = userResult ?? {};
      if (!isServe) return userResult;
      if (!standaloneMode && !enableConsole) return userResult;

      if (typeof entryWorkerConfig.entrypoint === "string") {
        resolvedEntrypoint = resolve(resolvedRoot, entryWorkerConfig.entrypoint);
      }

      if (standaloneMode) {
        const entryName = typeof entryWorkerConfig.name === "string" ? entryWorkerConfig.name : "fatedb";
        const bucket = readEntryBucketName(entryWorkerConfig.env, entryName);
        const existingGrants = readEntryGrants(entryWorkerConfig.env);
        const bootstrap = buildDevBootstrap({
          grants: existingGrants,
          autoCreateGraphs: options.autoCreateGraphs,
          seed: resolvedStandaloneSeed,
        });
        if (!enableConsole && bootstrap === null) return userResult;
        return {
          ...mergedBase,
          env: {
            ...entryWorkerConfig.env,
            ...mergedBase.env,
            ...(enableConsole ? {
              GRAPH_GRANTS: {
                type: "json",
                value: grantsWithLocalConsole(existingGrants, consoleClientId),
              },
              CONSOLE: {
                type: "json",
                value: {
                  mode: "local-dev",
                  hostname: "localhost",
                  clientId: consoleClientId,
                  name: entryName,
                  bucket,
                },
              },
            } : {}),
            ...(bootstrap === null ? {} : {
              DEV_BOOTSTRAP: {
                type: "json",
                value: toJsonValue(bootstrap),
              },
            }),
          },
        };
      }

      const devBindings: Record<string, { type: "worker"; worker: string }> = {};
      for (let i = 0; i < auxInstances.length; i += 1) {
        const inst = auxInstances[i];
        if (inst !== undefined) {
          devBindings[consoleBindingName(i)] = { type: "worker", worker: inst.config.name };
        }
      }

      return {
        ...mergedBase,
        env: {
          ...entryWorkerConfig.env,
          ...mergedBase.env,
          ...devBindings,
        },
      };
    },
  });

  const devConsolePlugin: VitePlugin = {
    name: "fatedb:vite-console",
    apply: "serve",
    enforce: "pre",
    configResolved(config) {
      resolvedRoot = config.root;
    },
    resolveId(source, importer) {
      if (!enableConsole || standaloneMode || resolvedEntrypoint === null) return null;
      if (importer === VIRTUAL_PROXY_ID) return null;
      const candidate = source.startsWith("/") ? source : resolve(resolvedRoot, source);
      if (candidate === resolvedEntrypoint) {
        return VIRTUAL_PROXY_ID;
      }
      return null;
    },
    load(id) {
      if (id !== VIRTUAL_PROXY_ID || resolvedEntrypoint === null) return null;
      return buildProxyEntryModule(resolvedEntrypoint, proxySecret);
    },
    configureServer(server: ViteDevServer) {
      if (!enableConsole) return;
      if (standaloneMode) {
        attachStandaloneConsoleBanner(server);
        return;
      }
      attachAuxiliaryConsoles(server, auxInstances, startPort, proxySecret);
    },
  };

  return [modePlugin, ...cfPlugins, devConsolePlugin];
}
