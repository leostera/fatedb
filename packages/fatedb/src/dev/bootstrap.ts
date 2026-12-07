/**
 * Local dev & test graph bootstrap (`DEV_BOOTSTRAP` JSON binding).
 *
 * Emitted only by dev/test helpers (`devInstance`, `fatedbVite`, `fatedbWorker`) — never by
 * production `fatedb(...)`. Pure TypeScript with no `cloudflare:workers` or Node runtime imports.
 */

import type { FactInput } from "../client.js";
import { parseFactDrafts, type FactDraft } from "../domain/fact.js";
import { parseGraphId } from "../domain/graph-id.js";
import { isRecord } from "../domain/result.js";

/**
 * Seed data for one graph in local `cf dev` and Vitest:
 * - an inline array of facts
 * - a file path (`.json`, `.jsonl`/`.ndjson`, or `.ts`/`.js`/`.mjs` exporting facts or a function)
 * - a sync or async function returning facts
 */
export type DevGraphSeed =
  | readonly FactInput[]
  | string
  | (() => readonly FactInput[] | Promise<readonly FactInput[]>);

/** Seed definitions per graph for local `cf dev` and Vitest (applied once when a graph is empty). */
export type DevSeed = Readonly<Record<string, DevGraphSeed>>;

/** Resolved seed facts per graph (raw arrays validated via `parseFactDrafts`). */
export type ResolvedDevSeed = Readonly<Record<string, readonly unknown[]>>;

/** Deferred bootstrap inputs attached to a `DevInstance` for lazy resolution in dev/test. */
export type DevBootstrapSpec = Readonly<{
  grants?: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> | undefined;
  autoCreateGraphs?: boolean | undefined;
  seed?: DevSeed | undefined;
}>;

/** Canonical JSON payload carried in the dev-only `DEV_BOOTSTRAP` Worker binding. */
export type DevBootstrap = Readonly<{
  graphs: readonly string[];
  seed: Readonly<Record<string, readonly FactDraft[]>>;
}>;

const compareStrings = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Collect explicitly named graph IDs from `grants` (ignoring `"*"`). */
export function concreteGrantedGraphs(
  grants: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> | undefined,
): string[] {
  if (!grants) return [];
  const names = new Set<string>();
  for (const graphs of Object.values(grants)) {
    for (const graph of Object.keys(graphs)) {
      if (graph === "*") continue;
      const parsed = parseGraphId(graph);
      if (parsed.ok) names.add(parsed.value);
    }
  }
  return [...names].sort(compareStrings);
}

/** Validate a `DevSeed` map eagerly at config time (graph IDs, entry kinds, and inline fact arrays). */
export function validateDevSeed(seed: DevSeed | undefined): Readonly<{
  graphIds: readonly string[];
  inlineSeed: ResolvedDevSeed;
  hasLazyEntries: boolean;
}> {
  if (seed === undefined) return { graphIds: [], inlineSeed: {}, hasLazyEntries: false };
  if (!isRecord(seed)) {
    throw new RangeError("devInstance: seed must be a record mapping graph IDs to facts, a file path, or a function");
  }
  const graphIds: string[] = [];
  const inlineSeed: Record<string, readonly FactInput[]> = {};
  let hasLazyEntries = false;

  for (const [rawGraph, source] of Object.entries(seed)) {
    const graph = parseGraphId(rawGraph, `seed.${rawGraph}`);
    if (!graph.ok) {
      throw new RangeError(`devInstance: ${graph.error.path}: ${graph.error.message}`);
    }
    graphIds.push(graph.value);

    if (Array.isArray(source)) {
      if (source.length > 0) {
        const drafts = parseFactDrafts(source, `seed.${rawGraph}`);
        if (!drafts.ok) {
          throw new RangeError(`devInstance: ${drafts.error.path}: ${drafts.error.message}`);
        }
        inlineSeed[graph.value] = drafts.value;
      }
      continue;
    }

    if (typeof source === "string") {
      if (source.trim() === "") {
        throw new RangeError(`devInstance: seed.${rawGraph} file path must be non-empty`);
      }
      hasLazyEntries = true;
      continue;
    }

    if (typeof source === "function") {
      hasLazyEntries = true;
      continue;
    }

    throw new RangeError(`devInstance: seed.${rawGraph} must be an array of facts, a file path string, or a function`);
  }

  return { graphIds: graphIds.sort(compareStrings), inlineSeed, hasLazyEntries };
}

/** Validate and normalize `grants` + resolved `seed` arrays into a `DEV_BOOTSTRAP` payload, or `null` if empty. */
export function buildDevBootstrap(options: Readonly<{
  grants?: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> | undefined;
  autoCreateGraphs?: boolean | undefined;
  extraGraphs?: readonly string[] | undefined;
  seed?: ResolvedDevSeed | undefined;
}>): DevBootstrap | null {
  const graphSet = new Set<string>(options.autoCreateGraphs === false ? [] : concreteGrantedGraphs(options.grants));
  for (const graphId of options.extraGraphs ?? []) {
    graphSet.add(graphId);
  }
  const normalizedSeed: Record<string, readonly FactDraft[]> = {};

  if (options.seed !== undefined) {
    if (!isRecord(options.seed)) {
      throw new RangeError("devInstance: seed must be a record mapping graph IDs to arrays of facts");
    }
    for (const [rawGraph, facts] of Object.entries(options.seed)) {
      const graph = parseGraphId(rawGraph, `seed.${rawGraph}`);
      if (!graph.ok) {
        throw new RangeError(`devInstance: ${graph.error.path}: ${graph.error.message}`);
      }
      graphSet.add(graph.value);
      if (!Array.isArray(facts)) {
        throw new RangeError(`devInstance: seed.${rawGraph} must resolve to an array of facts`);
      }
      if (facts.length === 0) continue;
      const drafts = parseFactDrafts(facts, `seed.${rawGraph}`);
      if (!drafts.ok) {
        throw new RangeError(`devInstance: ${drafts.error.path}: ${drafts.error.message}`);
      }
      normalizedSeed[graph.value] = drafts.value;
    }
  }

  const graphs = [...graphSet].sort(compareStrings);
  if (graphs.length === 0 && Object.keys(normalizedSeed).length === 0) return null;
  return { graphs, seed: normalizedSeed };
}

/** Parse the dev-only `DEV_BOOTSTRAP` binding inside `FateDBService`, returning `null` if absent or invalid. */
export function parseDevBootstrap(input: unknown): DevBootstrap | null {
  if (!isRecord(input)) return null;
  const rawGraphs = input["graphs"];
  const rawSeed = input["seed"];
  const graphs: string[] = [];
  if (Array.isArray(rawGraphs)) {
    for (const item of rawGraphs) {
      const parsed = parseGraphId(item);
      if (parsed.ok) graphs.push(parsed.value);
    }
  }
  const seed: Record<string, readonly FactDraft[]> = {};
  if (isRecord(rawSeed)) {
    for (const [rawGraph, facts] of Object.entries(rawSeed)) {
      const graph = parseGraphId(rawGraph);
      if (!graph.ok || !Array.isArray(facts) || facts.length === 0) continue;
      const drafts = parseFactDrafts(facts);
      if (drafts.ok) seed[graph.value] = drafts.value;
    }
  }
  if (graphs.length === 0 && Object.keys(seed).length === 0) return null;
  return { graphs, seed };
}
