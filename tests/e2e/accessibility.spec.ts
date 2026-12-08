import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { registerStatus } from "./fixture";
import { hydrated } from "./support/hydration";

// Accessibility check (tickets 20 and 32, ARCHITECTURE.md §11): every screen and
// state passes axe's WCAG 2.2 A and AA rules (contrast, labelled controls,
// names, landmarks), has exactly one <h1>, and can be walked through with the
// keyboard alone, with a visible focus ring on every stop. Runs at 1280 px and
// 360 px. Any axe violation fails, not only serious and critical ones.
//
// Ticket 32 adds the Phase 3 states: the register with a parcel selected and
// with filters and a sort, the admin pages, the map with a state selected, a
// marker's summary open and the table view, the menu drawer, and the filter
// panels behind the "Filters" buttons on a phone.
//
// Ticket 35 checks that the learning figures (tickets 33 and 34, D24) are on
// /states, / and /method while those pages are scanned, so a scan cannot pass
// with a figure missing, and scans the cards' anchors (the Overview links'
// targets).

/**
 * A screen to check. `shows`, when given, first proves the page is in the
 * state the name says (a value the URL can't parse falls back to the default
 * silently, so the check would otherwise pass on the wrong state).
 */
interface Screen {
  name: string;
  path: string;
  shows?: (page: Page) => Promise<void>;
}

const sortedBy = (page: Page, column: RegExp, direction: "ascending" | "descending") =>
  expect(page.getByRole("columnheader", { name: column })).toHaveAttribute("aria-sort", direction);

/** Both learning figures' cards on /states (tickets 33 and 34). */
async function showsFigureCards(page: Page) {
  await expect(page.getByTestId("kl-figure-totals")).toBeVisible();
  await expect(page.getByTestId("ptp-figure-totals")).toBeVisible();
}

/** A figure card scrolled into view from its anchor, as the Overview's link leaves it. */
const showsAnchoredCard = (testId: string) => async (page: Page) => {
  await showsFigureCards(page);
  await expect(page.getByTestId(testId)).toBeInViewport();
};

const SCREENS: Screen[] = [
  {
    name: "Overview",
    path: "/",
    shows: async (page) => {
      await expect(page.getByTestId("kl-figure-summary")).toBeVisible();
      await expect(page.getByTestId("ptp-figure-summary")).toBeVisible();
    },
  },
  { name: "Overview, filtered", path: "/?state=Selangor" },
  { name: "Land register", path: "/land" },
  { name: "Land register, no results", path: "/land?q=zzzz" },
  {
    name: "Land register, parcel selected",
    path: "/land?parcel=DL-SEL-001",
    shows: (page) => expect(page.locator("#sel-h")).toHaveText("DL-SEL-001"),
  },
  {
    name: "Land register, filtered and sorted",
    path: "/land?utilisation=idle,underutilised&sort=area&dir=desc",
    shows: async (page) => {
      await expect(page.getByRole("status").first()).toContainText(registerStatus({ utilisation: ["idle", "underutilised"] }));
      // Below 640 px the register shows cards with a "Sort by" menu instead of headers.
      if ((page.viewportSize()?.width ?? 1280) < 640) await expect(page.getByLabel("Sort by")).toHaveValue("area:desc");
      else await sortedBy(page, /^Area \(ha\)/, "descending");
    },
  },
  { name: "Assessment, suggested option", path: "/assessment/DL-SEL-001" },
  { name: "Assessment, blocked at Gate 1", path: "/assessment/DL-WPK-002" },
  // Ticket 36: the register in Kuala Lumpur, with estimated lots, and an estimated lot's own page.
  {
    name: "Land register, Kuala Lumpur with estimated lots",
    path: `/land?${new URLSearchParams({ state: "W.P. Kuala Lumpur", parcel: "DL-WPK-041" })}`,
    shows: async (page) => {
      await expect(page.locator("#sel-h")).toHaveText("DL-WPK-041");
      await expect(page.getByRole("complementary", { name: "DL-WPK-041" }).getByText("Estimated, for learning only")).toBeVisible();
    },
  },
  {
    name: "Assessment, estimated lot",
    path: "/assessment/DL-WPK-041",
    shows: (page) => expect(page.getByTestId("estimate-note")).toBeVisible(),
  },
  { name: "Scenarios", path: "/scenarios/DL-SEL-001" },
  { name: "Idle and underutilised land by state", path: "/states", shows: showsFigureCards },
  { name: "By state, at the Kuala Lumpur figure", path: "/states#kl-idle", shows: showsAnchoredCard("kl-figure") },
  { name: "By state, at the PTP figure", path: "/states#ptp-idle", shows: showsAnchoredCard("ptp-figure") },
  { name: "By state, no results", path: "/states?ministry=NONE" },
  {
    name: "By state, filtered and sorted",
    path: "/states?ministry=KPM&hide=empty&sort=state&dir=asc",
    shows: async (page) => {
      await expect(page.getByLabel("Ministry")).toHaveValue("KPM");
      await expect(page.getByLabel("Hide states with none")).toBeChecked();
      await sortedBy(page, /^State or territory/, "ascending");
    },
  },
  { name: "Action tracker", path: "/actions" },
  {
    name: "Method & limits",
    path: "/method",
    shows: async (page) => {
      await expect(page.getByText(/^One figure for learning only/)).toBeVisible();
      await expect(page.getByText(/^A second figure for learning only/)).toBeVisible();
    },
  },
  { name: "Not found", path: "/assessment/DL-XXX-999" },
  { name: "Change password", path: "/account/password" },
];

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const summary = results.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).join("\n  ")}`,
  );
  expect(summary, summary.join("\n")).toEqual([]);
}

/**
 * Keyboard walk-through: tabs through the whole page and checks that every
 * element that receives focus draws a visible outline with at least 3:1
 * contrast against the background behind it (WCAG 1.4.11), that each link, button
 * and form control on the page is itself reached (so there is no keyboard
 * trap), and that focus moves in document order.
 */
async function expectKeyboardWalkThrough(page: Page, scope = "") {
  // Elements with tabindex="-1" are left out: the option tabs on the
  // assessment page use a roving tab stop (one Tab stop, arrow keys between
  // tabs), which the assessment journey test covers.
  const selector = ["a[href]", "button", "input", "select", "textarea"]
    .map((tag) => `${scope} ${tag}:visible:not([disabled]):not([tabindex="-1"])`)
    .join(", ");
  const expected = await page.locator(selector).evaluateAll((elements) =>
    elements
      // A radio group is one Tab stop: its checked radio. Arrow keys move
      // between its radios (the segmented toggle on the map, ticket 28).
      .filter((el) => {
        const radio = el as HTMLInputElement;
        if (radio.type !== "radio" || radio.checked || !radio.name) return true;
        return !document.querySelector(`input[type="radio"][name="${CSS.escape(radio.name)}"]:checked`);
      })
      .map((el, i) => {
        (el as HTMLElement).dataset.walk = String(i);
        return `${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 40)}"`;
      }),
  );
  // Every Tab stop, including those that are not links or controls, such as
  // the state map's SVG states and markers (ticket 28), which also take Tab
  // presses: the walk must allow for them to reach everything after the map.
  const stops = await page.locator(`${selector}, ${scope} [tabindex]:not([tabindex="-1"])`).count();
  // Start from the top of the page, whatever an earlier step focused (a map
  // state, a Filters button), so the walk follows the document from its start.
  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
    document.body.removeAttribute("tabindex");
  });
  const reached = new Set<string>();
  const order: number[] = [];
  // Twice the stops plus slack, so focus can pass the end of the page and wrap.
  for (let i = 0; i < Math.max(stops, expected.length) * 2 + 10 && reached.size < expected.length; i++) {
    await page.keyboard.press("Tab");
    const focus = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      // A visually hidden control (the radios of a segmented toggle, ticket 26)
      // shows its focus ring on the label around it, so measure that ring.
      const box = el.getBoundingClientRect();
      const ringOn = (box.width <= 1 && box.height <= 1 && (el.closest("label") as HTMLElement | null)) || el;
      const style = getComputedStyle(ringOn);
      // The ring is drawn outside the element (outline-offset), so it is
      // measured against the first opaque background behind the element.
      const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
      const luminance = ([r = 0, g = 0, b = 0]: number[]) => {
        const lin = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      };
      let behind = "rgb(255, 255, 255)";
      for (let node = ringOn.parentElement; node; node = node.parentElement) {
        const bg = getComputedStyle(node).backgroundColor;
        const alpha = rgb(bg)[3];
        if (bg !== "transparent" && (alpha === undefined || alpha === 1)) {
          behind = bg;
          break;
        }
      }
      const ring = luminance(rgb(style.outlineColor));
      const back = luminance(rgb(behind));
      return {
        walk: el.dataset.walk ?? null,
        label: `${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 40)}"`,
        outline: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2,
        contrast: Math.round(((Math.max(ring, back) + 0.05) / (Math.min(ring, back) + 0.05)) * 100) / 100,
      };
    });
    if (!focus) continue;
    expect(focus.outline, `no visible focus ring on ${focus.label}`).toBe(true);
    expect(focus.contrast, `focus ring contrast on ${focus.label}`).toBeGreaterThanOrEqual(3);
    if (focus.walk !== null && !reached.has(focus.walk)) {
      reached.add(focus.walk);
      order.push(Number(focus.walk));
    }
  }
  const missed = expected.filter((_, i) => !reached.has(String(i)));
  // Reaching every element also rules out a keyboard trap.
  expect(missed, "every link, button and form control should be reachable with Tab").toEqual([]);
  // Focus follows the reading order of the page (no positive tabindex jumps).
  expect(order, "Tab order should follow the document order").toEqual([...order].sort((a, b) => a - b));
}

for (const screen of SCREENS) {
  test(`${screen.name} meets WCAG 2.2 AA, has one h1, and can be walked through with the keyboard`, async ({ page }) => {
    await page.goto(screen.path);
    await screen.shows?.(page);
    await expect(page.locator("h1")).toHaveCount(1);
    await expectNoAxeViolations(page);
    await expectKeyboardWalkThrough(page);
  });
}

/** The state map on the Overview (ticket 28), once React has hydrated it. */
async function hydratedMap(page: Page) {
  const map = page.locator('svg[aria-label^="Map of Malaysia"]');
  await expect
    .poll(() => map.evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps"))))
    .toBe(true);
  return map;
}

test.describe("the state map", () => {
  test("with a state selected from the keyboard, meets WCAG 2.2 AA", async ({ page }) => {
    await page.goto("/");
    const map = await hydratedMap(page);
    const johor = map.getByRole("button", { name: /^Johor\b/ });
    await johor.focus();
    await page.keyboard.press("Enter");
    await expect(johor).toHaveAttribute("aria-pressed", "true");
    await expectNoAxeViolations(page);
    await expectKeyboardWalkThrough(page);
  });

  test("with a parcel's summary open, meets WCAG 2.2 AA", async ({ page }) => {
    await page.goto("/");
    const map = await hydratedMap(page);
    const marker = map.locator('[data-parcel-id="DL-KDH-003"]');
    await marker.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Parcel DL-KDH-003" })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test("as a table, meets WCAG 2.2 AA and can be walked through with the keyboard", async ({ page }) => {
    await page.goto("/");
    await hydratedMap(page);
    await page.getByRole("button", { name: "View as table" }).click();
    await expect(page.getByRole("table", { name: /table view of the map/ })).toBeVisible();
    await expectNoAxeViolations(page);
    await expectKeyboardWalkThrough(page);
  });
});

// Below 960 px the navigation is a drawer (ticket 27), and below 640 px the
// Overview's and the register's filters sit behind a "Filters" button.
test.describe("on a phone", () => {
  test.beforeEach(({ page }) => {
    test.skip((page.viewportSize()?.width ?? 1280) >= 640, "phone only");
  });

  test("the menu drawer meets WCAG 2.2 AA, and Tab reaches everything in it", async ({ page }) => {
    await page.goto("/");
    const menu = page.getByRole("button", { name: "Menu", exact: true });
    await hydrated(menu);
    await menu.click();
    await expect(page.getByRole("button", { name: "Close", exact: true })).toHaveAttribute("aria-expanded", "true");
    await expectNoAxeViolations(page);
    // The page behind the drawer is inert, so the walk covers the top bar and
    // the drawer only.
    await expectKeyboardWalkThrough(page, "header");
  });

  for (const screen of [
    { name: "Overview", path: "/" },
    { name: "Land register", path: "/land" },
  ]) {
    test(`the ${screen.name} filters, opened, meet WCAG 2.2 AA`, async ({ page }) => {
      await page.goto(screen.path);
      const filters = page.getByRole("button", { name: /^Filters · / });
      await hydrated(filters);
      await filters.click();
      await expect(filters).toHaveAttribute("aria-expanded", "true");
      await expectNoAxeViolations(page);
      await expectKeyboardWalkThrough(page);
    });
  }
});

// The administrators' pages (tickets 22, 24, 31, 39 and 41), signed in as the test admin.
test.describe("signed in as an administrator", () => {
  test.use({ storageState: "playwright/.auth/admin.json" });

  const ADMIN_SCREENS: Screen[] = [
    { name: "Accounts", path: "/admin/users" },
    { name: "Land by ministry", path: "/admin/ministries" },
    {
      name: "Land by ministry, in parcels for one state",
      path: "/admin/ministries?state=Johor&unit=parcels",
      shows: async (page) => {
        await expect(page.getByLabel("State or territory")).toHaveValue("Johor");
        await expect(page.getByRole("radio", { name: "Parcels" })).toBeChecked();
      },
    },
    {
      name: "Land by ministry, no results",
      path: "/admin/ministries?q=zzzz",
      shows: (page) => expect(page.getByText("No ministries match these filters")).toBeVisible(),
    },
    // Ticket 39: the parcel list, both views, and the Add form. These only read.
    { name: "Parcels", path: "/admin/parcels", shows: (page) => expect(page.getByTestId("parcel-list")).toBeVisible() },
    { name: "Parcels, archived", path: "/admin/parcels?show=archived" },
    { name: "Add parcel", path: "/admin/parcels/new", shows: (page) => expect(page.getByRole("form", { name: "New parcel" })).toBeVisible() },
    // Ticket 41: Recent changes, unfiltered, with a filter applied, and with nothing matching. These only read.
    { name: "Recent changes", path: "/admin/changes" },
    {
      name: "Recent changes, tracker entries only",
      path: "/admin/changes?kind=action",
      shows: (page) => expect(page.getByLabel("Kind")).toHaveValue("action"),
    },
    {
      name: "Recent changes, nothing matching",
      path: "/admin/changes?from=2000-01-01&to=2000-01-01",
      shows: (page) => expect(page.getByRole("heading", { name: "No change matches" })).toBeVisible(),
    },
  ];

  for (const screen of ADMIN_SCREENS) {
    test(`${screen.name} meets WCAG 2.2 AA, has one h1, and can be walked through with the keyboard`, async ({ page }) => {
      await page.goto(screen.path);
      await screen.shows?.(page);
      await expect(page.locator("h1")).toHaveCount(1);
      await expectNoAxeViolations(page);
      await expectKeyboardWalkThrough(page);
    });
  }
});

test("the action tracker's edit form meets WCAG 2.2 AA", async ({ page }) => {
  // Opening the form changes no data, so this can run beside the tracker tests.
  await page.goto("/actions");
  await page.getByRole("button", { name: /^Edit/ }).first().click();
  await expect(page.getByRole("button", { name: /^Save/ })).toBeVisible();
  await expectNoAxeViolations(page);
});

// Ticket 21: the public pages, seen signed out.
test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  const PUBLIC_SCREENS = [
    { name: "Sign in", path: "/login" },
    { name: "Request an account", path: "/signup" },
    { name: "Waiting for activation", path: "/pending" },
  ];

  for (const screen of PUBLIC_SCREENS) {
    test(`${screen.name} meets WCAG 2.2 AA, has one h1, and can be walked through with the keyboard`, async ({ page }) => {
      await page.goto(screen.path);
      await expect(page.locator("h1")).toHaveCount(1);
      await expectNoAxeViolations(page);
      await expectKeyboardWalkThrough(page);
    });
  }

  test("the sign-in and sign-up forms meet WCAG 2.2 AA while showing errors", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
    await expectNoAxeViolations(page);

    await page.goto("/signup");
    await page.getByRole("button", { name: "Request account" }).click();
    await expect(page.getByText("Enter your name.")).toBeVisible();
    await expectNoAxeViolations(page);
  });
});
