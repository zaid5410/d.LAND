import { describe, expect, it } from "vitest";
import {
  cleanFilename,
  contentDisposition,
  DOCUMENT_KIND_LABELS,
  DOCUMENT_KINDS,
  DOCUMENT_MESSAGES,
  documentHref,
  documentSummary,
  formatFileSize,
  isDocumentId,
  MAX_DOCUMENT_BYTES,
  parseVersion,
  sniffMediaType,
  toDocumentView,
  UPLOAD_BODY_LIMIT_BYTES,
  validateDocumentUpload,
  type DocumentSnapshot,
  type DocumentUploadInput,
} from "../lib/documents";
import { htmlPage, pngOfSize, tinyJpeg, tinyPdf, tinyPng } from "./helpers/sample-files";

// Ticket 42: the pure rules for documents (ARCHITECTURE.md §10.9, D29).

describe("sniffMediaType", () => {
  it("recognises a PDF, a PNG and a JPEG by their first bytes", () => {
    expect(sniffMediaType(tinyPdf())).toBe("application/pdf");
    expect(sniffMediaType(tinyPng())).toBe("image/png");
    expect(sniffMediaType(tinyJpeg())).toBe("image/jpeg");
  });

  it("refuses a GIF, HTML, an empty file and a file shorter than a signature", () => {
    expect(sniffMediaType(new TextEncoder().encode("GIF89a\x01\x00"))).toBeNull();
    expect(sniffMediaType(htmlPage())).toBeNull();
    expect(sniffMediaType(new Uint8Array())).toBeNull();
    expect(sniffMediaType(tinyPng().subarray(0, 7))).toBeNull();
    expect(sniffMediaType(new TextEncoder().encode("%PDF"))).toBeNull();
    expect(sniffMediaType(Uint8Array.from([0xff, 0xd8]))).toBeNull();
  });
});

function upload(bytes: Uint8Array | null, overrides: Partial<DocumentUploadInput> = {}): DocumentUploadInput {
  return {
    title: "Site visit photo",
    kind: "photo",
    sample: "on",
    filename: "visit.png",
    size: bytes?.byteLength ?? null,
    head: bytes,
    ...overrides,
  };
}

describe("validateDocumentUpload", () => {
  it("accepts a new document and returns it cleaned", () => {
    const result = validateDocumentUpload(upload(tinyPng(), { title: "  Site visit photo  " }), "document");
    expect(result).toEqual({
      ok: true,
      value: { title: "Site visit photo", kind: "photo", filename: "visit.png", mediaType: "image/png", size: tinyPng().byteLength },
    });
  });

  it("accepts a new version without a title or kind", () => {
    const result = validateDocumentUpload(upload(tinyPdf(), { title: undefined, kind: undefined, filename: "v2.pdf", sample: true }), "version");
    expect(result).toMatchObject({ ok: true, value: { title: null, kind: null, filename: "v2.pdf", mediaType: "application/pdf" } });
  });

  it("checks the file by its bytes, whatever its name says, and gives it the matching extension", () => {
    expect(validateDocumentUpload(upload(htmlPage(), { filename: "plan.png" }), "document")).toEqual({
      ok: false,
      errors: { file: DOCUMENT_MESSAGES.fileType },
    });
    expect(validateDocumentUpload(upload(tinyJpeg(), { filename: "report.exe" }), "document")).toMatchObject({
      ok: true,
      value: { filename: "report.jpg", mediaType: "image/jpeg" },
    });
  });

  it.each([
    ["", DOCUMENT_MESSAGES.titleMissing],
    ["   ", DOCUMENT_MESSAGES.titleMissing],
    [undefined, DOCUMENT_MESSAGES.titleMissing],
    ["x".repeat(121), DOCUMENT_MESSAGES.titleTooLong],
    ["Line one\nline two", DOCUMENT_MESSAGES.titleControl],
    ["Tab\there", DOCUMENT_MESSAGES.titleControl],
    ["Nul\u0000", DOCUMENT_MESSAGES.titleControl],
  ])("refuses the title %j", (title, message) => {
    expect(validateDocumentUpload(upload(tinyPng(), { title }), "document")).toEqual({ ok: false, errors: { title: message } });
  });

  it("allows a title of exactly 120 characters, counting characters, not code units", () => {
    expect(validateDocumentUpload(upload(tinyPng(), { title: "é".repeat(120) }), "document").ok).toBe(true);
    expect(validateDocumentUpload(upload(tinyPng(), { title: "😀".repeat(120) }), "document").ok).toBe(true);
  });

  it.each([undefined, "", "deed", "Photo"])("refuses the kind %j", (kind) => {
    expect(validateDocumentUpload(upload(tinyPng(), { kind }), "document")).toEqual({ ok: false, errors: { kind: DOCUMENT_MESSAGES.kindMissing } });
  });

  it("refuses no file, an empty file and a file over 4 MB", () => {
    expect(validateDocumentUpload(upload(null), "document")).toEqual({ ok: false, errors: { file: DOCUMENT_MESSAGES.fileMissing } });
    expect(validateDocumentUpload(upload(new Uint8Array()), "document")).toEqual({ ok: false, errors: { file: DOCUMENT_MESSAGES.fileEmpty } });
    expect(validateDocumentUpload(upload(pngOfSize(MAX_DOCUMENT_BYTES)), "document").ok).toBe(true);
    expect(validateDocumentUpload(upload(pngOfSize(MAX_DOCUMENT_BYTES + 1)), "document")).toEqual({
      ok: false,
      errors: { file: DOCUMENT_MESSAGES.fileTooLarge },
    });
  });

  it.each([false, undefined, "", "off", "true"])("refuses the sample tick box %j", (sample) => {
    expect(validateDocumentUpload(upload(tinyPng(), { sample }), "version")).toEqual({ ok: false, errors: { sample: DOCUMENT_MESSAGES.sample } });
  });

  it("reports every problem at once", () => {
    const result = validateDocumentUpload({ title: "", kind: "x", sample: undefined, filename: "a", size: 0, head: new Uint8Array() }, "document");
    expect(result).toEqual({
      ok: false,
      errors: {
        title: DOCUMENT_MESSAGES.titleMissing,
        kind: DOCUMENT_MESSAGES.kindMissing,
        file: DOCUMENT_MESSAGES.fileEmpty,
        sample: DOCUMENT_MESSAGES.sample,
      },
    });
  });

  it("keeps the upload limit under Vercel's 4.5 MB with room for the form", () => {
    expect(MAX_DOCUMENT_BYTES).toBe(4_194_304);
    expect(UPLOAD_BODY_LIMIT_BYTES).toBeGreaterThan(MAX_DOCUMENT_BYTES + 20 * 1024);
    expect(UPLOAD_BODY_LIMIT_BYTES).toBeLessThan(4_500_000);
  });
});

describe("cleanFilename", () => {
  it.each([
    ["photo.png", "image/png", "photo.png"],
    ["C:\\Users\\aisha\\Desktop\\plan.PNG", "image/png", "plan.png"],
    ["../../etc/passwd", "application/pdf", "passwd.pdf"],
    ['a"b;c.pdf', "application/pdf", "abc.pdf"],
    ["two  words\t.pdf", "application/pdf", "two words.pdf"],
    [".hidden", "image/jpeg", "hidden.jpg"],
    ["", "image/jpeg", "document.jpg"],
    [42, "image/jpeg", "document.jpg"],
    ["report.final.jpeg", "image/jpeg", "report.final.jpg"],
  ] as const)("cleans %j to %j", (name, type, expected) => {
    expect(cleanFilename(name, type)).toBe(expected);
  });

  it("keeps at most 120 characters with the extension", () => {
    const cleaned = cleanFilename(`${"a".repeat(300)}.pdf`, "application/pdf");
    expect(cleaned).toHaveLength(120);
    expect(cleaned.endsWith(".pdf")).toBe(true);
  });
});

describe("contentDisposition", () => {
  it("always gives attachment, with a plain and an encoded name", () => {
    expect(contentDisposition("plan.pdf")).toBe(`attachment; filename="plan.pdf"; filename*=UTF-8''plan.pdf`);
  });

  it("escapes quotes, non-ASCII and folder separators", () => {
    const header = contentDisposition('Pelan "tapak" é/../x.pdf');
    expect(header.startsWith('attachment; filename="')).toBe(true);
    const plain = /filename="([^"]*)"/.exec(header)![1]!;
    expect(plain).toMatch(/^[A-Za-z0-9._ ()-]+$/);
    expect(header).not.toContain("/");
    expect(header).toContain("filename*=UTF-8''x.pdf");
    expect(contentDisposition("é (1).pdf")).toBe(`attachment; filename="_ (1).pdf"; filename*=UTF-8''%C3%A9%20%281%29.pdf`);
    expect(contentDisposition("a\r\nb.pdf")).not.toMatch(/[\r\n]/);
  });
});

describe("formatFileSize", () => {
  it.each([
    [0, "0 bytes"],
    [1, "1 byte"],
    [512, "512 bytes"],
    [1024, "1 KB"],
    [831_488, "812 KB"],
    [1_258_291, "1.2 MB"],
    [MAX_DOCUMENT_BYTES, "4.0 MB"],
  ])("shows %i as %s", (bytes, text) => {
    expect(formatFileSize(bytes)).toBe(text);
  });
});

describe("documentSummary", () => {
  const snapshot: DocumentSnapshot = {
    id: "0b8f0a8e-3a8e-4d5c-9c48-2f8f0e6b1d11",
    parcelId: "DL-SEL-001",
    title: "Site visit photo",
    kind: "photo",
    archived: false,
    version: 1,
    filename: "visit.jpg",
    mediaType: "image/jpeg",
    sizeBytes: 831_488,
    sha256: "0".repeat(64),
  };

  it("writes each event's line", () => {
    expect(documentSummary("upload", null, snapshot)).toBe("Uploaded “Site visit photo” (Photo, version 1, JPEG image, 812 KB)");
    const v2 = { ...snapshot, version: 2, mediaType: "application/pdf" as const, sizeBytes: 1_258_291 };
    expect(documentSummary("upload", snapshot, v2)).toBe("Uploaded version 2 of “Site visit photo” (PDF, 1.2 MB)");
    expect(documentSummary("archive", snapshot, { ...snapshot, archived: true })).toBe("Archived “Site visit photo”");
    expect(documentSummary("restore", { ...snapshot, archived: true }, snapshot)).toBe("Restored “Site visit photo”");
  });

  it("shortens a long title", () => {
    const line = documentSummary("archive", snapshot, { ...snapshot, title: "t".repeat(120) });
    expect(line).toBe(`Archived “${"t".repeat(79)}…”`);
  });
});

describe("ids, versions and links", () => {
  it("accepts only lower-case UUIDs as document IDs", () => {
    expect(isDocumentId("0b8f0a8e-3a8e-4d5c-9c48-2f8f0e6b1d11")).toBe(true);
    expect(isDocumentId("0B8F0A8E-3A8E-4D5C-9C48-2F8F0E6B1D11")).toBe(false);
    expect(isDocumentId("../etc")).toBe(false);
    expect(isDocumentId(7)).toBe(false);
  });

  it.each([
    ["1", 1],
    ["10", 10],
    [3, 3],
    ["0", null],
    ["11", null],
    ["01", null],
    ["1.0", null],
    ["", null],
    [1.5, null],
    [undefined, null],
  ] as const)("reads the version %j as %j", (value, expected) => {
    expect(parseVersion(value)).toBe(expected);
  });

  it("builds the download link", () => {
    expect(documentHref("0b8f0a8e-3a8e-4d5c-9c48-2f8f0e6b1d11", 2)).toBe("/documents/0b8f0a8e-3a8e-4d5c-9c48-2f8f0e6b1d11/2");
  });

  it("labels each of the six kinds", () => {
    expect(DOCUMENT_KINDS.map((k) => DOCUMENT_KIND_LABELS[k])).toEqual(["Title search", "Site report", "Valuation", "Plan", "Photo", "Other"]);
  });
});

describe("toDocumentView", () => {
  const id = "0b8f0a8e-3a8e-4d5c-9c48-2f8f0e6b1d11";
  const time = (iso: string) => `at ${iso.slice(0, 10)}`;

  it("formats each version, newest first, and names the uploader or says it is not recorded", () => {
    const view = toDocumentView(
      {
        id,
        title: "Title search (sample)",
        kind: "title_search",
        archivedAt: null,
        archivedBy: null,
        versions: [
          { version: 2, filename: "v2.pdf", mediaType: "application/pdf", sizeBytes: 1_258_291, uploadedBy: null, uploadedAt: "2026-12-09T03:00:00.000Z" },
          { version: 1, filename: "v1.png", mediaType: "image/png", sizeBytes: 512, uploadedBy: "Aisha Rahman", uploadedAt: "2026-12-08T03:00:00.000Z" },
        ],
      },
      time,
    );
    expect(view).toEqual({
      id,
      title: "Title search (sample)",
      kind: "Title search",
      archivedMeta: null,
      versions: [
        { version: 2, href: `/documents/${id}/2`, filename: "v2.pdf", file: "PDF, 1.2 MB", meta: "Uploader not recorded, at 2026-12-09" },
        { version: 1, href: `/documents/${id}/1`, filename: "v1.png", file: "PNG image, 512 bytes", meta: "Uploaded by Aisha Rahman, at 2026-12-08" },
      ],
    });
  });

  it("says who archived a document and when", () => {
    const base = { id, title: "t", kind: "other" as const, versions: [] };
    expect(toDocumentView({ ...base, archivedAt: "2026-12-09T03:00:00.000Z", archivedBy: "Aisha Rahman" }, time).archivedMeta).toBe(
      "Archived by Aisha Rahman, at 2026-12-09",
    );
    expect(toDocumentView({ ...base, archivedAt: "2026-12-09T03:00:00.000Z", archivedBy: null }, time).archivedMeta).toBe(
      "Archived, by someone not recorded, at 2026-12-09",
    );
  });
});

describe("wording", () => {
  it("uses no banned word in any message the forms show", async () => {
    const { BANNED_PATTERN } = await import("../lib/config/wording");
    const { SAMPLE_CONFIRMATION } = await import("../lib/documents");
    for (const text of [...Object.values(DOCUMENT_MESSAGES), SAMPLE_CONFIRMATION]) expect(text).not.toMatch(BANNED_PATTERN);
  });
});
