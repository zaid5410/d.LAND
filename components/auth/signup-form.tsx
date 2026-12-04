"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signUpAction, type SignUpState } from "@/app/(auth)/actions";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/validation";
import { FormError, SubmitButton, TextField } from "./form-parts";

// The sign-up form (ticket 21). The server checks everything again
// (validateSignUp); the browser's own checks are switched off (noValidate),
// so every message comes from one place.

export function SignupForm() {
  const [state, action, pending] = useActionState<SignUpState, FormData>(signUpAction, {});
  const errors = state.errors ?? {};
  // A new key after each submission puts the typed name and email back, and
  // leaves both password fields empty.
  const round = JSON.stringify(state.values ?? null);
  return (
    <form action={action} aria-label="Request an account" className="flex flex-col gap-4" noValidate>
      {errors.form && <FormError>{errors.form}</FormError>}
      <TextField
        key={`name-${round}`}
        id="signup-name"
        name="name"
        label="Full name"
        autoComplete="name"
        required
        defaultValue={state.values?.name ?? ""}
        error={errors.name}
      />
      <TextField
        key={`email-${round}`}
        id="signup-email"
        name="email"
        type="email"
        label="Email address"
        autoComplete="email"
        required
        defaultValue={state.values?.email ?? ""}
        error={errors.email}
      />
      <TextField
        id="signup-password"
        name="password"
        type="password"
        label="Password"
        hint={`${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters.`}
        autoComplete="new-password"
        required
        error={errors.password}
      />
      <TextField
        id="signup-confirm"
        name="confirmPassword"
        type="password"
        label="Confirm password"
        autoComplete="new-password"
        required
        error={errors.confirmPassword}
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <SubmitButton pending={pending} pendingText="Sending…">
          Request account
        </SubmitButton>
        <span className="text-sm text-muted">
          Already have an account? <Link href="/login">Sign in</Link>
        </span>
      </div>
    </form>
  );
}
