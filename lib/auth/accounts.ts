import "server-only";
import { deleteUserSessions } from "@/lib/db/sessions";
import { getPasswordHash, setOwnPassword } from "@/lib/db/user-admin";
import { createUser, findUserForSignIn, recordFailedSignIn, recordSuccessfulSignIn } from "@/lib/db/users";
import {
  normaliseEmail,
  PASSWORD_MAX_LENGTH,
  validatePasswordChange,
  validateSignUp,
  type PasswordChangeErrors,
  type SignUpErrors,
} from "@/lib/validation";
import { dummyPasswordHash, hashPassword, verifyPassword } from "./password";
import { currentSessionToken, startSession, type SessionUser } from "./session";

// Sign-in and sign-up rules (ARCHITECTURE.md §10.6; ticket 21).
//
// Sign-in never says which part was wrong: an unknown email, a wrong
// password, a locked account and a disabled account all give the same answer,
// and an unknown email is checked against a dummy hash so it takes about as
// long as a wrong password. Only a pending account with the right password is
// told apart, because only its owner can get that far.

export type SignInResult = "signed_in" | "pending" | "refused";

/**
 * Checks an email and password and, for an active account, starts a session.
 * The inputs are untrusted form values.
 */
export async function signIn(email: string, password: string): Promise<SignInResult> {
  // Start (or reuse) the dummy hash now, so the first unknown email in this
  // process does not take longer than the rest.
  const dummy = dummyPasswordHash();
  // No account has a password this long or empty, whatever the email.
  if (password.length === 0 || [...password].length > PASSWORD_MAX_LENGTH) return "refused";

  const account = await findUserForSignIn(normaliseEmail(email));
  if (!account) {
    await verifyPassword(password, await dummy);
    return "refused";
  }
  // Always hash, so a locked or disabled account answers as slowly as any other.
  const matches = await verifyPassword(password, account.passwordHash);
  if (account.locked) return "refused";
  if (!matches) {
    await recordFailedSignIn(account.id);
    return "refused";
  }
  if (account.status === "disabled") return "refused";
  if (account.status === "pending") return "pending";

  await recordSuccessfulSignIn(account.id);
  await startSession(account.id);
  return "signed_in";
}

export type SignUpOutcome = { ok: true } | { ok: false; errors: SignUpErrors };

/**
 * Creates a pending account from the sign-up form (untrusted input).
 *
 * If the email already has an account, nothing is created or changed and the
 * outcome is the same as for a new account, so the form does not reveal
 * which emails are registered. The password is hashed either way, so the two
 * take about as long.
 */
export async function signUp(input: unknown): Promise<SignUpOutcome> {
  const result = validateSignUp(input);
  if (!result.ok) return { ok: false, errors: result.errors };
  const { name, email, password } = result.data;
  await createUser({ name, email, passwordHash: await hashPassword(password) });
  return { ok: true };
}

export type PasswordChangeOutcome = { ok: true } | { ok: false; errors: PasswordChangeErrors };

/** Shown if the password changed (an administrator's reset) between the check and the save. */
export const PASSWORD_CHANGED_MEANWHILE = "Your password was changed somewhere else. Reload the page and try again.";

/**
 * Changes the signed-in user's own password (/account/password; ticket 22).
 * The input is untrusted form values. The current password must be right; the
 * new one follows the sign-up rules and must differ from it. On success the
 * new hash is stored, `must_change_password` is cleared, and every other
 * session of the user is ended, so the current browser stays signed in and
 * any other is signed out.
 */
export async function changePassword(user: SessionUser, input: unknown): Promise<PasswordChangeOutcome> {
  const result = validatePasswordChange(input);
  if (!result.ok) return { ok: false, errors: result.errors };
  const { currentPassword, newPassword } = result.data;

  const stored = await getPasswordHash(user.id);
  if (!stored || !(await verifyPassword(currentPassword, stored))) {
    return { ok: false, errors: { currentPassword: "Your current password is not correct." } };
  }
  const saved = await setOwnPassword(user.id, stored, await hashPassword(newPassword));
  if (!saved) return { ok: false, errors: { form: PASSWORD_CHANGED_MEANWHILE } };
  await deleteUserSessions(user.id, await currentSessionToken());
  return { ok: true };
}
