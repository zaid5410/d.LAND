import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { unstable_rethrow } from "next/navigation";
import { MAIN_ID, SideNav, SiteFooter, SiteHeader, SyntheticBanner, type HeaderUser } from "@/components/layout";
import { BANNER_LEARNING_NOTE } from "@/components/layout/synthetic-banner";
import { describeError } from "@/lib/auth/messages";
import { getCurrentUser } from "@/lib/auth/session";
import { getSiteText } from "@/lib/db/content-edits";
import { getNavCounts } from "@/lib/db/nav-counts";
import { APP_BODY_ID, buildNavGroups, type NavCounts, type NavGroup } from "@/lib/navigation";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "d.LAND — Digital Land Architecture Platform", template: "%s · d.LAND" },
  description:
    "d.LAND MVP: an advisory review of synthetic government land parcels. Synthetic demonstration data, not for official decisions.",
  robots: { index: false, follow: false },
};

interface ShellState {
  user: HeaderUser | null;
  /** The sidebar's groups, or null when there is no navigation: signed out, or a reset password to change first. */
  groups: NavGroup[] | null;
}

/**
 * The signed-in user and their navigation (ticket 27). Administration is only
 * built for administrators, so no one else is ever sent it. If the database
 * cannot be reached the top bar is shown signed out; the page itself then
 * calls requireUser() and shows the error page (§9.5). If only the sidebar's
 * counts fail, the sidebar is shown without them.
 */
async function shellState(): Promise<ShellState> {
  let user;
  try {
    user = await getCurrentUser();
  } catch (error) {
    // Next.js signals "this page needs the request" by throwing; let it through.
    unstable_rethrow(error);
    console.error(`The header could not load the signed-in user: ${describeError(error)}`);
    return { user: null, groups: null };
  }
  if (!user) return { user: null, groups: null };
  const header: HeaderUser = { name: user.name, mustChangePassword: user.mustChangePassword };
  if (user.mustChangePassword) return { user: header, groups: null };

  const isAdmin = user.role === "admin";
  let counts: NavCounts | undefined;
  try {
    counts = await getNavCounts(isAdmin);
  } catch (error) {
    unstable_rethrow(error);
    console.error(`The sidebar could not load its counts: ${describeError(error)}`);
  }
  return { user: header, groups: buildNavGroups(isAdmin, counts) };
}

/**
 * The banner's second sentence as an administrator last saved it (ticket 40,
 * D28), or its default. The banner is on every page, error pages included, so
 * if the database cannot be reached it shows the default instead of failing.
 */
async function bannerNote(): Promise<string> {
  try {
    return (await getSiteText())["banner.learning"];
  } catch (error) {
    unstable_rethrow(error);
    console.error(`The banner could not load its wording: ${describeError(error)}`);
    return BANNER_LEARNING_NOTE;
  }
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [{ user, groups }, learningNote] = await Promise.all([shellState(), bannerNote()]);
  return (
    <html lang="en-GB" className={`${inter.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        {/* The sidebar comes before every page's content, so keyboard users can skip past it. */}
        <a
          href={`#${MAIN_ID}`}
          className="sr-only rounded-control bg-white px-4 py-2 font-semibold focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50"
        >
          Skip to main content
        </a>
        <SyntheticBanner learningNote={learningNote} />
        <SiteHeader user={user} groups={groups} />
        <div id={APP_BODY_ID} className="flex flex-1">
          {groups && <SideNav groups={groups} placement="sidebar" />}
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex flex-1 flex-col">{children}</div>
            <SiteFooter />
          </div>
        </div>
      </body>
    </html>
  );
}
