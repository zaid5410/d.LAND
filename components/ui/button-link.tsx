import Link from "next/link";
import type { ReactNode } from "react";

export function ButtonLink({ href, children, variant = "primary" }: { href: string; children: ReactNode; variant?: "primary" | "secondary" | "light" }) {
  const cls =
    variant === "primary"
      ? "bg-teal text-white hover:bg-teal-hover hover:text-white"
      : variant === "light"
        ? "bg-white text-navy hover:bg-line-soft hover:text-navy"
        : "border border-navy bg-white text-navy hover:bg-line-soft hover:text-navy";
  return (
    <Link href={href} className={`inline-block rounded-lg px-[18px] py-3 text-center text-[15px] font-semibold no-underline ${cls}`}>
      {children}
    </Link>
  );
}
