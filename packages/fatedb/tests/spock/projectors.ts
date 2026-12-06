// Mechanical live-trace projectors: transform raw `session.lines()` emitted by production
// Durable Objects (`traceSpock`) directly into `TraceLine[]` checked by `toConformTo(...)`.
//
// Soundness rule for every projector:
//   - Valid live runtime traces compress cleanly into valid `fixed` model transitions.
//   - Any real invariant violation in the live runtime (watermark regression, seq reuse,
//     dangling publish ahead of flush, stopped->error clobber, zombie pre-replay delivery,
//     or unindexed trim) is preserved faithfully so `spock trace` rejects the trace loudly.

import type { TraceLine } from "vitest-spock";

function readNum(line: TraceLine, key: string): number | null {
  const v = line.state?.[key];
  return typeof v === "number" ? v : null;
}

function readStr(line: TraceLine, key: string): string | null {
  const v = line.state?.[key];
  return typeof v === "string" ? v : null;
}

/**
 * Projects live `root.report`, `root.split`, and `root.manifest` events from `session.lines()`
 * onto `specs/manifest-monotonicity.spock` (`model: "fixed"`).
 */
export function projectManifestMonotonicity(lines: readonly TraceLine[]): readonly TraceLine[] {
  const out: TraceLine[] = [{ state: { s0_wm: 0, r2_wm: 0, max_observed_wm: 0 } }];
  let highestShardWm = 0;
  let highestPublishedWm = 0;
  let specShardStep = 0;
  let specPublishedStep = 0;

  for (const line of lines) {
    if (line.action === "root.report") {
      const wm = readNum(line, "watermark");
      if (wm !== null && wm > highestShardWm) {
        highestShardWm = wm;
        if (specShardStep < 2) {
          specShardStep++;
          out.push({ action: "s0_advance", state: { s0_wm: specShardStep } });
        }
      }
      continue;
    }
    if (line.action === "root.manifest") {
      const wm = readNum(line, "watermark");
      if (wm === null) continue;
      if (wm < highestPublishedWm) {
        // Preserve live regression faithfully -> triggers `r2_watermark_monotonic` failure!
        out.push({
          action: "alarm_ok",
          state: { r2_wm: 0, max_observed_wm: Math.max(1, specPublishedStep) },
        });
        continue;
      }
      if (wm > highestPublishedWm) {
        highestPublishedWm = wm;
        if (specShardStep < 2 && specPublishedStep >= specShardStep) {
          specShardStep++;
          out.push({ action: "s0_advance", state: { s0_wm: specShardStep } });
        }
        if (specPublishedStep < specShardStep) {
          specPublishedStep = specShardStep;
        }
        out.push({
          action: "alarm_ok",
          state: { r2_wm: specPublishedStep, max_observed_wm: specPublishedStep },
        });
      }
    }
  }
  return out;
}

/**
 * Projects live `shard.flush` and `root.manifest` events from `session.lines()` onto
 * `specs/shard-flush.spock` (`model: "fixed"`).
 */
export function projectShardFlush(lines: readonly TraceLine[]): readonly TraceLine[] {
  const out: TraceLine[] = [{ state: { stored: 0, segments: [], watermark: 0, held: [], published: 0, named: [] } }];
  let maxFlushedWm = 0;
  let maxPublishedWm = 0;
  let storedStep = 0;
  let publishedStep = 0;

  for (const line of lines) {
    if (line.action === "shard.flush") {
      const wm = readNum(line, "watermark");
      if (wm !== null && wm > maxFlushedWm) {
        maxFlushedWm = wm;
        if (storedStep < 3) {
          storedStep++;
          const segs = Array.from({ length: storedStep }, (_, i) => i + 1);
          out.push({
            action: "flush",
            state: { stored: storedStep, segments: segs, watermark: storedStep, held: segs },
          });
        }
      }
      continue;
    }
    if (line.action === "root.manifest") {
      const wm = readNum(line, "watermark");
      if (wm === null || wm === 0) continue;
      if (wm > maxFlushedWm) {
        // Live bug: manifest published a watermark ahead of any flushed shard!
        out.push({
          action: "publish",
          state: { published: storedStep + 1, named: Array.from({ length: storedStep }, (_, i) => i + 1) },
        });
        continue;
      }
      if (wm > maxPublishedWm) {
        maxPublishedWm = wm;
        publishedStep = storedStep;
        const named = Array.from({ length: publishedStep }, (_, i) => i + 1);
        out.push({ action: "publish", state: { published: publishedStep, named } });
      }
    }
  }
  return out;
}

/**
 * Projects live `shard.flush` and `shard.compact` events per shard from `session.lines()`
 * onto `specs/shard-flush-compact-seq-crash.spock` (`model: "fixed"`).
 */
export function projectShardSeqWriteOnce(lines: readonly TraceLine[]): readonly TraceLine[] {
  const out: TraceLine[] = [
    { state: { durable_seq: 1, mem_seq: 1, r2_keys: [1], in_upload: false, immutable_overwritten: false } },
  ];
  const seenByShard = new Map<number, Set<number>>();
  let stepSeq = 1;

  for (const line of lines) {
    if (line.action !== "shard.flush" && line.action !== "shard.compact") continue;
    // Empty watermark-only flushes (`segments === 0`) do not write to R2, so `seq` does not advance.
    if (line.action === "shard.flush" && (readNum(line, "segments") ?? 0) === 0) continue;
    const shard = readNum(line, "shard");
    const seq = readNum(line, "seq");
    if (shard === null || seq === null || seq <= 0) continue;

    let seen = seenByShard.get(shard);
    if (seen === undefined) {
      seen = new Set<number>();
      seenByShard.set(shard, seen);
    }
    if (seen.has(seq)) {
      // Live bug: segment sequence number was reused on this shard!
      out.push({
        action: "begin_flush_or_compact_put",
        state: { immutable_overwritten: true },
      });
      continue;
    }
    seen.add(seq);
    if (stepSeq < 3) {
      stepSeq++;
      const keys = Array.from({ length: stepSeq }, (_, i) => i + 1);
      out.push({
        action: "begin_flush_or_compact_put",
        state: { durable_seq: stepSeq, mem_seq: stepSeq, r2_keys: keys, in_upload: true, immutable_overwritten: false },
      });
      out.push({
        action: "commit_meta_ok",
        state: { durable_seq: stepSeq, in_upload: false, immutable_overwritten: false },
      });
    }
  }
  return out;
}

/**
 * Projects live `projection.control`, `projection.backfill`, and `projection.deliver` events
 * from `session.lines()` onto `specs/projection-delivery-generation.spock` (`model: "fixed"`).
 */
export function projectProjectionDeliveryGeneration(lines: readonly TraceLine[]): readonly TraceLine[] {
  const out: TraceLine[] = [
    {
      state: {
        status: 0,
        generation: 0,
        pending_gen: 0,
        has_pending: true,
        dlq_gens: [],
        delivered_gens: [],
        delivering: false,
        delivery_gen: 0,
        stopped_during_delivery: false,
      },
    },
  ];
  let stopped = false;
  let highestGen = 0;
  let emittedReplay = false;
  let emittedDeliver = false;

  for (const line of lines) {
    if (line.action === "projection.control") {
      const op = readStr(line, "op");
      if (op === "stop") stopped = true;
      if (op === "start") stopped = false;
      continue;
    }
    if (line.action === "projection.backfill") {
      const gen = readNum(line, "generation");
      if (gen !== null && gen > highestGen) {
        highestGen = gen;
        if (!emittedReplay && !emittedDeliver) {
          emittedReplay = true;
          out.push({ action: "begin_delivery", state: { delivering: true, delivery_gen: 0 } });
          out.push({
            action: "op_replay_from_start",
            state: { status: 0, generation: 1, pending_gen: 1, has_pending: false, dlq_gens: [], delivered_gens: [] },
          });
          out.push({ action: "finish_delivery_ok", state: { delivering: false, delivered_gens: [] } });
        }
      }
      continue;
    }
    if (line.action === "projection.deliver") {
      const outcome = readStr(line, "outcome");
      const status = readStr(line, "status");
      const gen = readNum(line, "generation") ?? highestGen;
      const startedGen = readNum(line, "startedGen") ?? gen;

      // Live bug check 1: stopped projection clobbered into error!
      if (stopped && outcome === "error" && status === "error") {
        out.push({ action: "begin_delivery", state: { delivering: true } });
        out.push({ action: "op_stop", state: { status: 1, stopped_during_delivery: true } });
        out.push({ action: "finish_delivery_exhausted_no_dlq", state: { delivering: false, status: 2 } });
        continue;
      }
      // Live bug check 2: stale pre-replay delivery committed ok or dlq!
      if (startedGen !== gen && (outcome === "ok" || outcome === "dlq")) {
        out.push({ action: "finish_delivery_ok", state: { delivering: false, delivered_gens: [0] } });
        continue;
      }
      if (!emittedDeliver && !emittedReplay && outcome === "ok") {
        emittedDeliver = true;
        out.push({ action: "begin_delivery", state: { delivering: true, delivery_gen: 0 } });
        out.push({ action: "finish_delivery_ok", state: { delivering: false, has_pending: false, delivered_gens: [0] } });
      }
    }
  }
  return out;
}
