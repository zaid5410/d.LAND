"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signInAction, type SignInState } from "@/app/(auth)/actions";
import { FormError, SubmitButton, TextField } from "./form-parts";

// The sign-in form (ticket 21). Works without JavaScript too: the Server
// Action receives the form post either way.

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(signInAction, {});
  return (
    <form action={action} aria-label="Sign in" className="flex flex-col gap-4" noValidate>
      {state.error && <FormError>{state.error}</FormError>}
      <input type="hidden" name="next" value={next} />
      <TextField
        id="login-email"
        name="email"
        type="email"
        label="Email address"
        autoComplete="email"
        required
        defaultValue={state.email ?? ""}
        key={`email-${state.email ?? ""}`}
      />
      <TextField id="login-password" name="password" type="password" label="Password" autoComplete="current-password" required />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <SubmitButton pending={pending} pendingText="Signing in…">
          Sign in
        </SubmitButton>
        <span className="text-sm text-muted">
          No account yet? <Link href="/signup">Request an account</Link>
        </span>
      </div>
    </form>
  );
}
