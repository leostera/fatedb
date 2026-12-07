import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { devInstance } from "../../../src/cloudflare.js";
import { authenticate, consoleConfig, isCrossSiteWrite, isLoopbackHostname, isRefusal } from "../../../src/server/access.js";
import { fatedbVite } from "../../../src/vite.js";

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
