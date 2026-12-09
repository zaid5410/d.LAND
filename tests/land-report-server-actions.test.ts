import { beforeEach, describe, expect, it, vi } from "vitest";
import { EDIT_FAILED } from "@/lib/parcel-edit";

// Ticket 43: the land report Server Action (ARCHITECTURE.md §10.9). The
// session and the database are replaced here; tests/db/land-reports.test.ts
// runs the real write path against Postgres.

const auth = vi.hoisted(() => ({ requireAdmin: vi.fn() }));
const db = vi.hoisted(() => ({ submitLandReport: vi.fn() }));
const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
vi.mock("@/lib/db/land-reports", () => db);
vi.mock("next/cache", () => cache);

const { submitLandReportAction } = await import("@/app/admin/parcels/[id]/report/actions");

const ADMIN = { id: "admin-1", name: "Admin", role: "admin", mustChangePassword: false };
const OK = { ok: true, version: 3, entryId: "12", reportId: "0b8f0a8e-3a8e-4d5c-9c48-2f8f0e6b1d11" };
const INPUT = { inspectionDate: "2026-12-08", options: ["DL-SEL-001-retain"], findings: [], version: 2 };

const errors: unknown[][] = [];
beforeEach(() => {
  vi.clearAllMocks();
  errors.length = 0;
  auth.requireAdmin.mockResolvedValue(ADMIN);
  db.submitLandReport.mockResolvedValue(OK);
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void errors.push(args));
});

describe("submitLandReportAction", () => {
  it("is refused for anyone who is not a signed-in administrator, and changes nothing", async () => {
    const notFound = Object.assign(new Error("NEXT_HTTP_ERROR_FALLBACK;404"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    auth.requireAdmin.mockRejectedValue(notFound);
    await expect(submitLandReportAction("DL-SEL-001", INPUT)).rejects.toBe(notFound);
    expect(db.submitLandReport).not.toHaveBeenCalled();
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("submits as the signed-in administrator, passing the untrusted input on, and refreshes the page", async () => {
    await expect(submitLandReportAction("DL-SEL-001", INPUT)).resolves.toEqual(OK);
    expect(db.submitLandReport).toHaveBeenCalledWith("DL-SEL-001", INPUT, "admin-1");
    expect(cache.refresh).toHaveBeenCalledTimes(1);
  });

  it("returns a refusal as it is, without refreshing", async () => {
    const invalid = { ok: false, reason: "invalid", errors: { options: "Choose at least one option for the findings to apply to." } };
    db.submitLandReport.mockResolvedValue(invalid);
    await expect(submitLandReportAction("DL-SEL-001", INPUT)).resolves.toEqual(invalid);
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("says nothing was changed when the database fails, and logs the cause without the input", async () => {
    db.submitLandReport.mockRejectedValue(new Error("connection refused"));
    await expect(submitLandReportAction("DL-SEL-001", INPUT)).resolves.toEqual({ ok: false, reason: "error", message: EDIT_FAILED });
    expect(cache.refresh).not.toHaveBeenCalled();
    expect(errors).toHaveLength(1);
    expect(String(errors[0]![0])).toMatch(/^Land report failed: /);
    expect(String(errors[0]![0])).not.toContain("2026-12-08");
  });
});
