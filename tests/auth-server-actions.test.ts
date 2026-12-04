import { beforeEach, describe, expect, it, vi } from "vitest";

// Ticket 21: the sign-in, sign-up and sign-out Server Actions (ARCHITECTURE.md
// §10.6). The account rules and the session are replaced here; they have
// their own tests (tests/sign-in.test.ts, tests/db/auth.test.ts).

class Redirect extends Error {
  constructor(readonly to: string) {
    super(`redirect to ${to}`);
  }
}

const accounts = vi.hoisted(() => ({ signIn: vi.fn(), signUp: vi.fn() }));
const session = vi.hoisted(() => ({ endSession: vi.fn() }));
vi.mock("@/lib/auth/accounts", () => accounts);
vi.mock("@/lib/auth/session", () => session);
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));

const { signInAction, signOutAction, signUpAction } = await import("@/app/(auth)/actions");

const errors: unknown[][] = [];
beforeEach(() => {
  vi.clearAllMocks();
  errors.length = 0;
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void errors.push(args));
});

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

async function redirectOf(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(Redirect);
  return (error as Redirect).to;
}

describe("signInAction", () => {
  const PASSWORD = "the-typed-password";

  it("goes to `next` after signing in", async () => {
    accounts.signIn.mockResolvedValue("signed_in");
    const to = await redirectOf(signInAction({}, form({ email: "a@example.gov.my", password: PASSWORD, next: "/land?state=Selangor" })));
    expect(to).toBe("/land?state=Selangor");
    expect(accounts.signIn).toHaveBeenCalledWith("a@example.gov.my", PASSWORD);
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil.example", ""])("never follows the off-site next %j", async (next) => {
    accounts.signIn.mockResolvedValue("signed_in");
    expect(await redirectOf(signInAction({}, form({ email: "a@example.gov.my", password: PASSWORD, next })))).toBe("/");
  });

  it("gives the one generic message when sign-in is refused, keeping the email but not the password", async () => {
    accounts.signIn.mockResolvedValue("refused");
    const state = await signInAction({}, form({ email: "a@example.gov.my", password: PASSWORD }));
    expect(state).toEqual({ error: "Email or password is incorrect.", email: "a@example.gov.my" });
    expect(JSON.stringify(state)).not.toContain(PASSWORD);
  });

  it("sends a pending account to /pending", async () => {
    accounts.signIn.mockResolvedValue("pending");
    expect(await redirectOf(signInAction({}, form({ email: "a@example.gov.my", password: PASSWORD, next: "/land" })))).toBe("/pending");
  });

  it("reports a database failure without its details, and logs no email or password", async () => {
    accounts.signIn.mockRejectedValue(Object.assign(new Error("connect ECONNREFUSED; key (email)=(a@example.gov.my)"), { code: "ECONNREFUSED" }));
    const state = await signInAction({}, form({ email: "a@example.gov.my", password: PASSWORD }));
    expect(state).toEqual({ error: "Signing in is not available right now. Try again in a few minutes.", email: "a@example.gov.my" });
    expect(errors).toEqual([["signIn failed: Error (ECONNREFUSED)"]]);
  });

  it("treats missing fields as empty", async () => {
    accounts.signIn.mockResolvedValue("refused");
    await signInAction({}, new FormData());
    expect(accounts.signIn).toHaveBeenCalledWith("", "");
  });
});

describe("signUpAction", () => {
  const fields = { name: "Aisha", email: "a@example.gov.my", password: "secret-password-1", confirmPassword: "secret-password-1" };

  it("shows /pending after creating the account", async () => {
    accounts.signUp.mockResolvedValue({ ok: true });
    expect(await redirectOf(signUpAction({}, form(fields)))).toBe("/pending");
    expect(accounts.signUp).toHaveBeenCalledWith(fields);
  });

  it("returns the field errors with the name and email, never the passwords", async () => {
    accounts.signUp.mockResolvedValue({ ok: false, errors: { password: "Your password must be at least 12 characters." } });
    const state = await signUpAction({}, form(fields));
    expect(state).toEqual({
      errors: { password: "Your password must be at least 12 characters." },
      values: { name: "Aisha", email: "a@example.gov.my" },
    });
    expect(JSON.stringify(state)).not.toContain("secret-password-1");
  });

  it("reports a database failure without its details", async () => {
    accounts.signUp.mockRejectedValue(Object.assign(new Error("duplicate key (email)=(a@example.gov.my)"), { code: "57P01" }));
    const state = await signUpAction({}, form(fields));
    expect(state.errors).toEqual({ form: "Your account could not be created right now. Try again in a few minutes." });
    expect(errors).toEqual([["signUp failed: Error (57P01)"]]);
  });
});

describe("signOutAction", () => {
  it("ends the session, then shows /login", async () => {
    session.endSession.mockResolvedValue(undefined);
    expect(await redirectOf(signOutAction())).toBe("/login");
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });

  it("says so if the session could not be ended", async () => {
    session.endSession.mockRejectedValue(new Error("boom"));
    await expect(signOutAction()).resolves.toEqual({ error: "You could not be signed out right now. Try again in a few minutes." });
  });
});
