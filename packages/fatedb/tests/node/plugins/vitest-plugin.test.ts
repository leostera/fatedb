import assert from "node:assert/strict";
import { describe, expect, test } from "vitest";
import { COMPATIBILITY_DATE, devInstance } from "../../../src/cloudflare.js";
import { fatedbTest, fatedbWorker } from "../../../src/vitest.js";

describe("fatedb/vitest", () => {
  test("fatedbWorker builds a self-contained Miniflare auxiliary worker with all five Fate*DO SQLite classes", () => {
    const worker = fatedbWorker({
      name: "my-db",
      grants: { "my-app": { "*": ["read", "write"] } },
    });

    assert.equal(worker.name, "my-db");
    assert.equal(worker.compatibilityDate, COMPATIBILITY_DATE);
    assert.deepEqual(worker.compatibilityFlags, ["nodejs_compat"]);
    assert.equal(worker.modules[0]?.path, "worker/index.mjs");
    assert.ok(worker.modules.some((m) => m.path === "console-assets.js"), "includes console assets module");
    assert.deepEqual(worker.durableObjects, {
      PARTITIONS: { className: "FatePartitionDO", useSQLite: true },
      SHARDS: { className: "FateIndexShardDO", useSQLite: true },
      ROOTS: { className: "FateGraphControlDO", useSQLite: true },
      PROJECTIONS: { className: "FateProjectionDO", useSQLite: true },
      TELEMETRY: { className: "FateTelemetryDO", useSQLite: true },
    });
    assert.deepEqual(worker.r2Buckets, { INDEX: "my-db-index" });
    assert.deepEqual(worker.workerLoaders, { LOADER: {} });
    assert.deepEqual(worker.bindings, {
      GRAPH_GRANTS: { "my-app": { "*": ["read", "write"] } },
      FLUSH_MS: "150",
    });
    assert.equal(worker.serviceBindings, undefined);
    assert.equal(worker.analyticsEngineDatasets, undefined);
  });

  test("fatedbWorker accepts a devInstance directly and preserves its configuration", () => {
    const dev = devInstance({
      name: "shared-db",
      bucket: "shared-bucket",
      grants: { app: { tasks: ["read", "write"] } },
      flushMs: 250,
    });
    const worker = fatedbWorker(dev);
    assert.equal(worker.name, "shared-db");
    assert.deepEqual(worker.r2Buckets, { INDEX: "shared-bucket" });
    assert.equal(worker.bindings["FLUSH_MS"], "250");
    assert.deepEqual(worker.bindings["GRAPH_GRANTS"], { app: { tasks: ["read", "write"] } });
  });

  test("fatedbWorker maps projection R2/Worker sinks and analytics datasets", () => {
    const worker = fatedbWorker({
      name: "proj-db",
      grants: { app: { "*": ["read", "write"] } },
      analytics: "fatedb_events",
      projections: {
        "export-r2": {
          graph: "tasks",
          sink: { kind: "r2", bucket: "tasks-export", prefix: "v1/" },
        },
        "notify-worker": {
          graph: "tasks",
          sink: { kind: "worker", worker: "notifier", entrypoint: "TaskSink" },
        },
      },
    });

    assert.deepEqual(worker.r2Buckets, {
      INDEX: "proj-db-index",
      PROJECTION_R2_0: "tasks-export",
    });
    assert.deepEqual(worker.serviceBindings, {
      PROJECTION_WORKER_0: { name: "notifier", entrypoint: "TaskSink" },
    });
    assert.deepEqual(worker.analyticsEngineDatasets, {
      ANALYTICS: { dataset: "fatedb_events" },
    });
    assert.equal(worker.bindings["TELEMETRY_MODE"], "analytics");
    assert.ok(worker.bindings["PROJECTIONS_CONFIG"] !== undefined);
  });

  test("fatedbTest validates inputs and returns Vite/Vitest plugins with @cloudflare/vitest-plugin intact", () => {
    const single = fatedbTest({ name: "my-db", grants: { app: { "*": ["read"] } } });
    expect(single.map((p) => p.name)).toEqual(["fatedb:vitest", "@cloudflare/vitest-plugin"]);

    const shared = fatedbTest(devInstance({ name: "my-db", grants: { app: { "*": ["read"] } } }));
    expect(shared.map((p) => p.name)).toEqual(["fatedb:vitest", "@cloudflare/vitest-plugin"]);

    const multi = fatedbTest({
      instances: [
        { name: "db-a", grants: { app: { "*": ["read"] } } },
        devInstance({ name: "db-b", grants: { app: { "*": ["read", "write"] } } }),
      ],
    });
    expect(multi.map((p) => p.name)).toEqual(["fatedb:vitest", "@cloudflare/vitest-plugin"]);

    assert.throws(() => fatedbTest({ instances: [] }), /at least one FateDB instance/);
    assert.throws(
      () => fatedbTest({
        instances: [
          { name: "dup-db", grants: {} },
          { name: "dup-db", grants: {} },
        ],
      }),
      /duplicate FateDB instance name "dup-db"/,
    );
    assert.throws(
      () => fatedbTest({ name: "bad_name", grants: {} }),
      /name "bad_name" must be/,
    );
  });
});
