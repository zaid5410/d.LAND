"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { changePassword, type PasswordChangeOutcome } from "@/lib/auth/accounts";
import { describeError, PASSWORD_CHANGE_UNAVAILABLE } from "@/lib/auth/messages";
import { requireSignedIn } from "@/lib/auth/session";
import type { PasswordChangeErrors } from "@/lib/validation";

// Server Action for /account/password (ticket 22; ARCHITECTURE.md §10.6).
//
// requireSignedIn() comes first, outside the try/catch, so a caller without a
// valid session is redirected to /login and nothing is read or changed. It is
// the one action that a user who must still replace a temporary password may
// call. Passwords are never returned, logged or put back into the form.

export interface PasswordChangeState {
  errors?: PasswordChangeErrors;
  /** Set once the password has been changed. */
  done?: boolean;
}

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * Changes the signed-in user's password. After a forced change (a reset by an
 * administrator) it goes on to the Overview; otherwise it says it is done.
 */
export async function changePasswordAction(_previous: PasswordChangeState, formData: FormData): Promise<PasswordChangeState> {
  const user = await requireSignedIn();
  let outcome: PasswordChangeOutcome;
  try {
    outcome = await changePassword(user, {
      currentPassword: field(formData, "currentPassword"),
      newPassword: field(formData, "newPassword"),
      confirmPassword: field(formData, "confirmPassword"),
    });
  } catch (error) {
    console.error(`changePassword failed: ${describeError(error)}`);
    return { errors: { form: PASSWORD_CHANGE_UNAVAILABLE } };
  }
  if (!outcome.ok) return { errors: outcome.errors };
  // The header (in the root layout) hid the navigation while the change was
  // due. A redirect alone keeps the layout as it was, so refresh it too.
  refresh();
  if (user.mustChangePassword) redirect("/");
  return { done: true };
}
