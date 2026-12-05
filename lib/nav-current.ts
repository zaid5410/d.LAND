import type { NavItem } from "./navigation";

// Which navigation item is the current page (ticket 27). Used by the sidebar
// and the menu drawer in the browser. It holds no item of its own: the items
// come from the server (lib/navigation.ts), so no client script names a page
// the user cannot open.

/** Whether `pathname` is `prefix` or a page below it. "/" matches only itself. */
function underPath(pathname: string, prefix: string): boolean {
  if (prefix === "/") return pathname === "/";
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Whether `item` is the page at `pathname`, or the section it belongs to. */
export function isCurrentItem(item: Pick<NavItem, "href" | "alsoCurrentFor">, pathname: string): boolean {
  return underPath(pathname, item.href) || item.alsoCurrentFor.some((prefix) => underPath(pathname, prefix));
}
