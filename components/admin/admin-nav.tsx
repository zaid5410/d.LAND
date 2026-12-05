"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// The pages under "Admin" (tickets 22 and 24). Shown at the top of every admin
// page, which only administrators can open (requireAdmin()); the header's
// "Admin" link opens the first of them.

export const ADMIN_PAGES = [
  { href: "/admin/users", label: "Accounts" },
  { href: "/admin/ministries", label: "Land by ministry" },
] as const;

export function AdminNav() {
  const pathname = usePathname() ?? "";
  return (
    <nav aria-label="Admin" className="flex flex-wrap gap-2 border-b border-line pb-3">
      {ADMIN_PAGES.map((page) => {
        const active = pathname === page.href || pathname.startsWith(`${page.href}/`);
        return (
          <Link
            key={page.href}
            href={page.href}
            aria-current={active ? "page" : undefined}
            className={
              active
                ? "rounded-control bg-navy px-3.5 py-2.5 text-[15px] font-semibold text-white no-underline hover:text-white"
                : "rounded-control border border-line bg-white px-3.5 py-2.5 text-[15px] font-medium text-navy no-underline hover:bg-info-soft"
            }
          >
            {page.label}
          </Link>
        );
      })}
    </nav>
  );
}
