import { defineConfig } from "vitest/config";
import { fatedbTest } from "fatedb/vitest";
import { localDb } from "./vite.config.ts";

export default defineConfig({
  plugins: [
    fatedbTest(localDb, {
      cloudflare: {
        miniflare: {
          bindings: { TODO_SHARED_PASSPHRASE: "test-only-shared-passphrase" },
          durableObjects: { TODO_HUBS: { className: "TodoHubDO", useSQLite: true } },
        },
      },
    }),
  ],
});
