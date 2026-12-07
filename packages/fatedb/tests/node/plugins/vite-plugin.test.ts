import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { devBootstrapSpecOf, devInstance, fatedb } from "../../../src/cloudflare.js";
import { resolveDevBootstrapAsync } from "../../../src/dev/seed-loader.js";
import { authenticate, consoleConfig, isCrossSiteWrite, isLoopbackHostname, isRefusal } from "../../../src/server/access.js";
import { fatedbVite } from "../../../src/vite.js";
import { fatedbWorker } from "../../../src/vitest.js";

describe("fatedb/vite and local-dev control plane security", () => {
  test("fatedbVite supports standalone, shared devInstance, inline options, and multiple instances", () => {
    const standalone = fatedbVite();
    expect(standalone[0]?.name).toBe("fatedb:vite-mode");
    expect(standalone[standalone.length - 1]?.name).toBe("fatedb:vite-console");
    expect(standalone[standalone.length - 1]?.apply).toBe("serve");

    const shared = fatedbVite(devInstance({ name: "my-db", grants: { app: { "*": ["read", "write"] } } }));
    expect(shared[0]?.name).toBe("fatedb:vite-mode");
    expect(shared[shared.length - 1]?.name).toBe("fatedb:vite-console");

    const inline = fatedbVite({ name: "my-db", grants: { app: { "*": ["read"] } }, consolePort: 8795 });
    expect(inline[inline.length - 1]?.name).toBe("fatedb:vite-console");

    const multi = fatedbVite({
      instances: [
        { name: "db-a", grants: { app: { "*": ["read"] } } },
        devInstance({ name: "db-b", grants: { app: { "*": ["read", "write"] } } }),
      ],
    });
    expect(multi[multi.length - 1]?.name).toBe("fatedb:vite-console");

    assert.throws(
      () => fatedbVite({
        instances: [
          { name: "dup-db", grants: {} },
          { name: "dup-db", grants: {} },
        ],
      }),
      /duplicate FateDB instance name "dup-db"/,
    );
  });

  test("local-dev console config strictly restricts to loopback hosts and never weakens production Access", async () => {
    expect(isLoopbackHostname("localhost")).toBe(true);
    expect(isLoopbackHostname("127.0.0.1")).toBe(true);
    expect(isLoopbackHostname("[::1]")).toBe(true);
    expect(isLoopbackHostname("db.example.com")).toBe(false);
    expect(isLoopbackHostname("my-db.workers.dev")).toBe(false);
    expect(isLoopbackHostname("localhost.evil.com")).toBe(false);

    // Rejects non-loopback hostname in local-dev mode
    expect(consoleConfig({
      mode: "local-dev",
      hostname: "db.example.com",
      clientId: "console",
      name: "my-db",
      bucket: "my-db-index",
    })).toBeNull();

    // Accepts loopback local-dev config
    const devCfg = consoleConfig({
      mode: "local-dev",
      hostname: "localhost",
      clientId: "console",
      name: "my-db",
      bucket: "my-db-index",
    });
    expect(devCfg).toEqual({
      mode: "local-dev",
      hostname: "localhost",
      clientId: "console",
      name: "my-db",
      bucket: "my-db-index",
    });
    if (devCfg === null) return;

    // Loopback request authenticates as local@dev
    const okViewer = await authenticate(new Request("http://localhost:8790/api/instance"), devCfg);
    expect(isRefusal(okViewer)).toBe(false);
    expect(okViewer).toEqual({ kind: "person", email: "local@dev" });

    // Non-loopback request is refused even with a local-dev config object
    const refused = await authenticate(new Request("https://db.example.com/api/instance"), devCfg);
    expect(isRefusal(refused)).toBe(true);
    if (isRefusal(refused)) expect(refused.status).toBe(403);

    // Cross-site writes are still blocked on local-dev URLs
    expect(isCrossSiteWrite(new Request("http://localhost:8790/api/graphs/a/query", {
      method: "POST",
      headers: { origin: "https://evil.example" },
    }))).toBe(true);
    expect(isCrossSiteWrite(new Request("http://localhost:8790/api/graphs/a/query", {
      method: "POST",
      headers: { origin: "http://localhost:8790" },
    }))).toBe(false);

    // Production Access config still requires RS256 Access JWT
    const prodCfg = consoleConfig({
      hostname: "db.example.com",
      teamDomain: "acme.cloudflareaccess.com",
      aud: "a".repeat(64),
      clientId: "console",
      name: "my-db",
      bucket: "my-db-index",
    });
    expect(prodCfg?.mode).toBe("access");
    if (prodCfg !== null) {
      const noJwt = await authenticate(new Request("https://db.example.com/api/instance"), prodCfg);
      expect(isRefusal(noJwt)).toBe(true);
      if (isRefusal(noJwt)) expect(noJwt.status).toBe(401);
    }
  });

  test("devInstance auto-creates granted graphs and validates/normalizes seed facts (never in production fatedb)", () => {
    // Production fatedb() never emits DEV_BOOTSTRAP
    const prod = fatedb({
      name: "prod-db",
      entrypoint: "./index.ts",
      grants: { app: { "release-assistant": ["read", "write"] } },
    });
    expect(prod.env.DEV_BOOTSTRAP).toBeUndefined();

    // Concrete graph IDs from grants are auto-created, "*" is skipped
    const granted = devInstance({
      name: "dev-db",
      grants: {
        app: { "release-assistant": ["read", "write"], "*": ["read"] },
        worker: { "audit-log": ["read", "write"] },
      },
    });
    expect(granted.config.env.DEV_BOOTSTRAP).toEqual({
      type: "json",
      value: {
        graphs: ["audit-log", "release-assistant"],
        seed: {},
      },
    });

    // autoCreateGraphs: false disables automatic grant graph creation
    const disabled = devInstance({
      name: "dev-db",
      grants: { app: { "release-assistant": ["read", "write"] } },
      autoCreateGraphs: false,
    });
    expect(disabled.config.env.DEV_BOOTSTRAP).toBeUndefined();

    // seed facts (including typed JS values like bigint/Date) normalize to JSON FactDrafts
    const seeded = devInstance({
      name: "dev-db",
      grants: { app: { "release-assistant": ["read", "write"] } },
      seed: {
        "release-assistant": [
          { source: "seed:dev", entity: "app:task:1", field: "app:task:title", value: { type: "text", value: "Ship v0.12" } },
          { source: "seed:dev", entity: "app:task:1", field: "app:task:points", value: { type: "number", value: 42n } },
        ],
        "extra-graph": [],
      },
    });
    expect(seeded.config.env.DEV_BOOTSTRAP).toEqual({
      type: "json",
      value: {
        graphs: ["extra-graph", "release-assistant"],
        seed: {
          "release-assistant": [
            { source: "seed:dev", entity: "app:task:1", field: "app:task:title", value: { type: "text", value: "Ship v0.12" }, retraction: false },
            { source: "seed:dev", entity: "app:task:1", field: "app:task:points", value: { type: "number", value: "42" }, retraction: false },
          ],
        },
      },
    });

    // fatedbWorker forwards DEV_BOOTSTRAP to Miniflare bindings
    const mfWorker = fatedbWorker({
      name: "test-db",
      grants: { app: { "release-assistant": ["read", "write"] } },
      seed: {
        "release-assistant": [
          { source: "seed:test", entity: "app:task:1", field: "app:task:title", value: { type: "text", value: "Test" } },
        ],
      },
    });
    expect(mfWorker.bindings["DEV_BOOTSTRAP"]).toEqual({
      graphs: ["release-assistant"],
      seed: {
        "release-assistant": [
          { source: "seed:test", entity: "app:task:1", field: "app:task:title", value: { type: "text", value: "Test" }, retraction: false },
        ],
      },
    });

    // Invalid graph ID or invalid seed fact fails fast at config load time
    assert.throws(
      () => devInstance({ name: "dev-db", seed: { "INVALID GRAPH": [] } }),
      RangeError,
    );
    assert.throws(
      () => devInstance({
        name: "dev-db",
        seed: { "release-assistant": [{ source: "", entity: "e", field: "f", value: { type: "text", value: "x" } }] },
      }),
      RangeError,
    );
  });

  test("seed accepts file paths (.json, .jsonl, .mjs) and sync/async functions lazily (never during build)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fatedb-seed-test-"));
    try {
      const jsonFact = { source: "seed:json", entity: "app:a:1", field: "app:name", value: { type: "text", value: "From JSON" } };
      const jsonlFact = { source: "seed:jsonl", entity: "app:b:1", field: "app:name", value: { type: "text", value: "From JSONL" } };
      writeFileSync(join(dir, "a.json"), JSON.stringify([jsonFact]));
      writeFileSync(join(dir, "b.jsonl"), `${JSON.stringify(jsonlFact)}\n\n`);
      writeFileSync(
        join(dir, "c.mjs"),
        `export default async () => [{ source: "seed:mjs", entity: "app:c:1", field: "app:count", value: { type: "number", value: 9n } }];\n`,
      );

      let called = 0;
      const inst = devInstance({
        name: "lazy-db",
        grants: { app: { "*": ["read", "write"] } },
        seed: {
          "graph-json": "./a.json",
          "graph-jsonl": "./b.jsonl",
          "graph-mjs": "./c.mjs",
          "graph-fn": async () => {
            called += 1;
            return [{ source: "seed:fn", entity: "app:d:1", field: "app:ok", value: { type: "boolean", value: true } }];
          },
        },
      });

      // devInstance() does NOT eagerly invoke lazy seed functions or read files (safe during cf build)
      expect(called).toBe(0);
      const spec = devBootstrapSpecOf(inst);
      expect(spec).toBeDefined();
      if (spec === undefined) return;

      // fatedbVite skips seed resolution when command === "build"
      const plugins = fatedbVite(inst);
      const modePlugin = plugins[0];
      expect(modePlugin?.name).toBe("fatedb:vite-mode");
      const configHook = modePlugin?.config;
      if (typeof configHook === "function") {
        await Reflect.apply(configHook, {}, [{ root: dir }, { command: "build", mode: "production" }]);
      }
      expect(called).toBe(0);

      // Async resolution loads all 4 sources (.json, .jsonl, .mjs, async fn)
      const resolved = await resolveDevBootstrapAsync(spec, dir);
      expect(called).toBe(1);
      expect(resolved).toEqual({
        graphs: ["graph-fn", "graph-json", "graph-jsonl", "graph-mjs"],
        seed: {
          "graph-json": [{ ...jsonFact, retraction: false }],
          "graph-jsonl": [{ ...jsonlFact, retraction: false }],
          "graph-mjs": [{ source: "seed:mjs", entity: "app:c:1", field: "app:count", value: { type: "number", value: "9" }, retraction: false }],
          "graph-fn": [{ source: "seed:fn", entity: "app:d:1", field: "app:ok", value: { type: "boolean", value: true }, retraction: false }],
        },
      });

      // Synchronous fatedbWorker resolves sync functions, .json, and .jsonl directly
      const syncWorker = fatedbWorker({
        name: "sync-db",
        seed: {
          "graph-json": "./a.json",
          "graph-jsonl": "./b.jsonl",
          "graph-sync-fn": () => [{ source: "seed:sync", entity: "app:s:1", field: "app:ok", value: { type: "boolean", value: true } }],
        },
      }, dir);
      expect(syncWorker.bindings["DEV_BOOTSTRAP"]).toEqual({
        graphs: ["graph-json", "graph-jsonl", "graph-sync-fn"],
        seed: {
          "graph-json": [{ ...jsonFact, retraction: false }],
          "graph-jsonl": [{ ...jsonlFact, retraction: false }],
          "graph-sync-fn": [{ source: "seed:sync", entity: "app:s:1", field: "app:ok", value: { type: "boolean", value: true }, retraction: false }],
        },
      });

      // Synchronous fatedbWorker gives a clear error on async seed functions pointing to fatedbTest()
      assert.throws(
        () => fatedbWorker(inst, dir),
        /requires fatedbTest/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("cf build omits all dev proxy code and dev console bindings from production output", () => {
    const bundlePath = resolve(import.meta.dirname, "../../../../../examples/quickstart/.cloudflare/output/v0/workers/default/bundle/index.js");
    const configPath = resolve(import.meta.dirname, "../../../../../examples/quickstart/.cloudflare/output/v0/workers/default/config.json");
    if (!existsSync(bundlePath) || !existsSync(configPath)) return;
    const bundle = readFileSync(bundlePath, "utf8");
    const config = readFileSync(configPath, "utf8");
    expect(bundle).not.toContain("__FATEDB_DEV_CONSOLE");
    expect(bundle).not.toContain("x-fatedb-dev-proxy");
    expect(config).not.toContain("__FATEDB_DEV_CONSOLE");
    expect(config).not.toContain("local-dev");
  });
});
