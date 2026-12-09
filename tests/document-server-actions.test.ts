import { beforeEach, describe, expect, it, vi } from "vitest";
import { DOCUMENT_MESSAGES, MAX_DOCUMENT_BYTES } from "@/lib/documents";
import { EDIT_FAILED } from "@/lib/parcel-edit";
import { tinyPng } from "./helpers/sample-files";

// Ticket 42: the document Server Actions (ARCHITECTURE.md §10.9). The session
// and the database are replaced here; tests/db/documents.test.ts runs the
// real write path against Postgres.

const auth = vi.hoisted(() => ({ requireAdmin: vi.fn() }));
const db = vi.hoisted(() => ({
  uploadDocument: vi.fn(),
  uploadDocumentVersion: vi.fn(),
  archiveDocument: vi.fn(),
  restoreDocument: vi.fn(),
}));
const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
vi.mock("@/lib/db/documents", () => db);
vi.mock("next/cache", () => cache);

const { uploadDocumentAction, uploadVersionAction, archiveDocumentAction, restoreDocumentAction } = await import("@/app/assessment/[id]/actions");

const ADMIN = { id: "admin-1", name: "Admin", role: "admin", mustChangePassword: false };
const DOC = "0b8f0a8e-3a8e-4d5c-9c48-2f8f0e6b1d11";
const OK = { ok: true, documentId: DOC, version: 1, entryId: "12" };

function newDocumentForm(file: File = new File([Buffer.from(tinyPng())], "site.png", { type: "image/png" })): FormData {
  const form = new FormData();
  form.set("parcelId", "DL-SEL-001");
  form.set("title", "Site photo");
  form.set("kind", "photo");
  form.set("sample", "on");
  form.set("file", file);
  return form;
}

function versionForm(file: File = new File([Buffer.from(tinyPng())], "v2.png", { type: "image/png" })): FormData {
  const form = new FormData();
  form.set("documentId", DOC);
  form.set("currentVersion", "1");
  form.set("sample", "on");
  form.set("file", file);
  return form;
}

const errors: unknown[][] = [];
beforeEach(() => {
  vi.clearAllMocks();
  errors.length = 0;
  auth.requireAdmin.mockResolvedValue(ADMIN);
  for (const fn of Object.values(db)) fn.mockResolvedValue(OK);
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void errors.push(args));
});

const ALL = [
  ["uploadDocumentAction", () => uploadDocumentAction(newDocumentForm()), db.uploadDocument],
  ["uploadVersionAction", () => uploadVersionAction(versionForm()), db.uploadDocumentVersion],
  ["archiveDocumentAction", () => archiveDocumentAction(DOC), db.archiveDocument],
  ["restoreDocumentAction", () => restoreDocumentAction(DOC), db.restoreDocument],
] as const;

describe.each(ALL)("%s", (_name, call, dbFn) => {
  it("is refused for anyone who is not a signed-in administrator, and stores nothing", async () => {
    // requireAdmin() throws: a redirect to /login, or the not-found response for a non-admin.
    const notFound = Object.assign(new Error("NEXT_HTTP_ERROR_FALLBACK;404"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    auth.requireAdmin.mockRejectedValue(notFound);
    await expect(call()).rejects.toBe(notFound);
    expect(dbFn).not.toHaveBeenCalled();
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("makes the change as the signed-in administrator and refreshes the page", async () => {
    await expect(call()).resolves.toEqual(OK);
    expect(dbFn).toHaveBeenCalledTimes(1);
    expect(dbFn.mock.calls[0]!.at(-1)).toBe("admin-1");
    expect(cache.refresh).toHaveBeenCalledTimes(1);
  });

  it("returns a refusal as it is, without refreshing", async () => {
    const refused = { ok: false, reason: "refused", message: "This document is already archived." };
    dbFn.mockResolvedValue(refused);
    await expect(call()).resolves.toEqual(refused);
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it("reports a database failure without its details, and stores nothing", async () => {
    dbFn.mockRejectedValue(Object.assign(new Error("connect ECONNREFUSED postgresql://secret@host"), { code: "ECONNREFUSED" }));
    await expect(call()).resolves.toEqual({ ok: false, reason: "error", message: EDIT_FAILED });
    expect(cache.refresh).not.toHaveBeenCalled();
    expect(JSON.stringify(errors)).not.toContain("secret");
  });
});

describe("the upload actions", () => {
  it("pass the form's fields and the whole file on, untrusted", async () => {
    await uploadDocumentAction(newDocumentForm());
    const [parcelId, input] = db.uploadDocument.mock.calls[0]!;
    expect(parcelId).toBe("DL-SEL-001");
    expect(input).toMatchObject({ title: "Site photo", kind: "photo", sample: "on", filename: "site.png" });
    expect(Buffer.compare(Buffer.from(input.bytes), Buffer.from(tinyPng()))).toBe(0);

    await uploadVersionAction(versionForm());
    const [documentId, versionInput, currentVersion] = db.uploadDocumentVersion.mock.calls[0]!;
    expect([documentId, currentVersion]).toEqual([DOC, "1"]);
    expect(versionInput).toMatchObject({ title: undefined, kind: undefined, filename: "v2.png" });
  });

  it("refuse a file over 4 MB by its size, before reading it or reaching the database", async () => {
    const big = new File([new Uint8Array(MAX_DOCUMENT_BYTES + 1)], "big.png", { type: "image/png" });
    const arrayBuffer = vi.spyOn(big, "arrayBuffer");
    const expected = { ok: false, reason: "invalid", errors: { file: DOCUMENT_MESSAGES.fileTooLarge } };
    await expect(uploadDocumentAction(newDocumentForm(big))).resolves.toEqual(expected);
    await expect(uploadVersionAction(versionForm(big))).resolves.toEqual(expected);
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(db.uploadDocument).not.toHaveBeenCalled();
    expect(db.uploadDocumentVersion).not.toHaveBeenCalled();
  });

  it("pass no bytes on when no file was chosen, so the checks name the field", async () => {
    const form = newDocumentForm();
    form.delete("file");
    await uploadDocumentAction(form);
    expect(db.uploadDocument.mock.calls[0]![1]).toMatchObject({ bytes: null });
  });
});
