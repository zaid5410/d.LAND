"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { submitLandReportAction, type ReportActionResult } from "@/app/admin/parcels/[id]/report/actions";
import { TextField } from "@/components/auth/form-parts";
import { Button, inputClass } from "@/components/ui";
import { CHECK_STATUS_LABELS } from "@/lib/assessment";
import { PATHWAY_LABELS, recommendParcel } from "@/lib/decision-engine";
import { DOCUMENT_KIND_LABELS } from "@/lib/documents";
import { formatDate } from "@/lib/format";
import {
  applyLandReport,
  CITATIONS_MAX,
  citationKey,
  EARLIEST_INSPECTION_DATE,
  emptyReportForm,
  NO_CHANGE_LABEL,
  validateLandReport,
  type CitableDocument,
  type LandReportForm,
} from "@/lib/land-report";
import { CHECK_STATUSES, compareOutcomes, EDIT_FAILED, GATE1_CRITERIA, OPTION_TEXT_MAX, PARCEL_GONE } from "@/lib/parcel-edit";
import type { Parcel } from "@/lib/types";
import { OutcomePreview } from "./outcome-preview";

// The land report form (ticket 43; ARCHITECTURE.md §10.9, D29).
//
// The form is held in state and checked as it is filled in with the same pure
// validator the server runs (validateLandReport). Field messages show once the
// administrator has tried to submit, so an empty form is not covered in
// errors. When the report is valid, the outcome preview runs the engine on the
// parcel as stored and as the report would leave it (applyLandReport). The
// server checks everything again inside its transaction, and refreshes the
// page after a report is submitted, so the form starts again from the stored
// parcel (the form is keyed by the parcel's version).

const PREVIEW_DELAY_MS = 400;
export const REPORT_PREVIEW_INVALID = "Complete the report to see how it changes the outcome.";

/** The DOM id for a field path, such as `findings.3.reason`. */
export function reportFieldId(path: string): string {
  return `report-${path.replaceAll(".", "-")}`;
}

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** A field path in words, for the error summary. */
function describePath(path: string): string {
  if (path === "inspectionDate") return "Date of inspection";
  if (path === "options") return "Options";
  if (path === "findings") return "Findings";
  const [, index, field] = path.split(".");
  const criterion = GATE1_CRITERIA[Number(index)];
  if (criterion !== undefined) return `${criterion}: ${field === "citations" ? "documents cited" : field}`;
  return "Form";
}

interface Notice {
  ok: boolean;
  text: string;
}

function failureText(result: Exclude<ReportActionResult, { ok: true }>): string {
  switch (result.reason) {
    case "invalid":
      return result.errors.form ?? result.errors.version ?? "Nothing was submitted. Correct the fields listed at the top of the form.";
    case "not_found":
      return PARCEL_GONE;
    default:
      return result.message;
  }
}

export interface LandReportEditorProps {
  parcel: Parcel;
  version: number;
  citable: readonly CitableDocument[];
  /** Today's date in Malaysia, from the server, so the browser's clock does not matter. */
  today: string;
}

/** The status message and the form. The form is keyed by the version, so it starts again after a report is saved. */
export function LandReportEditor(props: LandReportEditorProps) {
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const noticeRef = useRef<HTMLDivElement>(null);
  const focusNotice = useRef(false);

  // After a report the page refreshes; move focus to the message once the new
  // render is in place, so keyboard and screen reader users hear the outcome.
  useEffect(() => {
    if (!pending && focusNotice.current && notice) {
      focusNotice.current = false;
      noticeRef.current?.focus();
    }
  });

  function submit(form: LandReportForm) {
    // An earlier message, such as "Nothing was saved", must not stay while this runs.
    setNotice(null);
    startTransition(async () => {
      let result: ReportActionResult;
      try {
        result = await submitLandReportAction(props.parcel.id, { ...form, version: props.version });
      } catch {
        result = { ok: false, reason: "error", message: EDIT_FAILED };
      }
      if (result.ok) {
        setServerErrors({});
        setNotice({
          ok: true,
          text: "Land report submitted. The checks and evidence are updated, the report is listed below, and it is at the top of the parcel's history, where it can be undone.",
        });
      } else {
        setServerErrors(result.reason === "invalid" ? (result.errors as Record<string, string>) : {});
        setNotice({ ok: false, text: failureText(result) });
      }
      focusNotice.current = true;
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div
        ref={noticeRef}
        tabIndex={-1}
        role="status"
        data-testid="report-notice"
        className={`empty:hidden rounded-control px-3 py-2.5 text-sm font-semibold outline-offset-2 ${
          notice?.ok === false ? "border border-red-line bg-red-wash text-red-ink" : "bg-teal-soft text-teal-ink"
        }`}
      >
        {notice?.text}
      </div>
      <LandReportFormFields
        key={props.version}
        {...props}
        pending={pending}
        serverErrors={serverErrors}
        onSubmit={submit}
        onInvalid={(text) => {
          setNotice({ ok: false, text });
        }}
      />
    </div>
  );
}

interface FormFieldsProps extends LandReportEditorProps {
  pending: boolean;
  /** Field messages from the server's last refusal, shown until the form is changed. */
  serverErrors: Record<string, string>;
  onSubmit: (form: LandReportForm) => void;
  onInvalid: (message: string) => void;
}

const STATUS_CHOICES = [{ value: "", label: NO_CHANGE_LABEL }, ...CHECK_STATUSES.map((s) => ({ value: s, label: CHECK_STATUS_LABELS[s] }))];

function LandReportFormFields({ parcel, version, citable, today, pending, serverErrors, onSubmit, onInvalid }: FormFieldsProps) {
  const [form, setForm] = useState<LandReportForm>(emptyReportForm);
  const [submitted, setSubmitted] = useState(false);
  const [changedSinceServer, setChangedSinceServer] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);

  // The same check the server runs, on every change. Version errors cannot
  // happen here (the page sends the version it loaded), so they are ignored.
  const live = useMemo(() => validateLandReport({ ...form, version }, parcel, citable, today), [form, version, parcel, citable, today]);
  const liveErrors: Record<string, string> = live.ok ? {} : Object.fromEntries(Object.entries(live.errors).filter(([key]) => key !== "version"));
  const fieldServerErrors = changedSinceServer ? {} : Object.fromEntries(Object.entries(serverErrors).filter(([k]) => k !== "form" && k !== "version"));
  const errors: Record<string, string> = submitted ? { ...fieldServerErrors, ...liveErrors } : {};
  const errorList = Object.entries(errors).filter(([key]) => key !== "form");

  const draft = useDebounced(live, PREVIEW_DELAY_MS);
  const savedRec = useMemo(() => recommendParcel(parcel), [parcel]);
  const comparison = useMemo(
    () => (draft.ok ? compareOutcomes(savedRec, recommendParcel(applyLandReport(parcel, draft.data.report))) : null),
    [draft, savedRec, parcel],
  );
  const announcement =
    comparison === null
      ? REPORT_PREVIEW_INVALID
      : comparison.changed
        ? `Outcome preview updated. Outcome after the report: ${comparison.parcel.after}.`
        : `Outcome preview: no change. Outcome: ${comparison.parcel.after}.`;

  function update(change: (form: LandReportForm) => void) {
    setChangedSinceServer(true);
    setForm((f) => {
      const next = structuredClone(f);
      change(next);
      return next;
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    setChangedSinceServer(false);
    if (!live.ok) {
      const fieldErrors = Object.keys(live.errors).filter((k) => k !== "version" && k !== "form");
      if (fieldErrors.length > 0) {
        onInvalid("Nothing was submitted. Correct the fields listed at the top of the form.");
        requestAnimationFrame(() => summaryRef.current?.focus());
        return;
      }
      if (live.errors.form) {
        onInvalid(live.errors.form);
        return;
      }
    }
    onSubmit(form);
  }

  const preview = (prefix: string) => <OutcomePreview comparison={comparison} invalidMessage={REPORT_PREVIEW_INVALID} idPrefix={prefix} />;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <form onSubmit={submit} noValidate aria-label={`Land report on ${parcel.id}`} className="flex min-w-0 flex-col gap-5" data-testid="report-form">
        {errorList.length > 0 && (
          <div
            ref={summaryRef}
            tabIndex={-1}
            role="alert"
            className="flex flex-col gap-2 rounded-control border border-red-line bg-red-wash px-3 py-2.5 outline-offset-2"
            data-testid="report-error-summary"
          >
            <p className="text-sm font-semibold text-red-ink">
              {errorList.length === 1 ? "1 field needs" : `${errorList.length} fields need`} attention before submitting:
            </p>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px] text-red-ink">
              {errorList.map(([path, message]) => (
                <li key={path}>
                  <a href={`#${reportFieldId(path)}`} className="font-semibold text-red-ink underline">
                    {describePath(path)}
                  </a>
                  : {message}
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="sr-only" aria-live="polite" data-testid="outcome-announcement">
          {announcement}
        </p>

        {/* ---------------- Date ---------------- */}
        <div className="max-w-xs">
          <TextField
            id={reportFieldId("inspectionDate")}
            label="Date of inspection"
            hint={`From ${formatDate(EARLIEST_INSPECTION_DATE)} to today.`}
            type="date"
            min={EARLIEST_INSPECTION_DATE}
            max={today}
            value={form.inspectionDate}
            error={errors.inspectionDate}
            autoComplete="off"
            onChange={(e) => {
              const value = e.target.value;
              update((f) => {
                f.inspectionDate = value;
              });
            }}
          />
        </div>

        {/* ---------------- Options ---------------- */}
        <CheckboxGroup
          id={reportFieldId("options")}
          legend="Options the findings apply to"
          hint="Each chosen option's checks are set to the findings below. Ratings, costs and facts are never changed by a report."
          error={errors.options}
          testId="report-options"
        >
          {parcel.options.map((option) => (
            <Checkbox
              key={option.id}
              id={`report-option-${option.id}`}
              checked={form.options.includes(option.id)}
              onChange={(checked) =>
                update((f) => {
                  f.options = checked ? [...f.options, option.id] : f.options.filter((id) => id !== option.id);
                })
              }
            >
              {PATHWAY_LABELS[option.pathway]} <span className="break-all text-muted">({option.id})</span>
            </Checkbox>
          ))}
        </CheckboxGroup>

        {/* ---------------- Findings ---------------- */}
        <section aria-labelledby="findings-heading" className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h3 id="findings-heading" className="text-h3 font-semibold text-navy">
              Findings
            </h3>
            <p className="text-[13px] text-muted">
              Leave a criterion at {NO_CHANGE_LABEL} to keep the options&apos; checks as they are. A Pass or Fail must cite at least one
              document; at most {CITATIONS_MAX} per finding.
            </p>
            {errors.findings && <ErrorText id={reportFieldId("findings")}>{errors.findings}</ErrorText>}
          </div>
          {citable.length === 0 && (
            <p className="rounded-control bg-amber-soft px-3 py-2 text-[13px] text-amber-ink" data-testid="report-no-documents">
              This parcel has no active documents to cite. Upload one in the{" "}
              <a href={`/assessment/${encodeURIComponent(parcel.id)}#documents`} className="font-semibold underline">
                parcel&apos;s Documents section
              </a>{" "}
              first. Findings of Unknown or Not applicable can still be recorded.
            </p>
          )}
          {GATE1_CRITERIA.map((criterion, i) => (
            <FindingFieldset
              key={criterion}
              index={i}
              criterion={criterion}
              finding={form.findings[i]!}
              citable={citable}
              errors={errors}
              onChange={(change) =>
                update((f) => {
                  change(f.findings[i]!);
                })
              }
            />
          ))}
        </section>

        <div className="lg:hidden">{preview("narrow")}</div>

        <div>
          <Button type="submit" disabled={pending}>
            {pending ? "Submitting…" : "Submit land report"}
          </Button>
        </div>
      </form>

      <aside className="hidden lg:sticky lg:top-4 lg:block" aria-label="Outcome preview">
        {preview("wide")}
      </aside>
    </div>
  );
}

function ErrorText({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} tabIndex={-1} className="text-[13px] font-semibold text-red-ink">
      {children}
    </p>
  );
}

function CheckboxGroup({
  id,
  legend,
  hint,
  error,
  testId,
  children,
}: {
  id: string;
  legend: string;
  hint?: string;
  error?: string;
  testId?: string;
  children: ReactNode;
}) {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  return (
    <fieldset id={id} tabIndex={-1} aria-describedby={describedBy} className="flex flex-col gap-2" data-testid={testId}>
      <legend className="text-[13px] font-semibold text-body">{legend}</legend>
      {hint && (
        <p id={`${id}-hint`} className="text-[13px] text-muted">
          {hint}
        </p>
      )}
      <ul className="flex flex-col gap-1.5">{children}</ul>
      {error && <ErrorText id={`${id}-error`}>{error}</ErrorText>}
    </fieldset>
  );
}

function Checkbox({ id, checked, onChange, children }: { id: string; checked: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-5 flex-none accent-teal" />
      <label htmlFor={id} className="min-w-0 text-[15px] text-body">
        {children}
      </label>
    </li>
  );
}

function FindingFieldset({
  index,
  criterion,
  finding,
  citable,
  errors,
  onChange,
}: {
  index: number;
  criterion: string;
  finding: LandReportForm["findings"][number];
  citable: readonly CitableDocument[];
  errors: Record<string, string>;
  onChange: (change: (finding: LandReportForm["findings"][number]) => void) => void;
}) {
  const path = `findings.${index}`;
  const statusId = reportFieldId(`${path}.status`);
  const statusError = errors[`${path}.status`];
  const active = finding.status !== "";
  return (
    <fieldset className="flex flex-col gap-3 rounded-card border border-line p-4" data-testid="report-finding">
      <legend className="px-1 text-[15px] font-semibold text-ink">{criterion}</legend>
      <div className="flex max-w-xs flex-col gap-1.5">
        <label htmlFor={statusId} className="text-[13px] font-semibold text-body">
          Finding
        </label>
        <select
          id={statusId}
          value={finding.status}
          aria-invalid={statusError ? true : undefined}
          aria-describedby={statusError ? `${statusId}-error` : undefined}
          className={inputClass({ invalid: Boolean(statusError) })}
          onChange={(e) => {
            const value = e.target.value;
            onChange((f) => {
              f.status = value;
            });
          }}
        >
          {STATUS_CHOICES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        {statusError && <ErrorText id={`${statusId}-error`}>{statusError}</ErrorText>}
      </div>
      {active && (
        <>
          <TextField
            id={reportFieldId(`${path}.reason`)}
            label="Reason"
            hint={`What the inspection found. At most ${OPTION_TEXT_MAX} characters.`}
            value={finding.reason}
            error={errors[`${path}.reason`]}
            autoComplete="off"
            onChange={(e) => {
              const value = e.target.value;
              onChange((f) => {
                f.reason = value;
              });
            }}
          />
          {citable.length > 0 && (
            <CheckboxGroup id={reportFieldId(`${path}.citations`)} legend="Documents cited" error={errors[`${path}.citations`]}>
              {citable.flatMap((doc) =>
                doc.versions.map((v) => {
                  const key = citationKey(doc.id, v);
                  return (
                    <Checkbox
                      key={key}
                      id={`report-cite-${index}-${doc.id}-${v}`}
                      checked={finding.citations.includes(key)}
                      onChange={(checked) =>
                        onChange((f) => {
                          f.citations = checked ? [...f.citations, key] : f.citations.filter((c) => c !== key);
                        })
                      }
                    >
                      “{doc.title}”, version {v} <span className="text-muted">({DOCUMENT_KIND_LABELS[doc.kind]})</span>
                    </Checkbox>
                  );
                }),
              )}
            </CheckboxGroup>
          )}
          {citable.length === 0 && errors[`${path}.citations`] && (
            <ErrorText id={reportFieldId(`${path}.citations`)}>{errors[`${path}.citations`]}</ErrorText>
          )}
        </>
      )}
    </fieldset>
  );
}
