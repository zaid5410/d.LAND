import { defineConfig, devices } from "@playwright/test";

// Browser tests (ARCHITECTURE.md §12.3): Chromium, against a production build
// connected to a freshly seeded database (`npm run db:seed` first).
//
// - Locally, `npm run test:e2e` builds the app and starts it.
// - In CI, the §12.4 chain has already run `npm run build`, so only `next start`.
//
// The app reads DATABASE_URL (and DATABASE_APP_USER / DATABASE_APP_PASSWORD if
// set) from the environment, or from .env.local locally.

const PORT = 3100;
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: 0,
  reporter: isCI ? [["github"], ["list"], ["html", { open: "never" }]] : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    screenshot: "only-on-failure",
  },
  projects: [
    {
      // Every journey test runs at 1280 px.
      name: "desktop-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
    {
      // The land register and action tracker also run at 360 px (§12.3).
      // The smoke test runs here too until tickets 15 and 18 add those
      // journeys; then remove it from this list.
      name: "mobile-360",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 800 } },
      testMatch: ["smoke.spec.ts", "land-register.spec.ts", "action-tracker.spec.ts"],
    },
  ],
  webServer: {
    command: isCI ? `npm start -- -p ${PORT}` : `npm run build && npm start -- -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !isCI,
    // Allows time for the local build.
    timeout: 300_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
