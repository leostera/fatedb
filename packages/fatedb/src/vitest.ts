/**
 * Vitest plugin and auxiliary-worker helper for testing Cloudflare Workers apps against a real
 * local FateDB instance (real SQLite Durable Objects, R2, Datalog, and RPC grants) inside
 * `@cloudflare/vitest-plugin`.
 *
 * Runs in Node when Vitest loads `vitest.config.ts`: nothing here may runtime-import
 * `cloudflare:workers`.
 *
 * Usage in `vitest.config.ts`:
 *
 *   import { defineConfig } from "vitest/config";
 *   import { fatedbTest } from "fatedb/vitest";
 *
 *   export default defineConfig({
 *     plugins: [
 *       fatedbTest({
 *         name: "my-db",
 *         grants: { "my-app": { "*": ["read", "write"] } },
 *       }),
 *     ],
 *   });
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import {
  devBootstrapSpecOf,
  devInstance,
  toJsonValue,
  type DevInstance,
  type DevInstanceOptions,
  type InstanceWorker,
  type JsonValue,
} from "./cloudflare.js";
import { resolveDevBootstrapAsync, resolveDevBootstrapSync } from "./dev/seed-loader.js";

export type { DevGraphSeed, DevInstance, DevInstanceOptions, DevSeed, GraphGrants, GraphPermission } from "./cloudflare.js";

/** Either raw local instance options or the return value of `devInstance(...)` from `fatedb/cloudflare`. */
export type FateDBInstanceInput = DevInstanceOptions | DevInstance;

/** Options accepted by `@cloudflare/vitest-plugin`'s `cloudflareTest(...)`. */
export type CloudflareTestInput = Parameters<typeof cloudflareTest>[0];
type StaticCloudflareTestOptions = Exclude<CloudflareTestInput, (...args: never[]) => unknown>;
type MiniflareWorkerOption = NonNullable<NonNullable<StaticCloudflareTestOptions["miniflare"]>["workers"]>[number];
type VitestPlugin = ReturnType<typeof cloudflareTest>;

/** A single ES module passed to Miniflare's `modules` array. */
type WorkerModule = Readonly<{ type: "ESModule"; path: string; contents: string }>;

/** A Miniflare auxiliary worker config describing a local FateDB instance for `cloudflareTest`. */
export type FateDBVitestWorker = Readonly<{
  name: string;
  modules: WorkerModule[];
  compatibilityDate: string;
  compatibilityFlags: string[];
  bindings: Record<string, JsonValue>;
  durableObjects: Record<string, { className: string; useSQLite: true }>;
  r2Buckets: Record<string, string>;
  workerLoaders: Record<string, Record<string, never>>;
  serviceBindings?: Record<string, { name: string; entrypoint?: string }>;
  analyticsEngineDatasets?: Record<string, { dataset: string }>;
}>;

/** Extra configuration accepted by `fatedbTest(...)` alongside one or more FateDB instances. */
export type FateDBTestExtraOptions = Readonly<{
  /** Optional `@cloudflare/vitest-plugin` options. Auto-detects `cloudflare.config.ts` or `wrangler.*` when omitted. */
  cloudflare?: CloudflareTestInput;
  /** Directory to search when auto-detecting `cloudflare.config.ts` or `wrangler.*`. Defaults to Vite's resolved project root. */
  root?: string;
}>;

/** Options for `fatedbTest(...)`: either a single FateDB instance or multiple `instances`, plus optional `cloudflareTest` options. */
export type FateDBTestOptions =
  | (DevInstanceOptions & FateDBTestExtraOptions)
  | (Readonly<{
    /** One or more local FateDB instances to run beside the Worker under test. */
    instances: readonly FateDBInstanceInput[];
  }> & FateDBTestExtraOptions);

const DEFAULT_TEST_FLUSH_MS = 150;
const WRANGLER_FILES = ["wrangler.jsonc", "wrangler.json", "wrangler.toml"] as const;

function isDevInstance(input: FateDBInstanceInput | FateDBTestOptions): input is DevInstance {
  return "devOnly" in input && input.devOnly === true && "config" in input;
}

function resolveWorkerBundle(): Readonly<{ scriptPath: string; modules: WorkerModule[] }> {
  const fromDist = fileURLToPath(new URL("./server/worker/index.mjs", import.meta.url));
  const fromSource = fileURLToPath(new URL("../dist/server/worker/index.mjs", import.meta.url));
  const scriptPath = existsSync(fromDist) ? fromDist : existsSync(fromSource) ? fromSource : null;
  if (scriptPath === null) {
    throw new Error(
      `fatedb/vitest: prebuilt FateDB Worker bundle not found at ${fromDist}. Build the fatedb package or reinstall fatedb.`,
    );
  }
  const workerDir = dirname(scriptPath);
  const serverDir = dirname(workerDir);
  const entries = readdirSync(workerDir)
    .filter((file) => file.endsWith(".mjs") && file !== "index.mjs")
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const modules: WorkerModule[] = [
    { type: "ESModule", path: "worker/index.mjs", contents: readFileSync(scriptPath, "utf8") },
    ...entries.map((file): WorkerModule => ({
      type: "ESModule",
      path: `worker/${file}`,
      contents: readFileSync(join(workerDir, file), "utf8"),
    })),
  ];

  const consoleAssetsPath = join(serverDir, "console-assets.js");
  if (existsSync(consoleAssetsPath)) {
    modules.push({
      type: "ESModule",
      path: "console-assets.js",
      contents: readFileSync(consoleAssetsPath, "utf8"),
    });
  }
  return { scriptPath, modules };
}

function instanceToMiniflareWorker(
  config: InstanceWorker<string>,
  bundle: Readonly<{ scriptPath: string; modules: WorkerModule[] }>,
): FateDBVitestWorker {
  const bindings: Record<string, JsonValue> = {};
  const durableObjects: Record<string, { className: string; useSQLite: true }> = {};
  const r2Buckets: Record<string, string> = {};
  const workerLoaders: Record<string, Record<string, never>> = {};
  const serviceBindings: Record<string, { name: string; entrypoint?: string }> = {};
  const analyticsEngineDatasets: Record<string, { dataset: string }> = {};

  for (const [key, binding] of Object.entries(config.env)) {
    if (binding === undefined) continue;
    switch (binding.type) {
      case "durable-object":
        durableObjects[key] = { className: binding.exportName, useSQLite: true };
        break;
      case "r2":
        r2Buckets[key] = binding.name;
        break;
      case "worker-loader":
        workerLoaders[key] = {};
        break;
      case "worker":
        serviceBindings[key] = binding.exportName === undefined
          ? { name: binding.worker }
          : { name: binding.worker, entrypoint: binding.exportName };
        break;
      case "analytics-engine-dataset":
        analyticsEngineDatasets[key] = { dataset: binding.name ?? key };
        break;
      case "text":
      case "json":
        bindings[key] = binding.value;
        break;
    }
  }

  return {
    name: config.name,
    modules: [...bundle.modules],
    compatibilityDate: config.compatibilityDate,
    compatibilityFlags: [...config.compatibilityFlags],
    bindings,
    durableObjects,
    r2Buckets,
    workerLoaders,
    ...(Object.keys(serviceBindings).length === 0 ? {} : { serviceBindings }),
    ...(Object.keys(analyticsEngineDatasets).length === 0 ? {} : { analyticsEngineDatasets }),
  };
}

function normalizeDevInstance(input: FateDBInstanceInput): DevInstance {
  return isDevInstance(input)
    ? input
    : devInstance({ ...input, flushMs: input.flushMs ?? DEFAULT_TEST_FLUSH_MS });
}

/**
 * Builds a Miniflare auxiliary worker config for a local FateDB instance, ready to pass to
 * `cloudflareTest({ miniflare: { workers: [fatedbWorker(...)] } })`.
 *
 * Accepts either plain `DevInstanceOptions` or the return value of `devInstance(...)` from
 * `fatedb/cloudflare` so `vite.config.ts` and `vitest.config.ts` can share one definition.
 */
export function fatedbWorker(input: FateDBInstanceInput, rootDir = process.cwd()): FateDBVitestWorker {
  const bundle = resolveWorkerBundle();
  const instance = normalizeDevInstance(input);
  const spec = devBootstrapSpecOf(instance);
  if (spec === undefined) {
    return instanceToMiniflareWorker(instance.config, bundle);
  }
  const bootstrap = resolveDevBootstrapSync(spec, rootDir);
  const config: InstanceWorker<string> = bootstrap === null
    ? instance.config
    : {
      ...instance.config,
      env: {
        ...instance.config.env,
        DEV_BOOTSTRAP: { type: "json", value: toJsonValue(bootstrap) },
      },
    };
  return instanceToMiniflareWorker(config, bundle);
}

async function resolveMiniflareWorkerAsync(
  instance: DevInstance,
  bundle: Readonly<{ scriptPath: string; modules: WorkerModule[] }>,
  rootDir: string,
): Promise<FateDBVitestWorker> {
  const spec = devBootstrapSpecOf(instance);
  if (spec === undefined) {
    return instanceToMiniflareWorker(instance.config, bundle);
  }
  const bootstrap = await resolveDevBootstrapAsync(spec, rootDir);
  const config: InstanceWorker<string> = bootstrap === null
    ? instance.config
    : {
      ...instance.config,
      env: {
        ...instance.config.env,
        DEV_BOOTSTRAP: { type: "json", value: toJsonValue(bootstrap) },
      },
    };
  return instanceToMiniflareWorker(config, bundle);
}

function resolveInstances(options: FateDBTestOptions | DevInstance): readonly FateDBInstanceInput[] {
  if (isDevInstance(options)) return [options];
  if ("instances" in options) {
    if (options.instances.length === 0) {
      throw new RangeError("fatedbTest: instances must contain at least one FateDB instance");
    }
    return options.instances;
  }
  const { cloudflare: _cloudflare, root: _root, ...instanceOptions } = options;
  return [instanceOptions];
}

function detectWorkerConfig(
  base: StaticCloudflareTestOptions,
  rootDir: string,
): Partial<StaticCloudflareTestOptions> {
  if (base.main !== undefined || base.wrangler !== undefined || base.experimental?.newConfig !== undefined) {
    return {};
  }
  const cfConfig = resolve(rootDir, "cloudflare.config.ts");
  if (existsSync(cfConfig)) {
    return { experimental: { newConfig: { configPath: cfConfig } } };
  }
  for (const filename of WRANGLER_FILES) {
    const candidate = resolve(rootDir, filename);
    if (existsSync(candidate)) {
      return { wrangler: { configPath: candidate } };
    }
  }
  return {};
}

/**
 * Vitest plugin that configures `@cloudflare/vitest-plugin` and boots one or more real local
 * FateDB Workers alongside your Worker under test.
 *
 * Accepts:
 * - inline instance options: `fatedbTest({ name: "my-db", grants: { ... } })`
 * - a `devInstance(...)` shared with `vite.config.ts`: `fatedbTest(localDb, { cloudflare })`
 * - multiple instances: `fatedbTest({ instances: [dbA, dbB], cloudflare })`
 *
 * Auto-detects `cloudflare.config.ts` or `wrangler.{jsonc,json,toml}` in the Vitest project root
 * unless explicit `cloudflare` options specify `main`, `wrangler`, or `experimental.newConfig`.
 */
export function fatedbTest(instance: DevInstance, extra?: FateDBTestExtraOptions): VitestPlugin[];
export function fatedbTest(options: FateDBTestOptions): VitestPlugin[];
export function fatedbTest(
  input: DevInstance | FateDBTestOptions,
  extra?: FateDBTestExtraOptions,
): VitestPlugin[] {
  const bundle = resolveWorkerBundle();
  const instances = resolveInstances(input).map(normalizeDevInstance);
  const seen = new Set<string>();
  for (const instance of instances) {
    if (seen.has(instance.config.name)) {
      throw new RangeError(`fatedbTest: duplicate FateDB instance name ${JSON.stringify(instance.config.name)}`);
    }
    seen.add(instance.config.name);
  }

  const extraOptions: FateDBTestExtraOptions = isDevInstance(input) ? (extra ?? {}) : input;
  let resolvedRoot = extraOptions.root ?? process.cwd();

  const rootPlugin: VitestPlugin = {
    name: "fatedb:vitest",
    configResolved(config) {
      resolvedRoot = extraOptions.root ?? config.root;
    },
  };

  const cfPlugin = cloudflareTest(async (ctx) => {
    const base: StaticCloudflareTestOptions = typeof extraOptions.cloudflare === "function"
      ? await extraOptions.cloudflare(ctx)
      : (extraOptions.cloudflare ?? {});
    const detected = detectWorkerConfig(base, resolvedRoot);
    const workers = await Promise.all(
      instances.map((instance) => resolveMiniflareWorkerAsync(instance, bundle, resolvedRoot)),
    );
    const existingWorkers: readonly MiniflareWorkerOption[] = base.miniflare?.workers ?? [];
    const auxiliaryWorkers: MiniflareWorkerOption[] = [...existingWorkers, ...workers];
    return {
      ...detected,
      ...base,
      miniflare: {
        ...base.miniflare,
        workers: auxiliaryWorkers,
      },
    };
  });

  return [rootPlugin, cfPlugin];
}
