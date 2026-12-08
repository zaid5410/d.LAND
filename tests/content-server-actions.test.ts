import { beforeEach, describe, expect, it, vi } from "vitest";
import { EDIT_FAILED } from "@/lib/parcel-edit";

// Ticket 40: the content edit Server Actions (ARCHITECTURE.md §10.8). The
// session and the database are replaced here; tests/db/content-edits.test.ts
// runs the real write path against Postgres.

const auth = vi.hoisted(() => ({ requireAdmin: vi.fn() }));
const db = vi.hoisted(() => ({
  saveSiteText: vi.fn(),
  undoSiteText: vi.fn(),
  saveFigure: vi.fn(),
  undoFigure: vi.fn(),
}));
const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
vi.mock("@/lib/db/content-edits", () => db);
vi.mock("next/cache", () => cache);

const { saveText, undoText, saveFigureRows, undoFigureChange } = await import("@/app/admin/content/[key]/actions");

const ADMIN = { id: "admin-1", name: "Admin", role: "admin", mustChangePassword: false };
const OK = { ok: true, version: 3, entryId: "12" };
const FORM = { rows: [{ key: "KPM", lots: 4, area: "100000" }] };

const errors: unknown[][] = [];
beforeEach(() => {
  vi.clearAllMocks();
  errors.length = 0;
  auth.requireAdmin.mockResolvedValue(ADMIN);
  for (const fn of Object.values(db)) fn.mockResolvedValue(OK);
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void errors.push(args));
});

const ALL = [
  ["saveText", () => saveText("banner.learning", "For learning only.", 0), db.saveSiteText, ["banner.learning", "For learning only.", 0]],
  ["undoText", () => undoText("banner.learning", "12"), db.undoSiteText, ["banner.learning", "12"]],
  ["saveFigureRows", () => saveFigureRows("kl_idle_figure", FORM, 0), db.saveFigure, ["kl_idle_figure", FORM, 0]],
  ["undoFigureChange", () => undoFigureChange("kl_idle_figure", "12"), db.undoFigure, ["kl_idle_figure", "12"]],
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
    const refused = { ok: false, reason: "invalid", errors: { text: "Remove “savings”." } };
    dbFn.mockResolvedValue(refused);
    await expect(call()).resolves.toEqual(refused);
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("reports a database failure without its details, and changes nothing", async () => {
    dbFn.mockRejectedValue(Object.assign(new Error("connect ECONNREFUSED postgresql://secret@host"), { code: "ECONNREFUSED" }));
    await expect(call()).resolves.toEqual({ ok: false, reason: "error", message: EDIT_FAILED });
    expect(cache.refresh).not.toHaveBeenCalled();
    expect(JSON.stringify(errors)).not.toContain("secret");
  });
});
