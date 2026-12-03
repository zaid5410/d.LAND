import type { HTMLAttributes, ReactNode } from "react";

export function Card({ children, className = "", ...rest }: { children: ReactNode; className?: string } & HTMLAttributes<HTMLElement>) {
  return (
    <section className={`rounded-[10px] border border-line bg-white ${className}`} {...rest}>
      {children}
    </section>
  );
}
