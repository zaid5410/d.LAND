import type { ReactNode } from "react";
import { Card } from "./card";

/**
 * An explicit empty state (ARCHITECTURE.md §11; ticket 26). The full version is
 * a card with a heading, a short explanation and usually one action; the
 * compact version is one line for a section inside a page.
 */
export function EmptyState({
  id,
  title,
  children,
  action,
}: {
  /** The heading's ID, which labels the card. */
  id: string;
  title: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Card aria-labelledby={id} className="flex flex-col items-center gap-3.5 px-6 py-14 text-center">
      <svg
        aria-hidden="true"
        width="48"
        height="48"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-muted"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4.2-4.2" />
        <path d="M8 11h6" />
      </svg>
      <h2 id={id} className="text-xl font-bold text-navy">
        {title}
      </h2>
      <p className="max-w-[520px] text-[15px] text-body">{children}</p>
      {action}
    </Card>
  );
}

/** The one-line empty state, in a bordered box. Extra props (such as `data-testid`) go on the box. */
export function EmptyNote({ children, className = "", ...rest }: { children: ReactNode; className?: string; [data: `data-${string}`]: string }) {
  return (
    <p className={`rounded-card border border-line bg-white px-5 py-4 text-[15px] text-body ${className}`} {...rest}>
      {children}
    </p>
  );
}
