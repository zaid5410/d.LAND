import { defineConfig, devices } from "@playwright/test";

// Browser tests (ARCHITECTURE.md §12.3): Chromium, against a production build
// connected to a freshly seeded database (`npm run db:seed` first).
//
// - Locally, `npm run test:e2e` builds the app and starts it.
// - In CI, the §12.4 chain has already run `npm run build`, so only `next start`.
//
// The app reads DATABASE_URL (and DATABASE_APP_USER / DATABASE_APP_PASSWORD if
// set) from the environment, or from .env.local locally.
//
// Signing in (ticket 21): the "setup" project creates an active test user and
// admin in the test database (with DATABASE_URL_UNPOOLED, the owner role, as
// db:seed uses), signs each in through the login form, and saves the browser
// state. Every other project starts signed in as the test user, except the
// admin-* projects (ticket 22), which start signed in as the test admin.
// tests/e2e/auth.spec.ts starts signed out and makes its own accounts.

const PORT = 3100;
const isCI = Boolean(process.env.CI);
const SIGNED_IN = { storageState: "playwright/.auth/user.json" };
const SIGNED_IN_ADMIN = { storageState: "playwright/.auth/admin.json" };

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
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      // Every journey test runs at 1280 px. The action tracker has its own
      // projects below, because its tests change shared data.
      name: "desktop-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, ...SIGNED_IN },
      testIgnore: [
        "actions.spec.ts",
        "admin-users.spec.ts",
        "admin-ministries.spec.ts",
        "parcel-edit.spec.ts",
        "parcel-options-edit.spec.ts",
        "parcel-add-archive.spec.ts",
        "content-edit.spec.ts",
        "recent-changes.spec.ts",
        "documents.spec.ts",
        "land-reports.spec.ts",
        "land-records.spec.ts",
        "climate-screening.spec.ts",
        "option-emissions.spec.ts",
        "green-use.spec.ts",
      ],
      dependencies: ["setup"],
    },
    {
      // The Overview (ticket 29), the land register, the method page, the
      // accessibility check, the sign-in journey, the summary by state and the
      // navigation (ticket 27) also run at 360 px (§12.3), and so does the
      // state map (ticket 28) and the Kuala Lumpur and PTP idle-land figures (tickets 33, 34) and the
      // estimated lots built from them (ticket 36).
      name: "mobile-360",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 800 }, ...SIGNED_IN },
      testMatch: [
        "overview.spec.ts",
        "register.spec.ts",
        "method.spec.ts",
        "accessibility.spec.ts",
        "auth.spec.ts",
        "states.spec.ts",
        "navigation.spec.ts",
        "map.spec.ts",
        "kl-idle-figure.spec.ts",
        "ptp-idle-figure.spec.ts",
        "estimated-lots.spec.ts",
      ],
      dependencies: ["setup"],
    },
    // Account administration (ticket 22), the land summary by ministry
    // (ticket 24) and the Administration group of the navigation (ticket 27)
    // run at 1280 px and 360 px, signed in as the test admin. Each
    // account test makes its own accounts, and the ministry summary only
    // reads, so the two widths can run at the same time.
    {
      name: "admin-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["admin-users.spec.ts", "admin-ministries.spec.ts", "navigation.spec.ts"],
      dependencies: ["setup"],
    },
    {
      name: "admin-360",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["admin-users.spec.ts", "admin-ministries.spec.ts", "navigation.spec.ts"],
      dependencies: ["setup"],
    },
    // Editing a parcel's facts (ticket 37) runs at 1280 px and 360 px, signed
    // in as the test admin. Each width edits its own parcel, which no other
    // journey test reads, and puts it back, so the two can run at the same time.
    {
      name: "admin-edit-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["parcel-edit.spec.ts"],
      dependencies: ["setup"],
    },
    {
      name: "admin-edit-360",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["parcel-edit.spec.ts"],
      dependencies: ["setup"],
    },
    // Editing options, checks, ratings and evidence (ticket 38) at 1280 px and
    // 360 px, signed in as the test admin. A saved check change moves the
    // parcel's outcome, so these run after every journey that counts outcomes,
    // and one width after the other. Each width edits its own parcel and puts
    // it back.
    {
      name: "admin-options-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["parcel-options-edit.spec.ts"],
      dependencies: ["setup", "desktop-1280", "mobile-360", "admin-1280", "admin-360", "admin-edit-1280", "admin-edit-360", "actions-360"],
    },
    {
      name: "admin-options-360",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["parcel-options-edit.spec.ts"],
      dependencies: ["setup", "admin-options-1280"],
    },
    // Land reports (ticket 43) at 1280 px and 360 px, signed in as the test
    // admin (and, for one test, as the test user). A submitted report moves
    // its parcel's outcome, so these run after the options journeys, which
    // run after every journey that counts outcomes, and one width after the
    // other. Each width uses its own parcel and puts it back as seeded.
    {
      name: "admin-reports-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["land-reports.spec.ts"],
      dependencies: ["setup", "admin-options-360"],
    },
    {
      name: "admin-reports-360",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["land-reports.spec.ts"],
      dependencies: ["setup", "admin-reports-1280"],
    },
    // Adding, archiving and restoring parcels (ticket 39) at 1280 px and 360
    // px, signed in as the test admin. An added or archived parcel changes the
    // parcel counts other journeys check, so these run after every other
    // journey, and one width after the other. The parcels they add are removed
    // again with the owner role.
    {
      name: "admin-parcels-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["parcel-add-archive.spec.ts"],
      dependencies: ["setup", "admin-reports-360"],
    },
    {
      name: "admin-parcels-360",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["parcel-add-archive.spec.ts"],
      dependencies: ["setup", "admin-parcels-1280"],
    },
    // The Recent changes page (ticket 41) at 1280 px and 360 px, signed in as
    // the test admin. Each width edits its own parcel, which no other journey
    // uses, and writes tracker log entries for that parcel only; both are
    // removed afterwards, so the two widths can run beside everything else.
    {
      name: "admin-changes-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["recent-changes.spec.ts"],
      dependencies: ["setup"],
    },
    {
      name: "admin-changes-360",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["recent-changes.spec.ts"],
      dependencies: ["setup"],
    },
    // Documents on a parcel (ticket 42) at 1280 px and 360 px, signed in as
    // the test admin (and, for some tests, as the test user or signed out).
    // Each width uses its own parcel, which no other journey uses, and removes
    // its documents afterwards. Documents change no outcome or count, so the
    // widths run beside the other journeys; they start after Recent changes,
    // whose first entry must be its own edit.
    {
      name: "admin-documents-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["documents.spec.ts"],
      dependencies: ["setup", "admin-changes-1280", "admin-changes-360"],
    },
    {
      name: "admin-documents-360",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["documents.spec.ts"],
      dependencies: ["setup", "admin-changes-1280", "admin-changes-360"],
    },
    // The land record from the mock MyLAND source (ticket 44) at 1280 px and
    // 360 px, signed in as the test admin (and, for one test, as the test
    // user). Each width links its own parcel, which no other journey uses, and
    // puts it back as seeded. The links write parcel history, so they start
    // after Recent changes, whose first entry must be its own edit.
    {
      name: "admin-land-records-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["land-records.spec.ts"],
      dependencies: ["setup", "admin-changes-1280", "admin-changes-360"],
    },
    {
      name: "admin-land-records-360",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["land-records.spec.ts"],
      dependencies: ["setup", "admin-changes-1280", "admin-changes-360"],
    },
    // The carbon and climate screening (ticket 45) at 1280 px and 360 px,
    // signed in as the test admin (and, for some tests, as the test user).
    // Each width screens its own parcel, which no other journey uses, and
    // puts it back as seeded. The saves write parcel history, so they start
    // after Recent changes, whose first entry must be its own edit.
    {
      name: "admin-screening-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["climate-screening.spec.ts"],
      dependencies: ["setup", "admin-changes-1280", "admin-changes-360"],
    },
    {
      name: "admin-screening-360",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["climate-screening.spec.ts"],
      dependencies: ["setup", "admin-changes-1280", "admin-changes-360"],
    },
    // Likely emissions by option (ticket 46) at 1280 px and 360 px, signed in
    // as the test admin (and, for some tests, as the test user). Each width
    // edits its own parcel, which no other journey uses, and puts it back as
    // seeded. The saves write parcel history, so they start after Recent
    // changes, whose first entry must be its own edit.
    {
      name: "admin-emissions-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["option-emissions.spec.ts"],
      dependencies: ["setup", "admin-changes-1280", "admin-changes-360"],
    },
    {
      name: "admin-emissions-360",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["option-emissions.spec.ts"],
      dependencies: ["setup", "admin-changes-1280", "admin-changes-360"],
    },
    // Green and interim use labels (ticket 47) at 1280 px and 360 px, signed in
    // as the test admin (and, for some tests, as the test user). Each width
    // edits its own parcel, which no other journey uses, and puts it back as
    // seeded. The saves write parcel history, so they start after Recent
    // changes, whose first entry must be its own edit.
    {
      name: "admin-green-use-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["green-use.spec.ts"],
      dependencies: ["setup", "admin-changes-1280", "admin-changes-360"],
    },
    {
      name: "admin-green-use-360",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["green-use.spec.ts"],
      dependencies: ["setup", "admin-changes-1280", "admin-changes-360"],
    },
    // Editing the figures, banner and method wording (ticket 40) at 1280 px
    // and 360 px, signed in as the test admin. The banner is on every page and
    // the Kuala Lumpur figure's areas show in the register, so these run after
    // every other journey, and one width after the other. Every edit is undone,
    // and the content is put back as seeded with the owner role.
    {
      name: "admin-content-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["content-edit.spec.ts"],
      dependencies: ["setup", "admin-parcels-360"],
    },
    {
      name: "admin-content-360",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 800 }, ...SIGNED_IN_ADMIN },
      testMatch: ["content-edit.spec.ts"],
      dependencies: ["setup", "admin-content-1280"],
    },
    // The action tracker runs at 1280 px and 360 px (§12.3). Its tests save and
    // reset the shared action rows, so the two widths must not run at the
    // same time: the 360 px run starts once the 1280 px run has finished.
    {
      name: "actions-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, ...SIGNED_IN },
      testMatch: ["actions.spec.ts"],
      dependencies: ["setup"],
    },
    {
      name: "actions-360",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 800 }, ...SIGNED_IN },
      testMatch: ["actions.spec.ts"],
      dependencies: ["setup", "actions-1280"],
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
