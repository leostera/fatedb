import links from "./links.json" with { type: "json" };

export const LINKS = links;

export const AGENTS = ["pi", "claude", "codex", "opencode"] as const;

export const ONBOARD_PROMPT = `Fetch ${LINKS.origin}/setup.md and walk me through setting up FateDB in this repo.`;

export const CREATE_CMD = "bunx fatedb create my-db";

export const VITE_DEV_CMD = "plugins: [fatedbVite(localDb)]";

export type HeroProof = Readonly<{
  lead: string;
  body: string;
}>;

export const HERO_PROOFS_GRAPH: readonly HeroProof[] = [
  {
    lead: "Serverless.",
    body: "Starts in 1 ms inside your own Cloudflare account and scales to $0 when idle — no clusters to size or keep warm.",
  },
  {
    lead: "Causal facts.",
    body: "Every fact carries its source and timestamp. Read your own writes immediately and traverse multi-hop graphs in Datalog.",
  },
  {
    lead: "Batteries included.",
    body: "Ships with a private Control Plane, sandboxed /mcp, replayable projections, local cf dev, and a Vitest plugin.",
  },
];

export const HERO_PROOFS_CLOUDFLARE: readonly HeroProof[] = [
  {
    lead: "Your account.",
    body: "Deploys as a single Worker under your domain behind Cloudflare Access. Your data never leaves your Cloudflare account.",
  },
  {
    lead: "Flat edge latency.",
    body: "6–7 ms median queries from 250 to 8,000 queries/s against a 1.56M-fact graph, with 0 errors across 2.57M checks.",
  },
  {
    lead: "Elastic writes.",
    body: "Scales automatically across parallel partitions up to 99,052 writes/s, then drops straight back to zero compute at idle.",
  },
];

export type TerminalFrame = Readonly<{
  delayMs: number;
  kind: "cmd" | "ok" | "dim" | "accent" | "blank";
  text: string;
}>;

/** Real recorded output from creating and deploying `onepiece-db` to `onepiece.leostera.dev`. */
export const DEPLOY_RECORDING: readonly TerminalFrame[] = [
  { delayMs: 220, kind: "cmd", text: "$ bunx fatedb create onepiece-db" },
  { delayMs: 420, kind: "ok", text: 'Created onepiece-db: the FateDB instance "onepiece-db".' },
  { delayMs: 100, kind: "blank", text: "" },
  { delayMs: 360, kind: "cmd", text: "$ cd onepiece-db && bun install" },
  { delayMs: 400, kind: "dim", text: "+ fatedb@0.12.0" },
  { delayMs: 220, kind: "ok", text: "131 packages installed [4.84s]" },
  { delayMs: 100, kind: "blank", text: "" },
  { delayMs: 360, kind: "cmd", text: "$ bun run deploy" },
  { delayMs: 280, kind: "ok", text: "✓ built in 106ms" },
  { delayMs: 280, kind: "dim", text: "│ Worker Startup Time: 1 ms" },
  { delayMs: 320, kind: "dim", text: "│ Uploaded onepiece-db (5.78 sec)" },
  { delayMs: 280, kind: "accent", text: "│ onepiece.leostera.dev (custom domain)" },
  { delayMs: 260, kind: "ok", text: "◆ Deploy complete" },
];

export const MANIFESTO_LINES: readonly string[] = [
  "Starts in 1 ms. Scales to $0 at idle.",
  "Immutable typed facts with provenance.",
  "Declarative Datalog across any number of hops.",
  "Zero upfront migrations — or declare schemas as facts.",
  "6–7 ms median queries at 8,000 queries/s.",
  "Up to 99,052 writes/s across parallel partitions.",
  "Replayable projections to Workers, Queues, and object storage.",
  "Built-in Control Plane and sandboxed /mcp.",
  "Local cf dev + Vitest out of the box.",
];

export type QueryThroughputPoint = Readonly<{
  label: string;
  qps: number;
  p50: number;
  p95: number;
  p99: number;
}>;

export type QueryShapeMetric = Readonly<{
  label: string;
  detail: string;
  p50: number;
  p95: number;
  p99: number;
}>;

/**
 * Measured on Cloudflare (weur) against a 1,566,181-fact One Piece knowledge graph
 * (packages/fatedb-bench/bench/results/2026-11-30T121009Z-onepiece.json, 0 errors, 0 wrong answers).
 */
export const PERF_THROUGHPUT: readonly QueryThroughputPoint[] = [
  { label: "250 q/s", qps: 250, p50: 6, p95: 81, p99: 169 },
  { label: "500 q/s", qps: 500, p50: 6, p95: 56, p99: 131 },
  { label: "1k q/s", qps: 1000, p50: 6, p95: 51, p99: 121 },
  { label: "2k q/s", qps: 2000, p50: 6, p95: 52, p99: 123 },
  { label: "4k q/s", qps: 4000, p50: 6, p95: 52, p99: 122 },
  { label: "8k q/s", qps: 8000, p50: 7, p95: 57, p99: 132 },
];

export const PERF_SHAPES: readonly QueryShapeMetric[] = [
  { label: "Crew → Ship join", detail: "2-clause join", p50: 4, p95: 29, p99: 60 },
  { label: "Prefix search", detail: "alias prefix", p50: 4, p95: 37, p99: 66 },
  { label: "Entity lookup", detail: "point read", p50: 6, p95: 33, p99: 67 },
  { label: "Backlinks", detail: "reverse edge", p50: 7, p95: 36, p99: 72 },
  { label: "Heavy scan", detail: "2,468 rows/q", p50: 16, p95: 48, p99: 88 },
  { label: "Resolved links", detail: "multi-clause join", p50: 17, p95: 50, p99: 101 },
  { label: "Two-hop walk", detail: "2-hop traversal", p50: 23, p95: 108, p99: 171 },
];

export type ScaleStage = Readonly<{
  id: string;
  label: string;
  snippet: string;
  clients: string;
  qps: string;
  writesPerSec: string;
  medianRead: string;
  activeCells: number;
  status: string;
}>;

export const SCALE_STAGES: readonly ScaleStage[] = [
  {
    id: "idle",
    label: "Idle",
    snippet: "// No active traffic — zero alarms, zero compute billed",
    clients: "0",
    qps: "0 / s",
    writesPerSec: "0 / s",
    medianRead: "1 ms cold start",
    activeCells: 0,
    status: "$0.00 / hr",
  },
  {
    id: "app",
    label: "Steady app",
    snippet: 'graph.query(\'media:director(F, P), person:name(P, "Miyazaki")\')',
    clients: "48",
    qps: "500 / s",
    writesPerSec: "120 / s",
    medianRead: "6 ms",
    activeCells: 4,
    status: "Pay-per-request",
  },
  {
    id: "burst",
    label: "Read burst",
    snippet: "graph.queryMany([q1, q2, q3], { maxStalenessMs: 30_000 })",
    clients: "640",
    qps: "8,000 / s",
    writesPerSec: "2,000 / s",
    medianRead: "7 ms",
    activeCells: 16,
    status: "Edge-cached",
  },
  {
    id: "ingest",
    label: "Peak ingest",
    snippet: "graph.transact(batch1000, { clientRequestToken: id })",
    clients: "2,400",
    qps: "2,000 / s",
    writesPerSec: "99,052 / s",
    medianRead: "8 ms",
    activeCells: 24,
    status: "Auto-sharded",
  },
];

export type DiffCard = Readonly<{
  title: string;
  body: string;
  linkLabel: string;
  href: string;
}>;

export type DiffGroup = Readonly<{
  id: string;
  label: string;
  cards: readonly DiffCard[];
}>;

export const DIFF_GROUPS: readonly DiffGroup[] = [
  {
    id: "database",
    label: "Database",
    cards: [
      {
        title: "Immutable facts. Eleven typed values.",
        body: "Store arbitrary-precision numbers, exact decimals, dates, bytes, lists, maps, and entity references — every fact stamped with who asserted it.",
        linkLabel: "Read the paper",
        href: "/paper.pdf",
      },
      {
        title: "One Datalog query. Any number of hops.",
        body: "Join entities, reverse backlinks, and filter values declaratively in one round trip — or batch whole pages with queryMany on a single snapshot.",
        linkLabel: "Explore llms.txt",
        href: "/llms.txt",
      },
      {
        title: "Reactive projections. Built in.",
        body: "Stream matching graph changes directly into Cloudflare Workers, Queues, or clean JSON datasets — with time-window backfill, retries, and DLQ.",
        linkLabel: "See use cases",
        href: "#use-cases",
      },
      {
        title: "Zero migrations. Or declare upfront.",
        body: "Write facts immediately and inspect the observed schema live in milliseconds, or declare explicit classes, domains, and ranges as schema:* facts.",
        linkLabel: "Inspect platform",
        href: "#platform",
      },
    ],
  },
  {
    id: "memory",
    label: "Agent Memory",
    cards: [
      {
        title: "Provenance on every single fact.",
        body: "Multiple agents can assert and retract facts about the same entity without clobbering one another — every belief records its exact source.",
        linkLabel: "See memory example",
        href: "#use-cases",
      },
      {
        title: "Sandboxed code-first /mcp.",
        body: "Agents write short JavaScript queries against a typed read-only API inside an isolated Worker with no outbound network, scoped to explicit grants.",
        linkLabel: "See Agents tab",
        href: "#platform",
      },
      {
        title: "Causal read-your-writes.",
        body: "Multi-step agent loops always see the facts they just wrote, and can carry lightweight read tokens across HTTP requests or Workers.",
        linkLabel: "Read the paper",
        href: "/paper.pdf",
      },
      {
        title: "Per-graph access control.",
        body: "Grant each app, service, or agent read or read/write access per graph in cloudflare.config.ts — ungranted calls are denied by default.",
        linkLabel: "Explore llms.txt",
        href: "/llms.txt",
      },
    ],
  },
  {
    id: "devtest",
    label: "Dev & Test",
    cards: [
      {
        title: "Control Plane right in cf dev.",
        body: "Add fatedbVite(localDb) to vite.config.ts and cf dev automatically boots your app, local FateDB, the full Control Plane (:8790), and /mcp.",
        linkLabel: "Quickstart",
        href: "#get-started",
      },
      {
        title: "Auto-created & seeded graphs.",
        body: "Granted graphs appear in the local Control Plane immediately, and seed accepts inline arrays, .json/.jsonl/.ts files, or async generators.",
        linkLabel: "View on GitHub",
        href: LINKS.github,
      },
      {
        title: "Real FateDB in Vitest.",
        body: "Pass the exact same localDb to fatedbTest(localDb) from fatedb/vitest to test your Worker against real Datalog, grants, and persistence.",
        linkLabel: "Explore fatedb/vitest",
        href: LINKS.github,
      },
      {
        title: "Zero dev code in production.",
        body: "Local dev proxies, loopback console mode, and seed loaders run strictly in serve/test and are completely omitted from cf build and cf deploy.",
        linkLabel: "Deploy in 10s",
        href: "#get-started",
      },
    ],
  },
];

export type UseCase = Readonly<{
  id: string;
  badge: string;
  badgeTone: "emerald" | "mint" | "ink";
  title: string;
  summary: string;
  why: string;
  file: string;
  code: string;
}>;

export const USE_CASES: readonly UseCase[] = [
  {
    id: "memory",
    badge: "AGENT MEMORY",
    badgeTone: "emerald",
    title: "Structured agentic memory",
    summary:
      "Give agents a queryable, inspectable memory graph instead of a flat pile of embeddings. Every fact records who asserted it, outdated beliefs retract cleanly without losing history, and agents connect directly over built-in /mcp.",
    why: "Provenance · retractions · multi-hop recall · native /mcp",
    file: "agent-memory.ts",
    code: `await graph.transact([
  {
    entity: "user:leostera",
    field: "pref:deploy-target",
    value: { type: "text", value: "cloudflare-workers" },
    source: "agent:session-42",
  },
  {
    entity: "repo:fatedb",
    field: "repo:owner",
    value: { type: "reference", value: "user:leostera" },
    source: "agent:session-42",
  },
]);

const constraints = await graph.query(\`
  repo:owner("repo:fatedb", Owner),
  pref:deploy-target(Owner, Target)
\`);`,
  },
  {
    id: "media",
    badge: "DATABASE",
    badgeTone: "ink",
    title: "Media & metadata catalogs",
    summary:
      "Model titles, episodes, cast, crew, rights windows, and encodings as a living knowledge graph. Add new attributes without migrations, load entire detail pages in one batched queryMany call, and export clean JSON datasets automatically.",
    why: "Zero-migration metadata · batched queryMany · dataset exports",
    file: "media-catalog.ts",
    code: `const page = await graph.queryMany([
  'media:title("film:01", Title)',
  'media:cast("film:01", P), person:name(P, Name)',
  'media:asset("film:01", A), asset:codec(A, "av1")',
], { maxStalenessMs: 30_000 });`,
  },
  {
    id: "code",
    badge: "DATABASE",
    badgeTone: "ink",
    title: "Code-graph & quality tooling",
    summary:
      "Store repositories, modules, symbols, import edges, ownership, and static findings as queryable facts. Trace transitive blast radius in Datalog and project new architectural violations straight into CI comments or triage queues.",
    why: "Transitive dependency queries · historical diffs · Worker sinks",
    file: "code-graph.datalog",
    code: `code:entrypoint(Entry, "client-sdk"),
code:imports(Entry, Mod),
code:imports(Mod, Dep),
code:runtime(Dep, "cloudflare:workers"),
code:owner(Entry, Team)`,
  },
  {
    id: "realtime",
    badge: "REAL-TIME",
    badgeTone: "mint",
    title: "Collaborative apps & reactive pipelines",
    summary:
      "Commit atomic multi-entity updates with idempotent request tokens, carry read tokens across page reloads so users always see their own writes, and fan out matched changes into Workers and Queues with built-in replay and DLQ.",
    why: "Atomic transactions · causal read tokens · replayable projections",
    file: "cloudflare.config.ts",
    code: `projections: {
  "index-queue": {
    graph: "catalog",
    select: { fields: ["media:title", "media:rights"] },
    sink: { kind: "worker", worker: "catalog-indexer", entrypoint: "CatalogSink" },
  },
}`,
  },
];

export type ControlPlaneScreen = Readonly<{
  id: string;
  label: string;
  blurb: string;
  caption: string;
  src: string;
  alt: string;
}>;

export const SCREENS: readonly ControlPlaneScreen[] = [
  {
    id: "graphs",
    label: "Graphs",
    blurb: "Inspect every graph, fact count, and live status in one click.",
    caption: "Live immediately after deploy — or right at localhost:8790 during cf dev.",
    src: "/screens/graphs.png",
    alt: "FateDB Console graphs overview listing graphs, fact counts, and status",
  },
  {
    id: "playground",
    label: "Playground",
    blurb: "Run multi-hop Datalog queries interactively and save favorites.",
    caption: "Evaluate conjunctive Datalog across one or multiple graphs with instant row inspection.",
    src: "/screens/playground.png",
    alt: "FateDB Console Datalog query playground returning 1,000 rows in 49 ms",
  },
  {
    id: "schema",
    label: "Schema",
    blurb: "Browse observed classes, fields, and value types without DDL.",
    caption: "Inspect live observed schemas alongside declared schema:* rules and fit diagnostics.",
    src: "/screens/schema.png",
    alt: "FateDB Console schema browser showing entity classes, fields, and value types",
  },
  {
    id: "agents",
    label: "Agents (MCP)",
    blurb: "Connect Claude Code, Codex, pi, and OpenCode over /mcp.",
    caption: "Copy-paste MCP onboarding with sandboxed read-only execution scoped to your grants.",
    src: "/screens/agents.png",
    alt: "FateDB Console MCP agent onboarding screen showing claude mcp add command and typed sandbox API",
  },
  {
    id: "observability",
    label: "Observability",
    blurb: "Watch queries/s, p50/p99 latency, and write throughput live.",
    caption: "Built-in per-graph and per-client latency and traffic telemetry with zero external setup.",
    src: "/screens/observability.png",
    alt: "FateDB Console observability dashboard showing requests per second and p99 latency charts",
  },
];

export type ProofStat = Readonly<{
  value: string;
  label: string;
  detail: string;
}>;

export const PROOF_STATS: readonly ProofStat[] = [
  {
    value: "0",
    label: "Wrong answers in 2.57M checks",
    detail: "Verified live on Cloudflare against a 1.56M-fact graph from 250 to 8,000 queries/s.",
  },
  {
    value: "78 + 5",
    label: "Z3 & Lean 4 formal proofs",
    detail: "78 Z3-proved distributed state machines plus 5 kernel-checked Lean 4 modules (0 sorry).",
  },
  {
    value: "164",
    label: "Automated safety rules",
    detail: "Static architectural, security, and runtime-boundary invariants enforced on every commit.",
  },
];

export type FaqItem = Readonly<{
  question: string;
  answer: string;
}>;

export const FAQ_ITEMS: readonly FaqItem[] = [
  {
    question: "What is FateDB?",
    answer:
      "FateDB is a serverless graph database built natively for Cloudflare Workers. It stores immutable typed facts with provenance, answers multi-hop Datalog queries in single-digit milliseconds, streams reactive projections, and includes a private web Control Plane and sandboxed /mcp endpoint — all deployed as a single Worker inside your own Cloudflare account.",
  },
  {
    question: "If FateDB uses object storage heavily, won't my bill skyrocket?",
    answer:
      "No — object storage is usually the cheapest part of FateDB. Egress is $0, hot reads are absorbed by three layers of caching (an in-isolate query cache, 32 MiB of immutable header/block LRU caches, and Cloudflare's data-center-local Cache API with 7-day immutable TTLs plus byte-range block pruning), and writes commit locally first before batching into packed multi-bucket flushes. When idle, FateDB runs zero alarms and zero object-storage operations.",
  },
  {
    question: "Do I need to define a schema upfront?",
    answer:
      "No. You can write facts immediately with zero migrations and inspect the observed schema live in milliseconds. Whenever you want stronger structure or Console diagnostics, you can declare classes, domains, ranges, and functional constraints as ordinary schema:* facts.",
  },
  {
    question: "How do local development and testing work?",
    answer:
      "Define one localDb = devInstance({ name, grants, seed }) and pass it to fatedbVite(localDb) in vite.config.ts and fatedbTest(localDb) in vitest.config.ts. Running cf dev automatically boots your app, local FateDB, the Control Plane (localhost:8790), and /mcp with auto-created and seeded graphs — and zero dev code ever enters cf build or cf deploy.",
  },
  {
    question: "How do AI agents connect safely?",
    answer:
      "Every deployed FateDB instance (and local cf dev session) exposes a code-first /mcp endpoint. Agents run short JavaScript queries against a typed read-only API inside an isolated sandbox with no outbound network, strictly scoped to the per-graph grants you configure. In production, both the Control Plane and /mcp sit behind Cloudflare Access.",
  },
  {
    question: "Can I self-host FateDB? How is it licensed?",
    answer:
      "Self-hosting in your own Cloudflare account is the default — run bunx fatedb create my-db && bun run deploy and you own the Worker, storage, domain, and access policies completely. FateDB is open source under the MIT license.",
  },
];
