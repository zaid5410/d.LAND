import { defineConfig, devices } from "@playwright/test";

// Browser tests (ARCHITECTURE.md §12.3, D15).
//
// Runs tests/e2e/ in Chromium against a production build (`next start`)
// connected to the database in DATABASE_URL, which must already be migrated
// and seeded (`npm run db:reset` locally; CI runs db:migrate and db:seed).
// In CI the app is built by an earlier step, so only `start` runs here;
// locally the config builds first so a stale build is never tested.

const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${PORT}`;
const isCI = Boolean(process.env.CI);

// Screens with a 360 px journey (§12.3): the land register and the action
// tracker. The smoke test runs at 360 px too until tickets 15 and 18 add them.
const NARROW_SPECS = /(smoke|land|actions)\.spec\.ts$/;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "off",
  },
  projects: [
    {
      name: "desktop-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
    {
      name: "mobile-360",
      testMatch: NARROW_SPECS,
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 780 }, isMobile: false },
    },
  ],
  webServer: {
    command: isCI ? `npm run start -- --port ${PORT}` : `npm run build && npm run start -- --port ${PORT}`,
    url: baseURL,
    reuseExistingServer: !isCI,
    timeout: 180_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
