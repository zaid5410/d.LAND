"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { PASSWORD_CHANGE_PATH } from "@/lib/auth/routes";
import type { NavGroup } from "@/lib/navigation";
import { ParcelSearch } from "./parcel-search";
import { SideNav } from "./side-nav";
import { SignOutButton } from "./sign-out-button";

// The top bar (ticket 27, D23; board "Component · Banner and top bar").
//
// - From 960 px: the product name, "Find a parcel", the signed-in user's name
//   (a link to change the password) and "Sign out". The navigation is the
//   sidebar beside the page (app/layout.tsx).
// - Below 960 px: a Menu button and the product name. The button opens a
//   drawer with "Find a parcel" first, then the same navigation groups, then
//   the user's name and "Sign out". While it is open, focus stays in the
//   button and the drawer, the rest of the page is inert, and Esc closes it;
//   focus then returns to the button.
//
// Signed out (on /login, /signup and /pending) it shows only the product name.
// A user who must change a reset password gets no navigation and no search,
// only their name and "Sign out" (ticket 22).

/** What the top bar needs to know about the signed-in user. */
export interface HeaderUser {
  name: string;
}

/** The element that holds everything below the top bar; inert while the drawer is open. */
export const PAGE_CONTENT_ID = "page-content";

const DRAWER_ID = "site-drawer";
const WIDE_QUERY = "(min-width: 60rem)";
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function UserLink({ user, current, tone }: { user: HeaderUser; current: boolean; tone: "dark" | "light" }) {
  return (
    <Link
      href={PASSWORD_CHANGE_PATH}
      aria-current={current ? "page" : undefined}
      className={
        tone === "dark"
          ? "flex flex-col py-1 text-sm leading-tight no-underline"
          : "flex flex-col py-1 text-sm leading-tight text-ink no-underline hover:text-ink"
      }
    >
      <span className="sr-only">Signed in as </span>
      <span
        data-testid={tone === "dark" ? "signed-in-user" : undefined}
        className={tone === "dark" ? "font-semibold text-white" : "font-semibold"}
      >
        {user.name}
      </span>
      <span className={tone === "dark" ? "text-xs text-on-dark-muted underline" : "text-xs text-teal underline"}>
        Change password
      </span>
    </Link>
  );
}

export function TopBar({ user, groups }: { user: HeaderUser | null; groups: readonly NavGroup[] | null }) {
  const pathname = usePathname() ?? "/";
  // The page the drawer was opened on. The drawer is open only while that
  // page is shown, so going to another page in any way (a link, the search,
  // the Back button) closes it.
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === pathname;
  const menuButton = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLDivElement>(null);
  const drawerSearch = useRef<HTMLInputElement>(null);
  const hasNav = user !== null && groups !== null;

  /** Closes the drawer. Focus goes back to the Menu button unless the drawer closed because the page widened. */
  const close = useCallback((returnFocus: boolean) => {
    setOpenedOn(null);
    if (returnFocus) menuButton.current?.focus();
  }, []);

  // Opening moves focus to the search field, which comes first.
  useEffect(() => {
    if (open) drawerSearch.current?.focus();
  }, [open]);

  // While open: the page behind is inert, Esc closes, and Tab stays in the button and the drawer.
  useEffect(() => {
    if (!open) return;
    const content = document.getElementById(PAGE_CONTENT_ID);
    content?.setAttribute("inert", "");

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close(true);
        return;
      }
      if (event.key !== "Tab") return;
      const stops = [
        menuButton.current,
        ...Array.from(drawer.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []),
      ].filter((el): el is HTMLElement => el !== null && el.offsetParent !== null);
      if (stops.length === 0) return;
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey
        ? at <= 0
          ? stops.length - 1
          : at - 1
        : at === -1 || at === stops.length - 1
          ? 0
          : at + 1;
      event.preventDefault();
      stops[next]!.focus();
    }
    document.addEventListener("keydown", onKeyDown);

    // The drawer is for narrow screens only: widening the window closes it.
    const wide = window.matchMedia(WIDE_QUERY);
    const onWide = () => wide.matches && close(false);
    wide.addEventListener("change", onWide);

    return () => {
      content?.removeAttribute("inert");
      document.removeEventListener("keydown", onKeyDown);
      wide.removeEventListener("change", onWide);
    };
  }, [open, close]);

  return (
    <header className="relative">
      <div className="on-dark flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 bg-navy px-5 py-2.5 text-white">
        {hasNav && (
          <button
            ref={menuButton}
            type="button"
            aria-expanded={open}
            aria-controls={DRAWER_ID}
            onClick={() => (open ? close(true) : setOpenedOn(pathname))}
            className="flex min-h-11 items-center gap-2 rounded-control border border-on-dark-muted px-3 text-[15px] font-semibold text-white hover:bg-navy-600 sidebar:hidden"
          >
            <svg
              aria-hidden="true"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d={open ? "M6 6l12 12M18 6L6 18" : "M4 7h16M4 12h16M4 17h16"} />
            </svg>
            {open ? "Close" : "Menu"}
          </button>
        )}
        <Link href="/" className="flex items-baseline gap-2.5 text-white no-underline hover:text-white">
          <span className="text-[22px] font-bold tracking-tight">d.LAND</span>
          <span className={`text-[13px] text-on-dark-muted ${hasNav ? "max-sidebar:hidden" : ""}`}>
            Digital Land Architecture Platform
          </span>
        </Link>
        {hasNav && (
          <ParcelSearch id="find-parcel" tone="dark" className="ml-auto hidden flex-[0_1_340px] sidebar:block" />
        )}
        {user && (
          <div className={`items-center gap-3 ${hasNav ? "hidden sidebar:flex" : "ml-auto flex"}`}>
            <UserLink user={user} current={pathname === PASSWORD_CHANGE_PATH} tone="dark" />
            <SignOutButton />
          </div>
        )}
      </div>

      {hasNav && (
        <div
          ref={drawer}
          id={DRAWER_ID}
          hidden={!open}
          className="absolute inset-x-0 top-full z-40 border-b border-line bg-white text-ink shadow-drawer sidebar:hidden"
          onClick={(event) => {
            // Choosing a link closes the drawer, even when it is the page already open.
            if ((event.target as Element).closest("a")) close(true);
          }}
        >
          <ParcelSearch
            ref={drawerSearch}
            id="find-parcel-menu"
            tone="light"
            className="px-4 pt-4"
            onSubmit={() => close(true)}
          />
          <SideNav groups={groups} variant="drawer" />
          <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3.5">
            <UserLink user={user} current={pathname === PASSWORD_CHANGE_PATH} tone="light" />
            <SignOutButton tone="light" />
          </div>
        </div>
      )}
    </header>
  );
}
