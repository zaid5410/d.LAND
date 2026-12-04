import { beforeEach, describe, expect, it, vi } from "vitest";

// Ticket 18: the action tracker's Server Actions (ARCHITECTURE.md §10.4). The
// database layer is replaced here; tests/db/actions.test.ts covers it against
// a real Postgres. Ticket 21: each action checks the session first
// (tests/db/action-auth.test.ts runs that against a real Postgres too).

const db = vi.hoisted(() => ({ updateActionRow: vi.fn(), resetActionRows: vi.fn() }));
const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
const auth = vi.hoisted(() => ({ requireUser: vi.fn() }));
vi.mock("@/lib/db/actions", () => db);
vi.mock("next/cache", () => cache);
vi.mock("@/lib/auth/session", () => auth);

const { resetActions, updateAction } = await import("@/app/actions/actions");

beforeEach(() => {
  vi.clearAllMocks();
  auth.requireUser.mockResolvedValue({ id: "u-1", name: "Aisha", role: "user", mustChangePassword: false });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("without a valid session", () => {
  // requireUser() redirects to /login by throwing; the actions must let that
  // through, before they read or write anything.
  const redirect = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" });

  it("updateAction is refused and saves nothing", async () => {
    auth.requireUser.mockRejectedValue(redirect);
    await expect(updateAction({ parcelId: "DL-SEL-001" })).rejects.toBe(redirect);
    expect(db.updateActionRow).not.toHaveBeenCalled();
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("resetActions is refused and resets nothing", async () => {
    auth.requireUser.mockRejectedValue(redirect);
    await expect(resetActions()).rejects.toBe(redirect);
    expect(db.resetActionRows).not.toHaveBeenCalled();
  });
});

describe("updateAction", () => {
  it("passes the untrusted input to updateActionRow and refreshes the page after a save", async () => {
    const saved = { ok: true, row: { parcelId: "DL-SEL-001" } };
    db.updateActionRow.mockResolvedValue(saved);
    const input = { parcelId: "DL-SEL-001", extra: 1 };
    await expect(updateAction(input)).resolves.toBe(saved);
    // The change log names the signed-in user (ticket 22).
    expect(db.updateActionRow).toHaveBeenCalledWith(input, "u-1");
    expect(cache.refresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["invalid", { ok: false, reason: "invalid", errors: { nextAction: "Next action is required." } }],
    ["conflict", { ok: false, reason: "conflict", errors: { form: "This row was changed by someone else. Reload to see the latest version." } }],
  ])("returns a rejected (%s) edit as it is, without refreshing", async (_, rejected) => {
    db.updateActionRow.mockResolvedValue(rejected);
    await expect(updateAction({})).resolves.toBe(rejected);
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("reports a database failure as a message, without the error's details", async () => {
    db.updateActionRow.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.1:5432"));
    const result = await updateAction({});
    expect(result).toEqual({
      ok: false,
      reason: "error",
      errors: { form: "The edit could not be saved. Check your connection and try again." },
    });
    expect(JSON.stringify(result)).not.toContain("ECONNREFUSED");
    expect(cache.refresh).not.toHaveBeenCalled();
  });
});

describe("resetActions", () => {
  it("resets every row and refreshes the page", async () => {
    db.resetActionRows.mockResolvedValue({ deleted: 3 });
    await expect(resetActions()).resolves.toEqual({ ok: true });
    expect(db.resetActionRows).toHaveBeenCalledTimes(1);
    expect(db.resetActionRows).toHaveBeenCalledWith("u-1");
    expect(cache.refresh).toHaveBeenCalledTimes(1);
  });

  it("reports a database failure as a message", async () => {
    db.resetActionRows.mockRejectedValue(new Error("boom"));
    await expect(resetActions()).resolves.toEqual({
      ok: false,
      message: "The actions could not be reset. Check your connection and try again.",
    });
    expect(cache.refresh).not.toHaveBeenCalled();
  });
});
