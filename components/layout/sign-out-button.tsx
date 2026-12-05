"use client";

import { useActionState } from "react";
import { signOutAction, type SignOutState } from "@/app/(auth)/actions";

/**
 * "Sign out" in the top bar (ticket 21), or in the phone menu drawer
 * (`tone="light"`, ticket 27). Ends the session in the database, not only in
 * the browser.
 */
export function SignOutButton({ tone = "dark" }: { tone?: "dark" | "light" }) {
  const light = tone === "light";
  const [state, action, pending] = useActionState<SignOutState, FormData>(signOutAction, {});
  return (
    <form action={action} className="flex flex-col items-end">
      <button
        type="submit"
        disabled={pending}
        className={
          light
            ? "min-h-11 rounded-control border border-field bg-white px-3.5 py-2 text-[15px] font-semibold text-navy-700 hover:bg-line-soft disabled:cursor-not-allowed disabled:opacity-70"
            : "min-h-11 rounded-control border border-on-dark-muted px-3.5 py-2 text-[15px] font-medium text-white hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-70"
        }
      >
        {pending ? "Signing out…" : "Sign out"}
      </button>
      {state.error && (
        <p role="alert" className={`mt-1 max-w-60 text-right text-[13px] ${light ? "text-red" : "text-on-dark-error"}`}>
          {state.error}
        </p>
      )}
    </form>
  );
}
