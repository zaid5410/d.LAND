"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * The site footer. Its link goes to the method page, or back to the overview
 * when the method page is already open (as on the Method artboard), so it never
 * links to the page it is on.
 */
export function SiteFooter() {
  const onMethod = usePathname() === "/method";
  return (
    <footer className="border-t border-line bg-white">
      <div className="mx-auto flex max-w-[1100px] flex-wrap justify-between gap-2 px-4 sm:px-6 py-4 text-[13px] text-muted">
        <span>
          d.LAND prototype · LEADERISE-PRESTIJ CPS-SC 2026 · Synthetic data only · Suggestions are
          advisory and never approvals
        </span>
        {onMethod ? <Link href="/">Back to overview</Link> : <Link href="/method">Method &amp; limits</Link>}
      </div>
    </footer>
  );
}
