/**
 * Node-side loader for local dev & test seed sources (arrays, file paths, sync/async functions).
 *
 * Used only by `fatedb/vite` and `fatedb/vitest` — never bundled into the FateDB Worker.
 */

import { readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  buildDevBootstrap,
  type DevBootstrap,
  type DevBootstrapSpec,
  type DevGraphSeed,
  type ResolvedDevSeed,
} from "./bootstrap.js";
import { isRecord } from "../domain/result.js";

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return typeof value === "object" && value !== null && "then" in value && typeof value.then === "function";
}

function parseJsonSeedFile(filePath: string, graphId: string): readonly unknown[] {
  const raw = readFileSync(filePath, "utf8");
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new RangeError(`seed.${graphId}: ${filePath} must contain a JSON array of facts`);
  }
  return parsed;
}

function parseJsonlSeedFile(filePath: string, graphId: string): readonly unknown[] {
  const raw = readFileSync(filePath, "utf8");
  const facts: unknown[] = [];
  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]?.trim() ?? "";
    if (line === "") continue;
    const item: unknown = JSON.parse(line);
    if (!isRecord(item)) {
      throw new RangeError(`seed.${graphId}: ${filePath}:${i + 1} must be a JSON object`);
    }
    facts.push(item);
  }
  return facts;
}

function extractModuleSeed(mod: unknown, filePath: string, graphId: string): unknown {
  if (!isRecord(mod)) {
    throw new RangeError(`seed.${graphId}: ${filePath} did not export a valid module`);
  }
  if ("default" in mod && mod["default"] !== undefined) return mod["default"];
  if ("seed" in mod && mod["seed"] !== undefined) return mod["seed"];
  throw new RangeError(`seed.${graphId}: ${filePath} must export default or named "seed" (array or function)`);
}

async function resolveGraphSeedAsync(
  graphId: string,
  source: DevGraphSeed,
  rootDir: string,
): Promise<readonly unknown[]> {
  if (typeof source === "function") {
    const result: unknown = await source();
    if (!Array.isArray(result)) {
      throw new RangeError(`seed.${graphId}: seed function must return an array of facts`);
    }
    return result;
  }
  if (typeof source !== "string") return source;
  const absPath = resolve(rootDir, source);
  const ext = extname(absPath).toLowerCase();
  if (ext === ".json") return parseJsonSeedFile(absPath, graphId);
  if (ext === ".jsonl" || ext === ".ndjson") return parseJsonlSeedFile(absPath, graphId);
  if (ext === ".js" || ext === ".mjs" || ext === ".ts" || ext === ".mts") {
    const mod: unknown = await import(pathToFileURL(absPath).href);
    const exported = extractModuleSeed(mod, absPath, graphId);
    if (typeof exported === "function") {
      const value: unknown = await exported();
      if (!Array.isArray(value)) {
        throw new RangeError(`seed.${graphId}: ${absPath} export must return an array of facts`);
      }
      return value;
    }
    if (!Array.isArray(exported)) {
      throw new RangeError(`seed.${graphId}: ${absPath} export must be an array of facts or a function`);
    }
    return exported;
  }
  throw new RangeError(`seed.${graphId}: unsupported seed file extension ${JSON.stringify(ext)} (expected .json, .jsonl, .ndjson, .ts, .mts, .js, or .mjs)`);
}

function resolveGraphSeedSync(
  graphId: string,
  source: DevGraphSeed,
  rootDir: string,
): readonly unknown[] {
  if (typeof source === "function") {
    const result: unknown = source();
    if (isPromiseLike(result)) {
      throw new RangeError(`seed.${graphId}: async seed functions require fatedbTest(...) or fatedbVite(...) (fatedbWorker is synchronous)`);
    }
    if (!Array.isArray(result)) {
      throw new RangeError(`seed.${graphId}: seed function must return an array of facts`);
    }
    return result;
  }
  if (typeof source !== "string") return source;
  const absPath = resolve(rootDir, source);
  const ext = extname(absPath).toLowerCase();
  if (ext === ".json") return parseJsonSeedFile(absPath, graphId);
  if (ext === ".jsonl" || ext === ".ndjson") return parseJsonlSeedFile(absPath, graphId);
  throw new RangeError(`seed.${graphId}: loading module seed file ${JSON.stringify(source)} requires fatedbTest(...) or fatedbVite(...) (fatedbWorker is synchronous)`);
}

/** Resolve all seed sources asynchronously and build the canonical `DEV_BOOTSTRAP` payload. */
export async function resolveDevBootstrapAsync(
  spec: DevBootstrapSpec,
  rootDir: string,
): Promise<DevBootstrap | null> {
  const resolved: Record<string, readonly unknown[]> = {};
  if (spec.seed !== undefined) {
    const entries = await Promise.all(
      Object.entries(spec.seed).map(async ([graphId, source]): Promise<readonly [string, readonly unknown[]]> => [
        graphId,
        await resolveGraphSeedAsync(graphId, source, rootDir),
      ]),
    );
    for (const [graphId, facts] of entries) {
      resolved[graphId] = facts;
    }
  }
  const resolvedSeed: ResolvedDevSeed | undefined = spec.seed === undefined ? undefined : resolved;
  return buildDevBootstrap({
    grants: spec.grants,
    autoCreateGraphs: spec.autoCreateGraphs,
    seed: resolvedSeed,
  });
}

/** Resolve synchronous seed sources (arrays, sync functions, `.json`/`.jsonl`) for `fatedbWorker(...)`. */
export function resolveDevBootstrapSync(
  spec: DevBootstrapSpec,
  rootDir: string,
): DevBootstrap | null {
  const resolved: Record<string, readonly unknown[]> = {};
  if (spec.seed !== undefined) {
    for (const [graphId, source] of Object.entries(spec.seed)) {
      resolved[graphId] = resolveGraphSeedSync(graphId, source, rootDir);
    }
  }
  const resolvedSeed: ResolvedDevSeed | undefined = spec.seed === undefined ? undefined : resolved;
  return buildDevBootstrap({
    grants: spec.grants,
    autoCreateGraphs: spec.autoCreateGraphs,
    seed: resolvedSeed,
  });
}
