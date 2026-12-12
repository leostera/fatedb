import {
  AGENTS,
  CREATE_CMD,
  DEPLOY_RECORDING,
  DIFF_GROUPS,
  FAQ_ITEMS,
  HERO_PROOFS_CLOUDFLARE,
  HERO_PROOFS_GRAPH,
  LINKS,
  MANIFESTO_LINES,
  ONBOARD_PROMPT,
  PERF_SHAPES,
  PERF_THROUGHPUT,
  PROOF_STATS,
  SCALE_STAGES,
  SCREENS,
  USE_CASES,
  VITE_DEV_CMD,
  type HeroProof,
} from "./content.ts";

export function esc(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderMark(className = "brand-mark"): string {
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M9.1 6.5H14.9M6.5 9.1V14.9M8.5 15.6L15.6 8.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="6.5" cy="6.5" r="2.6" stroke="currentColor" stroke-width="2.2"/>
    <circle cx="17.5" cy="6.5" r="2.6" stroke="currentColor" stroke-width="2.2"/>
    <circle cx="6.5" cy="17.5" r="2.6" stroke="currentColor" stroke-width="2.2"/>
  </svg>`;
}

function renderHeroConstellation(): string {
  // Subtle geometric dot-matrix edge/graph lattice echoing SurrealDB's Earth field,
  // tailored to FateDB's edge knowledge graph (zero inline styles).
  const nodes: ReadonlyArray<readonly [number, number, string, boolean]> = [
    [120, 74, "LHR · 6 ms", true],
    [290, 128, "FRA · 7 ms", false],
    [195, 224, "SJC · 6 ms", true],
    [390, 206, "NRT · 7 ms", false],
    [280, 318, "IAD · 6 ms", false],
    [438, 102, "SIN · 7 ms", false],
  ];
  const edges: ReadonlyArray<readonly [number, number]> = [
    [0, 1],
    [0, 2],
    [1, 2],
    [1, 3],
    [2, 4],
    [3, 4],
    [1, 5],
    [3, 5],
  ];

  const edgeSvg = edges
    .map(([a, b]) => {
      const from = nodes[a];
      const to = nodes[b];
      if (!from || !to) return "";
      return `<line class="constellation-edge" x1="${from[0]}" y1="${from[1]}" x2="${to[0]}" y2="${to[1]}"/>`;
    })
    .join("");

  const nodeSvg = nodes
    .map(([x, y, tag, highlight]) => {
      const cls = highlight ? "constellation-node is-accent" : "constellation-node";
      return `<g class="${cls}">
        <circle class="constellation-halo" cx="${x}" cy="${y}" r="${highlight ? 14 : 10}"/>
        <circle class="constellation-dot" cx="${x}" cy="${y}" r="${highlight ? 4.5 : 3.5}"/>
        <rect class="constellation-pill" x="${x + 10}" y="${y - 11}" width="78" height="20" rx="4"/>
        <text class="constellation-label" x="${x + 17}" y="${y + 3}">${esc(tag)}</text>
      </g>`;
    })
    .join("");

  return `<svg class="hero-constellation" viewBox="0 0 540 380" fill="none" aria-hidden="true">
    ${edgeSvg}
    ${nodeSvg}
  </svg>`;
}

function renderProofStrip(proofs: readonly HeroProof[]): string {
  return `<div class="hero-proofs">
    ${proofs
      .map(
        (p) => `<p class="hero-proof"><strong>${esc(p.lead)}</strong> ${esc(p.body)}</p>`,
      )
      .join("")}
  </div>`;
}

function renderDeployTerminal(): string {
  const lines = DEPLOY_RECORDING.map((frame, i) => {
    const cls = `rec-line rec-${frame.kind}`;
    const text = frame.kind === "blank" ? "&nbsp;" : esc(frame.text);
    return `<div class="${cls}" data-delay="${frame.delayMs}" data-index="${i}">${text}</div>`;
  }).join("");

  return `<div class="hero-terminal" data-recording>
    <div class="hero-terminal-bar">
      <span class="hero-terminal-title">onepiece-db — real Cloudflare deploy</span>
      <button type="button" class="hero-terminal-replay" data-replay>Replay</button>
    </div>
    <div class="hero-terminal-body" aria-live="off">${lines}</div>
  </div>`;
}

function renderNav(): string {
  return `<header class="site-nav">
    <div class="container nav-inner">
      <a class="nav-brand" href="#top" aria-label="FateDB home">
        ${renderMark("brand-mark")}
        <span class="brand-word">fatedb</span>
      </a>
      <nav class="nav-links" aria-label="Primary">
        <a href="#engine">Engine</a>
        <a href="#benchmarks">Benchmarks</a>
        <a href="#platform">Platform</a>
        <a href="#faq">FAQ</a>
      </nav>
      <div class="nav-actions">
        <a class="nav-text-link" href="/paper.pdf">Paper</a>
        <a class="nav-text-link" href="/llms.txt">llms.txt</a>
        <a class="pill pill-outline" href="${esc(LINKS.github)}" target="_blank" rel="noopener noreferrer">GitHub</a>
        <a class="pill pill-white" href="#get-started">Get started</a>
      </div>
    </div>
  </header>`;
}

function renderHero(): string {
  const agentLogos = AGENTS.map(
    (a) => `<img class="cmd-agent-logo" src="/logos/${a}.svg" alt="${esc(a)}" width="16" height="16"/>`,
  ).join("");

  return `<section class="hero" id="top">
    <div class="hero-dots" aria-hidden="true"></div>
    ${renderNav()}
    <div class="container hero-stage" data-tablist>
      <div class="hero-tabs" role="tablist" aria-label="FateDB overview">
        <button type="button" class="hero-tab" role="tab" id="hero-tab-graph" aria-controls="hero-panel-graph" aria-selected="true" tabindex="0">A graph for every agent</button>
        <button type="button" class="hero-tab" role="tab" id="hero-tab-cf" aria-controls="hero-panel-cf" aria-selected="false" tabindex="-1">Built on Cloudflare</button>
      </div>

      <div class="hero-panel" id="hero-panel-graph" role="tabpanel" aria-labelledby="hero-tab-graph">
        ${renderHeroConstellation()}
        <h1 class="hero-title">The graph database<br/>for every agent</h1>
        <p class="hero-sub">
          Starts in 1&nbsp;ms on Cloudflare. Scales to zero when idle.<br/>
          Query immutable typed facts in Datalog with read-your-writes consistency.
        </p>
        <div class="hero-cta-row">
          <a class="pill pill-white pill-lg" href="#get-started">Deploy in 10s</a>
          <a class="pill pill-outline pill-lg" href="/paper.pdf">Read the white paper</a>
        </div>

        <div class="hero-cmd-box" data-tablist>
          <div class="hero-cmd-tabs" role="tablist" aria-label="Quickstart commands">
            <button type="button" class="hero-cmd-tab" role="tab" id="cmd-tab-cli" aria-controls="cmd-panel-cli" aria-selected="true" tabindex="0">CLI</button>
            <button type="button" class="hero-cmd-tab" role="tab" id="cmd-tab-agent" aria-controls="cmd-panel-agent" aria-selected="false" tabindex="-1">Agent prompt</button>
            <button type="button" class="hero-cmd-tab" role="tab" id="cmd-tab-dev" aria-controls="cmd-panel-dev" aria-selected="false" tabindex="-1">cf dev</button>
          </div>

          <div class="hero-cmd-body" id="cmd-panel-cli" role="tabpanel" aria-labelledby="cmd-tab-cli">
            <code class="hero-cmd-code">${esc(CREATE_CMD)}</code>
            <div class="copy-wrap">
              <button type="button" class="cmd-copy-btn" data-copy="${esc(CREATE_CMD)}" data-toast="Copied">Copy</button>
              <span class="copy-toast" role="status" aria-live="polite" hidden></span>
            </div>
          </div>

          <div class="hero-cmd-body" id="cmd-panel-agent" role="tabpanel" aria-labelledby="cmd-tab-agent" hidden>
            <div class="hero-cmd-agent">
              <code class="hero-cmd-code">${esc(ONBOARD_PROMPT)}</code>
              <span class="cmd-agents-strip" aria-label="Works with pi, Claude Code, Codex, and OpenCode">${agentLogos}</span>
            </div>
            <div class="copy-wrap">
              <button type="button" class="cmd-copy-btn" data-copy="${esc(ONBOARD_PROMPT)}" data-toast="Prompt copied">Copy</button>
              <span class="copy-toast" role="status" aria-live="polite" hidden></span>
            </div>
          </div>

          <div class="hero-cmd-body" id="cmd-panel-dev" role="tabpanel" aria-labelledby="cmd-tab-dev" hidden>
            <code class="hero-cmd-code">${esc(VITE_DEV_CMD)} &nbsp;// App + Console :8790 + /mcp</code>
            <div class="copy-wrap">
              <button type="button" class="cmd-copy-btn" data-copy="${esc(VITE_DEV_CMD)}" data-toast="Copied">Copy</button>
              <span class="copy-toast" role="status" aria-live="polite" hidden></span>
            </div>
          </div>
        </div>

        ${renderProofStrip(HERO_PROOFS_GRAPH)}
      </div>

      <div class="hero-panel" id="hero-panel-cf" role="tabpanel" aria-labelledby="hero-tab-cf" hidden>
        <h2 class="hero-title">Serverless on<br/>Cloudflare</h2>
        <p class="hero-sub">
          One Worker in your own account. 6–7&nbsp;ms queries at 8,000&nbsp;q/s,
          99,052&nbsp;writes/s across parallel partitions, and $0 at idle.
        </p>
        <div class="hero-cf-grid">
          <div class="hero-cf-left">
            <div class="hero-cta-row">
              <a class="pill pill-white pill-lg" href="#benchmarks">Explore benchmarks</a>
              <a class="pill pill-outline pill-lg" href="#platform">Inspect Control Plane</a>
            </div>
          </div>
          ${renderDeployTerminal()}
        </div>
        ${renderProofStrip(HERO_PROOFS_CLOUDFLARE)}
      </div>
    </div>
  </section>`;
}

function renderManifesto(): string {
  const lines = MANIFESTO_LINES.map((line, i) => {
    const cls = i >= MANIFESTO_LINES.length - 2 ? "manifesto-line is-soft" : "manifesto-line";
    return `<li class="${cls}">${esc(line)}</li>`;
  }).join("");

  return `<section class="band band-white" id="engine">
    <div class="container split-band">
      <div class="split-left">
        <h2 class="display-h2">
          FateDB on Cloudflare.
          <span class="muted-line">What every agent gets.</span>
        </h2>
        <a class="pill pill-emerald" href="/paper.pdf">Read the white paper →</a>
      </div>
      <ul class="manifesto-list">${lines}</ul>
    </div>
  </section>`;
}

function renderThroughputChart(): string {
  const maxMs = 180;
  const rows = PERF_THROUGHPUT.map((pt) => {
    const p50W = Math.max(4, Math.round((pt.p50 / maxMs) * 100));
    const p95W = Math.max(8, Math.round((pt.p95 / maxMs) * 100));
    const p99W = Math.max(10, Math.round((pt.p99 / maxMs) * 100));
    return `<div class="chart-row">
      <span class="chart-label">${esc(pt.label)}</span>
      <svg class="chart-bar-svg" viewBox="0 0 260 22" preserveAspectRatio="none" aria-hidden="true">
        <rect class="bar-track" x="0" y="3" width="260" height="16" rx="3"/>
        <rect class="bar-p99" x="0" y="3" width="${Math.round(p99W * 2.6)}" height="16" rx="3"/>
        <rect class="bar-p95" x="0" y="3" width="${Math.round(p95W * 2.6)}" height="16" rx="3"/>
        <rect class="bar-p50" x="0" y="3" width="${Math.round(p50W * 2.6)}" height="16" rx="3"/>
      </svg>
      <span class="chart-nums"><strong>${pt.p50} ms</strong> <span class="chart-sub">p95 ${pt.p95} · p99 ${pt.p99}</span></span>
    </div>`;
  }).join("");

  return `<div class="chart-rows">${rows}</div>
    <div class="chart-legend">
      <span><i class="swatch-p50"></i>p50 median</span>
      <span><i class="swatch-p95"></i>p95</span>
      <span><i class="swatch-p99"></i>p99</span>
      <span class="legend-note">1.56M-fact graph · 0 errors · 2.57M checks</span>
    </div>`;
}

function renderShapeChart(): string {
  const maxMs = 180;
  const rows = PERF_SHAPES.map((s) => {
    const p50W = Math.max(4, Math.round((s.p50 / maxMs) * 100));
    const p99W = Math.max(10, Math.round((s.p99 / maxMs) * 100));
    return `<div class="chart-row">
      <span class="chart-label">${esc(s.label)}</span>
      <svg class="chart-bar-svg" viewBox="0 0 260 22" preserveAspectRatio="none" aria-hidden="true">
        <rect class="bar-track" x="0" y="3" width="260" height="16" rx="3"/>
        <rect class="bar-p99" x="0" y="3" width="${Math.round(p99W * 2.6)}" height="16" rx="3"/>
        <rect class="bar-p50" x="0" y="3" width="${Math.round(p50W * 2.6)}" height="16" rx="3"/>
      </svg>
      <span class="chart-nums"><strong>${s.p50} ms</strong> <span class="chart-sub">${esc(s.detail)} · p99 ${s.p99}</span></span>
    </div>`;
  }).join("");

  return `<div class="chart-rows">${rows}</div>
    <div class="chart-legend">
      <span><i class="swatch-p50"></i>p50 median</span>
      <span><i class="swatch-p99"></i>p99</span>
      <span class="legend-note">Measured live on Cloudflare (weur)</span>
    </div>`;
}

function renderBenchmarks(): string {
  return `<section class="band band-chalk" id="benchmarks">
    <div class="container feature-split">
      <div class="feature-copy">
        <p class="eyebrow">Edge query performance</p>
        <h2 class="display-h2">
          One query.
          <span class="muted-line">Single-digit ms at 8,000&nbsp;q/s.</span>
        </h2>
        <p class="body-copy">
          Stateless edge Workers evaluate conjunctive Datalog directly against cached immutable
          segments merged with your session&apos;s latest writes — no central query coordinator,
          no cross-region round trips, and flat 6–7&nbsp;ms median latency across a 32× load ramp.
        </p>
        <div class="mini-kpi-row">
          <div><strong>6–7 ms</strong><span>median 250 → 8k q/s</span></div>
          <div><strong>0</strong><span>wrong answers in 2.57M</span></div>
        </div>
      </div>

      <div class="arch-card" data-tablist>
        <div class="arch-card-head">
          <span class="arch-card-title">Live Cloudflare benchmark (1.56M facts)</span>
          <div class="seg-tabs" role="tablist" aria-label="Benchmark views">
            <button type="button" class="seg-tab" role="tab" id="bench-tab-qps" aria-controls="bench-panel-qps" aria-selected="true" tabindex="0">Throughput</button>
            <button type="button" class="seg-tab" role="tab" id="bench-tab-shape" aria-controls="bench-panel-shape" aria-selected="false" tabindex="-1">Query shapes</button>
          </div>
        </div>
        <div id="bench-panel-qps" role="tabpanel" aria-labelledby="bench-tab-qps">
          ${renderThroughputChart()}
        </div>
        <div id="bench-panel-shape" role="tabpanel" aria-labelledby="bench-tab-shape" hidden>
          ${renderShapeChart()}
        </div>
      </div>
    </div>
  </section>`;
}

function renderElasticScale(): string {
  const buttons = SCALE_STAGES.map(
    (s, i) =>
      `<button type="button" class="scale-pill" data-scale-pick="${esc(s.id)}" aria-pressed="${i === 2 ? "true" : "false"}">${esc(s.label)}</button>`,
  ).join("");

  const panels = SCALE_STAGES.map((s, i) => {
    const cells = Array.from({ length: 24 }, (_, idx) => {
      const on = idx < s.activeCells;
      return `<span class="sim-cell${on ? " is-on" : ""}" aria-hidden="true"></span>`;
    }).join("");

    return `<div class="sim-stage" data-scale-stage="${esc(s.id)}"${i === 2 ? "" : " hidden"}>
      <div class="sim-banner">
        <span class="sim-tag">Active workload</span>
        <code class="sim-code">${esc(s.snippet)}</code>
      </div>
      <div class="sim-cells" aria-label="${s.activeCells} of 24 active cells">${cells}</div>
      <dl class="sim-metrics">
        <div><dt>Active clients</dt><dd>${esc(s.clients)}</dd></div>
        <div><dt>Queries / sec</dt><dd>${esc(s.qps)}</dd></div>
        <div><dt>Writes / sec</dt><dd>${esc(s.writesPerSec)}</dd></div>
        <div><dt>Median read</dt><dd>${esc(s.medianRead)}</dd></div>
        <div><dt>Billing state</dt><dd class="sim-cost">${esc(s.status)}</dd></div>
      </dl>
    </div>`;
  }).join("");

  return `<section class="band band-white">
    <div class="container feature-split">
      <div class="feature-copy">
        <p class="eyebrow">Elastic serverless scale</p>
        <h2 class="display-h2">
          Load rises.
          <span class="muted-line">FateDB scales up with it.</span>
        </h2>
        <p class="body-copy">
          Load falls, and FateDB scales straight back down to zero. Start with one Worker and
          grow automatically across parallel write partitions up to 99,052&nbsp;writes/s — with
          1&nbsp;ms cold starts and $0 billed when your graph is idle.
        </p>
        <div class="scale-pills" role="group" aria-label="Simulate load level">
          ${buttons}
        </div>
      </div>

      <div class="sim-card" data-scale-sim>
        ${panels}
      </div>
    </div>
  </section>`;
}

function renderArchitecture(): string {
  return `<section class="band band-chalk">
    <div class="container split-band split-sticky">
      <div class="split-left is-sticky">
        <p class="eyebrow">How it fits together</p>
        <h2 class="display-h2">
          One graph engine.
          <span class="muted-line">Every surface on top.</span>
        </h2>
        <p class="body-copy">
          Everything your application and its agents know — typed facts, observed schemas,
          Datalog queries, reactive projections, Control Plane, and /mcp — running as one Worker
          in your own Cloudflare account.
        </p>
      </div>

      <div class="stack-diagram" aria-label="FateDB architecture stack">
        <div class="stack-spine" aria-hidden="true"></div>
        <div class="stack-cap">Your Workers &amp; AI Agents</div>
        <div class="stack-tier stack-tier-emerald">
          <div class="stack-tile"><strong>Typed Facts</strong><span>11 value types + provenance</span></div>
          <div class="stack-tile"><strong>Observed Schema</strong><span>Zero DDL or schema:* rules</span></div>
          <div class="stack-tile"><strong>Datalog Engine</strong><span>Multi-hop joins &amp; queryMany</span></div>
          <div class="stack-tile"><strong>Causal Reads</strong><span>Read-your-writes tokens</span></div>
        </div>
        <div class="stack-tier stack-tier-mint">
          <div class="stack-tile"><strong>Control Plane</strong><span>Graphs, playground, schema</span></div>
          <div class="stack-tile"><strong>Sandboxed /mcp</strong><span>Code-first read-only API</span></div>
          <div class="stack-tile"><strong>Projections</strong><span>Workers, Queues, datasets</span></div>
          <div class="stack-tile"><strong>cf dev + Vitest</strong><span>Local console &amp; lazy seeds</span></div>
        </div>
        <div class="stack-base">
          <strong>Your Cloudflare Account</strong>
          <span>1 ms cold start · $0 idle · $0 egress · Cloudflare Access</span>
        </div>
      </div>
    </div>
  </section>`;
}

function renderDifferent(): string {
  const tabs = DIFF_GROUPS.map(
    (g, i) =>
      `<button type="button" class="seg-tab" role="tab" id="diff-tab-${esc(g.id)}" aria-controls="diff-panel-${esc(g.id)}" aria-selected="${i === 0 ? "true" : "false"}" tabindex="${i === 0 ? "0" : "-1"}">${esc(g.label)}</button>`,
  ).join("");

  const panels = DIFF_GROUPS.map((g, i) => {
    const cards = g.cards
      .map((c) => {
        const ext = !c.href.startsWith("/") && !c.href.startsWith("#") ? ' target="_blank" rel="noopener noreferrer"' : "";
        return `<a class="diff-card" href="${esc(c.href)}"${ext}>
          <h3>${esc(c.title)}</h3>
          <p>${esc(c.body)}</p>
          <span class="diff-link">${esc(c.linkLabel)} →</span>
        </a>`;
      })
      .join("");
    return `<div class="diff-grid" id="diff-panel-${esc(g.id)}" role="tabpanel" aria-labelledby="diff-tab-${esc(g.id)}"${i === 0 ? "" : " hidden"}>${cards}</div>`;
  }).join("");

  return `<section class="band band-white">
    <div class="container" data-tablist>
      <div class="section-head-row">
        <div>
          <p class="eyebrow">What sets it apart</p>
          <h2 class="display-h2">What makes FateDB different</h2>
        </div>
        <div class="seg-tabs" role="tablist" aria-label="Capability categories">${tabs}</div>
      </div>
      ${panels}
    </div>
  </section>`;
}

function renderUseCases(): string {
  const items = USE_CASES.map(
    (uc) => `<article class="uc-item">
      <div class="uc-head">
        <h3>${esc(uc.title)}</h3>
        <span class="uc-badge uc-badge-${uc.badgeTone}">${esc(uc.badge)}</span>
      </div>
      <p class="uc-summary">${esc(uc.summary)}</p>
      <p class="uc-why">${esc(uc.why)}</p>
      <div class="code-frame">
        <div class="code-frame-bar">${esc(uc.file)}</div>
        <pre><code>${esc(uc.code)}</code></pre>
      </div>
    </article>`,
  ).join("");

  return `<section class="band band-chalk" id="use-cases">
    <div class="container split-band split-sticky">
      <div class="split-left is-sticky">
        <p class="eyebrow">Use cases</p>
        <h2 class="display-h2">
          What teams build on FateDB.
          <span class="muted-line">One fact graph for apps, pipelines, and agents.</span>
        </h2>
      </div>
      <div class="uc-list">${items}</div>
    </div>
  </section>`;
}

function renderPixelTransition(): string {
  // Crisp stepped checkerboard transitioning from Cool Chalk (#F3F7F5) into Forest Obsidian (#0B1311).
  const cols = 20;
  const rows: readonly (readonly number[])[] = [
    [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 2, 0, 0, 1, 2, 0, 0, 1, 0],
    [1, 0, 0, 2, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 1, 0, 1, 0, 0, 1],
    [1, 0, 2, 1, 1, 0, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 2, 1, 1],
  ];
  const cellW = 72;
  const cellH = 36;
  const rects = rows
    .flatMap((row, r) =>
      row.map((val, c) => {
        if (val === 0) return "";
        const cls = val === 1 ? "px-dark" : "px-mid";
        return `<rect class="${cls}" x="${c * cellW}" y="${r * cellH}" width="${cellW}" height="${cellH}"/>`;
      }),
    )
    .join("");

  return `<div class="pixel-bridge" aria-hidden="true">
    <svg class="pixel-bridge-svg" viewBox="0 0 ${cols * cellW} ${rows.length * cellH}" preserveAspectRatio="none">
      <rect class="px-light" x="0" y="0" width="${cols * cellW}" height="${rows.length * cellH}"/>
      ${rects}
    </svg>
  </div>`;
}

function renderPlatform(): string {
  const tabs = SCREENS.map(
    (s, i) => `<button type="button" class="surface-card" role="tab" id="screen-tab-${esc(s.id)}" aria-controls="screen-panel-${esc(s.id)}" aria-selected="${i === 0 ? "true" : "false"}" tabindex="${i === 0 ? "0" : "-1"}">
      <span class="surface-num">0${i + 1}</span>
      <strong>${esc(s.label)}</strong>
      <span class="surface-blurb">${esc(s.blurb)}</span>
    </button>`,
  ).join("");

  const panels = SCREENS.map(
    (s, i) => `<figure class="screen-panel" id="screen-panel-${esc(s.id)}" role="tabpanel" aria-labelledby="screen-tab-${esc(s.id)}"${i === 0 ? "" : " hidden"}>
      <div class="screen-chrome">
        <span class="chrome-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="chrome-url">onepiece.leostera.dev / ${esc(s.label.toLowerCase())}</span>
        <span class="chrome-badge">live in cf dev &amp; prod</span>
      </div>
      <img class="screen-img" src="${esc(s.src)}" alt="${esc(s.alt)}" loading="${i === 0 ? "eager" : "lazy"}"/>
      <figcaption class="screen-caption">${esc(s.caption)}</figcaption>
    </figure>`,
  ).join("");

  return `<section class="band band-dark" id="platform">
    <div class="container" data-tablist>
      <p class="eyebrow eyebrow-mint">The platform</p>
      <h2 class="display-h2 display-h2-dark">
        Everything your app and agents know.
        <span class="muted-line-dark">Five surfaces, one Worker.</span>
      </h2>
      <div class="surface-strip" role="tablist" aria-label="Control Plane views">${tabs}</div>
      <div class="screen-stage">${panels}</div>
    </div>
  </section>`;
}

function renderProven(): string {
  const stats = PROOF_STATS.map(
    (st) => `<div class="proof-stat">
      <strong>${esc(st.value)}</strong>
      <span class="proof-label">${esc(st.label)}</span>
      <p>${esc(st.detail)}</p>
    </div>`,
  ).join("");

  return `<section class="band band-dark band-dark-alt">
    <div class="container proven-grid">
      <div>
        <p class="eyebrow eyebrow-mint">Production &amp; formal verification</p>
        <h2 class="display-h2 display-h2-dark">
          Tested at edge scale.
          <span class="muted-line-dark">Proved with math.</span>
        </h2>
        <div class="proof-stats">${stats}</div>
      </div>

      <aside class="paper-callout">
        <p class="paper-quote">
          &ldquo;Stateless edge Workers evaluate conjunctive Datalog queries directly against
          cached immutable segments merged with bounded session write tails &mdash;
          <mark class="mint-mark">6–7&nbsp;ms median latency</mark> from 250 to 8,000&nbsp;q/s,
          0 wrong answers across 2.57M checks, and <mark class="mint-mark">$0 at idle</mark>.&rdquo;
        </p>
        <p class="paper-cite">
          <strong>FateDB: A Serverless Edge Graph Database for Agentic Scale</strong>
          <span>Architecture, benchmarks, Z3 state machines, and Lean 4 proofs</span>
        </p>
        <div class="paper-links">
          <a class="pill pill-mint" href="/paper.pdf">Read the white paper (PDF)</a>
          <a class="pill pill-dark-outline" href="${esc(LINKS.github)}" target="_blank" rel="noopener noreferrer">Browse source on GitHub</a>
        </div>
      </aside>
    </div>
  </section>`;
}

function renderFaq(): string {
  const items = FAQ_ITEMS.map(
    (item, i) => `<details class="faq-item"${i === 0 ? " open" : ""}>
      <summary class="faq-q">
        <span>${esc(item.question)}</span>
        <span class="faq-icon" aria-hidden="true"></span>
      </summary>
      <p class="faq-a">${esc(item.answer)}</p>
    </details>`,
  ).join("");

  return `<section class="band band-dark" id="faq">
    <div class="container split-band split-sticky">
      <div class="split-left is-sticky">
        <h2 class="display-h2 display-h2-dark">Your questions,<br/>answered</h2>
      </div>
      <div class="faq-list">${items}</div>
    </div>
  </section>`;
}

function renderClosingAndFooter(): string {
  const agentLogos = AGENTS.map(
    (a) => `<img class="footer-agent-logo" src="/logos/${a}.svg" alt="${esc(a)}" width="20" height="20"/>`,
  ).join("");

  return `<section class="band band-dark band-closing" id="get-started">
    <div class="container">
      <div class="closing-box">
        <p class="eyebrow eyebrow-mint">Get started</p>
        <h2 class="display-h2 display-h2-dark">
          Deploy your first graph in 10&nbsp;seconds.
          <span class="muted-line-dark">Your Cloudflare account. Zero idle cost. MIT licensed.</span>
        </h2>

        <div class="closing-commands">
          <div class="closing-cmd">
            <span class="closing-cmd-tag">CLI</span>
            <code>${esc(CREATE_CMD)}</code>
            <div class="copy-wrap">
              <button type="button" class="cmd-copy-btn" data-copy="${esc(CREATE_CMD)}" data-toast="Copied">Copy</button>
              <span class="copy-toast" role="status" aria-live="polite" hidden></span>
            </div>
          </div>

          <div class="closing-cmd">
            <span class="closing-cmd-tag">AGENT</span>
            <code>${esc(ONBOARD_PROMPT)}</code>
            <div class="copy-wrap">
              <button type="button" class="cmd-copy-btn" data-copy="${esc(ONBOARD_PROMPT)}" data-toast="Prompt copied">Copy</button>
              <span class="copy-toast" role="status" aria-live="polite" hidden></span>
            </div>
          </div>
        </div>

        <div class="closing-actions">
          <a class="pill pill-mint pill-lg" href="/paper.pdf">Read the white paper</a>
          <a class="pill pill-dark-outline pill-lg" href="/llms.txt">Read llms.txt</a>
          <a class="pill pill-dark-outline pill-lg" href="${esc(LINKS.github)}" target="_blank" rel="noopener noreferrer">Star on GitHub</a>
        </div>
      </div>

      <footer class="site-footer">
        <div class="footer-left">
          <span class="footer-brand">${renderMark("brand-mark-sm")} <strong>fatedb</strong></span>
          <span class="footer-credit">built with &lt;3 by <a href="${esc(LINKS.author)}" target="_blank" rel="noopener noreferrer">@leostera</a> at <a href="${esc(LINKS.cloudflare)}" target="_blank" rel="noopener noreferrer">@cloudflare</a></span>
        </div>
        <div class="footer-right">
          <span class="footer-agents" aria-label="Works with pi, Claude Code, Codex, and OpenCode">${agentLogos}</span>
          <a href="/paper.pdf">Paper</a>
          <a href="/llms.txt">llms.txt</a>
          <a href="${esc(LINKS.github)}" target="_blank" rel="noopener noreferrer">GitHub</a>
        </div>
      </footer>
    </div>
  </section>`;
}

export function renderBody(): string {
  return `<main class="page">
    ${renderHero()}
    ${renderManifesto()}
    ${renderBenchmarks()}
    ${renderElasticScale()}
    ${renderArchitecture()}
    ${renderDifferent()}
    ${renderUseCases()}
    ${renderPixelTransition()}
    ${renderPlatform()}
    ${renderProven()}
    ${renderFaq()}
    ${renderClosingAndFooter()}
  </main>`;
}
