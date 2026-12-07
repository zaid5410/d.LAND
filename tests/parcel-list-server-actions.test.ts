import { beforeEach, describe, expect, it, vi } from "vitest";
import { EDIT_FAILED } from "@/lib/parcel-edit";

// Ticket 39: the Server Actions of the parcel list and the Add form
// (ARCHITECTURE.md §10.7). The session and the database are replaced here;
// tests/db/parcel-add-archive.test.ts runs the real write path against Postgres.

const auth = vi.hoisted(() => ({ requireAdmin: vi.fn() }));
const db = vi.hoisted(() => ({ createParcel: vi.fn(), restoreParcel: vi.fn() }));
const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
vi.mock("@/lib/db/parcel-edits", () => db);
vi.mock("next/cache", () => cache);

const { addParcel, restore } = await import("@/app/admin/parcels/actions");

const ADMIN = { id: "admin-1", name: "Admin", role: "admin", mustChangePassword: false };
const notFound = Object.assign(new Error("NEXT_HTTP_ERROR_FALLBACK;404"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" });

const errors: unknown[][] = [];
beforeEach(() => {
  vi.clearAllMocks();
  errors.length = 0;
  auth.requireAdmin.mockResolvedValue(ADMIN);
  db.createParcel.mockResolvedValue({ ok: true, id: "DL-SEL-007", version: 0, entryId: "5" });
  db.restoreParcel.mockResolvedValue({ ok: true, version: 3, entryId: "6" });
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void errors.push(args));
});

describe("addParcel", () => {
  it("is refused for anyone who is not a signed-in administrator, and adds nothing", async () => {
    auth.requireAdmin.mockRejectedValue(notFound);
    await expect(addParcel({ state: "Selangor" })).rejects.toBe(notFound);
    expect(db.createParcel).not.toHaveBeenCalled();
  });

  it("adds as the signed-in administrator, passing the untrusted form on", async () => {
    await expect(addParcel({ state: "Selangor" })).resolves.toEqual({ ok: true, id: "DL-SEL-007", version: 0, entryId: "5" });
    expect(db.createParcel).toHaveBeenCalledWith({ state: "Selangor" }, "admin-1");
  });

  it("returns field errors as they are", async () => {
    const invalid = { ok: false, reason: "invalid", errors: { areaHa: "Enter the area." } };
    db.createParcel.mockResolvedValue(invalid);
    await expect(addParcel({})).resolves.toEqual(invalid);
  });

  it("reports a database failure without its details", async () => {
    db.createParcel.mockRejectedValue(new Error("connect ECONNREFUSED postgresql://secret@host"));
    await expect(addParcel({})).resolves.toEqual({ ok: false, reason: "error", message: EDIT_FAILED });
    expect(JSON.stringify(errors)).not.toContain("secret");
  });
});

describe("restore", () => {
  it("is refused for anyone who is not a signed-in administrator, and changes nothing", async () => {
    auth.requireAdmin.mockRejectedValue(notFound);
    await expect(restore("DL-SEL-001", 2)).rejects.toBe(notFound);
    expect(db.restoreParcel).not.toHaveBeenCalled();
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("restores as the signed-in administrator and refreshes the list", async () => {
    await expect(restore("DL-SEL-001", 2)).resolves.toEqual({ ok: true, version: 3, entryId: "6" });
    expect(db.restoreParcel).toHaveBeenCalledWith("DL-SEL-001", 2, "admin-1");
    expect(cache.refresh).toHaveBeenCalledTimes(1);
  });

  it("returns a refusal without refreshing", async () => {
    const refused = { ok: false, reason: "refused", message: "This parcel is not archived, so there is nothing to restore." };
    db.restoreParcel.mockResolvedValue(refused);
    await expect(restore("DL-SEL-001", 2)).resolves.toEqual(refused);
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("reports a database failure without its details, and refreshes nothing", async () => {
    db.restoreParcel.mockRejectedValue(new Error("connect ECONNREFUSED postgresql://secret@host"));
    await expect(restore("DL-SEL-001", 2)).resolves.toEqual({ ok: false, reason: "error", message: EDIT_FAILED });
    expect(cache.refresh).not.toHaveBeenCalled();
    expect(JSON.stringify(errors)).not.toContain("secret");
  });
});
