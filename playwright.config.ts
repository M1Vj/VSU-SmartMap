import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["map-broad-smoke.spec.ts", "map-vector-style-recovery.spec.ts", "schedule-integrity.spec.ts"],
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  outputDir: ".playwright-mcp/map-broad",
  reporter: process.env.CI ? "line" : "list",
  use: {
    ...(process.env.MAP_E2E_BASE_URL
      ? { baseURL: process.env.MAP_E2E_BASE_URL }
      : {}),
    channel: "chrome",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "off",
    ...devices["Desktop Chrome"],
  },
});
