import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-white">
      <div className="mx-auto flex max-w-[1200px] flex-wrap justify-between gap-2 px-6 py-4 text-[13px] text-subtle">
        <span>
          d.LAND prototype · LEADERISE-PRESTIJ CPS-SC 2026 · Synthetic data only · Suggestions are
          advisory and never approvals
        </span>
        <Link href="/method">Method &amp; limits</Link>
      </div>
    </footer>
  );
}
