import { beforeEach, describe, expect, it, vi } from "vitest";

// Ticket 22: the /admin/users Server Actions (ARCHITECTURE.md §10.6). The
// session and the database are replaced here; tests/db/user-admin.test.ts
// runs the real ones against Postgres.

const auth = vi.hoisted(() => ({ requireAdmin: vi.fn() }));
const db = vi.hoisted(() => ({ changeAccount: vi.fn() }));
const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
const password = vi.hoisted(() => ({ generateTemporaryPassword: vi.fn(), hashPassword: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
vi.mock("@/lib/db/user-admin", () => db);
vi.mock("next/cache", () => cache);
vi.mock("@/lib/auth/password", () => password);

const actions = await import("@/app/admin/users/actions");
const { activateAccount, disableAccount, enableAccount, makeAdmin, removeAdmin, resetPassword } = actions;

const ADMIN = { id: "admin-1", name: "Admin", role: "admin", mustChangePassword: false };
const TARGET = "22222222-2222-4222-8222-222222222222";
const TEMP = "acdef-ghjkm-npqrt-uvwxy";

const errors: unknown[][] = [];
beforeEach(() => {
  vi.clearAllMocks();
  errors.length = 0;
  auth.requireAdmin.mockResolvedValue(ADMIN);
  db.changeAccount.mockResolvedValue({ ok: true, name: "Aisha" });
  password.generateTemporaryPassword.mockReturnValue(TEMP);
  password.hashPassword.mockResolvedValue("scrypt$hash-of-temp");
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void errors.push(args));
});

const ALL = [
  ["activate", activateAccount],
  ["disable", disableAccount],
  ["enable", enableAccount],
  ["make_admin", makeAdmin],
  ["remove_admin", removeAdmin],
  ["reset_password", resetPassword],
] as const;

describe.each(ALL)("%s", (action, serverAction) => {
  it("is refused for anyone who is not a signed-in administrator, and changes nothing", async () => {
    // requireAdmin() throws: a redirect to /login, or the not-found response for a non-admin.
    const notFound = Object.assign(new Error("NEXT_HTTP_ERROR_FALLBACK;404"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    auth.requireAdmin.mockRejectedValue(notFound);
    await expect(serverAction(TARGET)).rejects.toBe(notFound);
    expect(db.changeAccount).not.toHaveBeenCalled();
    expect(password.hashPassword).not.toHaveBeenCalled();
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("applies the change as the signed-in administrator and refreshes the page", async () => {
    const result = await serverAction(TARGET);
    expect(result.ok).toBe(true);
    expect(db.changeAccount).toHaveBeenCalledWith(
      "admin-1",
      TARGET,
      action,
      action === "reset_password" ? "scrypt$hash-of-temp" : undefined,
    );
    expect(cache.refresh).toHaveBeenCalledTimes(1);
  });

  it("passes the untrusted ID on as it is, for the database layer to check", async () => {
    await serverAction({ evil: true } as unknown as string);
    expect(db.changeAccount.mock.calls[0]![1]).toEqual({ evil: true });
  });

  it("explains a refusal, without refreshing", async () => {
    db.changeAccount.mockResolvedValue({ ok: false, reason: "last_admin" });
    await expect(serverAction(TARGET)).resolves.toEqual({
      ok: false,
      message: "This is the last active administrator. Make someone else an administrator first.",
    });
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("reports a database failure without its details", async () => {
    db.changeAccount.mockRejectedValue(Object.assign(new Error("key (email)=(a@example.test) ECONNREFUSED"), { code: "57P01" }));
    const result = await serverAction(TARGET);
    expect(result).toEqual({ ok: false, message: "The change could not be saved. Check your connection and try again." });
    expect(errors).toEqual([[`Account change (${action}) failed: Error (57P01)`]]);
  });
});

describe("resetPassword", () => {
  it("returns the temporary password once, and stores only its hash", async () => {
    const result = await resetPassword(TARGET);
    expect(result).toEqual({
      ok: true,
      message: "Aisha's password has been reset and they have been signed out.",
      temporaryPassword: TEMP,
    });
    expect(password.hashPassword).toHaveBeenCalledWith(TEMP);
    expect(JSON.stringify(db.changeAccount.mock.calls)).not.toContain(TEMP);
  });

  it("does not return a temporary password when the reset is refused", async () => {
    db.changeAccount.mockResolvedValue({ ok: false, reason: "self" });
    const result = await resetPassword(TARGET);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(TEMP);
  });

  it("never logs the temporary password", async () => {
    db.changeAccount.mockRejectedValue(new Error(`boom ${TEMP}`));
    await resetPassword(TARGET);
    expect(JSON.stringify(errors)).not.toContain(TEMP);
  });
});

describe("other actions", () => {
  it("never return a temporary password", async () => {
    for (const [, serverAction] of ALL.filter(([a]) => a !== "reset_password")) {
      expect(await serverAction(TARGET)).not.toHaveProperty("temporaryPassword");
    }
    expect(password.generateTemporaryPassword).not.toHaveBeenCalled();
  });
});
