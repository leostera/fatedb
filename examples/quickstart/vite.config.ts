import { devInstance } from "fatedb/cloudflare";
import { fatedbVite } from "fatedb/vite";
import { defineConfig } from "vite";

// Shared by `cf dev` (below, with local Control Plane + /mcp) and `vitest` (`vitest.config.ts`).
// Only runs locally: the app deploys alone.
export const localDb = devInstance({
  name: "my-db",
  grants: { quickstart: { "release-assistant": ["read", "write"] } },
});

export default defineConfig({
  plugins: [fatedbVite(localDb)],
});
