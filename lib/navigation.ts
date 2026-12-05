// The app's navigation (ticket 27, D23; ARCHITECTURE.md §10.2).
//
// Four groups: Portfolio, Follow-up, Reference and Administration. The server
// builds them for the signed-in user with `buildNavGroups` and passes the
// result to the sidebar and the menu drawer as props, so the Administration
// group is only ever sent to administrators: it is not in the HTML, the RSC
// payload or any client script for anyone else. For that reason no client
// component imports this module except for its types (tests/navigation.test.ts
// checks); the client decides which item is the current page with
// `isCurrentItem` (lib/nav-current.ts), from the item's own paths.

/** Which icon an item shows. The icon paths live in the side navigation component. */
export type NavIcon = "overview" | "states" | "register" | "actions" | "method" | "accounts" | "ministries";

export interface NavItem {
  href: string;
  label: string;
  icon: NavIcon;
  /**
   * Other path prefixes that belong to this item, so it stays marked as the
   * current page on its sub-pages (a parcel's assessment belongs to the land
   * register).
   */
  alsoCurrentFor: readonly string[];
  /**
   * A small count beside the label: the figure and its unit. The unit is
   * shown ("2 pending") or only read out by screen readers ("40", read as
   * "40 parcels").
   */
  count?: { value: number; unit: string; unitVisible: boolean };
}

export interface NavGroup {
  title: string;
  /** Marked "Admins only" (the Administration group). */
  adminOnly: boolean;
  items: readonly NavItem[];
}

/** Figures shown beside some items. `pendingAccounts` is read for administrators only. */
export interface NavCounts {
  parcels: number | null;
  pendingAccounts: number | null;
}

function parcelCount(value: number | null): NavItem["count"] {
  return value === null ? undefined : { value, unit: value === 1 ? "parcel" : "parcels", unitVisible: false };
}

/**
 * The navigation groups for a signed-in user. Administrators also get the
 * Administration group; everyone else never does.
 */
export function buildNavGroups({ isAdmin, counts }: { isAdmin: boolean; counts: NavCounts }): NavGroup[] {
  const groups: NavGroup[] = [
    {
      title: "Portfolio",
      adminOnly: false,
      items: [
        { href: "/", label: "Overview", icon: "overview", alsoCurrentFor: [] },
        { href: "/states", label: "By state", icon: "states", alsoCurrentFor: [] },
        {
          href: "/land",
          label: "Land register",
          icon: "register",
          alsoCurrentFor: ["/assessment", "/scenarios"],
          count: parcelCount(counts.parcels),
        },
      ],
    },
    {
      title: "Follow-up",
      adminOnly: false,
      items: [{ href: "/actions", label: "Action tracker", icon: "actions", alsoCurrentFor: [] }],
    },
    {
      title: "Reference",
      adminOnly: false,
      items: [{ href: "/method", label: "Method and limits", icon: "method", alsoCurrentFor: [] }],
    },
  ];
  if (isAdmin) {
    const pending = counts.pendingAccounts;
    groups.push({
      title: "Administration",
      adminOnly: true,
      items: [
        {
          href: "/admin/users",
          label: "Accounts",
          icon: "accounts",
          alsoCurrentFor: [],
          // Shown only while accounts are waiting, as "2 pending".
          count: pending ? { value: pending, unit: "pending", unitVisible: true } : undefined,
        },
        { href: "/admin/ministries", label: "Land by ministry", icon: "ministries", alsoCurrentFor: [] },
      ],
    });
  }
  return groups;
}
