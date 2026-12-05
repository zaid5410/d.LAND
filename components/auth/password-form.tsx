"use client";

import { useActionState } from "react";
import { changePasswordAction, type PasswordChangeState } from "@/app/account/password/actions";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/validation";
import { FormError, SubmitButton, TextField } from "./form-parts";

// The change-password form (ticket 22). The server checks everything
// (validatePasswordChange and the current password); the browser's own
// checks are off (noValidate), so every message comes from one place. The
// password fields are always empty after a submission.

export function PasswordForm({ forced }: { forced: boolean }) {
  const [state, action, pending] = useActionState<PasswordChangeState, FormData>(changePasswordAction, {});
  const errors = state.errors ?? {};
  return (
    <form action={action} aria-label="Change password" className="flex flex-col gap-4" noValidate>
      {errors.form && <FormError>{errors.form}</FormError>}
      {state.done && (
        <p role="status" className="rounded-control bg-teal-soft px-3 py-2.5 text-sm font-semibold text-teal-ink">
          Your password has been changed. Any other browser signed in to your account has been signed out.
        </p>
      )}
      <TextField
        id="password-current"
        name="currentPassword"
        type="password"
        label={forced ? "Temporary password" : "Current password"}
        autoComplete="current-password"
        required
        error={errors.currentPassword}
      />
      <TextField
        id="password-new"
        name="newPassword"
        type="password"
        label="New password"
        hint={`${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters.`}
        autoComplete="new-password"
        required
        error={errors.newPassword}
      />
      <TextField
        id="password-confirm"
        name="confirmPassword"
        type="password"
        label="Confirm new password"
        autoComplete="new-password"
        required
        error={errors.confirmPassword}
      />
      <div>
        <SubmitButton pending={pending} pendingText="Saving…">
          Change password
        </SubmitButton>
      </div>
    </form>
  );
}
