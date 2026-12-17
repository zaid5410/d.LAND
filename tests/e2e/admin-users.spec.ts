import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { deleteAccounts, STORAGE, uniqueAccount, upsertAccount, withOwner, type TestAccount } from "./support/accounts";
import { mainNav, openMenuIfNarrow } from "./support/nav";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Account administration (ticket 22; ARCHITECTURE.md §10.6, §12.3). Runs at
// 1280 px and 360 px, signed in as the test admin (playwright.config.ts).
// Every test makes its own accounts, so none changes the shared test user or
// admin, and the two widths can run at the same time.

const BANNER = "Synthetic demonstration data — not for official decisions.";
const REFUSED = "Email or password is incorrect.";
const SIGNED_OUT = { cookies: [], origins: [] };

const created: string[] = [];

async function account(label: string, options: Parameters<typeof upsertAccount>[1] = {}): Promise<TestAccount> {
  const made = uniqueAccount(label);
  created.push(made.email);
  await upsertAccount(made, options);
  return made;
}

test.afterAll(async () => {
  await deleteAccounts(created.splice(0));
});

/** A separate browser at the same width, signed out. */
async function freshBrowser(browser: Browser, testInfo: TestInfo): Promise<Page> {
  const context = await browser.newContext({ viewport: testInfo.project.use.viewport, storageState: SIGNED_OUT });
  return context.newPage();
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/login"),
    page.getByRole("button", { name: "Sign in" }).click(),
  ]);
  // Wait for the whole reply, not only its headers: see signIn in auth.spec.ts.
  await response.finished();
}

const accountRow = (page: Page, who: TestAccount) => page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: who.name }) });
const notice = (page: Page) => page.getByTestId("account-notice");

/** Clicks one of a row's action buttons, and confirms if it asks. */
async function act(page: Page, who: TestAccount, label: string, confirm?: string) {
  await accountRow(page, who).getByRole("button", { name: `${label}: ${who.name}` }).click();
  if (confirm) await accountRow(page, who).getByRole("button", { name: confirm }).click();
}

test("an administrator sees the Administration group and every account, pending accounts first", async ({ page }) => {
  const pending = await account("waiting", { status: "pending" });
  const active = await account("active");
  await page.goto("/");
  await (await mainNav(page)).getByRole("link", { name: /^Accounts/ }).click();
  await expect(page).toHaveURL("/admin/users");
  await expect((await mainNav(page)).getByRole("link", { name: /^Accounts/ })).toHaveAttribute("aria-current", "page");

  await expect(page.getByText(BANNER, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Accounts");
  await expect(accountRow(page, pending)).toContainText(pending.email);
  await expect(accountRow(page, pending)).toContainText("Waiting for activation");
  await expect(accountRow(page, active)).toContainText("Active");
  await expect(accountRow(page, active)).toContainText("User");

  // Every pending account is listed before every other account.
  const statuses = await page.locator("tbody tr td:nth-child(4)").allInnerTexts();
  const firstOther = statuses.findIndex((s) => !s.includes("Waiting for activation"));
  expect(statuses.slice(firstOther).some((s) => s.includes("Waiting for activation"))).toBe(false);

  // The administrator's own row offers no changes.
  const self = page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /E2E Admin/ }) });
  await expect(self).toContainText("Your own account");
  await expect(self.getByRole("button")).toHaveCount(0);

  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"]).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});

test("activating a pending account lets its owner sign in", async ({ page, browser }, testInfo) => {
  const pending = await account("activate", { status: "pending" });
  const them = await freshBrowser(browser, testInfo);
  await signIn(them, pending.email, pending.password);
  await expect(them).toHaveURL("/pending");

  await page.goto("/admin/users");
  await act(page, pending, "Activate");
  await expect(notice(page)).toHaveText(`${pending.name}'s account is now active. They can sign in.`);
  await expect(notice(page)).toBeFocused();
  await expect(accountRow(page, pending)).toContainText("Active");
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);

  await signIn(them, pending.email, pending.password);
  await expect(them).toHaveURL("/");
  await expect(them.getByTestId("signed-in-user")).toHaveText(pending.name);
  await them.context().close();
});

test("disabling an account signs its owner out at their next request, and re-enabling lets them back in", async ({ page, browser }, testInfo) => {
  const target = await account("disable");
  const them = await freshBrowser(browser, testInfo);
  await signIn(them, target.email, target.password);
  await expect(them).toHaveURL("/");

  await page.goto("/admin/users");
  await accountRow(page, target).getByRole("button", { name: `Disable: ${target.name}` }).click();
  // It asks first; cancelling changes nothing.
  await expect(accountRow(page, target).getByRole("group")).toContainText(`Disable ${target.name}?`);
  await accountRow(page, target).getByRole("button", { name: "Cancel" }).click();
  await expect(accountRow(page, target)).toContainText("Active");

  await act(page, target, "Disable", "Yes, disable");
  await expect(notice(page)).toHaveText(`${target.name}'s account is disabled. They have been signed out.`);
  await expect(accountRow(page, target)).toContainText("Disabled");

  await them.goto("/land");
  await expect(them).toHaveURL(/\/login/);
  await signIn(them, target.email, target.password);
  await expect(them.getByText(REFUSED)).toBeVisible();

  await act(page, target, "Re-enable");
  await expect(accountRow(page, target)).toContainText("Active");
  await signIn(them, target.email, target.password);
  await expect(them).toHaveURL("/");
  await them.context().close();
});

test("an administrator can make a user an administrator and remove the role again", async ({ page, browser }, testInfo) => {
  const target = await account("promote");
  await page.goto("/admin/users");
  await act(page, target, "Make admin");
  await expect(accountRow(page, target)).toContainText("Administrator");

  const them = await freshBrowser(browser, testInfo);
  await signIn(them, target.email, target.password);
  await expect((await mainNav(them)).getByRole("link", { name: /^Accounts/ })).toBeVisible();

  await act(page, target, "Remove admin", "Yes, remove admin");
  await expect(accountRow(page, target)).toContainText("User");
  await them.goto("/admin/users");
  await expect(them.getByRole("heading", { level: 1 })).toHaveText("Page not found");
  await expect((await mainNav(them)).getByRole("link", { name: "Overview" })).toBeVisible();
  await expect((await mainNav(them)).getByRole("link", { name: /^Accounts/ })).toHaveCount(0);
  await them.context().close();
});

test("a password reset shows a temporary password once, ends the old sessions, and forces a new password", async ({ page, browser }, testInfo) => {
  const target = await account("reset");
  const them = await freshBrowser(browser, testInfo);
  await signIn(them, target.email, target.password);
  await expect(them).toHaveURL("/");

  await page.goto("/admin/users");
  await act(page, target, "Reset password", "Yes, reset password");
  await expect(notice(page)).toContainText(`${target.name}'s password has been reset`);
  const temporary = (await page.getByTestId("temporary-password").innerText()).trim();
  expect(temporary).toMatch(/^[a-z0-9]{5}(-[a-z0-9]{5}){3}$/);
  await expect(notice(page)).toContainText("It is shown only this once.");

  // Shown once: gone after dismissing, and not on the page after a reload.
  await page.getByRole("button", { name: "Done, hide the password" }).click();
  await expect(page.getByTestId("temporary-password")).toHaveCount(0);
  await page.reload();
  expect(await page.locator("body").innerText()).not.toContain(temporary);

  // The old session and the old password no longer work.
  await them.goto("/land");
  await expect(them).toHaveURL(/\/login/);
  await signIn(them, target.email, target.password);
  await expect(them.getByText(REFUSED)).toBeVisible();

  // The temporary password works, but only to choose a new one.
  await signIn(them, target.email, temporary);
  await expect(them).toHaveURL("/account/password");
  await expect(them.getByRole("heading", { level: 1 })).toHaveText("Choose a new password");
  // No navigation at all, and no Menu button to open one, until the new password is chosen.
  await expect(them.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  await expect(them.getByRole("button", { name: "Menu" })).toHaveCount(0);
  for (const path of ["/", "/actions", "/method"]) {
    await them.goto(path);
    await expect(them).toHaveURL("/account/password");
  }

  const newPassword = `new-${target.password}`;
  await them.getByLabel("Temporary password").fill(temporary);
  await them.getByLabel("New password", { exact: true }).fill(newPassword);
  await them.getByLabel("Confirm new password").fill(newPassword);
  await them.getByRole("button", { name: "Change password" }).click();
  await expect(them).toHaveURL("/");
  await expect((await mainNav(them)).getByRole("link", { name: "Overview" })).toBeVisible();
  await them.goto("/actions");
  await expect(them).toHaveURL("/actions");
  await them.context().close();
});

test("anyone signed in can change their own password from the header", async ({ browser }, testInfo) => {
  const me = await account("change");
  const page = await freshBrowser(browser, testInfo);
  await signIn(page, me.email, me.password);
  await openMenuIfNarrow(page);
  await page.getByRole("link", { name: /Change password/ }).click();
  await expect(page).toHaveURL("/account/password");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Change password");

  // A wrong current password is refused.
  await page.getByLabel("Current password").fill("not my password at all");
  await page.getByLabel("New password", { exact: true }).fill("a brand new password");
  await page.getByLabel("Confirm new password").fill("a brand new password");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Your current password is not correct.")).toBeVisible();

  await page.getByLabel("Current password").fill(me.password);
  await page.getByLabel("New password", { exact: true }).fill("a brand new password");
  await page.getByLabel("Confirm new password").fill("a brand new password");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Your password has been changed." })).toBeVisible();
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);

  const other = await freshBrowser(browser, testInfo);
  await signIn(other, me.email, me.password);
  await expect(other.getByText(REFUSED)).toBeVisible();
  await signIn(other, me.email, "a brand new password");
  await expect(other).toHaveURL("/");
  await page.context().close();
  await other.context().close();
});

test.describe("signed in as a user who is not an administrator", () => {
  test.use({ storageState: STORAGE.user });

  test("gets the not-found page at /admin/users, and sees no Administration group", async ({ page }) => {
    await page.goto("/");
    const nav = await mainNav(page);
    await expect(nav.getByRole("link", { name: "Overview" })).toBeVisible();
    await expect(nav.getByRole("link", { name: /^Accounts/ })).toHaveCount(0);
    await expect(nav.getByRole("list", { name: "Administration" })).toHaveCount(0);
    await page.goto("/admin/users");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
    await expect(page.getByText(BANNER, { exact: true })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
  });
});

test("the shared test accounts are never touched by these tests", async () => {
  const rows = await withOwner(async (client) =>
    (await client.query("SELECT email, status, role FROM users WHERE email IN ('e2e-user@example.test', 'e2e-admin@example.test') ORDER BY email")).rows,
  );
  expect(rows).toEqual([
    { email: "e2e-admin@example.test", status: "active", role: "admin" },
    { email: "e2e-user@example.test", status: "active", role: "user" },
  ]);
});
