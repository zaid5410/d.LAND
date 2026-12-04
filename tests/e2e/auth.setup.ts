import { expect, test as setup } from "@playwright/test";
import { newPassword, STORAGE, upsertAccount, type TestAccount } from "./support/accounts";

// Signs in once per run (ticket 21; ARCHITECTURE.md §12.3). Creates an active
// user and an active admin in the test database, signs each in through the
// real login form, and saves the signed-in browser state (storageState) that
// every other journey test starts from.

const ACCOUNTS: { file: string; role: "user" | "admin"; account: TestAccount }[] = [
  { file: STORAGE.user, role: "user", account: { email: "e2e-user@example.test", name: "E2E User", password: newPassword() } },
  { file: STORAGE.admin, role: "admin", account: { email: "e2e-admin@example.test", name: "E2E Admin", password: newPassword() } },
];

for (const { file, role, account } of ACCOUNTS) {
  setup(`sign in as the test ${role}`, async ({ page }) => {
    await upsertAccount(account, { role });
    await page.goto("/login");
    await page.getByLabel("Email address").fill(account.email);
    await page.getByLabel("Password").fill(account.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL("/");
    await expect(page.getByTestId("signed-in-user")).toHaveText(account.name);
    await page.context().storageState({ path: file });
  });
}
