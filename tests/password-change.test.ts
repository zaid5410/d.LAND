import { describe, expect, it } from "vitest";
import { generateTemporaryPassword, TEMPORARY_PASSWORD_ALPHABET } from "@/lib/auth/password";
import { PASSWORD_MAX_LENGTH, validatePasswordChange, validateSignUp } from "@/lib/validation";

// Ticket 22: temporary passwords from an administrator's reset, and the
// change-password form (ARCHITECTURE.md §10.6).

describe("generateTemporaryPassword", () => {
  it("is four groups of five easy-to-read characters", () => {
    for (let i = 0; i < 200; i += 1) {
      const password = generateTemporaryPassword();
      expect(password).toMatch(new RegExp(`^[${TEMPORARY_PASSWORD_ALPHABET}]{5}(-[${TEMPORARY_PASSWORD_ALPHABET}]{5}){3}$`));
    }
    expect(TEMPORARY_PASSWORD_ALPHABET).not.toMatch(/[0o1il2z5s8bA-Z]/);
  });

  it("is different every time", () => {
    const seen = new Set(Array.from({ length: 500 }, generateTemporaryPassword));
    expect(seen.size).toBe(500);
  });

  it("meets the password rules, so it can be signed in with and then replaced", () => {
    const password = generateTemporaryPassword();
    expect(validateSignUp({ name: "A", email: "a@example.test", password, confirmPassword: password }).ok).toBe(true);
  });
});

describe("validatePasswordChange", () => {
  const valid = { currentPassword: "old-password-123", newPassword: "a new long password", confirmPassword: "a new long password" };

  it("accepts a valid change, keeping both passwords exactly as typed", () => {
    const input = { ...valid, newPassword: "  spaced password  ", confirmPassword: "  spaced password  " };
    expect(validatePasswordChange(input)).toEqual({
      ok: true,
      data: { currentPassword: "old-password-123", newPassword: "  spaced password  " },
    });
  });

  it("asks for every field when the form is empty", () => {
    expect(validatePasswordChange({})).toEqual({
      ok: false,
      errors: {
        currentPassword: "Enter your current password.",
        newPassword: "Enter a new password.",
        confirmPassword: "Enter your new password again.",
      },
    });
  });

  it.each([
    ["too short", "short-pw", "Your new password must be at least 12 characters."],
    ["too long", "x".repeat(PASSWORD_MAX_LENGTH + 1), `Your new password must be ${PASSWORD_MAX_LENGTH} characters or fewer.`],
    ["with a control character", "a long password\u0000", "Your password contains a character that cannot be used. Remove it and try again."],
  ])("rejects a new password %s", (_label, newPassword, message) => {
    const result = validatePasswordChange({ ...valid, newPassword, confirmPassword: newPassword });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.newPassword).toBe(message.replace("Your new password", "Your password"));
  });

  it("rejects a new password that is the same as the current one, so a temporary password can't be kept", () => {
    const same = "temp-abcde-fghij";
    const result = validatePasswordChange({ currentPassword: same, newPassword: same, confirmPassword: same });
    expect(result).toEqual({ ok: false, errors: { newPassword: "Your new password must be different from your current password." } });
  });

  it("rejects a confirmation that does not match", () => {
    expect(validatePasswordChange({ ...valid, confirmPassword: "something else entirely" })).toEqual({
      ok: false,
      errors: { confirmPassword: "The passwords do not match." },
    });
  });

  it("never repeats a password in a message", () => {
    const result = validatePasswordChange({ currentPassword: "secret-one-111", newPassword: "secret-two", confirmPassword: "secret-thr" });
    expect(JSON.stringify(result)).not.toMatch(/secret-/);
  });

  it.each([null, "x", [], 1])("rejects a form that is not an object (%j)", (input) => {
    expect(validatePasswordChange(input)).toEqual({
      ok: false,
      errors: { form: "The form could not be read. Reload the page and try again." },
    });
  });
});
