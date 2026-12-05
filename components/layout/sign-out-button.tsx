"use client";

import { useActionState } from "react";
import { signOutAction, type SignOutState } from "@/app/(auth)/actions";
import { buttonClass } from "@/components/ui";

/**
 * "Sign out" (ticket 21). Ends the session in the database, not only in the
 * browser. `dark` is the top bar's button on navy; `light` is the menu
 * drawer's (ticket 27).
 */
export function SignOutButton({ tone = "dark" }: { tone?: "dark" | "light" }) {
  const [state, action, pending] = useActionState<SignOutState, FormData>(signOutAction, {});
  return (
    <form action={action} className="flex flex-col items-end">
      <button
        type="submit"
        disabled={pending}
        className={
          tone === "dark"
            ? "min-h-11 rounded-control border border-on-dark-muted px-3.5 py-2 text-[15px] font-medium text-white hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-70"
            : buttonClass("secondary")
        }
      >
        {pending ? "Signing out…" : "Sign out"}
      </button>
      {state.error && (
        <p role="alert" className={`mt-1 max-w-60 text-right text-[13px] ${tone === "dark" ? "text-on-dark-error" : "text-red-ink"}`}>
          {state.error}
        </p>
      )}
    </form>
  );
}
