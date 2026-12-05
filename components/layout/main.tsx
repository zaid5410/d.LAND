import type { ReactNode } from "react";

/** The skip link's target. */
export const MAIN_ID = "main";

/** The page's `<main>` landmark, with the shared width (content at most 1100 px, D23) and spacing. */
export function Main({ children }: { children: ReactNode }) {
  return <main id={MAIN_ID} className="mx-auto flex w-full max-w-[1100px] flex-col gap-6 px-6 pb-12 pt-8 max-[959px]:px-4">{children}</main>;
}
