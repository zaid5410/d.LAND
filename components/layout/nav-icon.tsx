import type { NavKey } from "@/lib/navigation";

// Sidebar icons (ticket 27; the Navigation artboard). Decorative: every link
// has its label as its accessible name.

const PATHS: Readonly<Record<NavKey, string>> = {
  overview: "M3 13h7V3H3zM14 21h7V11h-7zM3 21h7v-4H3zM14 7h7V3h-7z",
  states: "M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15",
  register: "M4 5h16M4 10h16M4 15h16M4 20h10",
  actions: "M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9",
  method: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 8v.01M11 12h1v5h1",
  accounts:
    "M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6a3 3 0 1 0 0 6M22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8",
  parcels: "M4 4h16v16H4zM4 12h16M12 4v16M15 15.5h2.5",
  ministries: "M3 21h18M5 21V10M19 21V10M9 21v-7M15 21v-7M2 10l10-6 10 6",
  // A page with a pen: the editable wording and figures (ticket 40).
  // A clock with a back arrow: the log of changes (ticket 41).
  changes: "M3 12a9 9 0 1 0 3-6.7M3 4v4h4M12 7v5l3 2",
  content: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h5M8 17h3M15.5 17.5l4-4 1.5 1.5-4 4H15.5z",
};

export function NavIcon({ name }: { name: NavKey }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="flex-none"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
