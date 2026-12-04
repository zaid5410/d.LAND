import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { unstable_rethrow } from "next/navigation";
import { SiteFooter, SiteHeader, SyntheticBanner, type HeaderUser } from "@/components/layout";
import { describeError } from "@/lib/auth/messages";
import { getCurrentUser } from "@/lib/auth/session";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "d.LAND — Digital Land Architecture Platform", template: "%s · d.LAND" },
  description:
    "d.LAND MVP: an advisory review of synthetic government land parcels. Synthetic demonstration data, not for official decisions.",
  robots: { index: false, follow: false },
};

/**
 * The signed-in user's name and role for the header, or null. If the database cannot
 * be reached the header is shown signed out; the page itself then calls
 * requireUser() and shows the error page (§9.5).
 */
async function headerUser(): Promise<HeaderUser | null> {
  try {
    const user = await getCurrentUser();
    return user ? { name: user.name, isAdmin: user.role === "admin", mustChangePassword: user.mustChangePassword } : null;
  } catch (error) {
    // Next.js signals "this page needs the request" by throwing; let it through.
    unstable_rethrow(error);
    console.error(`The header could not load the signed-in user: ${describeError(error)}`);
    return null;
  }
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const user = await headerUser();
  return (
    <html lang="en-GB" className={`${inter.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <SyntheticBanner />
        <SiteHeader user={user} />
        <div className="flex flex-1 flex-col">{children}</div>
        <SiteFooter />
      </body>
    </html>
  );
}
