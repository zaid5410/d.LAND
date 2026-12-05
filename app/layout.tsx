import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { unstable_rethrow } from "next/navigation";
import { MAIN_ID, PAGE_CONTENT_ID, SideNav, SiteFooter, SyntheticBanner, TopBar, type HeaderUser } from "@/components/layout";
import { describeError } from "@/lib/auth/messages";
import { getCurrentUser } from "@/lib/auth/session";
import { getNavCounts } from "@/lib/db/nav";
import { buildNavGroups, type NavGroup } from "@/lib/navigation";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "d.LAND — Digital Land Architecture Platform", template: "%s · d.LAND" },
  description:
    "d.LAND MVP: an advisory review of synthetic government land parcels. Synthetic demonstration data, not for official decisions.",
  robots: { index: false, follow: false },
};

interface Shell {
  user: HeaderUser | null;
  /** The navigation groups, or null when none is shown (signed out, or a reset password to change). */
  groups: NavGroup[] | null;
}

/**
 * The signed-in user's name and their navigation (ticket 27). The
 * Administration group is built for administrators only, so it is never sent
 * to anyone else. If the database cannot be reached the shell is shown signed
 * out; the page itself then calls requireUser() and shows the error page
 * (§9.5).
 */
async function loadShell(): Promise<Shell> {
  try {
    const user = await getCurrentUser();
    if (!user) return { user: null, groups: null };
    // A reset password must be changed first, so there is no navigation until then (ticket 22).
    if (user.mustChangePassword) return { user: { name: user.name }, groups: null };
    const isAdmin = user.role === "admin";
    const counts = await getNavCounts(isAdmin);
    return { user: { name: user.name }, groups: buildNavGroups({ isAdmin, counts }) };
  } catch (error) {
    // Next.js signals "this page needs the request" by throwing; let it through.
    unstable_rethrow(error);
    console.error(`The app shell could not load the signed-in user: ${describeError(error)}`);
    return { user: null, groups: null };
  }
}

// The app shell (ticket 27, D23; ARCHITECTURE.md §10.2, §11): the synthetic-data
// banner on every page, the top bar, and, from 960 px, the sidebar beside the
// page. Below 960 px the same navigation is in the top bar's menu drawer.
export default async function RootLayout({ children }: LayoutProps<"/">) {
  const { user, groups } = await loadShell();
  return (
    <html lang="en-GB" className={`${inter.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        {/* The sidebar comes before every page's content, so keyboard users can skip it. */}
        <a
          href={`#${MAIN_ID}`}
          className="sr-only rounded-control bg-white px-4 py-2 font-semibold focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50"
        >
          Skip to main content
        </a>
        <SyntheticBanner />
        <TopBar user={user} groups={groups} />
        <div id={PAGE_CONTENT_ID} className="flex flex-1">
          {groups && (
            <div className="hidden flex-none border-r border-line bg-white sidebar:block sidebar:w-[72px] sidebar-full:w-[248px]">
              <div className="sticky top-0 flex max-h-dvh min-h-[min(100dvh,640px)] flex-col sidebar-full:overflow-y-auto">
                <SideNav groups={groups} variant="sidebar" />
              </div>
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex flex-1 flex-col">{children}</div>
            <SiteFooter />
          </div>
        </div>
      </body>
    </html>
  );
}
