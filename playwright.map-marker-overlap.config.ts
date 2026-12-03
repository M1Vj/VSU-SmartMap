import { resolve } from "node:path";
import { defineConfig } from "@playwright/test";

const origin = "http://127.0.0.1:4180";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "map-marker-overlap.fixture.spec.ts",
  workers: 1,
  timeout: 45_000,
  outputDir: ".playwright-mcp/map-marker-overlap",
  use: {
    baseURL: origin,
    browserName: "chromium",
    serviceWorkers: "block",
    launchOptions: process.env.MAP_FIXTURE_CHROMIUM
      ? { executablePath: process.env.MAP_FIXTURE_CHROMIUM }
      : {},
  },
  webServer: {
    command: "node node_modules/next/dist/bin/next dev --turbopack --hostname 127.0.0.1 --port 4180",
    url: origin + "/robots.txt",
    reuseExistingServer: false,
    timeout: 90_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: origin,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "map-fixture-only",
      NEXT_TELEMETRY_DISABLED: "1",
      NEXT_FONT_GOOGLE_MOCKED_RESPONSES: resolve("e2e/map-marker-fixture-fonts.cjs"),
    },
  },
});
