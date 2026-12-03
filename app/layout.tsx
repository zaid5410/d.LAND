import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { SiteFooter, SiteHeader, SyntheticBanner } from "@/components/layout";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "d.LAND — Digital Land Architecture Platform", template: "%s · d.LAND" },
  description:
    "d.LAND MVP: an advisory review of synthetic government land parcels. Synthetic demonstration data, not for official decisions.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB" className={`${inter.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <SyntheticBanner />
        <SiteHeader />
        <div className="flex flex-1 flex-col">{children}</div>
        <SiteFooter />
      </body>
    </html>
  );
}
