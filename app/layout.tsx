import type { Metadata } from "next";
import { Inter } from "next/font/google";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "d.LAND — Digital Land Architecture Platform", template: "%s · d.LAND" },
  description:
    "Clickable mockup of the d.LAND MVP: synthetic demonstration data, not for official decisions.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB" className={`${inter.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <div
          role="note"
          className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 border-b border-amber-line bg-amber-soft px-6 py-2.5 text-center text-sm text-amber-ink"
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
            <path d="M12 9v4" />
            <path d="M12 17h.01" />
          </svg>
          <strong>Synthetic demonstration data — not for official decisions.</strong>
          <span>Clickable mockup: filters, tabs and edits are not functional yet.</span>
        </div>
        <SiteHeader />
        <div className="flex flex-1 flex-col">{children}</div>
        <footer className="border-t border-line bg-white">
          <div className="mx-auto flex max-w-[1200px] flex-wrap justify-between gap-2 px-6 py-4 text-[13px] text-subtle">
            <span>
              d.LAND prototype · LEADERISE-PRESTIJ CPS-SC 2026 · Synthetic data only · Suggestions are
              advisory and never approvals
            </span>
            <Link href="/method">Method &amp; limits</Link>
          </div>
        </footer>
      </body>
    </html>
  );
}
