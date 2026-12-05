import { expect, type Locator, type Page } from "@playwright/test";

// The app shell (ticket 27): from 960 px the navigation, the user's name and
// "Sign out" are on screen; below 960 px they are in the menu drawer. These
// helpers open the drawer first when the page is that narrow.

/**
 * On a narrow page, opens the menu drawer (or closes it, with `open` false).
 * Retries until the page has loaded enough to respond. Returns whether the
 * page has a Menu button at all.
 */
export async function openMenuIfNarrow(page: Page, open = true): Promise<boolean> {
  const menu = page.getByRole("button", { name: /^(Menu|Close)$/ });
  if (!(await menu.isVisible())) return false;
  const want = String(open);
  await expect(async () => {
    if ((await menu.getAttribute("aria-expanded")) !== want) await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", want, { timeout: 1000 });
  }).toPass();
  return true;
}

/** The main navigation, opening the drawer first on a narrow page. */
export async function mainNav(page: Page): Promise<Locator> {
  await openMenuIfNarrow(page);
  return page.getByRole("navigation", { name: "Main" });
}

/** Clicks "Sign out", in the top bar or the drawer. */
export async function signOut(page: Page): Promise<void> {
  await openMenuIfNarrow(page);
  await page.getByRole("button", { name: "Sign out" }).click();
}
