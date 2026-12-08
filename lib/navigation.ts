// The app's navigation (ticket 27, D23; ARCHITECTURE.md §10.2).
//
// The sidebar has four groups. Administration is for administrators only: it
// is left out on the server for everyone else, so it never reaches their HTML.
// Pure and serialisable, so the server builds the groups and the client
// sidebar only marks the current page.

/** The element the layout wraps the sidebar, page and footer in; made inert while the phone menu is open. */
export const APP_BODY_ID = "app-body";

/** The note at the foot of the sidebar. */
export const SIDEBAR_NOTE = "Prototype · synthetic data only. Outputs are suggested for review, never decisions.";

/** One link in the sidebar. */
export interface NavItem {
  /** Stable key, also the icon's name. */
  key: NavKey;
  label: string;
  href: string;
  /**
   * Paths this item is the current page for: the item is current when the
   * path equals one of these, or starts with one followed by "/".
   */
  paths: readonly string[];
  /** A short count shown beside the label, such as "40" or "2 pending". Null for none. */
  badge: string | null;
  /**
   * The badge as it is read out, such as "40 parcels". It starts with the badge
   * itself, so the link's name contains its visible text (WCAG 2.5.3). Null for none.
   */
  badgeLabel: string | null;
}

export interface NavGroup {
  key: "portfolio" | "follow-up" | "reference" | "administration";
  title: string;
  /** Marks the group "Admins only" in the sidebar. */
  adminOnly: boolean;
  items: NavItem[];
}

export type NavKey = "overview" | "states" | "register" | "actions" | "method" | "accounts" | "parcels" | "ministries" | "content" | "changes";

/** The counts the sidebar shows. `pendingAccounts` is null for anyone who is not an administrator. */
export interface NavCounts {
  parcels: number | null;
  pendingAccounts: number | null;
}

function item(key: NavKey, label: string, href: string, paths: readonly string[]): NavItem {
  return { key, label, href, paths, badge: null, badgeLabel: null };
}

/**
 * The sidebar's groups for one user. Administration is included only when
 * `isAdmin` is true. Counts that are known become badges: the parcel count on
 * Land register, and the number of accounts waiting for activation on
 * Accounts (shown only when there is at least one).
 */
export function buildNavGroups(isAdmin: boolean, counts: NavCounts = { parcels: null, pendingAccounts: null }): NavGroup[] {
  const register = item("register", "Land register", "/land", ["/land", "/assessment", "/scenarios"]);
  if (counts.parcels !== null) {
    register.badge = String(counts.parcels);
    register.badgeLabel = `${counts.parcels} ${counts.parcels === 1 ? "parcel" : "parcels"}`;
  }

  const groups: NavGroup[] = [
    {
      key: "portfolio",
      title: "Portfolio",
      adminOnly: false,
      items: [item("overview", "Overview", "/", []), item("states", "By state", "/states", ["/states"]), register],
    },
    { key: "follow-up", title: "Follow-up", adminOnly: false, items: [item("actions", "Action tracker", "/actions", ["/actions"])] },
    { key: "reference", title: "Reference", adminOnly: false, items: [item("method", "Method and limits", "/method", ["/method"])] },
  ];

  if (isAdmin) {
    const accounts = item("accounts", "Accounts", "/admin/users", ["/admin/users"]);
    if (counts.pendingAccounts !== null && counts.pendingAccounts > 0) {
      accounts.badge = `${counts.pendingAccounts} pending`;
      accounts.badgeLabel = `${counts.pendingAccounts} pending activation`;
    }
    groups.push({
      key: "administration",
      title: "Administration",
      adminOnly: true,
      items: [
        accounts,
        // Add, archive and restore parcels; a parcel's edit page is below it (ticket 39).
        item("parcels", "Parcels", "/admin/parcels", ["/admin/parcels"]),
        item("ministries", "Land by ministry", "/admin/ministries", ["/admin/ministries"]),
        // The banner's second sentence, the figure notes and areas, and the Method points (ticket 40).
        item("content", "Content", "/admin/content", ["/admin/content"]),
        // Every change made in the app, newest first, with filters (ticket 41).
        item("changes", "Recent changes", "/admin/changes", ["/admin/changes"]),
      ],
    });
  }
  return groups;
}

/**
 * Whether `item` is the current page at `pathname`. Overview is current on "/"
 * only; every other item on its own paths and the pages below them, so a
 * parcel's assessment and scenarios mark Land register.
 */
export function isCurrentItem(item: Pick<NavItem, "href" | "paths">, pathname: string): boolean {
  if (item.href === "/") return pathname === "/";
  return item.paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
