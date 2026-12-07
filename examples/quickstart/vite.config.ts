import { cloudflare } from "@cloudflare/vite-plugin";
import { devInstance } from "fatedb/cloudflare";
import { defineConfig } from "vite";

// Shared by `cf dev` (below) and `vitest` (`vitest.config.ts`). Only runs locally: the app deploys alone.
export const localDb = devInstance({
  name: "my-db",
  grants: { quickstart: { "release-assistant": ["read", "write"] } },
});

export default defineConfig({
  plugins: [
    cloudflare({
      auxiliaryWorkers: [localDb],
    }),
  ],
});
