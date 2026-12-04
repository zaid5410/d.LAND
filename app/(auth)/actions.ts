"use server";

import { redirect } from "next/navigation";
import { signIn, signUp, type SignInResult } from "@/lib/auth/accounts";
import {
  describeError,
  SIGN_IN_REFUSED,
  SIGN_IN_UNAVAILABLE,
  SIGN_OUT_FAILED,
  SIGN_UP_UNAVAILABLE,
} from "@/lib/auth/messages";
import { safeNextPath } from "@/lib/auth/routes";
import { endSession } from "@/lib/auth/session";
import type { SignUpErrors } from "@/lib/validation";

// Server Actions for signing in, signing up and signing out (ticket 21;
// ARCHITECTURE.md §10.6). These are the only actions anyone can call without
// a session. Every input is an untrusted form value. Passwords are never
// returned, logged or put back into the form.

export interface SignInState {
  error?: string;
  /** The email as typed, to fill the form in again. */
  email?: string;
}

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/** Signs in, then goes to `next` (a path on this site only) or "/". */
export async function signInAction(_previous: SignInState, formData: FormData): Promise<SignInState> {
  const email = field(formData, "email");
  let result: SignInResult;
  try {
    result = await signIn(email, field(formData, "password"));
  } catch (error) {
    console.error(`signIn failed: ${describeError(error)}`);
    return { error: SIGN_IN_UNAVAILABLE, email };
  }
  if (result === "pending") redirect("/pending");
  if (result === "refused") return { error: SIGN_IN_REFUSED, email };
  redirect(safeNextPath(field(formData, "next")));
}

export interface SignUpState {
  errors?: SignUpErrors;
  /** The name and email as typed, to fill the form in again. Never the password. */
  values?: { name: string; email: string };
}

/** Creates a pending account, then shows /pending. */
export async function signUpAction(_previous: SignUpState, formData: FormData): Promise<SignUpState> {
  const input = {
    name: field(formData, "name"),
    email: field(formData, "email"),
    password: field(formData, "password"),
    confirmPassword: field(formData, "confirmPassword"),
  };
  const values = { name: input.name, email: input.email };
  try {
    const outcome = await signUp(input);
    if (!outcome.ok) return { errors: outcome.errors, values };
  } catch (error) {
    console.error(`signUp failed: ${describeError(error)}`);
    return { errors: { form: SIGN_UP_UNAVAILABLE }, values };
  }
  redirect("/pending");
}

export interface SignOutState {
  error?: string;
}

/** Ends the session in the database and clears the cookie, then shows /login. */
export async function signOutAction(): Promise<SignOutState> {
  try {
    await endSession();
  } catch (error) {
    console.error(`signOut failed: ${describeError(error)}`);
    return { error: SIGN_OUT_FAILED };
  }
  redirect("/login");
}
