import { defineConfig } from "vitest/config";
import { fatedbTest } from "fatedb/vitest";
import { localDb } from "./vite.config.ts";

export default defineConfig({
  plugins: [fatedbTest(localDb)],
});
