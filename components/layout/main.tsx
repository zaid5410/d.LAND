import type { ReactNode } from "react";

/** The page's `<main>` landmark, with the shared width and spacing. */
export function Main({ children }: { children: ReactNode }) {
  return <main className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-6 pb-12 pt-8">{children}</main>;
}
