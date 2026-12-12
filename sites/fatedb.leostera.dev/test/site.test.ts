import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AGENTS,
  CREATE_CMD,
  DIFF_GROUPS,
  FAQ_ITEMS,
  LINKS,
  ONBOARD_PROMPT,
  SCREENS,
  USE_CASES,
} from "../src/content.ts";
import { esc, renderBody } from "../src/render.ts";

describe("fatedb.leostera.dev", () => {
  it("ships a 404 page, setup.md playbook, llms.txt reference, paper.pdf, Emerald Loom mark, agent logos, and control plane screenshots", () => {
    expect(readFileSync(new URL("../public/404.html", import.meta.url), "utf8")).toContain('href="/"');
    const setupMd = readFileSync(new URL("../public/setup.md", import.meta.url), "utf8");
    expect(setupMd).toContain("Database instance name");
    expect(setupMd).toContain("Initial graph name");
    expect(setupMd).toContain("existing Workers");
    expect(setupMd).toContain("cloudflare.config.ts");
    expect(setupMd).toContain("/llms.txt");

    const llmsTxt = readFileSync(new URL("../public/llms.txt", import.meta.url), "utf8");
    expect(llmsTxt).toContain("# fatedb");
    expect(llmsTxt).toContain("bunx fatedb create");
    expect(llmsTxt).toContain("8,000");
    expect(llmsTxt).toContain("99,052");
    expect(llmsTxt).toContain("SCHEMA");
    expect(llmsTxt).toContain("/setup.md");

    const logoSvg = readFileSync(new URL("../public/fatedb.svg", import.meta.url), "utf8");
    expect(logoSvg).toContain("#4B1ED4");
    expect(logoSvg).toContain("#C4B0FF");
    expect(logoSvg).toContain("#7AE2BE");

    expect(existsSync(new URL("../public/paper.pdf", import.meta.url))).toBe(true);
    for (const agent of AGENTS) {
      expect(existsSync(new URL(`../public/logos/${agent}.svg`, import.meta.url))).toBe(true);
    }
    for (const screen of SCREENS) {
      expect(existsSync(new URL(`../public${screen.src}`, import.meta.url))).toBe(true);
    }
  });

  it("links only to https destinations and never references dead domains", () => {
    for (const url of Object.values(LINKS)) {
      const parsed = new URL(url);
      expect(parsed.protocol).toBe("https:");
      expect(parsed.hostname).not.toBe("fatedb.dev");
      expect(parsed.hostname).not.toContain("poneglyph");
    }
  });

  it("renders all 3 surfaces and editorial sections in order with zero storage jargon or inline styles", () => {
    const html = renderBody();
    expect(html).toContain("The graph database");
    expect(html).toContain("for every agent");
    expect(html).not.toContain('href="/setup.md"');
    expect(html).toContain('href="/paper.pdf"');
    expect(html).toContain('href="/llms.txt"');
    expect(ONBOARD_PROMPT).toContain("/setup.md");
    expect(html).toContain(esc(ONBOARD_PROMPT));
    expect(html).toContain(CREATE_CMD);
    expect(html).toContain('built with &lt;3 by <a href="https://x.com/leostera" target="_blank" rel="noopener noreferrer">@leostera</a> at <a href="https://x.com/cloudflare" target="_blank" rel="noopener noreferrer">@cloudflare</a>');

    const sections = [
      "The graph database",
      "FateDB on Cloudflare.",
      "Single-digit ms at 8,000&nbsp;q/s.",
      "FateDB scales up with it.",
      "One graph engine.",
      "What makes FateDB different",
      "What teams build on FateDB.",
      "Five surfaces, one Worker.",
      "Proved with math.",
      "Your questions,<br/>answered",
      "Deploy your first graph in 10&nbsp;seconds.",
    ];
    let prev = -1;
    for (const heading of sections) {
      const idx = html.indexOf(heading, prev + 1);
      expect(idx, `expected section "${heading}"`).toBeGreaterThan(prev);
      prev = idx;
    }

    for (const group of DIFF_GROUPS) {
      expect(html).toContain(esc(group.label));
    }
    for (const uc of USE_CASES) {
      expect(html).toContain(esc(uc.title));
    }
    for (const faq of FAQ_ITEMS) {
      expect(html).toContain(esc(faq.question));
    }

    // Strict CSP safety: zero inline style= attributes in prerendered HTML
    expect(html).not.toMatch(/\sstyle="/i);

    // Keep storage implementation details off the public product landing page
    expect(html.toLowerCase()).not.toContain("watermark");
    expect(html.toLowerCase()).not.toContain("sealed r2");
    expect(html).not.toContain("FatePartitionDO");
    expect(html).not.toContain("FateProjectionDO");
    expect(html).not.toContain("DO + R2");
    expect(html).toContain("onepiece.leostera.dev");
    expect(html).toContain("Replay");
    expect(html).toContain('data-loom="nav"');
    expect(html).toContain('data-loom="hero"');
    expect(html).toContain('data-loom="footer"');
  });

  it("enforces a strict same-origin CSP without blocking site scripts", () => {
    const headers = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
    expect(headers).toContain("script-src 'self'");
    expect(headers).toContain("style-src 'self'");
    expect(headers).not.toContain("unsafe-inline");
  });
});
