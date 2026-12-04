"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SignOutButton } from "./sign-out-button";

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

/**
 * The header. Signed in, it shows the navigation, the user's name and "Sign
 * out"; signed out (on /login, /signup and /pending) only the product name.
 */
export function SiteHeader({ user }: { user: { name: string } | null }) {
  const pathname = usePathname() ?? "/";
  return (
    <header className="on-dark bg-navy text-white">
      <div className="mx-auto flex min-h-16 max-w-[1200px] flex-wrap items-center gap-x-8 gap-y-2 px-6 py-2">
        <Link href="/" className="flex items-baseline gap-2.5 text-white no-underline hover:text-white">
          <span className="text-[22px] font-bold tracking-tight">d.LAND</span>
          <span className="text-[13px] text-[#c3cfe2]">Digital Land Architecture Platform</span>
        </Link>
        {user && (
          <>
            <nav aria-label="Main" className="ml-auto flex flex-wrap gap-1">
              {NAV.map((item) => {
                const active = item.match(pathname);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={
                      active
                        ? "rounded-md bg-teal px-3.5 py-3 text-[15px] font-semibold text-white no-underline hover:text-white"
                        : "rounded-md px-3.5 py-3 text-[15px] font-medium text-[#dce4f0] no-underline hover:bg-navy-2 hover:text-white"
                    }
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
            <div className="flex items-center gap-3">
              <span className="text-[15px] text-[#dce4f0]">
                <span className="sr-only">Signed in as </span>
                <span data-testid="signed-in-user">{user.name}</span>
              </span>
              <SignOutButton />
            </div>
          </>
        )}
      </div>
    </header>
  );
}
