"use client";

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import {
  archiveDocumentAction,
  restoreDocumentAction,
  uploadDocumentAction,
  uploadVersionAction,
  type DocumentActionResult,
} from "@/app/assessment/[id]/actions";
import { Button, Callout, Card, Pill, inputClass } from "@/components/ui";
import {
  DOCUMENT_KIND_LABELS,
  DOCUMENT_KINDS,
  MAX_DOCUMENTS_PER_PARCEL,
  MAX_VERSIONS_PER_DOCUMENT,
  SAMPLE_CONFIRMATION,
  SNIFF_BYTES,
  validateDocumentUpload,
  type DocumentField,
  type DocumentUploadErrors,
  type DocumentView,
  type UploadMode,
} from "@/lib/documents";
import { EDIT_FAILED } from "@/lib/parcel-edit";

// The Documents section of the assessment page (ticket 42; ARCHITECTURE.md
// §10.9, D29). Every signed-in user sees the list and downloads any version.
// Administrators also upload documents and new versions, and archive and
// restore documents.
//
// The forms run the same checks the server runs (validateDocumentUpload), on
// the file's size and its first bytes, before anything is sent, so a large
// or wrong file is refused at once. The server checks again, on the whole
// file, inside the transaction that stores it. After a change the page
// refreshes, the outcome is announced, and focus moves to it.

export interface DocumentsSectionProps {
  parcelId: string;
  isAdmin: boolean;
  active: readonly DocumentView[];
  archived: readonly DocumentView[];
  /** Every document on the parcel, archived ones included. */
  total: number;
}

interface Notice {
  ok: boolean;
  text: string;
}

const NOT_SAVED = "Nothing was uploaded. Correct the fields marked below.";

function failureText(result: Exclude<DocumentActionResult, { ok: true }>): string {
  switch (result.reason) {
    case "invalid":
      return NOT_SAVED;
    case "not_found":
      return "This parcel or document no longer exists. Reload the page.";
    default:
      return result.message;
  }
}

export function DocumentsSection({ parcelId, isAdmin, active, archived, total }: DocumentsSectionProps) {
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const focusNotice = useRef(false);

  // After a change the page refreshes; move focus to the message once the new
  // render is in place, so keyboard and screen reader users hear the outcome.
  useEffect(() => {
    if (!pending && focusNotice.current && notice) {
      focusNotice.current = false;
      noticeRef.current?.focus();
    }
  });

  /** Runs a change; returns its field errors, if the server refused the fields. */
  function call(action: () => Promise<DocumentActionResult>, done: string, onDone?: () => void, onFieldErrors?: (e: DocumentUploadErrors) => void) {
    // An earlier message, such as "Nothing was saved", must not stay while this runs.
    setNotice(null);
    startTransition(async () => {
      let result: DocumentActionResult;
      try {
        result = await action();
      } catch {
        result = { ok: false, reason: "error", message: EDIT_FAILED };
      }
      if (result.ok) {
        onDone?.();
        setNotice({ ok: true, text: done });
        focusNotice.current = true;
        return;
      }
      if (result.reason === "invalid" && onFieldErrors) {
        onFieldErrors(result.errors);
        setNotice({ ok: false, text: NOT_SAVED });
        return;
      }
      setNotice({ ok: false, text: failureText(result) });
      focusNotice.current = true;
    });
  }

  const atLimit = total >= MAX_DOCUMENTS_PER_PARCEL;

  return (
    <section id="documents" aria-labelledby="documents-heading" className="flex scroll-mt-24 flex-col gap-4" data-testid="documents">
      <div className="flex flex-col gap-1.5">
        <h2 id="documents-heading" className="text-h3 font-semibold text-navy">
          Documents
        </h2>
        <p className="text-[15px] text-body">
          Every document here is an <strong>invented sample</strong>, not a real record: no real title, plan, valuation or report may be
          stored until the owner decides on real data (D26). Documents always download to your device; they never open in the app.
        </p>
        {isAdmin && (
          // Ticket 43: a land report cites these documents as Gate 1 evidence.
          <p className="text-[15px] text-body">
            <a href={`/admin/parcels/${encodeURIComponent(parcelId)}/report`} className="font-semibold text-teal-ink underline" data-testid="documents-report-link">
              Write a land report
            </a>{" "}
            to update this parcel&apos;s Gate 1 checks, citing these documents as evidence.
          </p>
        )}
      </div>

      <div
        ref={noticeRef}
        tabIndex={-1}
        role="status"
        data-testid="documents-notice"
        className={`empty:hidden rounded-control px-3 py-2.5 text-sm font-semibold outline-offset-2 ${
          notice?.ok === false ? "border border-red-line bg-red-wash text-red-ink" : "bg-teal-soft text-teal-ink"
        }`}
      >
        {notice?.text}
      </div>

      {active.length === 0 ? (
        <p className="text-[15px] text-body" data-testid="documents-empty">
          No documents yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Documents" data-testid="document-list">
          {active.map((doc) => (
            <li key={doc.id}>
              <DocumentCard
                doc={doc}
                isAdmin={isAdmin}
                pending={pending}
                onArchive={() => call(() => archiveDocumentAction(doc.id), `Archived “${doc.title}”. It is listed under Archived documents, and can still be downloaded.`)}
                onUploadVersion={(form, done, onErrors) =>
                  call(() => uploadVersionAction(form), `Uploaded a new version of “${doc.title}”. It is now the current version.`, done, onErrors)
                }
              />
            </li>
          ))}
        </ul>
      )}

      {archived.length > 0 && (
        <details className="rounded-card border border-line bg-white p-4" data-testid="archived-documents">
          <summary className="cursor-pointer text-[15px] font-semibold text-navy">Archived documents ({archived.length})</summary>
          <ul className="mt-3 flex flex-col gap-3" aria-label="Archived documents">
            {archived.map((doc) => (
              <li key={doc.id}>
                <DocumentCard
                  doc={doc}
                  isAdmin={isAdmin}
                  pending={pending}
                  onRestore={() => call(() => restoreDocumentAction(doc.id), `Restored “${doc.title}” to the documents list.`)}
                />
              </li>
            ))}
          </ul>
        </details>
      )}

      {isAdmin &&
        (atLimit ? (
          <div data-testid="documents-limit">
            <Callout tone="neutral" role={null}>
              This parcel has {MAX_DOCUMENTS_PER_PARCEL} documents, the most allowed; archived documents count too.
            </Callout>
          </div>
        ) : (
          <Card aria-labelledby="upload-heading" className="flex flex-col gap-4 p-5">
            <h3 id="upload-heading" className="text-[17px] font-semibold text-navy">
              Upload a document
            </h3>
            <UploadForm
              mode="document"
              idPrefix="new-document"
              label="Upload a document"
              hidden={{ parcelId }}
              pending={pending}
              submitLabel="Upload document"
              onSubmit={(form, done, onErrors) =>
                call(() => uploadDocumentAction(form), "Uploaded. The document is listed above, and the upload is on Recent changes.", done, onErrors)
              }
            />
          </Card>
        ))}
    </section>
  );
}

function DocumentCard({
  doc,
  isAdmin,
  pending,
  onArchive,
  onRestore,
  onUploadVersion,
}: {
  doc: DocumentView;
  isAdmin: boolean;
  pending: boolean;
  onArchive?: () => void;
  onRestore?: () => void;
  onUploadVersion?: (form: FormData, done: () => void, onErrors: (e: DocumentUploadErrors) => void) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const current = doc.versions[0]!;
  const earlier = doc.versions.slice(1);
  const headingId = `doc-${doc.id}-title`;
  return (
    <article aria-labelledby={headingId} className="flex flex-col gap-3 rounded-card border border-line bg-white p-4" data-testid="document" data-document-id={doc.id}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id={headingId} className="break-words text-[16px] font-semibold text-ink">
              {doc.title}
            </h3>
            <Pill tone="neutral">{doc.kind}</Pill>
            <Pill tone="unknown">Sample</Pill>
          </div>
          <p className="text-[13px] text-muted" data-testid="document-details">
            Version {current.version} · {current.file} · {current.meta}
          </p>
          {doc.archivedMeta && <p className="text-[13px] text-muted">{doc.archivedMeta}</p>}
        </div>
        <a
          href={current.href}
          download={current.filename}
          className="inline-flex min-h-11 items-center rounded-control border border-field px-3 text-sm font-semibold text-teal no-underline hover:border-teal"
          data-testid="document-download"
        >
          Download<span className="sr-only">: {doc.title}, version {current.version}</span>
        </a>
      </div>

      {earlier.length > 0 && (
        <details data-testid="earlier-versions">
          <summary className="cursor-pointer text-sm font-semibold text-teal">
            Earlier versions ({earlier.length})<span className="sr-only"> of {doc.title}</span>
          </summary>
          <ul className="mt-2 flex flex-col gap-1.5 text-sm">
            {earlier.map((v) => (
              <li key={v.version} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <a href={v.href} download={v.filename} className="font-semibold text-teal underline underline-offset-2 hover:text-teal-hover">
                  Version {v.version}
                  <span className="sr-only"> of {doc.title}</span>
                </a>
                <span className="text-muted">
                  {v.file} · {v.meta}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {isAdmin && onUploadVersion && (
        <div className="flex flex-col gap-3 border-t border-line-soft pt-3">
          {doc.versions.length >= MAX_VERSIONS_PER_DOCUMENT ? (
            <p className="text-[13px] text-muted" data-testid="versions-limit">
              This document has {MAX_VERSIONS_PER_DOCUMENT} versions, the most allowed.
            </p>
          ) : (
            <details>
              <summary className="cursor-pointer text-sm font-semibold text-teal">
                Upload a new version<span className="sr-only"> of {doc.title}</span>
              </summary>
              <div className="mt-3">
                <UploadForm
                  mode="version"
                  idPrefix={`version-${doc.id}`}
                  label={`Upload a new version of ${doc.title}`}
                  hidden={{ documentId: doc.id, currentVersion: String(current.version) }}
                  pending={pending}
                  submitLabel="Upload new version"
                  onSubmit={onUploadVersion}
                />
              </div>
            </details>
          )}
          {confirming ? (
            <div className="flex flex-wrap items-center gap-3" role="group" aria-label={`Confirm archiving ${doc.title}`}>
              <p className="text-sm text-body">Archive “{doc.title}”? It stays downloadable under Archived documents, and can be restored.</p>
              <Button
                variant="danger-secondary"
                size="sm"
                disabled={pending}
                onClick={() => {
                  setConfirming(false);
                  onArchive?.();
                }}
              >
                Confirm archive
              </Button>
              <Button variant="secondary" size="sm" disabled={pending} onClick={() => setConfirming(false)}>
                Cancel
              </Button>
            </div>
          ) : (
            <div>
              <Button variant="secondary" size="sm" disabled={pending} onClick={() => setConfirming(true)}>
                Archive<span className="sr-only"> {doc.title}</span>
              </Button>
            </div>
          )}
        </div>
      )}

      {isAdmin && onRestore && (
        <div>
          <Button variant="secondary" size="sm" disabled={pending} onClick={onRestore}>
            Restore<span className="sr-only"> {doc.title}</span>
          </Button>
        </div>
      )}
    </article>
  );
}

const FIELD_ORDER: readonly DocumentField[] = ["title", "kind", "file", "sample"];
const FIELD_NAMES: Readonly<Record<DocumentField, string>> = { title: "Title", kind: "Kind", file: "File", sample: "Sample" };

function UploadForm({
  mode,
  idPrefix,
  label,
  hidden,
  pending,
  submitLabel,
  onSubmit,
}: {
  mode: UploadMode;
  idPrefix: string;
  label: string;
  hidden: Readonly<Record<string, string>>;
  pending: boolean;
  submitLabel: string;
  onSubmit: (form: FormData, done: () => void, onErrors: (e: DocumentUploadErrors) => void) => void;
}) {
  const [errors, setErrors] = useState<DocumentUploadErrors>({});
  const [checking, setChecking] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const uid = useId();
  const id = (field: DocumentField) => `${idPrefix}-${field}-${uid.replace(/[^A-Za-z0-9]/g, "")}`;
  const shown = FIELD_ORDER.filter((f) => errors[f] !== undefined);

  // A refused upload's summary takes focus, so its links to each field are read out.
  useEffect(() => {
    if (shown.length > 0 && !pending) summaryRef.current?.focus();
  }, [shown.length, pending, errors]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const file = form.get("file");
    const chosen = file instanceof File && !(file.size === 0 && file.name === "") ? file : null;
    setChecking(true);
    let head: Uint8Array | null = null;
    try {
      head = chosen === null ? null : new Uint8Array(await chosen.slice(0, SNIFF_BYTES).arrayBuffer());
    } finally {
      setChecking(false);
    }
    const checked = validateDocumentUpload(
      { title: form.get("title") ?? undefined, kind: form.get("kind") ?? undefined, sample: form.get("sample"), filename: chosen?.name ?? null, size: chosen?.size ?? null, head },
      mode,
    );
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    onSubmit(
      form,
      () => {
        formElement.reset();
        setErrors({});
      },
      setErrors,
    );
  }

  const busy = pending || checking;
  const describe = (field: DocumentField, hint?: string) => [hint, errors[field] ? `${id(field)}-error` : null].filter(Boolean).join(" ") || undefined;
  const errorText = (field: DocumentField) =>
    errors[field] && (
      <p id={`${id(field)}-error`} className="text-[13px] font-semibold text-red-ink" data-testid={`document-error-${field}`}>
        {errors[field]}
      </p>
    );

  return (
    <form ref={formRef} onSubmit={submit} noValidate aria-label={label} className="flex flex-col gap-4" data-testid={`upload-form-${mode}`}>
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}

      {shown.length > 0 && (
        <div ref={summaryRef} tabIndex={-1} className="rounded-control border border-red-line bg-red-wash px-3 py-2.5 text-sm text-red-ink outline-offset-2" data-testid="document-error-summary">
          <p className="font-semibold">Nothing was uploaded. Correct these fields:</p>
          <ul className="mt-1 list-disc pl-5">
            {shown.map((field) => (
              <li key={field}>
                <a href={`#${id(field)}`} className="underline underline-offset-2">
                  {FIELD_NAMES[field]}: {errors[field]}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {mode === "document" && (
        <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={id("title")} className="text-[13px] font-semibold text-body">
              Title
            </label>
            <input
              id={id("title")}
              name="title"
              maxLength={240}
              autoComplete="off"
              className={`${inputClass({ invalid: Boolean(errors.title) })} w-full`}
              aria-invalid={errors.title ? true : undefined}
              aria-describedby={describe("title", `${id("title")}-hint`)}
            />
            <p id={`${id("title")}-hint`} className="text-[13px] text-muted">
              At most 120 characters, for example “Title search (sample)”.
            </p>
            {errorText("title")}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={id("kind")} className="text-[13px] font-semibold text-body">
              Kind
            </label>
            <select
              id={id("kind")}
              name="kind"
              defaultValue=""
              className={`${inputClass({ invalid: Boolean(errors.kind) })} w-full`}
              aria-invalid={errors.kind ? true : undefined}
              aria-describedby={describe("kind")}
            >
              <option value="" disabled>
                Choose a kind
              </option>
              {DOCUMENT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {DOCUMENT_KIND_LABELS[k]}
                </option>
              ))}
            </select>
            {errorText("kind")}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <label htmlFor={id("file")} className="text-[13px] font-semibold text-body">
          File
        </label>
        <input
          id={id("file")}
          name="file"
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
          className={`${inputClass({ invalid: Boolean(errors.file) })} w-full`}
          aria-invalid={errors.file ? true : undefined}
          aria-describedby={describe("file", `${id("file")}-hint`)}
        />
        <p id={`${id("file")}-hint`} className="text-[13px] text-muted">
          A PDF, PNG or JPEG file of at most 4 MB. Its type is checked from its contents, not its name.
        </p>
        {errorText("file")}
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-start gap-2.5">
          <input
            id={id("sample")}
            name="sample"
            type="checkbox"
            className="mt-0.5 size-5 flex-none accent-teal"
            aria-invalid={errors.sample ? true : undefined}
            aria-describedby={describe("sample")}
          />
          <label htmlFor={id("sample")} className="text-[15px] text-body">
            {SAMPLE_CONFIRMATION}
          </label>
        </div>
        {errorText("sample")}
      </div>

      <div>
        <Button type="submit" disabled={busy}>
          {busy ? "Uploading…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
