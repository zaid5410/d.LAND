import { expect, type Locator } from "@playwright/test";

/**
 * Waits until React has hydrated the element, so typing into it or clicking
 * it is handled. A key press before then goes into the server HTML and is
 * never seen by the page's code (as in map.spec.ts and overview.spec.ts).
 */
export async function hydrated(element: Locator): Promise<void> {
  await expect
    .poll(() => element.evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps"))))
    .toBe(true);
}
