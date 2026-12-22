import { beforeEach, describe, expect, it, vi } from "vitest";
import { EDIT_FAILED } from "@/lib/parcel-edit";

// Tickets 37–39 and 45: the parcel edit Server Actions (ARCHITECTURE.md §10.7). The
// session and the database are replaced here; tests/db/parcel-edits.test.ts
// runs the real write path against Postgres.

const auth = vi.hoisted(() => ({ requireAdmin: vi.fn() }));
const db = vi.hoisted(() => ({
  saveParcelFacts: vi.fn(),
  saveParcelOptions: vi.fn(),
  saveParcelScreening: vi.fn(),
  undoLatestChange: vi.fn(),
  revertToOriginal: vi.fn(),
  archiveParcel: vi.fn(),
}));
const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
vi.mock("@/lib/db/parcel-edits", () => db);
vi.mock("next/cache", () => cache);

const { saveFacts, saveOptions, saveScreening, undoChange, revertParcel, archive } = await import("@/app/admin/parcels/[id]/edit/actions");

const ADMIN = { id: "admin-1", name: "Admin", role: "admin", mustChangePassword: false };
const OK = { ok: true, version: 3, entryId: "12" };

const errors: unknown[][] = [];
beforeEach(() => {
  vi.clearAllMocks();
  errors.length = 0;
  auth.requireAdmin.mockResolvedValue(ADMIN);
  for (const fn of Object.values(db)) fn.mockResolvedValue(OK);
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void errors.push(args));
});

const ALL = [
  ["saveFacts", () => saveFacts("DL-SEL-001", { district: "Klang" }), db.saveParcelFacts, ["DL-SEL-001", { district: "Klang" }]],
  ["saveOptions", () => saveOptions("DL-SEL-001", { options: [] }), db.saveParcelOptions, ["DL-SEL-001", { options: [] }]],
  ["saveScreening", () => saveScreening("DL-SEL-001", { soil: {} }, 2), db.saveParcelScreening, ["DL-SEL-001", { soil: {} }, 2]],
  ["undoChange", () => undoChange("DL-SEL-001", "12"), db.undoLatestChange, ["DL-SEL-001", "12"]],
  ["revertParcel", () => revertParcel("DL-SEL-001", 2), db.revertToOriginal, ["DL-SEL-001", 2]],
] as const;

describe.each(ALL)("%s", (_name, call, dbFn, args) => {
  it("is refused for anyone who is not a signed-in administrator, and changes nothing", async () => {
    // requireAdmin() throws: a redirect to /login, or the not-found response for a non-admin.
    const notFound = Object.assign(new Error("NEXT_HTTP_ERROR_FALLBACK;404"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    auth.requireAdmin.mockRejectedValue(notFound);
    await expect(call()).rejects.toBe(notFound);
    expect(dbFn).not.toHaveBeenCalled();
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("makes the change as the signed-in administrator, passing the untrusted input on, and refreshes the page", async () => {
    await expect(call()).resolves.toEqual(OK);
    expect(dbFn).toHaveBeenCalledWith(...args, "admin-1");
    expect(cache.refresh).toHaveBeenCalledTimes(1);
  });

  it("returns a refusal as it is, without refreshing", async () => {
    const conflict = { ok: false, reason: "conflict", message: "This parcel was changed by someone else. Reload to see the latest version." };
    dbFn.mockResolvedValue(conflict);
    await expect(call()).resolves.toEqual(conflict);
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("reports a database failure without its details, and changes nothing", async () => {
    dbFn.mockRejectedValue(Object.assign(new Error("connect ECONNREFUSED postgresql://secret@host"), { code: "ECONNREFUSED" }));
    await expect(call()).resolves.toEqual({ ok: false, reason: "error", message: EDIT_FAILED });
    expect(cache.refresh).not.toHaveBeenCalled();
    expect(JSON.stringify(errors)).not.toContain("secret");
  });
});

describe("archive (ticket 39)", () => {
  it("is refused for anyone who is not a signed-in administrator, and changes nothing", async () => {
    const notFound = Object.assign(new Error("NEXT_HTTP_ERROR_FALLBACK;404"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    auth.requireAdmin.mockRejectedValue(notFound);
    await expect(archive("DL-SEL-001", 2)).rejects.toBe(notFound);
    expect(db.archiveParcel).not.toHaveBeenCalled();
  });

  it("archives as the signed-in administrator without refreshing: the page opens the Archived list itself", async () => {
    await expect(archive("DL-SEL-001", 2)).resolves.toEqual(OK);
    expect(db.archiveParcel).toHaveBeenCalledWith("DL-SEL-001", 2, "admin-1");
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("reports a database failure without its details", async () => {
    db.archiveParcel.mockRejectedValue(new Error("connect ECONNREFUSED postgresql://secret@host"));
    await expect(archive("DL-SEL-001", 2)).resolves.toEqual({ ok: false, reason: "error", message: EDIT_FAILED });
    expect(JSON.stringify(errors)).not.toContain("secret");
  });
});
