import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Accessibility check (ticket 20, ARCHITECTURE.md §11): every screen and state
// passes axe's WCAG 2.2 A and AA rules (contrast, labelled controls, names,
// landmarks), has exactly one <h1>, and can be walked through with the
// keyboard alone, with a visible focus ring on every stop. Runs at 1280 px and
// 360 px.

const SCREENS: { name: string; path: string }[] = [
  { name: "Overview", path: "/" },
  { name: "Overview, filtered", path: "/?state=Selangor" },
  { name: "Land register", path: "/land" },
  { name: "Land register, no results", path: "/land?q=zzzz" },
  { name: "Assessment, suggested option", path: "/assessment/DL-SEL-001" },
  { name: "Assessment, blocked at Gate 1", path: "/assessment/DL-WPK-002" },
  { name: "Scenarios", path: "/scenarios/DL-SEL-001" },
  { name: "Idle and underutilised land by state", path: "/states" },
  { name: "By state, no results", path: "/states?ministry=NONE" },
  { name: "Action tracker", path: "/actions" },
  { name: "Method & limits", path: "/method" },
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
async function expectKeyboardWalkThrough(page: Page) {
  // Elements with tabindex="-1" are left out: the option tabs on the
  // assessment page use a roving tab stop (one Tab stop, arrow keys between
  // tabs), which the assessment journey test covers.
  const selector = ["a[href]", "button", "input", "select", "textarea"]
    .map((tag) => `${tag}:visible:not([disabled]):not([tabindex="-1"])`)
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
  const stops = await page.locator(`${selector}, [tabindex]:not([tabindex="-1"])`).count();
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
    await expect(page.locator("h1")).toHaveCount(1);
    await expectNoAxeViolations(page);
    await expectKeyboardWalkThrough(page);
  });
}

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
