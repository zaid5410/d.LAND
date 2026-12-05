import { expect, type Locator, type Page } from "@playwright/test";

// The main navigation (ticket 27, D23). From 960 px it is the sidebar; below
// 960 px it is in the drawer the Menu button opens. These helpers open the
// drawer when the page is narrow, so a journey test works at both widths.

/** Below this width the sidebar is replaced by the Menu button and drawer. */
export const DRAWER_BELOW = 960;

export function isNarrow(page: Page): boolean {
  return (page.viewportSize()?.width ?? 1280) < DRAWER_BELOW;
}

/** Opens the menu drawer if the page is narrow and it is not open yet. */
export async function openMenuIfNarrow(page: Page): Promise<void> {
  if (!isNarrow(page)) return;
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  const close = page.getByRole("button", { name: "Close", exact: true });
  // Wait for the signed-in top bar, then open the drawer. The click is retried
  // in case it lands before the page's JavaScript has loaded.
  await expect(menu.or(close)).toBeVisible();
  await expect(async () => {
    if (await close.isVisible()) return;
    await menu.click();
    await expect(close).toHaveAttribute("aria-expanded", "true", { timeout: 1_000 });
  }).toPass();
}

/** The main navigation, as the user sees it at this width. */
export async function mainNav(page: Page): Promise<Locator> {
  await openMenuIfNarrow(page);
  return page.getByRole("navigation", { name: "Main" });
}

/** Clicks "Sign out", in the top bar or, when narrow, in the menu drawer. */
export async function clickSignOut(page: Page): Promise<void> {
  await openMenuIfNarrow(page);
  await page.getByRole("button", { name: "Sign out" }).click();
}
