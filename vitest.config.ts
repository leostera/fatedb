import {resolve} from "node:path";
import {defineConfig} from "vitest/config";
import {spock} from "vitest-spock/node";

const root = import.meta.dirname;

export default defineConfig({
  test: {
    projects: [
      {
        extends: "./packages/fatedb/vitest.config.ts",
        test: {
          name: "worker",
          root: resolve(root, "packages/fatedb"),
          include: ["tests/**/*.test.ts"],
          // tests/node runs in Node: it builds the instance and drives it in Miniflare, and runs the CLI.
          exclude: ["tests/node/**"],
          fileParallelism: false,
          maxWorkers: 1,
        },
      },
      {
        extends: "./examples/quickstart/vitest.config.ts",
        test: {
          name: "example-quickstart",
          root: resolve(root, "examples/quickstart"),
          include: ["test/worker.test.ts"],
          fileParallelism: false,
          maxWorkers: 1,
        },
      },
      {
        extends: "./examples/shared-todo/vitest.config.ts",
        test: {
          name: "example-shared-todo",
          root: resolve(root, "examples/shared-todo"),
          include: ["test/worker.test.ts"],
          fileParallelism: false,
          maxWorkers: 1,
        },
      },
      {
        plugins: [spock({ rootDir: root })],
        // Storage modules start background work with waitUntil from the Workers runtime.
        resolve: { alias: { "cloudflare:workers": resolve(root, "packages/fatedb/tests/node/support/cloudflare-workers.ts") } },
        test: {
          name: "node",
          root,
          environment: "node",
          include: [
            "packages/fatedb/tests/node/**/*.test.ts",
            "packages/write-path-bench/tests/**/*.test.ts",
            "examples/*/test/**/*.test.ts",
            "sites/*/test/**/*.test.ts",
          ],
          exclude: ["examples/*/test/worker.test.ts"],
          restoreMocks: true,
          testTimeout: 20_000,
          hookTimeout: 20_000,
          fileParallelism: false,
          maxWorkers: 1,
        },
      },
    ],
  },
});
