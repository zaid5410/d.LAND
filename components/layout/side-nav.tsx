"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useState } from "react";
import { isCurrentItem } from "@/lib/nav-current";
import type { NavGroup, NavIcon } from "@/lib/navigation";

// The side navigation (ticket 27, D23; board "Component · Side navigation").
// Its groups come from the server (lib/navigation.ts), so a non-admin never
// receives the Administration group. Two variants:
//
// - "sidebar": beside the page from 960 px. From 1200 px it is 248 px wide with
//   labels; from 960 to 1199 px it narrows to 72 px of icons, and each label
//   becomes a tooltip shown on hover and on keyboard focus. The label stays in
//   the link, so it is always the link's accessible name. Esc hides the
//   tooltip until focus or the pointer moves to another item (WCAG 1.4.13).
// - "drawer": inside the menu drawer below 960 px, always with labels.

const ICON_PATHS: Readonly<Record<NavIcon, string>> = {
  overview: "M3 13h7V3H3zM14 21h7V11h-7zM3 21h7v-4H3zM14 7h7V3h-7z",
  states: "M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15",
  register: "M4 5h16M4 10h16M4 15h16M4 20h10",
  actions: "M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9",
  method: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 8v.01M11 12h1v5h1",
  accounts:
    "M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6a3 3 0 1 0 0 6M22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8",
  ministries: "M3 21h18M5 21V10M19 21V10M9 21v-7M15 21v-7M2 10l10-6 10 6",
};

export type SideNavVariant = "sidebar" | "drawer";

export function SideNav({ groups, variant }: { groups: readonly NavGroup[]; variant: SideNavVariant }) {
  const pathname = usePathname() ?? "/";
  const idPrefix = useId();
  // Esc hides the icon-only sidebar's tooltips until the pointer or focus moves on.
  const [tipsHidden, setTipsHidden] = useState(false);
  const rail = variant === "sidebar";

  return (
    <nav
      aria-label="Main"
      data-variant={variant}
      className={`flex flex-col gap-5 ${rail ? "px-3 py-5 max-sidebar-full:items-center max-sidebar-full:px-2" : "px-3 pb-4 pt-4"}`}
      onKeyDown={rail ? (e) => e.key === "Escape" && setTipsHidden(true) : undefined}
      onFocus={rail ? () => setTipsHidden(false) : undefined}
    >
      {groups.map((group, g) => {
        const headingId = `${idPrefix}-group-${g}`;
        return (
          <div key={group.title} className={`flex flex-col gap-0.5 ${rail ? "max-sidebar-full:w-full" : ""}`}>
            <div
              className={`flex items-center justify-between gap-2 px-3 pb-1.5 ${
                rail ? "max-sidebar-full:sr-only" : ""
              }`}
            >
              <span id={headingId} className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">
                {group.title}
              </span>
              {group.adminOnly && (
                <span className="whitespace-nowrap rounded bg-info-soft px-1.5 py-0.5 text-[11px] font-semibold text-info-ink">
                  Admins only
                </span>
              )}
            </div>
            {/* In the icon-only sidebar a rule separates the groups instead of their titles. */}
            {rail && g > 0 && (
              <span aria-hidden="true" className="mx-auto mb-2 hidden h-px w-8 bg-line max-sidebar-full:block" />
            )}
            <ul aria-labelledby={headingId} className="flex flex-col gap-0.5">
              {group.items.map((item) => {
                const current = isCurrentItem(item, pathname);
                return (
                  <li key={item.href} className="relative">
                    <Link
                      href={item.href}
                      aria-current={current ? "page" : undefined}
                      // Pointing at another item shows its tooltip again after Esc.
                      onPointerEnter={rail ? () => setTipsHidden(false) : undefined}
                      className={`group flex min-h-11 items-center gap-3 rounded-control px-3 text-[15px] no-underline focus-visible:outline-offset-[-3px] ${
                        current
                          ? "bg-teal-wash font-semibold text-teal-ink shadow-[inset_3px_0_0_var(--color-teal)] hover:text-teal-ink"
                          : "font-medium text-ink hover:bg-line-soft hover:text-ink"
                      } ${rail ? "max-sidebar-full:justify-center max-sidebar-full:px-0" : ""}`}
                    >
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
                        <path d={ICON_PATHS[item.icon]} />
                      </svg>
                      <span
                        className={
                          rail
                            ? // From 1200 px a plain label; from 960 to 1199 px a tooltip to the right of the icon.
                              // The padding bridges the gap, so the pointer can move onto the tooltip.
                              `flex-1 max-sidebar-full:pointer-events-none max-sidebar-full:absolute max-sidebar-full:left-full max-sidebar-full:top-1/2 max-sidebar-full:z-50 max-sidebar-full:-translate-y-1/2 max-sidebar-full:pl-2 max-sidebar-full:opacity-0 ${
                                tipsHidden
                                  ? ""
                                  : "max-sidebar-full:group-hover:pointer-events-auto max-sidebar-full:group-hover:opacity-100 max-sidebar-full:group-focus-visible:opacity-100"
                              }`
                            : "flex-1"
                        }
                      >
                        <span
                          className={
                            rail
                              ? "max-sidebar-full:block max-sidebar-full:whitespace-nowrap max-sidebar-full:rounded-control max-sidebar-full:bg-navy max-sidebar-full:px-2.5 max-sidebar-full:py-1.5 max-sidebar-full:text-[13px] max-sidebar-full:font-semibold max-sidebar-full:text-white max-sidebar-full:shadow-card"
                              : undefined
                          }
                        >
                          {item.label}
                        </span>
                      </span>
                      {item.count && (
                        <span
                          className={`rounded-full bg-line-soft px-2 py-0.5 text-xs font-semibold tabular-nums text-body ${
                            rail ? "max-sidebar-full:sr-only" : ""
                          }`}
                        >
                          {item.count.value}
                          {item.count.unitVisible ? (
                            ` ${item.count.unit}`
                          ) : (
                            <span className="sr-only"> {item.count.unit}</span>
                          )}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {rail && (
        <p className="mt-auto rounded-[10px] bg-canvas p-3 text-xs leading-[18px] text-muted max-sidebar-full:hidden">
          Prototype · synthetic data only. Outputs are suggested for review, never decisions.
        </p>
      )}
    </nav>
  );
}
