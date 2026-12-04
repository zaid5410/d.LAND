import { beforeEach, describe, expect, it, vi } from "vitest";

// Ticket 22: the /account/password Server Action (ARCHITECTURE.md §10.6).
// The account rules and the session are replaced here; tests/db/user-admin.test.ts
// covers them against a real Postgres.

class Redirect extends Error {
  constructor(readonly to: string) {
    super(`redirect to ${to}`);
  }
}

const accounts = vi.hoisted(() => ({ changePassword: vi.fn() }));
const session = vi.hoisted(() => ({ requireSignedIn: vi.fn() }));
const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
vi.mock("@/lib/auth/accounts", () => accounts);
vi.mock("@/lib/auth/session", () => session);
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));

const { changePasswordAction } = await import("@/app/account/password/actions");

const USER = { id: "u-1", name: "Aisha", role: "user", mustChangePassword: false };
const errors: unknown[][] = [];
beforeEach(() => {
  vi.clearAllMocks();
  errors.length = 0;
  session.requireSignedIn.mockResolvedValue(USER);
  accounts.changePassword.mockResolvedValue({ ok: true });
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void errors.push(args));
});

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const FIELDS = { currentPassword: "old-password-1", newPassword: "new-password-22", confirmPassword: "new-password-22" };

describe("changePasswordAction", () => {
  it("is refused without a valid session, and changes nothing", async () => {
    const redirect = new Redirect("/login");
    session.requireSignedIn.mockRejectedValue(redirect);
    await expect(changePasswordAction({}, form(FIELDS))).rejects.toBe(redirect);
    expect(accounts.changePassword).not.toHaveBeenCalled();
  });

  it("changes the signed-in user's password and says so", async () => {
    await expect(changePasswordAction({}, form(FIELDS))).resolves.toEqual({ done: true });
    expect(accounts.changePassword).toHaveBeenCalledWith(USER, FIELDS);
    expect(cache.refresh).toHaveBeenCalledTimes(1);
  });

  it("goes on to the Overview after a forced change", async () => {
    session.requireSignedIn.mockResolvedValue({ ...USER, mustChangePassword: true });
    const error = await changePasswordAction({}, form(FIELDS)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Redirect);
    expect((error as Redirect).to).toBe("/");
    // The header is refreshed too, so it shows the navigation again.
    expect(cache.refresh).toHaveBeenCalledTimes(1);
  });

  it("returns the field errors, never a password", async () => {
    accounts.changePassword.mockResolvedValue({ ok: false, errors: { currentPassword: "Your current password is not correct." } });
    const state = await changePasswordAction({}, form(FIELDS));
    expect(state).toEqual({ errors: { currentPassword: "Your current password is not correct." } });
    expect(JSON.stringify(state)).not.toMatch(/password-1|password-22/);
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("treats missing fields as empty", async () => {
    await changePasswordAction({}, new FormData());
    expect(accounts.changePassword).toHaveBeenCalledWith(USER, { currentPassword: "", newPassword: "", confirmPassword: "" });
  });

  it("reports a database failure without its details or any password", async () => {
    accounts.changePassword.mockRejectedValue(Object.assign(new Error("new-password-22 ECONNREFUSED"), { code: "ECONNREFUSED" }));
    const state = await changePasswordAction({}, form(FIELDS));
    expect(state).toEqual({ errors: { form: "Your password could not be changed right now. Try again in a few minutes." } });
    expect(errors).toEqual([["changePassword failed: Error (ECONNREFUSED)"]]);
  });
});
