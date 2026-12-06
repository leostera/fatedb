// Randomized, fault-injecting, live-trace-projected conformance & oracle fuzz battery.
//
// Unlike deterministic single-scenario tests, every test here drives real workerd Durable Objects
// (`FatePartitionDO`, `FateIndexShardDO`, `FateGraphControlDO`, `FateProjectionDO`, `FateTelemetryDO`)
// and real R2 storage through seeded randomized schedules of interleaved writes, retractions,
// duplicate/conflicting tokens, partition growth, shard splits, partial/full compactions, log
// archiving/trimming, projection stops/replays/backfills, and `evictDurableObject` crashes, then:
//   1. Checks exact ground-truth query / schema / R2-projection / telemetry oracles;
//   2. Checks R2 write-once segment immutability and zero dangling manifest references;
//   3. Mechanically projects raw `await session.lines()` straight into `toConformTo(...)`.

import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { startSpockSession } from "vitest-spock/cloudflare/setup";
import { parseReadToken } from "../../src/domain/read-token.js";
import { queryShapeStats, trafficStats, type AdminEnv } from "../../src/server/admin.js";
import {
  backgroundSettled, partitionStub, projectionStub, rootStub, shardStub, telemetryStub,
} from "../../src/storage/environment.js";
import { partitionCount } from "../../src/storage/layout.js";
import { readManifest } from "../../src/storage/manifest.js";
import {
  createGraph, forgetLayouts, GraphError, query, queryMany, schema, status, transact,
} from "../../src/storage/operations.js";
import type { FateGraphControlDO } from "../../src/storage/root.js";
import type { FateTelemetryDO } from "../../src/server/telemetry-do.js";
import type { FateIndexShardDO } from "../../src/storage/shard.js";
import { emptyLatencyHist, observeLatency } from "../../src/telemetry/model.js";
import { callInternal } from "../storage/support/graphs.js";
import { growGraph, startTracedGraph, testEnv, textFact, useVirtualClock } from "./harness.js";
import {
  projectManifestMonotonicity,
  projectProjectionDeliveryGeneration,
  projectShardFlush,
  projectShardSeqWriteOnce,
} from "./projectors.js";

/** Fast deterministic Mulberry32 PRNG for reproducible fuzz schedules. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  const item = items[Math.floor(rng() * items.length)];
  if (item === undefined) throw new Error("pick called on empty array");
  return item;
}

const cmpStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Ground-truth LWW oracle over `(entity, field, value)` tuples ordered by `(ts, partition, offset, index)`. */
class FactOracle {
  private readonly latest = new Map<string, { key: readonly [number, number, number, number]; retraction: boolean }>();

  apply(
    entity: string,
    field: string,
    value: string,
    retraction: boolean,
    commitKey?: readonly [number, number, number, number],
  ): void {
    const id = `${entity}\u0000${field}\u0000${value}`;
    const key: readonly [number, number, number, number] = commitKey ?? [this.latest.size + 1, 0, 0, 0];
    const prev = this.latest.get(id);
    if (prev === undefined || compareKeyTuple(key, prev.key) >= 0) {
      this.latest.set(id, { key, retraction });
    }
  }

  clear(): void {
    this.latest.clear();
  }

  valuesForField(field: string): readonly string[] {
    const out: string[] = [];
    for (const [k, entry] of this.latest) {
      if (entry.retraction) continue;
      const [e, f, v] = k.split("\u0000");
      if (f === field && e !== undefined && v !== undefined) out.push(`${e}=${v}`);
    }
    return out.sort(cmpStr);
  }

  activeFields(): readonly string[] {
    const fields = new Set<string>();
    for (const [k, entry] of this.latest) {
      if (entry.retraction) continue;
      const f = k.split("\u0000")[1];
      if (f !== undefined) fields.add(f);
    }
    return [...fields].sort(cmpStr);
  }

  entityFacts(entity: string): readonly string[] {
    const out: string[] = [];
    for (const [k, entry] of this.latest) {
      if (entry.retraction) continue;
      const [e, f, v] = k.split("\u0000");
      if (e === entity && f !== undefined && v !== undefined) out.push(`${f}=${v}`);
    }
    return out.sort(cmpStr);
  }
}

function compareKeyTuple(a: readonly [number, number, number, number], b: readonly [number, number, number, number]): number {
  for (let i = 0; i < 4; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

function bindingText(cell: unknown): string {
  if (typeof cell === "object" && cell !== null && "value" in cell) {
    return String(cell.value);
  }
  return String(cell);
}

function sortedBindingPairs(rows: readonly Readonly<Record<string, unknown>>[]): readonly string[] {
  return rows
    .map((r) => `${bindingText(r["E"])}=${bindingText(r["V"])}`)
    .sort(cmpStr);
}

async function activeShardPrefixes(graph: string): Promise<readonly number[]> {
  const lay = await rootStub(testEnv, graph).layout({ graph });
  return lay.shards.map((s) => s.prefix);
}

async function activePartitionCount(graph: string): Promise<number> {
  const lay = await rootStub(testEnv, graph).layout({ graph });
  return partitionCount(lay);
}

function r2Binding(name: string): R2Bucket | null {
  const raw: unknown = Reflect.get(testEnv, name);
  if (typeof raw === "object" && raw !== null && "get" in raw && "list" in raw) {
    return Object.assign({ raw }).raw;
  }
  return null;
}

async function assertManifestSegmentsExist(graph: string, minWatermark: number): Promise<number> {
  const manifest = await readManifest(testEnv, graph, false);
  if (manifest === null) return minWatermark;
  expect(manifest.watermark).toBeGreaterThanOrEqual(minWatermark);
  const refs = new Set<string>();
  for (const segs of Object.values(manifest.buckets)) {
    for (const seg of segs) refs.add(seg.name);
  }
  const heads = await Promise.all([...refs].map((key) => testEnv.INDEX.head(key)));
  for (let i = 0; i < heads.length; i++) {
    expect(heads[i], `dangling R2 manifest segment reference in ${graph}`).not.toBeNull();
  }
  return manifest.watermark;
}

describe("spock live-trace randomized fuzz battery", () => {
  it("Suite 1: multi-partition writes, token fencing, growth, archive/trim, DO evictions & exact oracle", async () => {
    const entities = ["app:e:0", "app:e:1", "app:e:2", "app:e:3", "app:e:4"];
    const fields = ["app:f:a", "app:f:b", "app:f:c", "app:f:d"];
    const values = ["v0", "v1", "v2", "v3"];

    for (let seed = 1; seed <= 6; seed++) {
      const rng = mulberry32(10_000 + seed);
      const clock = useVirtualClock(Date.now() + seed * 10_000_000);
      try {
        const { graph, session } = await startTracedGraph(`fuzz-part-${seed}`, 1, 1);
        const oracle = new FactOracle();
        const committedTokens: Array<{
          token: string;
          entity: string;
          field: string;
          value: string;
          retraction: boolean;
          txId: string;
          committedAt: number;
        }> = [];
        let sessionToken: string | undefined;
        let maxManifestWm = 0;
        let grownCount = 1;

        for (let step = 0; step < 22; step++) {
          const roll = rng();
          if (roll < 0.36) {
            // Write or retract fact (sometimes with clientRequestToken).
            const entity = pick(rng, entities);
            const field = pick(rng, fields);
            const value = pick(rng, values);
            const retraction = rng() < 0.25;
            const withToken = rng() < 0.5;
            const token = withToken ? `tok-${seed}-${step}` : undefined;
            const res = await transact(testEnv, graph, {
              facts: [textFact(entity, value, field, retraction)],
              ...(token === undefined ? {} : { clientRequestToken: token }),
              ...(sessionToken === undefined ? {} : { readToken: sessionToken }),
            });
            expect(res.replayed).toBe(false);
            oracle.apply(entity, field, value, retraction, [res.key.ts, res.key.partition, res.key.offset, 0]);
            sessionToken = res.readToken;
            if (token !== undefined) {
              committedTokens.push({ token, entity, field, value, retraction, txId: res.txId, committedAt: clock.now() });
            }
          } else if (roll < 0.48 && committedTokens.length > 0) {
            // Replay an in-window token (exact idempotency) OR send conflicting payload (409).
            const valid = committedTokens.filter((t) => clock.now() - t.committedAt < 180_000);
            if (valid.length > 0) {
              const chosen = pick(rng, valid);
              if (rng() < 0.65) {
                const replay = await transact(testEnv, graph, {
                  facts: [textFact(chosen.entity, chosen.value, chosen.field, chosen.retraction)],
                  clientRequestToken: chosen.token,
                  ...(sessionToken === undefined ? {} : { readToken: sessionToken }),
                });
                expect(replay.replayed).toBe(true);
                expect(replay.txId).toBe(chosen.txId);
                sessionToken = replay.readToken;
              } else {
                const altValue = chosen.value === "v0" ? "v1" : "v0";
                let got409 = false;
                try {
                  await transact(testEnv, graph, {
                    facts: [textFact(chosen.entity, altValue, chosen.field, chosen.retraction)],
                    clientRequestToken: chosen.token,
                    ...(sessionToken === undefined ? {} : { readToken: sessionToken }),
                  });
                } catch (err: unknown) {
                  if (err instanceof GraphError && err.status === 409) got409 = true;
                  else throw err;
                }
                expect(got409).toBe(true);
              }
            }
          } else if (roll < 0.56 && grownCount < 4) {
            // Grow partitions dynamically (1 -> 2 -> 4).
            const target = grownCount === 1 ? 2 : 4;
            await growGraph(graph, target);
            grownCount = target;
            forgetLayouts();
          } else if (roll < 0.72) {
            // Advance clock and flush shards + publish manifest.
            clock.advance(200);
            const prefixes = await activeShardPrefixes(graph);
            await rootStub(testEnv, graph).ensureIndexing({ graph, immediate: true, force: true });
            await Promise.all(prefixes.map((p) => runDurableObjectAlarm(shardStub(testEnv, graph, p))));
            clock.advance(1_100);
            await runDurableObjectAlarm(rootStub(testEnv, graph));
            maxManifestWm = await assertManifestSegmentsExist(graph, maxManifestWm);
          } else if (roll < 0.82) {
            // Advance past TOKEN_WINDOW_MS occasionally and fire partition archive/trim alarms.
            clock.advance(rng() < 0.35 ? 320_000 : 500);
            const pCount = await activePartitionCount(graph);
            for (let p = 0; p < pCount; p++) {
              await runDurableObjectAlarm(partitionStub(testEnv, graph, p));
            }
          } else if (roll < 0.90) {
            // Crash-evict a random DO (partition, shard, or root).
            await backgroundSettled();
            const which = rng();
            if (which < 0.35) {
              await evictDurableObject(rootStub(testEnv, graph));
            } else if (which < 0.7) {
              const pCount = await activePartitionCount(graph);
              await evictDurableObject(partitionStub(testEnv, graph, Math.floor(rng() * pCount)));
            } else {
              const prefixes = await activeShardPrefixes(graph);
              await evictDurableObject(shardStub(testEnv, graph, pick(rng, prefixes)));
            }
            forgetLayouts();
          } else {
            // Live own-writes query + queryMany oracle check!
            const f1 = pick(rng, fields);
            const f2 = pick(rng, fields);
            const qRes = await query(testEnv, graph, {
              query: `${f1}(E, V)`,
              consistency: "own-writes",
              ...(sessionToken === undefined ? {} : { readToken: sessionToken }),
            });
            expect(sortedBindingPairs(qRes.rows)).toEqual(oracle.valuesForField(f1));
            sessionToken = qRes.readToken;

            const many = await queryMany(testEnv, graph, {
              queries: [`${f1}(E, V)`, `${f2}(E, V)`],
              consistency: "own-writes",
              readToken: sessionToken,
            });
            expect(many.answers).toHaveLength(2);
            expect(sortedBindingPairs(many.answers[0]?.rows ?? [])).toEqual(oracle.valuesForField(f1));
            expect(sortedBindingPairs(many.answers[1]?.rows ?? [])).toEqual(oracle.valuesForField(f2));
          }
        }

        // Final quiesce: flush all shards, publish manifest, verify snapshot oracle + schema + live Spock traces!
        clock.advance(250);
        const finalPrefixes = await activeShardPrefixes(graph);
        await rootStub(testEnv, graph).ensureIndexing({ graph, immediate: true, force: true });
        await Promise.all(finalPrefixes.map((p) => runDurableObjectAlarm(shardStub(testEnv, graph, p))));
        clock.advance(1_200);
        await runDurableObjectAlarm(rootStub(testEnv, graph));
        maxManifestWm = await assertManifestSegmentsExist(graph, maxManifestWm);

        for (const f of fields) {
          const snap = await query(testEnv, graph, {
            query: `${f}(E, V)`,
            consistency: "snapshot",
            ...(sessionToken === undefined ? {} : { readToken: sessionToken }),
          });
          expect(sortedBindingPairs(snap.rows), `seed ${seed} snapshot mismatch on ${f}`).toEqual(oracle.valuesForField(f));
        }

        const sch = await schema(testEnv, graph, {});
        expect(sch.fields.map((f) => f.field).sort(cmpStr)).toEqual(oracle.activeFields());

        // Mechanically project LIVE `session.lines()` into Spock specs!
        const liveLines = await session.lines();
        expect(liveLines.length).toBeGreaterThan(0);
        await expect(projectManifestMonotonicity(liveLines)).toConformTo("specs/manifest-monotonicity.spock", { model: "fixed" });
        await expect(projectShardFlush(liveLines)).toConformTo("specs/shard-flush.spock", { model: "fixed" });
        await expect(projectShardSeqWriteOnce(liveLines)).toConformTo("specs/shard-flush-compact-seq-crash.spock", { model: "fixed" });
      } finally {
        clock.restore();
      }
    }
  }, 60_000);

  it("Suite 2: shard splits, partial/full compaction, retire GC, evictions & live R2 write-once seq check", async () => {
    const entities = ["app:s:0", "app:s:1", "app:s:2", "app:s:3"];
    const fields = ["app:k:0", "app:k:1", "app:k:2", "app:k:3", "app:k:4", "app:k:5", "app:k:6", "app:k:7"];
    const values = ["a", "b", "c"];

    for (let seed = 1; seed <= 5; seed++) {
      const rng = mulberry32(20_000 + seed);
      const clock = useVirtualClock(Date.now() + seed * 10_000_000);
      try {
        const { graph, session } = await startTracedGraph(`fuzz-shard-${seed}`, 1, 1);
        const oracle = new FactOracle();
        let maxManifestWm = 0;

        for (let step = 0; step < 20; step++) {
          const roll = rng();
          if (roll < 0.42) {
            // Write/retract batch across multiple fields to build L0 layers and tombstones.
            const count = 1 + Math.floor(rng() * 3);
            const drafts = [];
            const applied: Array<{ entity: string; field: string; value: string; retraction: boolean }> = [];
            for (let j = 0; j < count; j++) {
              const entity = pick(rng, entities);
              const field = pick(rng, fields);
              const value = pick(rng, values);
              const retraction = rng() < 0.3;
              drafts.push(textFact(entity, value, field, retraction));
              applied.push({ entity, field, value, retraction });
            }
            const res = await transact(testEnv, graph, { facts: drafts });
            for (let j = 0; j < applied.length; j++) {
              const a = applied[j];
              if (a !== undefined) oracle.apply(a.entity, a.field, a.value, a.retraction, [res.key.ts, res.key.partition, res.key.offset, j]);
            }
          } else if (roll < 0.68) {
            // Flush shards & advance manifest (creates multiple L0 segments + triggers compaction).
            clock.advance(200);
            const prefixes = await activeShardPrefixes(graph);
            await rootStub(testEnv, graph).ensureIndexing({ graph, immediate: true, force: true });
            await Promise.all(prefixes.map((p) => runDurableObjectAlarm(shardStub(testEnv, graph, p))));
            clock.advance(1_100);
            await runDurableObjectAlarm(rootStub(testEnv, graph));
            maxManifestWm = await assertManifestSegmentsExist(graph, maxManifestWm);
          } else if (roll < 0.78) {
            // Trigger shard split when fewer than 4 shards exist!
            const lay = await rootStub(testEnv, graph).layout({ graph });
            if (lay.shards.length < 4) {
              const target = pick(rng, lay.shards);
              await runInDurableObject(rootStub(testEnv, graph), (r: FateGraphControlDO) =>
                callInternal(r, "considerSplit", target),
              );
              clock.advance(1_100);
              await runDurableObjectAlarm(rootStub(testEnv, graph));
              const after = await activeShardPrefixes(graph);
              await Promise.all(after.map((p) => runDurableObjectAlarm(shardStub(testEnv, graph, p))));
              clock.advance(1_100);
              await runDurableObjectAlarm(rootStub(testEnv, graph));
              forgetLayouts();
            }
          } else if (roll < 0.88) {
            // Trigger explicit compaction / retire GC check on a random shard.
            const prefixes = await activeShardPrefixes(graph);
            const target = pick(rng, prefixes);
            clock.advance(120_000);
            await runInDurableObject(shardStub(testEnv, graph, target), async (s: FateIndexShardDO) => {
              await callInternal(s, "compactOnce");
              await callInternal(s, "deleteRetired");
            });
            clock.advance(1_100);
            await runDurableObjectAlarm(rootStub(testEnv, graph));
            maxManifestWm = await assertManifestSegmentsExist(graph, maxManifestWm);
          } else {
            // Crash-evict a random shard or root!
            await backgroundSettled();
            const prefixes = await activeShardPrefixes(graph);
            if (rng() < 0.5) await evictDurableObject(shardStub(testEnv, graph, pick(rng, prefixes)));
            else await evictDurableObject(rootStub(testEnv, graph));
            forgetLayouts();
          }
        }

        // Quiesce & verify EVERY field against oracle + R2 manifest integrity + live Spock traces!
        clock.advance(250);
        const prefixes = await activeShardPrefixes(graph);
        await rootStub(testEnv, graph).ensureIndexing({ graph, immediate: true, force: true });
        await Promise.all(prefixes.map((p) => runDurableObjectAlarm(shardStub(testEnv, graph, p))));
        clock.advance(1_200);
        await runDurableObjectAlarm(rootStub(testEnv, graph));
        maxManifestWm = await assertManifestSegmentsExist(graph, maxManifestWm);

        for (const f of fields) {
          const snap = await query(testEnv, graph, { query: `${f}(E, V)`, consistency: "snapshot", maxStalenessMs: 0 });
          expect(sortedBindingPairs(snap.rows), `seed ${seed} shard/compaction mismatch on ${f}`).toEqual(oracle.valuesForField(f));
        }

        const liveLines = await session.lines();
        await expect(projectShardSeqWriteOnce(liveLines)).toConformTo("specs/shard-flush-compact-seq-crash.spock", { model: "fixed" });
        await expect(projectManifestMonotonicity(liveLines)).toConformTo("specs/manifest-monotonicity.spock", { model: "fixed" });
      } finally {
        clock.restore();
      }
    }
  }, 60_000);

  it("Suite 3: FateProjectionDO + durability stop/start/replay/same-ms-backfill/archive/eviction & R2 tombstone oracle", async () => {
    const graph = "spock-fuzz-proj";
    const projection = "spock-fuzz-proj";
    const entities = ["app:pe:0", "app:pe:1", "app:pe:2", "app:pe:3"];
    const fields = ["app:pf:a", "app:pf:b"];
    const values = ["x", "y"];
    const rng = mulberry32(30_001);
    const clock = useVirtualClock(Date.now() + 60_000);

    try {
      forgetLayouts();
      const session = await startSpockSession(`runtime:${graph}`);
      await createGraph(testEnv, graph, { partitions: 1, shards: 1 });
      await projectionStub(testEnv, graph, projection).start({ graph, projection });
      const oracle = new FactOracle();

      for (let step = 0; step < 26; step++) {
        const roll = rng();
        if (roll < 0.35) {
          const entity = pick(rng, entities);
          const field = pick(rng, fields);
          const value = pick(rng, values);
          const retraction = rng() < 0.35;
          const res = await transact(testEnv, graph, { facts: [textFact(entity, value, field, retraction)] });
          oracle.apply(entity, field, value, retraction, [res.key.ts, res.key.partition, res.key.offset, 0]);
        } else if (roll < 0.55) {
          // Publish manifest so projection can scan live changes (and occasionally archive+trim log!).
          clock.advance(200);
          await rootStub(testEnv, graph).ensureIndexing({ graph, immediate: true, force: true });
          await runDurableObjectAlarm(shardStub(testEnv, graph, 0));
          clock.advance(1_100);
          await runDurableObjectAlarm(rootStub(testEnv, graph));
          if (rng() < 0.3) {
            clock.advance(320_000);
            await runDurableObjectAlarm(partitionStub(testEnv, graph, 0));
          }
          await runDurableObjectAlarm(projectionStub(testEnv, graph, projection));
        } else if (roll < 0.65) {
          await projectionStub(testEnv, graph, projection).stop({ graph, projection });
          const st = await projectionStub(testEnv, graph, projection).status({ graph, projection });
          expect(st.status).toBe("stopped");
        } else if (roll < 0.75) {
          await projectionStub(testEnv, graph, projection).start({ graph, projection });
          await runDurableObjectAlarm(projectionStub(testEnv, graph, projection));
        } else if (roll < 0.84) {
          // Back-to-back same-ms backfill under frozen clock (exercises backfillGen guard!).
          await projectionStub(testEnv, graph, projection).backfill({ graph, projection, since: "current" });
          await projectionStub(testEnv, graph, projection).backfill({ graph, projection, since: "current" });
          await runDurableObjectAlarm(projectionStub(testEnv, graph, projection));
        } else if (roll < 0.92) {
          await projectionStub(testEnv, graph, projection).replayFromStart({ graph, projection });
          await runDurableObjectAlarm(projectionStub(testEnv, graph, projection));
        } else {
          // Stop before evicting so no background alarm fires mid-eviction, then restart.
          await projectionStub(testEnv, graph, projection).stop({ graph, projection });
          await backgroundSettled();
          await evictDurableObject(projectionStub(testEnv, graph, projection));
          await projectionStub(testEnv, graph, projection).start({ graph, projection });
          await runDurableObjectAlarm(projectionStub(testEnv, graph, projection));
        }
      }

      // Final quiesce: start, flush, publish, replay cleanly, and drain all projection alarms!
      await projectionStub(testEnv, graph, projection).start({ graph, projection });
      clock.advance(250);
      await rootStub(testEnv, graph).ensureIndexing({ graph, immediate: true, force: true });
      await runDurableObjectAlarm(shardStub(testEnv, graph, 0));
      clock.advance(1_200);
      await runDurableObjectAlarm(rootStub(testEnv, graph));
      const stGraph = await status(testEnv, graph);
      await projectionStub(testEnv, graph, projection).wake({ graph, projection, watermark: stGraph.root.watermark, partitions: 1 });
      for (let i = 0; i < 12; i++) {
        clock.advance(500);
        await runDurableObjectAlarm(projectionStub(testEnv, graph, projection));
        const ps = await projectionStub(testEnv, graph, projection).status({ graph, projection });
        if (ps.counters.pendingBatches === 0 && ps.backfill.status !== "running" && ps.cursorWatermark >= stGraph.root.watermark) break;
      }

      // Verify R2 exported entity documents match the exact ground-truth active fact set!
      const exportBucket = r2Binding("PROJECTION_R2_0");
      expect(exportBucket).not.toBeNull();
      for (const entity of entities) {
        const expected = oracle.entityFacts(entity);
        const key = `spock-fuzz/${entity.replaceAll(":", "/")}.json`;
        const obj = await exportBucket?.get(key);
        if (expected.length === 0) {
          // Either never written or written as a clean tombstone (0 facts / deleted: true).
          if (obj !== null && obj !== undefined) {
            const doc: unknown = await obj.json();
            expect(typeof doc === "object" && doc !== null && "facts" in doc && Array.isArray(doc.facts) ? doc.facts : []).toEqual([]);
          }
        } else {
          expect(obj, `missing R2 projection doc for active entity ${entity}`).not.toBeNull();
          const rawDoc: unknown = await obj?.json();
          const rawFacts = typeof rawDoc === "object" && rawDoc !== null && "facts" in rawDoc && Array.isArray(rawDoc.facts) ? rawDoc.facts : [];
          const actual = rawFacts
            .map((entry: unknown) => {
              if (typeof entry !== "object" || entry === null || !("field" in entry) || !("value" in entry)) return "";
              return `${String(entry.field)}=${bindingText(entry.value)}`;
            })
            .sort(cmpStr);
          expect(actual, `R2 projection doc mismatch for ${entity}`).toEqual(expected);
        }
      }

      const liveLines = await session.lines();
      await expect(projectProjectionDeliveryGeneration(liveLines)).toConformTo("specs/projection-delivery-generation.spock", { model: "fixed" });
      await expect(projectManifestMonotonicity(liveLines)).toConformTo("specs/manifest-monotonicity.spock", { model: "fixed" });
    } finally {
      clock.restore();
    }
  }, 60_000);

  it("Suite 4: multi-session own-writes, snapshot, maxStalenessMs, queryMany & graph recreation fuzz", async () => {
    const entities = ["app:m:0", "app:m:1", "app:m:2"];
    const fields = ["app:mf:a", "app:mf:b"];
    const values = ["1", "2", "3"];

    for (let seed = 1; seed <= 4; seed++) {
      const rng = mulberry32(40_000 + seed);
      const clock = useVirtualClock(Date.now() + seed * 10_000_000);
      try {
        const { graph, session } = await startTracedGraph(`fuzz-read-${seed}`, 2, 1);
        const oracle = new FactOracle();
        let tokenA: string | undefined;
        let tokenB: string | undefined;

        for (let step = 0; step < 18; step++) {
          const roll = rng();
          if (roll < 0.45) {
            const entity = pick(rng, entities);
            const field = pick(rng, fields);
            const value = pick(rng, values);
            const retraction = rng() < 0.25;
            const useA = rng() < 0.5;
            const prevTok = useA ? tokenA : tokenB;
            const res = await transact(testEnv, graph, {
              facts: [textFact(entity, value, field, retraction)],
              ...(prevTok === undefined ? {} : { readToken: prevTok }),
            });
            oracle.apply(entity, field, value, retraction, [res.key.ts, res.key.partition, res.key.offset, 0]);
            // Verify HLC strict causality: new readToken.after > previous readToken.after!
            if (prevTok !== undefined) {
              const pPrev = parseReadToken(prevTok);
              const pNext = parseReadToken(res.readToken);
              expect(pPrev.ok && pNext.ok && pNext.value.after > pPrev.value.after).toBe(true);
            }
            if (useA) tokenA = res.readToken;
            else tokenB = res.readToken;
          } else if (roll < 0.65) {
            clock.advance(200);
            await rootStub(testEnv, graph).ensureIndexing({ graph, immediate: true, force: true });
            await runDurableObjectAlarm(shardStub(testEnv, graph, 0));
            clock.advance(1_100);
            await runDurableObjectAlarm(rootStub(testEnv, graph));
          } else if (roll < 0.88) {
            const f = pick(rng, fields);
            const tok = rng() < 0.5 ? tokenA : tokenB;
            // Verify SWR never serves a manifest below caller's readToken watermark.
            const res = await query(testEnv, graph, {
              query: `${f}(E, V)`,
              consistency: "own-writes",
              maxStalenessMs: rng() < 0.5 ? 5_000 : undefined,
              ...(tok === undefined ? {} : { readToken: tok }),
            });
            if (tok !== undefined) {
              const parsedIn = parseReadToken(tok);
              const parsedOut = parseReadToken(res.readToken);
              expect(parsedIn.ok && parsedOut.ok && parsedOut.value.watermark >= parsedIn.value.watermark).toBe(true);
            }
          } else {
            // Concurrent queryMany + evictDurableObject(root) + fresh layout reload!
            const many = await queryMany(testEnv, graph, {
              queries: fields.map((f) => `${f}(E, V)`),
              consistency: "own-writes",
              ...(tokenA === undefined ? {} : { readToken: tokenA }),
            });
            expect(many.answers).toHaveLength(fields.length);
            await backgroundSettled();
            await evictDurableObject(rootStub(testEnv, graph));
            forgetLayouts();
          }
        }

        // Quiesce & verify exact oracle after all multi-session interleavings & recreations.
        clock.advance(250);
        await rootStub(testEnv, graph).ensureIndexing({ graph, immediate: true, force: true });
        await runDurableObjectAlarm(shardStub(testEnv, graph, 0));
        clock.advance(1_200);
        await runDurableObjectAlarm(rootStub(testEnv, graph));

        for (const f of fields) {
          const snap = await query(testEnv, graph, { query: `${f}(E, V)`, consistency: "snapshot", maxStalenessMs: 0 });
          expect(sortedBindingPairs(snap.rows), `seed ${seed} multi-session mismatch on ${f}`).toEqual(oracle.valuesForField(f));
        }

        const liveLines = await session.lines();
        await expect(projectManifestMonotonicity(liveLines)).toConformTo("specs/manifest-monotonicity.spock", { model: "fixed" });
      } finally {
        clock.restore();
      }
    }
  }, 60_000);

  it("Suite 5: FateTelemetryDO + durability persistence, eviction & explicit-deny authorization fuzz", async () => {
    const rng = mulberry32(50_001);
    const baseNow = Date.now();
    const allowedGraph = `tel-ok-${baseNow}`;
    const deniedGraph = `tel-secret-${baseNow}`;
    const adminEnv: AdminEnv = {
      ...testEnv,
      GRAPH_GRANTS: {
        auditor: { "*": ["read"], [deniedGraph]: [] },
      },
    };

    let expectedAllowedCalls = 0;
    for (let step = 0; step < 16; step++) {
      const roll = rng();
      if (roll < 0.55) {
        const isDenied = rng() < 0.45;
        const graph = isDenied ? deniedGraph : allowedGraph;
        const calls = 1 + Math.floor(rng() * 4);
        const hist = emptyLatencyHist();
        for (let i = 0; i < calls; i++) observeLatency(hist, 10 + i);
        const at = Date.now();
        await telemetryStub(testEnv)?.ingest({
          traffic: [{
            at,
            graph,
            client: "auditor",
            operation: "query",
            outcome: "ok",
            count: calls,
            facts: 0,
            hist,
          }],
          queries: [{
            at,
            id: `shape-${graph}`,
            graph,
            datalog: "app:v(E, V)",
            example: "app:v(E, V)",
            clients: ["auditor"],
            calls,
            errors: 0,
            totalMs: calls * 10,
            rows: calls,
            tuples: calls,
            hist,
          }],
        });
        if (!isDenied) expectedAllowedCalls += calls;
      } else if (roll < 0.8) {
        const t = telemetryStub(testEnv);
        if (t !== null) {
          await runInDurableObject(t, (d: FateTelemetryDO) => callInternal(d, "flushPending"));
        }
      } else {
        // Persist first to SQLite, then evict DO to verify durability survives restart!
        const t = telemetryStub(testEnv);
        if (t !== null) {
          await runInDurableObject(t, (d: FateTelemetryDO) => callInternal(d, "flushPending"));
          await backgroundSettled();
          await evictDurableObject(t);
        }
      }

      const traffic = await trafficStats(adminEnv, "auditor", "1h", "graph", {});
      const deniedSeries = traffic?.groups.find((d) => d.key === deniedGraph);
      expect(deniedSeries, "explicitly denied graph leaked into wildcard trafficStats!").toBeUndefined();

      const shapes = await queryShapeStats(adminEnv, "auditor", "1h", {});
      const deniedShape = shapes?.queries.find((s) => s.graph === deniedGraph);
      expect(deniedShape, "explicitly denied graph leaked into wildcard queryShapeStats!").toBeUndefined();

      const allowedSeries = traffic?.groups.find((d) => d.key === allowedGraph);
      expect(allowedSeries?.requests ?? 0).toBe(expectedAllowedCalls);
    }
  }, 60_000);

  it("Suite 6: projector soundness negative self-tests (every live projector rejects real bug traces)", async () => {
    // 1. Regressing manifest watermark must fail manifest-monotonicity.spock.
    const badManifest = projectManifestMonotonicity([
      { action: "root.report", state: { watermark: 100 } },
      { action: "root.manifest", state: { watermark: 100 } },
      { action: "root.manifest", state: { watermark: 90 } },
    ]);
    await expect(badManifest).not.toConformTo("specs/manifest-monotonicity.spock", { model: "fixed" });

    // 2. Manifest publishing ahead of any flushed shard must fail shard-flush.spock.
    const badFlush = projectShardFlush([
      { action: "shard.flush", state: { shard: 0, watermark: 10, seq: 1, segments: 1 } },
      { action: "root.manifest", state: { watermark: 20 } },
    ]);
    await expect(badFlush).not.toConformTo("specs/shard-flush.spock", { model: "fixed" });

    // 3. Reused segment seq on the same shard must fail shard-flush-compact-seq-crash.spock.
    const badSeq = projectShardSeqWriteOnce([
      { action: "shard.flush", state: { shard: 0, seq: 2, segments: 1 } },
      { action: "shard.compact", state: { shard: 0, seq: 2 } },
    ]);
    await expect(badSeq).not.toConformTo("specs/shard-flush-compact-seq-crash.spock", { model: "fixed" });

    // 4. Stopped projection clobbered into error on delivery exhaustion must fail projection-delivery-generation.spock.
    const badStop = projectProjectionDeliveryGeneration([
      { action: "projection.control", state: { op: "stop", status: "stopped", generation: 0 } },
      { action: "projection.deliver", state: { outcome: "error", status: "error", generation: 0, startedGen: 0 } },
    ]);
    await expect(badStop).not.toConformTo("specs/projection-delivery-generation.spock", { model: "fixed" });

    // 5. Stale pre-replay delivery committing ok into new generation must fail projection-delivery-generation.spock.
    const badZombie = projectProjectionDeliveryGeneration([
      { action: "projection.backfill", state: { generation: 1 } },
      { action: "projection.deliver", state: { outcome: "ok", status: "running", generation: 1, startedGen: 0 } },
    ]);
    await expect(badZombie).not.toConformTo("specs/projection-delivery-generation.spock", { model: "fixed" });
  });
});
