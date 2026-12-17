import { expect, test, type Page } from "@playwright/test";
import { deleteAccounts, uniqueAccount, upsertAccount, withOwner, type TestAccount } from "./support/accounts";
import { clickSignOut } from "./support/nav";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Sign-up, sign-in, sign-out and route protection (ticket 21; ARCHITECTURE.md
// §10.6, §12.3). Runs at 1280 px and 360 px. Every test starts signed out and
// makes its own accounts, so none of them changes the shared test user.

test.use({ storageState: { cookies: [], origins: [] } });

const BANNER = "Synthetic demonstration data — not for official decisions.";
const REFUSED = "Email or password is incorrect.";

const PROTECTED = ["/", "/land", "/assessment/DL-SEL-001", "/scenarios/DL-SEL-001", "/states", "/actions", "/method", "/admin/users", "/admin/ministries", "/no-such-page"];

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

/** Submits the sign-in form, and waits for the server's answer to this attempt. */
async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/login"),
    page.getByRole("button", { name: "Sign in" }).click(),
  ]);
  // Wait for the whole reply, not only its headers. Next.js can send a Server
  // Action's headers before the action has finished, so a next attempt could
  // start while this one's failed sign-in was still being recorded, and a right
  // password could then get in before the lock was set.
  await response.finished();
}

/** The sign-in form's error. (Next.js's route announcer is also an alert.) */
const formError = (page: Page) => page.getByRole("form", { name: "Sign in" }).getByRole("alert");

async function expectPublicPage(page: Page, heading: string) {
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  await expect(page.getByText(BANNER, { exact: true })).toBeVisible();
  await expect(page.locator("h1")).toHaveCount(1);
  // Signed out, the header has no navigation and no user.
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  expect(await page.locator("body").innerText()).not.toMatch(BANNED);
}

async function sessionCount(email: string): Promise<number> {
  return withOwner(async (client) => {
    const { rows } = await client.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = $1",
      [email],
    );
    return rows[0]!.n;
  });
}

for (const path of PROTECTED) {
  test(`signed out, ${path} redirects to the sign-in page`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(path === "/" ? "/login" : `/login?next=${encodeURIComponent(path)}`);
    await expectPublicPage(page, "Sign in");
  });
}

test("after sign-in, returns to the page that was asked for, with its filters", async ({ page }) => {
  const user = await account("return");
  await page.goto("/land?state=Selangor");
  await expect(page).toHaveURL("/login?next=%2Fland%3Fstate%3DSelangor");
  await signIn(page, user.email, user.password);
  await expect(page).toHaveURL("/land?state=Selangor");
  await expect(page.getByRole("heading", { level: 1, name: "Land register" })).toBeVisible();
  await expect(page.getByTestId("signed-in-user")).toHaveText(user.name);
});

test("sign-in never redirects to another site", async ({ page }) => {
  const user = await account("offsite");
  await page.goto(`/login?next=${encodeURIComponent("//evil.example/land")}`);
  await signIn(page, user.email, user.password);
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
});

test("the public pages show the banner and no data, and pass the banned-word check", async ({ page }) => {
  for (const [path, heading] of [
    ["/login", "Sign in"],
    ["/signup", "Request an account"],
    ["/pending", "Waiting for activation"],
  ] as const) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    expect(response?.headers()["content-security-policy"]).toContain("default-src 'self'");
    await expectPublicPage(page, heading);
  }
  await expect(page.getByText("Your account is waiting for an administrator to activate it.")).toBeVisible();
});

test("sign-up creates a pending account that cannot see any data until it is activated", async ({ page }) => {
  const user = uniqueAccount("signup");
  created.push(user.email);

  await page.goto("/signup");
  await page.getByLabel("Full name").fill(user.name);
  await page.getByLabel("Email address").fill(user.email.toUpperCase());
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByLabel("Confirm password").fill(user.password);
  await page.getByRole("button", { name: "Request account" }).click();

  await expect(page).toHaveURL("/pending");
  await expectPublicPage(page, "Waiting for activation");
  const stored = await withOwner(async (client) => (await client.query("SELECT role, status FROM users WHERE email = $1", [user.email])).rows);
  expect(stored).toEqual([{ role: "user", status: "pending" }]);

  // Pending: signing in with the right password shows /pending, without a session.
  await page.goto("/login?next=%2Fland");
  await signIn(page, user.email, user.password);
  await expect(page).toHaveURL("/pending");
  expect(await sessionCount(user.email)).toBe(0);
  await page.goto("/land");
  await expect(page).toHaveURL("/login?next=%2Fland");

  // Once activated (npm run user:activate until ticket 22), it can sign in.
  await withOwner((client) => client.query("UPDATE users SET status = 'active', activated_at = now() WHERE email = $1", [user.email]));
  await signIn(page, user.email, user.password);
  await expect(page).toHaveURL("/land");
});

test("sign-up shows each problem by its field, keeps the name and email, and never the passwords", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Full name").fill("Aisha Rahman");
  await page.getByLabel("Email address").fill("aisha@example.test");
  await page.getByLabel("Password", { exact: true }).fill("too-short");
  await page.getByLabel("Confirm password").fill("does-not-match");
  await page.getByRole("button", { name: "Request account" }).click();

  await expect(page.getByLabel("Password", { exact: true })).toHaveAccessibleDescription(
    "12 to 128 characters. Your password must be at least 12 characters.",
  );
  await expect(page.getByLabel("Confirm password")).toHaveAccessibleDescription("The passwords do not match.");
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Full name")).toHaveValue("Aisha Rahman");
  await expect(page.getByLabel("Email address")).toHaveValue("aisha@example.test");
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Confirm password")).toHaveValue("");
  expect(await page.content()).not.toContain("too-short");
  await expect(page).toHaveURL("/signup");
});

test("sign-in gives the same message for an unknown email, a wrong password, a locked and a disabled account", async ({ page }) => {
  const user = await account("errors");
  const disabled = await account("disabled", { status: "disabled" });
  await page.goto("/login");

  const attempts: [string, string, string][] = [
    ["an unknown email", "nobody-here@example.test", user.password],
    ["a wrong password", user.email, "not the right password"],
    ["a disabled account", disabled.email, disabled.password],
  ];
  for (const [label, email, password] of attempts) {
    await signIn(page, email, password);
    await expect(formError(page), label).toHaveText(REFUSED);
    await expect(page).toHaveURL("/login");
    // The email is kept; the password is not.
    await expect(page.getByLabel("Email address")).toHaveValue(email);
    await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
  }

  // Four more wrong passwords (five in a row) lock the account for 15 minutes...
  for (let i = 0; i < 4; i++) {
    await signIn(page, user.email, "not the right password");
    await expect(formError(page)).toHaveText(REFUSED);
  }
  // ...so even the right password now gives the same message.
  await signIn(page, user.email, user.password);
  await expect(formError(page)).toHaveText(REFUSED);
  await expect(page).toHaveURL("/login");
  expect(await sessionCount(user.email)).toBe(0);
  expect(await sessionCount(disabled.email)).toBe(0);
});

test("sign-out ends the session in the database, not only in the browser", async ({ page, context }) => {
  const user = await account("signout");
  await page.goto("/login");
  await signIn(page, user.email, user.password);
  await expect(page).toHaveURL("/");
  await expect(page.getByTestId("signed-in-user")).toHaveText(user.name);
  expect(await sessionCount(user.email)).toBe(1);

  const [session] = (await context.cookies()).filter((c) => c.name === "dland_session");
  expect(session).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });

  await clickSignOut(page);
  await expect(page).toHaveURL("/login");
  await expectPublicPage(page, "Sign in");
  expect(await sessionCount(user.email)).toBe(0);
  expect((await context.cookies()).filter((c) => c.name === "dland_session")).toEqual([]);

  // A copy of the old cookie no longer works: the server refuses it.
  await context.addCookies([session!]);
  await page.goto("/actions");
  await expect(page).toHaveURL("/login?next=%2Factions");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
});

test("no password, password hash or session token reaches the page", async ({ page, context }) => {
  const user = await account("leak");
  await page.goto("/login");
  await signIn(page, user.email, user.password);
  await expect(page).toHaveURL("/");
  const token = (await context.cookies()).find((c) => c.name === "dland_session")!.value;

  for (const path of ["/", "/land", "/actions", "/method"]) {
    await page.goto(path);
    const html = await page.content();
    expect(html, path).not.toContain(user.password);
    expect(html, path).not.toContain(token);
    expect(html, path).not.toMatch(/scrypt\$/);
    expect(await page.evaluate(() => document.cookie), path).not.toContain(token);
  }
});

test("a signed-in user who opens the sign-in or sign-up page goes on to the app", async ({ page }) => {
  const user = await account("already");
  await page.goto("/login");
  await signIn(page, user.email, user.password);
  await expect(page).toHaveURL("/");
  await page.goto("/login?next=%2Fmethod");
  await expect(page).toHaveURL("/method");
  await page.goto("/signup");
  await expect(page).toHaveURL("/");
});
