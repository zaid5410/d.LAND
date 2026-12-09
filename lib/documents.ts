// Documents on a parcel (ticket 42; ARCHITECTURE.md §9.2, §10.9, D29).
//
// Pure and browser-safe: the upload form runs these rules before it sends a
// file, and the server runs them again, on the whole file, before it stores
// one. A file's type is worked out from its first bytes, never from its name
// or the type the browser claims. Until D26 is approved every document is an
// invented sample, and the form must say so.

export type DocumentKind = "title_search" | "site_report" | "valuation" | "plan" | "photo" | "other";

export const DOCUMENT_KINDS: readonly DocumentKind[] = Object.freeze([
  "title_search",
  "site_report",
  "valuation",
  "plan",
  "photo",
  "other",
] as const);

export const DOCUMENT_KIND_LABELS: Readonly<Record<DocumentKind, string>> = Object.freeze({
  title_search: "Title search",
  site_report: "Site report",
  valuation: "Valuation",
  plan: "Plan",
  photo: "Photo",
  other: "Other",
});

export function isDocumentKind(value: unknown): value is DocumentKind {
  return typeof value === "string" && (DOCUMENT_KINDS as readonly string[]).includes(value);
}

export type DocumentMediaType = "application/pdf" | "image/png" | "image/jpeg";

export const DOCUMENT_MEDIA_TYPES: readonly DocumentMediaType[] = Object.freeze(["application/pdf", "image/png", "image/jpeg"] as const);

export const MEDIA_TYPE_LABELS: Readonly<Record<DocumentMediaType, string>> = Object.freeze({
  "application/pdf": "PDF",
  "image/png": "PNG image",
  "image/jpeg": "JPEG image",
});

/** The extension a stored file's name is given, to match its type. */
export const MEDIA_TYPE_EXTENSIONS: Readonly<Record<DocumentMediaType, string>> = Object.freeze({
  "application/pdf": ".pdf",
  "image/png": ".png",
  "image/jpeg": ".jpg",
});

export function isDocumentMediaType(value: unknown): value is DocumentMediaType {
  return typeof value === "string" && (DOCUMENT_MEDIA_TYPES as readonly string[]).includes(value);
}

/**
 * The largest file, in bytes: 4 MB. Uploads go through a Server Action, and
 * Vercel refuses a request body over 4.5 MB (the owner's decision of 9 Dec
 * 2026). The database holds the same limit.
 */
export const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;

/**
 * The Server Action body limit (next.config.ts): one file at the limit and
 * 256 KB for the form around it, still under Vercel's 4.5 MB.
 */
export const UPLOAD_BODY_LIMIT_BYTES = MAX_DOCUMENT_BYTES + 256 * 1024;

/** At most this many documents on one parcel, archived ones included. */
export const MAX_DOCUMENTS_PER_PARCEL = 20;
/** At most this many versions of one document. */
export const MAX_VERSIONS_PER_DOCUMENT = 10;
/** The longest title and file name. */
export const MAX_TITLE_LENGTH = 120;
export const MAX_FILENAME_LENGTH = 120;

/** How many leading bytes sniffMediaType() needs. */
export const SNIFF_BYTES = 8;

/** The label the upload form's tick box carries. Ticking it is required until D26. */
export const SAMPLE_CONFIRMATION = "This is an invented sample document, not a real record";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // "%PDF-"
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff] as const;

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  return bytes.length >= signature.length && signature.every((b, i) => bytes[i] === b);
}

/**
 * What a file is, from its first bytes: a PDF, a PNG or a JPEG, or null for
 * anything else (including a file too short to tell).
 */
export function sniffMediaType(bytes: Uint8Array): DocumentMediaType | null {
  if (startsWith(bytes, PDF_SIGNATURE)) return "application/pdf";
  if (startsWith(bytes, PNG_SIGNATURE)) return "image/png";
  if (startsWith(bytes, JPEG_SIGNATURE)) return "image/jpeg";
  return null;
}

// ---------------------------------------------------------------------------
// Showing documents
// ---------------------------------------------------------------------------

/** One stored version as the read path gives it (lib/db/documents.ts), without its content. */
export interface StoredVersion {
  version: number;
  filename: string;
  mediaType: DocumentMediaType;
  sizeBytes: number;
  /** The uploader's name, or null if not recorded. */
  uploadedBy: string | null;
  /** ISO timestamp. */
  uploadedAt: string;
}

/** One stored document as the read path gives it. */
export interface StoredDocument {
  id: string;
  title: string;
  kind: DocumentKind;
  archivedAt: string | null;
  archivedBy: string | null;
  /** Newest first. */
  versions: readonly StoredVersion[];
}

/** One version as the page shows it. */
export interface DocumentVersionView {
  version: number;
  href: string;
  filename: string;
  /** "PDF, 812 KB". */
  file: string;
  /** "Uploaded by Aisha Rahman, 9 Dec 2026, 10:42". */
  meta: string;
}

/** One document as the page shows it. */
export interface DocumentView {
  id: string;
  title: string;
  /** "Title search". */
  kind: string;
  /** "Archived by Aisha Rahman, 9 Dec 2026, 10:50", or null if active. */
  archivedMeta: string | null;
  /** Newest first: the first is the current version. Never empty. */
  versions: DocumentVersionView[];
}

/**
 * A stored document as the page shows it. `formatTime` turns an ISO
 * timestamp into a date and time (lib/format.ts formatTimestamp), passed in
 * so this module stays free of the formatting rules.
 */
export function toDocumentView(doc: StoredDocument, formatTime: (iso: string) => string): DocumentView {
  return {
    id: doc.id,
    title: doc.title,
    kind: DOCUMENT_KIND_LABELS[doc.kind],
    archivedMeta:
      doc.archivedAt === null
        ? null
        : `${doc.archivedBy === null ? "Archived, by someone not recorded" : `Archived by ${doc.archivedBy}`}, ${formatTime(doc.archivedAt)}`,
    versions: doc.versions.map((v) => ({
      version: v.version,
      href: documentHref(doc.id, v.version),
      filename: v.filename,
      file: `${MEDIA_TYPE_LABELS[v.mediaType]}, ${formatFileSize(v.sizeBytes)}`,
      meta: `${v.uploadedBy === null ? "Uploader not recorded" : `Uploaded by ${v.uploadedBy}`}, ${formatTime(v.uploadedAt)}`,
    })),
  };
}

// C0 and C1 control characters and DEL. Postgres refuses NUL in text, and the
// database checks titles and file names for control characters too.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const CONTROL_ALL = /[\u0000-\u001f\u007f-\u009f]/g;

/**
 * A file name safe to store and to send back in a download: any folder
 * dropped, control characters and `/ \ " ;` removed, the extension replaced
 * by the one that matches the file's type, and at most 120 characters.
 */
export function cleanFilename(name: unknown, mediaType: DocumentMediaType): string {
  const raw = typeof name === "string" ? name.normalize("NFC") : "";
  const base = raw.split(/[/\\]/).pop() ?? "";
  let stem = base.replace(CONTROL_ALL, "").replace(/[";]/g, "").replace(/\s+/g, " ").trim();
  const dot = stem.lastIndexOf(".");
  if (dot > 0) stem = stem.slice(0, dot);
  stem = stem.replace(/^\.+/, "").trim();
  if (stem === "") stem = "document";
  const extension = MEDIA_TYPE_EXTENSIONS[mediaType];
  return `${Array.from(stem).slice(0, MAX_FILENAME_LENGTH - extension.length).join("").trim()}${extension}`;
}

/** The fields of the upload forms that can be wrong. */
export type DocumentField = "title" | "kind" | "file" | "sample";
export type DocumentUploadErrors = Partial<Record<DocumentField, string>>;

export const DOCUMENT_MESSAGES = Object.freeze({
  titleMissing: "Enter a title.",
  titleTooLong: `Keep the title to ${MAX_TITLE_LENGTH} characters or fewer.`,
  titleControl: "The title cannot contain control characters, such as tabs or line breaks.",
  kindMissing: "Choose what kind of document this is.",
  fileMissing: "Choose a file to upload.",
  fileEmpty: "This file is empty.",
  fileTooLarge: `This file is larger than 4 MB, the most allowed.`,
  fileType: "Only PDF, PNG and JPEG files can be uploaded. This file is none of these, whatever its name says.",
  sample: `Tick “${SAMPLE_CONFIRMATION}”. Only invented sample documents may be uploaded until the owner decides on real data (D26).`,
});

/** A new document needs a title and a kind; a new version only a file. */
export type UploadMode = "document" | "version";

export interface DocumentUploadInput {
  title?: unknown;
  kind?: unknown;
  /** The tick box: true, or "on" as a form sends it. */
  sample: unknown;
  /** The file's name as the browser gave it. */
  filename: unknown;
  /** The file's size in bytes. */
  size: unknown;
  /** The file's first bytes (at least SNIFF_BYTES), or the whole file; null when no file was chosen. */
  head: Uint8Array | null;
}

export interface CheckedUpload {
  /** Null for a new version, which keeps its document's title. */
  title: string | null;
  kind: DocumentKind | null;
  filename: string;
  mediaType: DocumentMediaType;
  size: number;
}

export type DocumentUploadResult = { ok: true; value: CheckedUpload } | { ok: false; errors: DocumentUploadErrors };

function checkTitle(value: unknown): string | { error: string } {
  const title = typeof value === "string" ? value.normalize("NFC").trim() : "";
  if (title === "") return { error: DOCUMENT_MESSAGES.titleMissing };
  if (CONTROL.test(title)) return { error: DOCUMENT_MESSAGES.titleControl };
  if (Array.from(title).length > MAX_TITLE_LENGTH) return { error: DOCUMENT_MESSAGES.titleTooLong };
  return title;
}

/**
 * Checks an upload: for a new document its title and kind, and for both a new
 * document and a new version, the file (present, 1 byte to 4 MB, and a PDF,
 * PNG or JPEG by its first bytes) and the sample tick box. Returns every
 * problem, one per field, or the upload with its file name cleaned.
 */
export function validateDocumentUpload(input: DocumentUploadInput, mode: UploadMode): DocumentUploadResult {
  const errors: DocumentUploadErrors = {};
  let title: string | null = null;
  let kind: DocumentKind | null = null;
  if (mode === "document") {
    const checked = checkTitle(input.title);
    if (typeof checked === "string") title = checked;
    else errors.title = checked.error;
    if (isDocumentKind(input.kind)) kind = input.kind;
    else errors.kind = DOCUMENT_MESSAGES.kindMissing;
  }
  let mediaType: DocumentMediaType | null = null;
  const size = input.size;
  if (input.head === null || typeof size !== "number" || !Number.isSafeInteger(size) || size < 0) {
    errors.file = DOCUMENT_MESSAGES.fileMissing;
  } else if (size === 0) {
    errors.file = DOCUMENT_MESSAGES.fileEmpty;
  } else if (size > MAX_DOCUMENT_BYTES) {
    errors.file = DOCUMENT_MESSAGES.fileTooLarge;
  } else {
    mediaType = sniffMediaType(input.head);
    if (mediaType === null) errors.file = DOCUMENT_MESSAGES.fileType;
  }
  if (input.sample !== true && input.sample !== "on") errors.sample = DOCUMENT_MESSAGES.sample;
  if (Object.keys(errors).length > 0 || mediaType === null) return { ok: false, errors };
  return {
    ok: true,
    value: { title, kind, filename: cleanFilename(input.filename, mediaType), mediaType, size: size as number },
  };
}

// RFC 5987 attr-char: what may stand unescaped in filename*.
const ATTR_CHAR = /[A-Za-z0-9!#$&+.^_`|~-]/;

/**
 * The Content-Disposition header for a download: always `attachment`, so a
 * file is saved, never shown in the app. The plain `filename` is limited to
 * safe ASCII; `filename*` carries the full name, percent-encoded as UTF-8.
 */
export function contentDisposition(filename: string): string {
  const name = filename.replace(CONTROL_ALL, "").split(/[/\\]/).pop() || "document";
  const ascii = Array.from(name)
    .map((c) => (/[A-Za-z0-9._ ()-]/.test(c) ? c : "_"))
    .join("");
  const encoded = Array.from(new TextEncoder().encode(name))
    .map((b) => {
      const c = String.fromCharCode(b);
      return b < 0x80 && ATTR_CHAR.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
    })
    .join("");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** "512 bytes", "812 KB", "3.4 MB". */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "Not recorded";
  if (bytes < 1024) return bytes === 1 ? "1 byte" : `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

/**
 * A document as a change log entry holds it (`before` and `after`): its
 * details and its current version's, never the file itself.
 */
export interface DocumentSnapshot {
  id: string;
  parcelId: string;
  title: string;
  kind: DocumentKind;
  archived: boolean;
  version: number;
  filename: string;
  mediaType: DocumentMediaType;
  sizeBytes: number;
  sha256: string;
}

export type DocumentEvent = "upload" | "archive" | "restore";

function quoteTitle(title: string): string {
  const chars = Array.from(title.replace(/\s+/g, " "));
  return `“${chars.length <= 80 ? chars.join("") : `${chars.slice(0, 79).join("")}…`}”`;
}

/**
 * The change log line for a document change: "Uploaded “Site photo” (Photo,
 * version 1, JPEG image, 812 KB)", "Uploaded version 2 of “Title search”
 * (PDF, 1.2 MB)", "Archived “Title search”", "Restored “Title search”".
 */
export function documentSummary(event: DocumentEvent, before: DocumentSnapshot | null, after: DocumentSnapshot): string {
  const title = quoteTitle(after.title);
  const file = `${MEDIA_TYPE_LABELS[after.mediaType]}, ${formatFileSize(after.sizeBytes)}`;
  switch (event) {
    case "upload":
      return before === null
        ? `Uploaded ${title} (${DOCUMENT_KIND_LABELS[after.kind]}, version ${after.version}, ${file})`
        : `Uploaded version ${after.version} of ${title} (${file})`;
    case "archive":
      return `Archived ${title}`;
    case "restore":
      return `Restored ${title}`;
  }
}

/**
 * The Content-Security-Policy a download is sent with: a sandbox, with
 * nothing allowed. next.config.ts sets the same value for /documents/*
 * (tests/security-headers.test.ts checks the two match).
 */
export const DOWNLOAD_CSP = "sandbox; default-src 'none'";

/** The download link for one version. */
export function documentHref(documentId: string, version: number): string {
  return `/documents/${encodeURIComponent(documentId)}/${version}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Whether `value` could be a document ID (a lower-case UUID, as Postgres prints one). */
export function isDocumentId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/** A version number from a URL or form: a whole number from 1 to the limit, written plainly, or null. */
export function parseVersion(value: unknown): number | null {
  if (typeof value === "number") return Number.isInteger(value) && value >= 1 && value <= MAX_VERSIONS_PER_DOCUMENT ? value : null;
  if (typeof value !== "string" || !/^[1-9]\d?$/.test(value)) return null;
  const n = Number(value);
  return n <= MAX_VERSIONS_PER_DOCUMENT ? n : null;
}
