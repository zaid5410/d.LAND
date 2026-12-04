import { describe, expect, it } from "vitest";
import { isEmailAddress, normaliseEmail, validateSignUp, type SignUpInput } from "../lib/validation";

// Ticket 21: validateSignUp, a pure function (ARCHITECTURE.md §9.4, §10.6).

const PASSWORD = "a-good-long-password";

function input(overrides: Partial<SignUpInput> = {}): SignUpInput {
  return { name: "Aisha Rahman", email: "aisha@example.gov.my", password: PASSWORD, confirmPassword: PASSWORD, ...overrides };
}

describe("validateSignUp", () => {
  it("accepts a valid form, trimming the name and normalising the email", () => {
    expect(validateSignUp(input({ name: "  Aisha Rahman ", email: "  Aisha@Example.GOV.my  " }))).toEqual({
      ok: true,
      data: { name: "Aisha Rahman", email: "aisha@example.gov.my", password: PASSWORD },
    });
  });

  it("keeps the password exactly as typed, including spaces", () => {
    const password = "  spaces around  ";
    const result = validateSignUp(input({ password, confirmPassword: password }));
    expect(result).toMatchObject({ ok: true, data: { password } });
  });

  it.each([
    ["missing", undefined, "Enter your name."],
    ["blank", "   ", "Enter your name."],
    ["101 characters", "a".repeat(101), "Your name must be 100 characters or fewer."],
    ["a NUL character", "Aisha\u0000", "Your name contains a character that cannot be saved. Remove it and try again."],
    ["a control character", "Ai\u0007sha", "Your name contains a character that cannot be saved. Remove it and try again."],
  ])("refuses a name that is %s", (_label, name, message) => {
    expect(validateSignUp(input({ name: name as string }))).toEqual({ ok: false, errors: { name: message } });
  });

  it("accepts a name of exactly 100 characters, counting emoji as one each", () => {
    expect(validateSignUp(input({ name: "a".repeat(100) })).ok).toBe(true);
    expect(validateSignUp(input({ name: "😀".repeat(100) })).ok).toBe(true);
  });

  it.each([
    ["missing", undefined, "Enter your email address."],
    ["blank", "  ", "Enter your email address."],
    ["without an @", "aisha.example.gov.my", "Enter an email address like name@example.gov.my."],
    ["with two @", "a@b@example.gov.my", "Enter an email address like name@example.gov.my."],
    ["with a space inside", "aisha rahman@example.gov.my", "Enter an email address like name@example.gov.my."],
    ["without a dot in the domain", "aisha@localhost", "Enter an email address like name@example.gov.my."],
    ["with a NUL character", "aisha\u0000@example.gov.my", "Enter an email address like name@example.gov.my."],
    ["longer than 254 characters", `${"a".repeat(250)}@example.gov.my`, "Your email address must be 254 characters or fewer."],
  ])("refuses an email that is %s", (_label, email, message) => {
    expect(validateSignUp(input({ email: email as string }))).toEqual({ ok: false, errors: { email: message } });
  });

  it.each([
    ["missing", undefined, "Enter a password."],
    ["11 characters", "a".repeat(11), "Your password must be at least 12 characters."],
    ["129 characters", "a".repeat(129), "Your password must be 128 characters or fewer."],
    ["with a NUL character", `${"a".repeat(12)}\u0000`, "Your password contains a character that cannot be used. Remove it and try again."],
  ])("refuses a password that is %s", (_label, password, message) => {
    const result = validateSignUp(input({ password: password as string, confirmPassword: password as string }));
    expect(result).toMatchObject({ ok: false, errors: { password: message } });
  });

  it("accepts passwords of exactly 12 and 128 characters", () => {
    for (const password of ["a".repeat(12), "a".repeat(128), "é".repeat(128)]) {
      expect(validateSignUp(input({ password, confirmPassword: password })).ok).toBe(true);
    }
  });

  it("refuses a confirmation that is missing or different", () => {
    expect(validateSignUp(input({ confirmPassword: "" }))).toEqual({ ok: false, errors: { confirmPassword: "Enter your password again." } });
    expect(validateSignUp(input({ confirmPassword: `${PASSWORD}x` }))).toEqual({
      ok: false,
      errors: { confirmPassword: "The passwords do not match." },
    });
  });

  it("reports every field at once, and never repeats the password", () => {
    const password = "short-secret";
    const result = validateSignUp({ name: "", email: "x", password: password.slice(0, 5), confirmPassword: password });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Object.keys(result.errors).sort()).toEqual(["confirmPassword", "email", "name", "password"]);
      expect(JSON.stringify(result.errors)).not.toContain("short");
    }
  });

  it.each([null, undefined, "text", 42, ["a"]])("refuses input that is not an object: %j", (value) => {
    expect(validateSignUp(value)).toEqual({ ok: false, errors: { form: "The form could not be read. Reload the page and try again." } });
  });
});

describe("email helpers", () => {
  it("normaliseEmail trims and lower-cases", () => {
    expect(normaliseEmail("  Aisha@Example.GOV.MY \n")).toBe("aisha@example.gov.my");
  });

  it("isEmailAddress checks the normalised shape", () => {
    expect(isEmailAddress("aisha@example.gov.my")).toBe(true);
    expect(isEmailAddress("aisha@localhost")).toBe(false);
    expect(isEmailAddress(`${"a".repeat(250)}@example.gov.my`)).toBe(false);
  });
});
