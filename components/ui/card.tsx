import type { HTMLAttributes, ReactNode } from "react";

/**
 * A white card with a 12 px radius, a light border and the soft card shadow
 * (ticket 26, D22). A `<section>`, so give it `aria-labelledby` or `aria-label`.
 */
export function Card({ children, className = "", ...rest }: { children: ReactNode; className?: string } & HTMLAttributes<HTMLElement>) {
  return (
    <section className={`rounded-card border border-line bg-white shadow-card ${className}`} {...rest}>
      {children}
    </section>
  );
}
