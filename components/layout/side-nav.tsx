"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { isCurrentItem, SIDEBAR_NOTE, type NavGroup } from "@/lib/navigation";
import { NavIcon } from "./nav-icon";

// The sidebar (ticket 27, D23; the Navigation artboard). The server builds the
// groups (lib/navigation.ts), so Administration is only ever sent to
// administrators; this component marks the current page.
//
// In the page (`placement="sidebar"`): hidden below 960 px; from 960 to
// 1199 px only the icons show, each link keeping its label as its accessible
// name and showing it as a tooltip on hover and focus; from 1200 px the full
// sidebar. In the phone drawer (`placement="drawer"`) it always shows labels.

// Tailwind finds classes by reading the source, so each icon-only class
// (960–1199 px) is written out in full here, and used only in the sidebar.
const ICON_ONLY = {
  nav: "min-[960px]:max-[1199px]:w-[72px] min-[960px]:max-[1199px]:px-2.5",
  hide: "min-[960px]:max-[1199px]:sr-only",
  hideBox: "min-[960px]:max-[1199px]:hidden",
  link: "min-[960px]:max-[1199px]:justify-center min-[960px]:max-[1199px]:px-0",
  tooltip: "min-[960px]:max-[1199px]:group-hover:block min-[960px]:max-[1199px]:group-focus-visible:block",
} as const;

export function SideNav({ groups, placement }: { groups: readonly NavGroup[]; placement: "sidebar" | "drawer" }) {
  const pathname = usePathname() ?? "/";
  const sidebar = placement === "sidebar";
  // Esc hides the icon-only tooltips until focus or the pointer moves to another item (WCAG 1.4.13).
  const [tipsHidden, setTipsHidden] = useState(false);
  const iconsOnly = (key: keyof typeof ICON_ONLY) => (sidebar ? ICON_ONLY[key] : "");

  return (
    <nav
      aria-label="Main"
      data-placement={placement}
      onKeyDown={sidebar ? (event) => event.key === "Escape" && setTipsHidden(true) : undefined}
      onFocus={sidebar ? () => setTipsHidden(false) : undefined}
      className={
        sidebar
          ? `hidden w-[248px] flex-none flex-col gap-5 border-r border-line bg-white px-3 py-5 min-[960px]:flex ${ICON_ONLY.nav}`
          : "flex flex-col gap-5 px-3 py-4"
      }
    >
      {groups.map((group) => (
        <div key={group.key} className="flex flex-col gap-0.5">
          <div className={`flex items-center justify-between gap-2 px-3 pb-1.5 ${iconsOnly("hide")}`}>
            <span id={`nav-${placement}-${group.key}`} className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">
              {group.title}
            </span>
            {group.adminOnly && (
              <span className="whitespace-nowrap rounded-[4px] bg-info-soft px-1.5 py-0.5 text-[11px] font-semibold text-info-ink">Admins only</span>
            )}
          </div>
          <ul aria-labelledby={`nav-${placement}-${group.key}`} className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const current = isCurrentItem(item, pathname);
              return (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    aria-current={current ? "page" : undefined}
                    onPointerEnter={sidebar ? () => setTipsHidden(false) : undefined}
                    className={`group relative flex min-h-11 items-center gap-3 rounded-control px-3 text-[15px] no-underline [outline-offset:-3px] ${
                      current
                        ? "bg-teal-wash font-semibold text-teal-ink shadow-[inset_3px_0_0_var(--color-teal)] hover:text-teal-ink"
                        : "font-medium text-ink hover:bg-line-soft hover:text-ink"
                    } ${iconsOnly("link")}`}
                  >
                    <NavIcon name={item.key} />
                    <span className={`flex-1 ${iconsOnly("hide")}`}>{item.label}</span>
                    {item.badge !== null && (
                      // The link's name reads "Land register 40 parcels": the label, the
                      // badge as shown (hidden only from sight between 960 and 1199 px),
                      // then the rest of badgeLabel, which says what the number counts.
                      <span className="flex items-center">
                        <span
                          className={`rounded-full bg-grey-soft px-2 py-0.5 text-xs font-semibold text-body tabular-nums ${iconsOnly("hide")}`}
                        >
                          {item.badge}
                        </span>
                        <span className="sr-only">{item.badgeLabel?.slice(item.badge.length)}</span>
                      </span>
                    )}
                    {sidebar && (
                      // The padding, not a margin, keeps the tooltip touching the link, so
                      // the pointer can move onto it without it disappearing (WCAG 1.4.13).
                      <span
                        aria-hidden="true"
                        data-tooltip
                        className={`absolute left-full top-1/2 z-20 hidden -translate-y-1/2 pl-2 ${tipsHidden ? "" : ICON_ONLY.tooltip}`}
                      >
                        <span className="block whitespace-nowrap rounded-control bg-navy px-2.5 py-1.5 text-[13px] font-semibold text-white shadow-card">
                          {item.label}
                          {item.badge !== null && ` · ${item.badge}`}
                        </span>
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <p className={`mt-auto rounded-[10px] bg-canvas p-3 text-xs leading-[18px] text-muted ${iconsOnly("hideBox")}`}>{SIDEBAR_NOTE}</p>
    </nav>
  );
}
