import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "../lib/auth/password";

// Ticket 21: the sign-in and sign-up rules in lib/auth/accounts.ts
// (ARCHITECTURE.md §10.6). The database and the session cookie are replaced
// here; tests/db/auth.test.ts runs the same code against a real Postgres.

const users = vi.hoisted(() => ({
  findUserForSignIn: vi.fn(),
  createUser: vi.fn(),
  recordFailedSignIn: vi.fn(),
  recordSuccessfulSignIn: vi.fn(),
}));
const session = vi.hoisted(() => ({ startSession: vi.fn() }));
const password = vi.hoisted(() => ({ verified: [] as string[] }));
vi.mock("@/lib/db/users", () => users);
vi.mock("@/lib/auth/session", () => session);
vi.mock("@/lib/auth/password", async (original) => {
  const real = await original<typeof import("../lib/auth/password")>();
  const fast = real.hashPassword("no one knows this one", { ln: 10, r: 8, p: 1 });
  return {
    ...real,
    dummyPasswordHash: () => fast,
    verifyPassword: async (pw: string, stored: string) => {
      password.verified.push(stored);
      return real.verifyPassword(pw, stored);
    },
  };
});

const { signIn, signUp } = await import("../lib/auth/accounts");

const RIGHT = "the right password";
let hash: string;

beforeAll(async () => {
  hash = await hashPassword(RIGHT, { ln: 10, r: 8, p: 1 });
});

beforeEach(() => {
  vi.clearAllMocks();
  password.verified = [];
});

function account(overrides: Partial<{ status: string; locked: boolean }> = {}) {
  return { id: "u-1", passwordHash: hash, status: "active", locked: false, ...overrides };
}

describe("signIn", () => {
  it("signs in an active account with the right password, and starts a session", async () => {
    users.findUserForSignIn.mockResolvedValue(account());
    await expect(signIn("  Aisha@Example.GOV.my ", RIGHT)).resolves.toBe("signed_in");
    expect(users.findUserForSignIn).toHaveBeenCalledWith("aisha@example.gov.my");
    expect(users.recordSuccessfulSignIn).toHaveBeenCalledWith("u-1");
    expect(session.startSession).toHaveBeenCalledWith("u-1");
  });

  it("refuses a wrong password, and counts it", async () => {
    users.findUserForSignIn.mockResolvedValue(account());
    await expect(signIn("aisha@example.gov.my", "a wrong password")).resolves.toBe("refused");
    expect(users.recordFailedSignIn).toHaveBeenCalledWith("u-1");
    expect(session.startSession).not.toHaveBeenCalled();
  });

  it("refuses an unknown email after checking the password against a dummy hash, so it takes as long", async () => {
    users.findUserForSignIn.mockResolvedValue(null);
    await expect(signIn("nobody@example.gov.my", RIGHT)).resolves.toBe("refused");
    expect(password.verified).toHaveLength(1);
    expect(password.verified[0]).not.toBe(hash);
    expect(users.recordFailedSignIn).not.toHaveBeenCalled();
    expect(session.startSession).not.toHaveBeenCalled();
  });

  it("refuses a locked account even with the right password, still checking the password", async () => {
    users.findUserForSignIn.mockResolvedValue(account({ locked: true }));
    await expect(signIn("aisha@example.gov.my", RIGHT)).resolves.toBe("refused");
    expect(password.verified).toEqual([hash]);
    expect(users.recordSuccessfulSignIn).not.toHaveBeenCalled();
    expect(session.startSession).not.toHaveBeenCalled();
  });

  it("refuses a disabled account with the right password, exactly as a wrong password", async () => {
    users.findUserForSignIn.mockResolvedValue(account({ status: "disabled" }));
    await expect(signIn("aisha@example.gov.my", RIGHT)).resolves.toBe("refused");
    expect(session.startSession).not.toHaveBeenCalled();
  });

  it("sends a pending account with the right password to /pending, without a session", async () => {
    users.findUserForSignIn.mockResolvedValue(account({ status: "pending" }));
    await expect(signIn("aisha@example.gov.my", RIGHT)).resolves.toBe("pending");
    expect(session.startSession).not.toHaveBeenCalled();
    expect(users.recordSuccessfulSignIn).not.toHaveBeenCalled();
  });

  it("counts a wrong password for a pending account too", async () => {
    users.findUserForSignIn.mockResolvedValue(account({ status: "pending" }));
    await expect(signIn("aisha@example.gov.my", "a wrong password")).resolves.toBe("refused");
    expect(users.recordFailedSignIn).toHaveBeenCalledWith("u-1");
  });

  it.each([
    ["empty", ""],
    ["longer than any allowed password", "a".repeat(129)],
  ])("refuses a password that is %s without looking anything up", async (_label, pw) => {
    await expect(signIn("aisha@example.gov.my", pw)).resolves.toBe("refused");
    expect(users.findUserForSignIn).not.toHaveBeenCalled();
  });
});

describe("signUp", () => {
  const form = { name: " Aisha Rahman ", email: "Aisha@Example.gov.my", password: RIGHT, confirmPassword: RIGHT };

  it("creates a pending account with a hashed password", async () => {
    users.createUser.mockResolvedValue({ ok: true, id: "u-2" });
    await expect(signUp(form)).resolves.toEqual({ ok: true });
    const [created] = users.createUser.mock.calls[0]!;
    expect(created).toMatchObject({ name: "Aisha Rahman", email: "aisha@example.gov.my" });
    expect(created.passwordHash).toMatch(/^scrypt\$ln=17,/);
    expect(JSON.stringify(created)).not.toContain(RIGHT);
  });

  it("answers the same when the email already has an account, so it does not reveal which emails are registered", async () => {
    users.createUser.mockResolvedValue({ ok: false, reason: "email_taken" });
    await expect(signUp(form)).resolves.toEqual({ ok: true });
  });

  it("returns the validation errors, and creates nothing", async () => {
    await expect(signUp({ ...form, confirmPassword: "different" })).resolves.toEqual({
      ok: false,
      errors: { confirmPassword: "The passwords do not match." },
    });
    expect(users.createUser).not.toHaveBeenCalled();
  });
});
