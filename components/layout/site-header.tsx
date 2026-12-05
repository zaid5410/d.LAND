"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { PASSWORD_CHANGE_PATH } from "@/lib/auth/routes";
import { APP_BODY_ID, type NavGroup } from "@/lib/navigation";
import { FindParcelForm } from "./find-parcel-form";
import { SideNav } from "./side-nav";
import { SignOutButton } from "./sign-out-button";

/** What the top bar needs to know about the signed-in user. */
export interface HeaderUser {
  name: string;
  /** A reset password must be changed first, so there is no navigation or search until then (ticket 22). */
  mustChangePassword: boolean;
}

const DRAWER_ID = "nav-drawer";
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The top bar (ticket 27, D23; the TopBar artboard), on navy below the
 * synthetic-data banner. Signed in, from 960 px it shows "Find a parcel", the
 * user's name (a link to change their password) and "Sign out"; below 960 px a
 * Menu button opens a drawer with the search first, then the same navigation
 * groups as the sidebar, then the user. Signed out (on /login, /signup and
 * /pending) it shows only the product name. A user who must change a reset
 * password gets no navigation and no search (`groups` is null).
 *
 * While the drawer is open, focus moves to its search box, Tab stays inside the
 * top bar (the Menu button, now "Close", and the drawer), the rest of the page
 * is inert, and Esc, Close or a tap outside closes it, returning focus to the
 * button. It is a disclosure, not a dialog, so the Close button outside it
 * stays reachable by screen readers.
 */
export function SiteHeader({ user, groups }: { user: HeaderUser | null; groups: readonly NavGroup[] | null }) {
  const pathname = usePathname() ?? "/";
  const headerRef = useRef<HTMLElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // The drawer is open on the page it was opened on, so going to another page closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = groups !== null && openOn === pathname;

  const close = useCallback((returnFocus: boolean) => {
    setOpenOn(null);
    if (returnFocus) buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const body = document.getElementById(APP_BODY_ID);
    if (body) body.inert = true;
    headerRef.current?.querySelector<HTMLInputElement>(`#${DRAWER_ID} input`)?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close(true);
        return;
      }
      if (event.key !== "Tab" || !headerRef.current) return;
      const items = Array.from(headerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      const first = items[0];
      const last = items.at(-1);
      if (!first || !last) return;
      const active = document.activeElement;
      if (!headerRef.current.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    // From 960 px the sidebar is back, so the drawer closes itself.
    const wide = window.matchMedia("(min-width: 960px)");
    const onWide = () => {
      if (wide.matches) close(false);
    };
    document.addEventListener("keydown", onKeyDown);
    wide.addEventListener("change", onWide);
    return () => {
      if (body) body.inert = false;
      document.removeEventListener("keydown", onKeyDown);
      wide.removeEventListener("change", onWide);
    };
  }, [open, close]);

  // A search from the drawer closes it once the search form has started the
  // navigation (closing it during the submit would remove the form first). A
  // search can land on the page already open, such as /land?q=…, so the change
  // of page alone would not close it. Sign-out is left alone: it goes to /login.
  const onDrawerSubmit = (event: FormEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).getAttribute("role") === "search") setTimeout(() => close(false), 0);
  };

  // Following a link in the drawer closes it, even one to the page already open.
  const onDrawerClick = (event: MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("a")) close(false);
  };

  const userLink = (tone: "dark" | "light") =>
    user && (
      <Link
        href={PASSWORD_CHANGE_PATH}
        aria-current={pathname === PASSWORD_CHANGE_PATH ? "page" : undefined}
        className={
          tone === "dark"
            ? "flex flex-col py-1 text-[15px] leading-tight text-on-dark no-underline hover:text-white"
            : "flex flex-col py-1 text-[15px] leading-tight text-ink no-underline hover:text-ink"
        }
      >
        <span className="sr-only">Signed in as </span>
        {tone === "dark" ? (
          <span data-testid="signed-in-user" className="font-semibold">
            {user.name}
          </span>
        ) : (
          <span className="font-semibold">{user.name}</span>
        )}
        <span className={`text-[13px] underline ${tone === "dark" ? "text-on-dark-muted" : "text-teal"}`}>Change password</span>
      </Link>
    );

  return (
    <>
      <header ref={headerRef} className="relative z-40 bg-navy text-white">
        <div className="on-dark flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 px-5 py-2.5">
          {groups && (
            <button
              ref={buttonRef}
              type="button"
              aria-expanded={open}
              aria-controls={DRAWER_ID}
              onClick={() => (open ? close(true) : setOpenOn(pathname))}
              className="flex min-h-11 items-center gap-2 rounded-control border border-navy-600 px-3 text-[15px] font-semibold text-white hover:bg-navy-600 min-[960px]:hidden"
            >
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d={open ? "M6 6l12 12M18 6L6 18" : "M4 7h16M4 12h16M4 17h16"} />
              </svg>
              {open ? "Close" : "Menu"}
            </button>
          )}
          <Link href="/" className="flex items-baseline gap-2.5 text-white no-underline hover:text-white">
            <span className="text-[22px] font-bold tracking-tight">d.LAND</span>
            <span className={`text-[13px] text-on-dark-muted ${groups ? "hidden min-[960px]:inline" : ""}`}>
              Digital Land Architecture Platform
            </span>
          </Link>
          {user && (
            <div className={`ml-auto flex-wrap items-center justify-end gap-x-4 gap-y-2 ${groups ? "hidden min-[960px]:flex min-[960px]:flex-1" : "flex"}`}>
              {groups && <FindParcelForm id="find-parcel" tone="dark" />}
              <div className="flex items-center gap-3">
                {userLink("dark")}
                <SignOutButton />
              </div>
            </div>
          )}
        </div>
        {open && groups && (
          <div
            id={DRAWER_ID}
            onClick={onDrawerClick}
            onSubmit={onDrawerSubmit}
            className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-line bg-white text-ink shadow-[0_12px_24px_rgb(16_24_40/0.18)]"
          >
            <div className="px-4 pt-4">
              <FindParcelForm id="find-parcel-menu" tone="light" />
            </div>
            <SideNav groups={groups} placement="drawer" />
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3.5">
              {userLink("light")}
              <SignOutButton tone="light" />
            </div>
          </div>
        )}
      </header>
      {open && (
        <div aria-hidden="true" onClick={() => close(true)} className="fixed inset-0 z-30 bg-ink/40" />
      )}
    </>
  );
}
