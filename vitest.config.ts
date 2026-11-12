import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config";

// Tests that talk to the real database. They run one file at a time with long timeouts so they never compete for
// database connections or the shared test user (parallel load caused statement timeouts and races). Unit tests stay parallel.
const LIVE_TESTS = [
  "src/**/*-live.test.ts",
  "src/lib/__tests__/legacy-privileges.test.ts",
  "src/lib/channels/isolation.test.ts",
  "src/lib/agents/__tests__/ownership.test.ts",
  "src/lib/verify/__tests__/isolation.test.ts",
  "src/lib/verify/__tests__/proof-isolation.test.ts",
];

export default defineConfig(async (env) =>
  mergeConfig(await viteConfig(env), {
    test: {
      projects: [
        { extends: true, test: { name: "unit", include: ["src/**/*.test.{ts,tsx}"], exclude: ["**/node_modules/**", ...LIVE_TESTS] } },
        {
          extends: true,
          // One fork, one file at a time: they share the signed-in test user (agent pause, rate limits, briefs).
          test: { name: "live", include: LIVE_TESTS, globalSetup: ["src/lib/__tests__/live-global-setup.ts"], pool: "forks", poolOptions: { forks: { singleFork: true } }, fileParallelism: false, testTimeout: 300_000, hookTimeout: 120_000 },
        },
      ],
    },
  }),
);
