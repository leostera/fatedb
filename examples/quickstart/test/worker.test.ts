import { env, SELF } from "cloudflare:test";
import type FateDBService from "fatedb/server";
import { describe, expect, test } from "vitest";

const fatedb: Service<FateDBService> = Object.assign({ binding: env.FATEDB }).binding;

describe("quickstart with fatedb/vitest", () => {
  test("SELF.fetch writes via RPC, replays idempotently, enforces grants, and converges snapshot reads", async () => {
    const first = await SELF.fetch("https://example.com/release", { method: "POST" });
    expect(first.status).toBe(200);
    const body = await first.json<{
      txId: string;
      replayed: boolean;
      readToken: string;
      watermark: number;
      rows: { Service: string; Task: string; Owner: string }[];
    }>();
    expect(body.txId).toMatch(/^fatedb:tx:[0-9A-Za-z]{22}$/);
    expect(body.replayed).toBe(false);
    expect(body.rows).toEqual([
      { Service: "app:service:auth-api", Task: "app:task:rotate-key", Owner: "app:person:ari" },
    ]);

    // Idempotent retry returns the exact same txId with replayed: true
    const replay = await SELF.fetch("https://example.com/release", { method: "POST" });
    expect(replay.status).toBe(200);
    const replayBody = await replay.json<{ txId: string; replayed: boolean }>();
    expect(replayBody.txId).toBe(body.txId);
    expect(replayBody.replayed).toBe(true);

    // Direct RPC via env.FATEDB inherits props: { clientId: "quickstart" } from cloudflare.config.ts
    const denied = await fatedb.query({
      graphId: "ungranted-graph",
      query: 'app:task:status(Task, "open")',
    });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.kind).toBe("denied");

    // Snapshot read waits for the index watermark to pass the write (fast with fatedb/vitest's 150ms flushMs)
    const snap = await fatedb.query({
      graphId: "release-assistant",
      query: 'app:service:blocked-by(Service, Task), app:task:status(Task, "open"), app:task:owner(Task, Owner)',
      readToken: body.readToken,
      consistency: "snapshot",
    });
    expect(snap.ok).toBe(true);
    if (snap.ok) {
      expect(snap.value.watermark).toBeGreaterThan(0);
      expect(snap.value.rows).toEqual([
        { Service: "app:service:auth-api", Task: "app:task:rotate-key", Owner: "app:person:ari" },
      ]);
    }

    // And an un-tokenized GET /blocked now reads the indexed snapshot directly
    const blocked = await SELF.fetch("https://example.com/blocked");
    expect(blocked.status).toBe(200);
    const blockedBody = await blocked.json<{ watermark: number; rows: unknown[] }>();
    expect(blockedBody.watermark).toBeGreaterThan(0);
    expect(blockedBody.rows).toEqual([
      { Service: "app:service:auth-api", Task: "app:task:rotate-key", Owner: "app:person:ari" },
    ]);
  });
});
