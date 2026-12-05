"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PASSWORD_CHANGE_PATH } from "@/lib/auth/routes";
import { SignOutButton } from "./sign-out-button";

/** What the header needs to know about the signed-in user. */
export interface HeaderUser {
  name: string;
  /** Shows the "Admin" link (ticket 22). Only a convenience: /admin/* checks the role itself. */
  isAdmin: boolean;
  /** A reset password must be changed first, so the navigation is hidden until then (ticket 22). */
  mustChangePassword: boolean;
}

const NAV = [
  { href: "/", label: "Overview", match: (p: string) => p === "/" },
  {
    href: "/land",
    label: "Land register",
    match: (p: string) => p.startsWith("/land") || p.startsWith("/assessment") || p.startsWith("/scenarios"),
  },
  { href: "/states", label: "By state", match: (p: string) => p.startsWith("/states") },
  { href: "/actions", label: "Action tracker", match: (p: string) => p.startsWith("/actions") },
  { href: "/method", label: "Method & limits", match: (p: string) => p.startsWith("/method") },
];

/** Shown to administrators only (ticket 22). */
const ADMIN_NAV = { href: "/admin/users", label: "Admin", match: (p: string) => p.startsWith("/admin") };

/**
 * The header. Signed in, it shows the navigation (with "Admin" for
 * administrators), the user's name, which links to /account/password, and
 * "Sign out"; signed out (on /login, /signup and /pending) only the product
 * name. A user who must change a reset password sees no navigation.
 */
export function SiteHeader({ user }: { user: HeaderUser | null }) {
  const pathname = usePathname() ?? "/";
  const nav = user?.mustChangePassword ? [] : user?.isAdmin ? [...NAV, ADMIN_NAV] : NAV;
  return (
    <header className="on-dark bg-navy text-white">
      <div className="mx-auto flex min-h-16 max-w-[1200px] flex-wrap items-center gap-x-8 gap-y-2 px-6 py-2">
        <Link href="/" className="flex items-baseline gap-2.5 text-white no-underline hover:text-white">
          <span className="text-[22px] font-bold tracking-tight">d.LAND</span>
          <span className="text-[13px] text-on-dark-muted">Digital Land Architecture Platform</span>
        </Link>
        {user && (
          <>
            <nav aria-label="Main" className="ml-auto flex flex-wrap gap-1">
              {nav.map((item) => {
                const active = item.match(pathname);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={
                      active
                        ? "rounded-control bg-teal px-3.5 py-3 text-[15px] font-semibold text-white no-underline hover:text-white"
                        : "rounded-control px-3.5 py-3 text-[15px] font-medium text-on-dark no-underline hover:bg-navy-600 hover:text-white"
                    }
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
            <div className="flex items-center gap-3">
              <Link
                href={PASSWORD_CHANGE_PATH}
                aria-current={pathname === PASSWORD_CHANGE_PATH ? "page" : undefined}
                className="flex flex-col py-1 text-[15px] leading-tight text-on-dark no-underline hover:text-white"
              >
                <span className="sr-only">Signed in as </span>
                <span data-testid="signed-in-user">{user.name}</span>
                <span className="text-[12px] text-on-dark-muted underline">Change password</span>
              </Link>
              <SignOutButton />
            </div>
          </>
        )}
      </div>
    </header>
  );
}
