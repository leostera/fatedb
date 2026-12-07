// Bundles dist/server/index.js into a self-contained ESM Worker bundle at dist/server/worker/index.mjs
// so fatedb/vitest and local Miniflare runtimes can boot a FateDB instance with zero runtime bundling.
// Leaves ./console-assets.js external (rewritten to ../console-assets.js) so the 2.5 MB console assets
// are shipped once in the package and lazy-loaded only when the console is actually accessed.
import { rmSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { build, type Plugin } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const outdir = resolve(root, "dist/server/worker");

const externalConsoleAssets: Plugin = {
  name: "external-console-assets",
  setup(b) {
    b.onResolve({ filter: /^\.\/console-assets\.js$/ }, () => ({
      path: "../console-assets.js",
      external: true,
    }));
  },
};

rmSync(outdir, { recursive: true, force: true });

const result = await build({
  entryPoints: [resolve(root, "dist/server/index.js")],
  outdir,
  entryNames: "index",
  chunkNames: "chunk-[hash]",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  splitting: true,
  minifySyntax: true,
  minifyWhitespace: true,
  format: "esm",
  platform: "browser",
  target: "es2024",
  conditions: ["workerd", "worker", "browser"],
  external: ["cloudflare:*", "node:*"],
  plugins: [externalConsoleAssets],
  metafile: true,
  logLevel: "warning",
});

const entryBytes = statSync(resolve(outdir, "index.mjs")).size;
const chunkCount = Object.keys(result.metafile.outputs).length - 1;
console.log(`worker-bundle: index.mjs ${(entryBytes / 1024).toFixed(1)} kB (+ ${chunkCount} lazy chunk${chunkCount === 1 ? "" : "s"})`);
