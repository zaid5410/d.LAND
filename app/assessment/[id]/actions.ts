"use server";

import { refresh } from "next/cache";
import { describeError } from "@/lib/auth/messages";
import { requireAdmin } from "@/lib/auth/session";
import {
  archiveDocument,
  restoreDocument,
  uploadDocument,
  uploadDocumentVersion,
  type DocumentFileInput,
  type DocumentOutcome,
} from "@/lib/db/documents";
import { DOCUMENT_MESSAGES, MAX_DOCUMENT_BYTES } from "@/lib/documents";
import { EDIT_FAILED } from "@/lib/parcel-edit";

// Server Actions for a parcel's documents (ticket 42; ARCHITECTURE.md §10.9,
// D29), on the assessment page.
//
// Each action calls requireAdmin() first, outside its try/catch: a caller
// without a valid session is redirected to /login, and a signed-in non-admin
// gets the not-found response, before anything is read or stored. Every
// field is untrusted. A file over the limit is refused by its size before its
// bytes are read; lib/db/documents.ts checks everything again, the type from
// the bytes, inside the transaction that writes. A change refreshes the page,
// so the list shows what is stored.
//
// The request body is capped by next.config.ts (serverActions.bodySizeLimit,
// UPLOAD_BODY_LIMIT_BYTES): one file at the limit and the form around it.

export type DocumentActionResult =
  | DocumentOutcome
  /** The database could not be reached, or failed. Nothing was stored. */
  | { ok: false; reason: "error"; message: string };

type FileRead = { bytes: Uint8Array | null; filename: unknown } | { tooLarge: true };

/** The form's file: its bytes and name, null bytes if none was chosen, or too large to read. */
async function readFile(form: FormData): Promise<FileRead> {
  const file = form.get("file");
  if (!(file instanceof File) || (file.size === 0 && file.name === "")) return { bytes: null, filename: null };
  if (file.size > MAX_DOCUMENT_BYTES) return { tooLarge: true };
  return { bytes: new Uint8Array(await file.arrayBuffer()), filename: file.name };
}

/** Runs a change as `userId` (an administrator, checked by the caller). */
async function run(name: string, userId: string, change: (userId: string) => Promise<DocumentOutcome>): Promise<DocumentActionResult> {
  let result: DocumentOutcome;
  try {
    result = await change(userId);
  } catch (error) {
    console.error(`Document change (${name}) failed: ${describeError(error)}`);
    return { ok: false, reason: "error", message: EDIT_FAILED };
  }
  if (result.ok) refresh();
  return result;
}

async function fileInput(form: FormData, withDetails: boolean): Promise<DocumentFileInput | DocumentActionResult> {
  const read = await readFile(form);
  if ("tooLarge" in read) return { ok: false, reason: "invalid", errors: { file: DOCUMENT_MESSAGES.fileTooLarge } };
  return {
    title: withDetails ? form.get("title") : undefined,
    kind: withDetails ? form.get("kind") : undefined,
    sample: form.get("sample"),
    filename: read.filename,
    bytes: read.bytes,
  };
}

function isResult(value: DocumentFileInput | DocumentActionResult): value is DocumentActionResult {
  return "ok" in value;
}

/** Uploads a new document to a parcel: `parcelId`, `title`, `kind`, `file` and the `sample` tick box. */
export async function uploadDocumentAction(form: FormData): Promise<DocumentActionResult> {
  const admin = await requireAdmin();
  const input = await fileInput(form, true);
  if (isResult(input)) return input;
  return run("upload", admin.id, (userId) => uploadDocument(form.get("parcelId"), input, userId));
}

/** Uploads a new version of a document: `documentId`, `currentVersion`, `file` and the `sample` tick box. */
export async function uploadVersionAction(form: FormData): Promise<DocumentActionResult> {
  const admin = await requireAdmin();
  const input = await fileInput(form, false);
  if (isResult(input)) return input;
  return run("new version", admin.id, (userId) => uploadDocumentVersion(form.get("documentId"), input, form.get("currentVersion"), userId));
}

/** Archives a document. */
export async function archiveDocumentAction(documentId: unknown): Promise<DocumentActionResult> {
  const admin = await requireAdmin();
  return run("archive", admin.id, (userId) => archiveDocument(documentId, userId));
}

/** Restores an archived document. */
export async function restoreDocumentAction(documentId: unknown): Promise<DocumentActionResult> {
  const admin = await requireAdmin();
  return run("restore", admin.id, (userId) => restoreDocument(documentId, userId));
}
