// Messages shown by the sign-in, sign-up and sign-out forms (ticket 21). Pure,
// so the forms (client components) and the Server Actions share them.

/** The one sign-in error (§10.6): the same for an unknown email, a wrong password, and a locked or disabled account. */
export const SIGN_IN_REFUSED = "Email or password is incorrect.";

/** The database could not be reached. Says nothing about the account. */
export const SIGN_IN_UNAVAILABLE = "Signing in is not available right now. Try again in a few minutes.";

export const SIGN_UP_UNAVAILABLE = "Your account could not be created right now. Try again in a few minutes.";

export const PASSWORD_CHANGE_UNAVAILABLE = "Your password could not be changed right now. Try again in a few minutes.";

export const SIGN_OUT_FAILED = "You could not be signed out right now. Try again in a few minutes.";

/** For the server log: the error's kind and Postgres code, never its message (which can quote an email). */
export function describeError(error: unknown): string {
  if (typeof error !== "object" || error === null) return typeof error;
  const name = typeof (error as { name?: unknown }).name === "string" ? (error as { name: string }).name : "Error";
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? `${name} (${code})` : name;
}
