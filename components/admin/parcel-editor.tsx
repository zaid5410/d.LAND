"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { archive, revertParcel, saveFacts, saveOptions, saveScreening, undoChange, type EditActionResult } from "@/app/admin/parcels/[id]/edit/actions";
import { TextField } from "@/components/auth/form-parts";
import { Button, Card, Field, inputClass, Pill } from "@/components/ui";
import { landRecordRefPrefix } from "@/lib/land-records/reference";
import { EDIT_FAILED, FACT_LABELS, PARCEL_GONE, type FactsEditErrors, type FactsForm, type FactsFormField, type OptionsForm } from "@/lib/parcel-edit";
import type { ScreeningForm } from "@/lib/screening";
import type { Parcel } from "@/lib/types";
import { OptionsEditor } from "./options-editor";
import { ScreeningEditor } from "./screening-editor";

// The parcel edit page's client island (tickets 37–39 and 45; ARCHITECTURE.md
// §10.7). Four parts share one status message: the open tab (the Facts form,
// the Options and evidence form with its outcome preview, or the Climate
// screening form), Revert to
// original, Archive (ticket 39) and the History, whose latest entry has Undo
// unless it is an add, archive or restore. Each calls a Server Action; the
// server validates again, writes, and refreshes the page, so after a change
// the form starts again from the stored parcel. After an archive the page
// opens the Archived list instead: an archived parcel's edit page is not found.

export interface HistoryRow {
  id: string;
  /** "Edit", "Undo" or "Revert to original". */
  label: string;
  summary: string;
  /** "Changed by Aisha Rahman, 7 Dec 2026, 10:42", or "… editor not recorded". */
  meta: string;
  /** False for an add, archive or restore, which have no Undo (ticket 39). */
  undoable: boolean;
}

export interface Choice {
  value: string;
  label: string;
}

/** The edit page's tabs (tickets 38 and 45). */
export type EditTab = "facts" | "options" | "screening";

export interface ParcelEditorProps {
  parcelId: string;
  /** The open tab. */
  tab: EditTab;
  /** The parcel as stored, for the Options and evidence form and its preview. */
  parcel: Parcel;
  state: string;
  version: number;
  /** An estimated lot (D25): its facts cannot be edited; its options can (ticket 38). */
  estimated: boolean;
  form: FactsForm;
  ministries: readonly Choice[];
  utilisations: readonly Choice[];
  /** Why Revert is unavailable, or null when it is available. */
  revertUnavailable: string | null;
  /** Whether a revert would clear the climate screening, because the original has none (ticket 45). */
  revertClearsScreening: boolean;
  /** The original holds no likely emissions or climate resilience benefits, and the parcel does (ticket 46). */
  revertClearsCarbon: boolean;
  /** Whether the parcel has a saved action tracker row, named in the archive confirmation (ticket 39). */
  hasSavedAction: boolean;
  history: readonly HistoryRow[];
  moreHistory: boolean;
}

interface Notice {
  ok: boolean;
  text: string;
}

const FIELD_ORDER: readonly (FactsFormField | "state" | "location")[] = [
  "state",
  "district",
  "ministry",
  "areaHa",
  "utilisation",
  "titleStatus",
  "landRecordRef",
  "annualHoldingCostMyr",
  "indicativeValueMyr",
  "lat",
  "lng",
  "location",
];

/** The message for a refused or failed change. */
function failureText(result: Exclude<EditActionResult, { ok: true }>): string {
  switch (result.reason) {
    case "invalid":
      return result.errors.form ?? result.errors.version ?? "Nothing was saved. Correct the fields marked below.";
    case "not_found":
      return PARCEL_GONE;
    default:
      return result.message;
  }
}

export function ParcelEditor(props: ParcelEditorProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [errors, setErrors] = useState<FactsEditErrors>({});
  const [confirmingRevert, setConfirmingRevert] = useState(false);
  const [confirmingArchive, setConfirmingArchive] = useState(false);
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

  function finish(result: EditActionResult, done: string) {
    if (result.ok) {
      setErrors({});
      setNotice({ ok: true, text: done });
    } else {
      if (result.reason === "invalid") setErrors(result.errors);
      setNotice({ ok: false, text: failureText(result) });
      // Field errors take focus to the first marked field instead (FactsFormFields).
      if (result.reason === "invalid" && FIELD_ORDER.some((field) => result.errors[field] !== undefined)) return;
    }
    focusNotice.current = true;
  }

  function call(action: () => Promise<EditActionResult>, done: string, then?: () => void) {
    setConfirmingRevert(false);
    setConfirmingArchive(false);
    // An earlier message, such as "Nothing was saved", must not stay while this runs.
    setNotice(null);
    startTransition(async () => {
      let result: EditActionResult;
      try {
        result = await action();
      } catch {
        result = { ok: false, reason: "error", message: EDIT_FAILED };
      }
      finish(result, done);
      if (result.ok && then) then();
    });
  }

  function onArchive() {
    call(
      () => archive(props.parcelId, props.version),
      "Archived. Opening the archived parcels…",
      () => router.push(`/admin/parcels?show=archived&archived=${encodeURIComponent(props.parcelId)}`),
    );
  }

  function onSave(values: FactsForm) {
    call(() => saveFacts(props.parcelId, { ...values, version: props.version }), "Saved. The parcel's facts are updated, and the change is at the top of its history.");
  }

  function onSaveOptions(values: OptionsForm) {
    call(
      () => saveOptions(props.parcelId, { ...values, version: props.version }),
      "Saved. The parcel's options and evidence are updated, and the change is at the top of its history.",
    );
  }

  function onSaveScreening(values: ScreeningForm) {
    call(
      () => saveScreening(props.parcelId, values, props.version),
      "Saved. The parcel's climate screening is updated, and the change is at the top of its history.",
    );
  }

  function onInvalidForm(message: string) {
    setNotice({ ok: false, text: message });
  }

  const latest = props.history[0];

  return (
    <div className="flex flex-col gap-6">
      <div
        ref={noticeRef}
        tabIndex={-1}
        role="status"
        data-testid="edit-notice"
        className={`empty:hidden rounded-control px-3 py-2.5 text-sm font-semibold outline-offset-2 ${
          notice?.ok === false ? "border border-red-line bg-red-wash text-red-ink" : "bg-teal-soft text-teal-ink"
        }`}
      >
        {notice?.text}
      </div>

      {props.tab === "options" ? (
        <Card aria-labelledby="options-heading" className="flex flex-col gap-4 p-5">
          <h2 id="options-heading" className="text-h3 font-semibold text-navy">
            Options and evidence
          </h2>
          <p className="text-[15px] text-body">
            Each option&apos;s pathway, Gate 1 checks, ratings, costs and next steps, and the parcel&apos;s evidence. The outcome preview shows
            how the draft changes the outcome before you save.
          </p>
          <OptionsEditor
            // A new version means the stored parcel changed: start again from it.
            key={props.version}
            parcel={props.parcel}
            version={props.version}
            pending={pending}
            onSave={onSaveOptions}
            onInvalid={onInvalidForm}
          />
        </Card>
      ) : props.tab === "screening" ? (
        <Card aria-labelledby="screening-heading" className="flex flex-col gap-4 p-5">
          <h2 id="screening-heading" className="text-h3 font-semibold text-navy">
            Climate screening
          </h2>
          <p className="text-[15px] text-body">
            Seven land and climate conditions, each with a level of concern, a reason and the evidence behind it. They support the
            sustainability rating, which people still set on the Options and evidence tab.
          </p>
          <ScreeningEditor
            // A new version means the stored parcel changed: start again from it.
            key={props.version}
            parcel={props.parcel}
            pending={pending}
            onSave={onSaveScreening}
            onInvalid={onInvalidForm}
          />
        </Card>
      ) : (
        <Card aria-labelledby="facts-heading" className="flex flex-col gap-4 p-5">
          <h2 id="facts-heading" className="text-h3 font-semibold text-navy">
            Facts
          </h2>
          {props.estimated ? (
            <p className="text-[15px] text-body" data-testid="facts-locked">
              This is an estimated lot, for learning only. Its facts are a share of a learning figure&apos;s totals (D25), so they
              cannot be edited here. Its options, checks, ratings and evidence can be, on the Options and evidence tab.
            </p>
          ) : (
            <FactsFormFields
              // A new version means the stored facts changed: start again from them.
              key={props.version}
              label={`Facts of ${props.parcelId}`}
              state={props.state}
              form={props.form}
              ministries={props.ministries}
              utilisations={props.utilisations}
              errors={errors}
              pending={pending}
              submitLabel="Save facts"
              onSave={onSave}
            />
          )}
        </Card>
      )}

      <Card aria-labelledby="revert-heading" className="flex flex-col gap-3 p-5">
        <h2 id="revert-heading" className="text-h3 font-semibold text-navy">
          Revert to original
        </h2>
        {props.revertUnavailable !== null ? (
          <p className="text-[15px] text-body" data-testid="revert-unavailable">
            {props.revertUnavailable}
          </p>
        ) : (
          <>
            <p className="text-[15px] text-body">
              Puts the whole parcel back as the seeded data recorded it: its facts, evidence, options (with their likely emissions and climate
              resilience benefits) and climate screening. The change is added to the history, and can be undone.
            </p>
            {confirmingRevert ? (
              <div className="flex flex-wrap items-center gap-3" role="group" aria-label="Confirm revert to original">
                <span className="text-sm font-semibold text-body" data-testid="revert-question">
                  Revert {props.parcelId} to its original version?
                  {props.revertClearsScreening
                    ? " Its original version has no climate screening, so the screening recorded here will be cleared."
                    : ""}
                  {props.revertClearsCarbon
                    ? " Its original version has no likely emissions or climate resilience benefits, so those recorded here will be cleared."
                    : ""}
                </span>
                <Button
                  variant="danger"
                  disabled={pending}
                  onClick={() => call(() => revertParcel(props.parcelId, props.version), "Reverted. The parcel is back to its original version.")}
                >
                  Confirm revert
                </Button>
                <Button variant="secondary" disabled={pending} onClick={() => setConfirmingRevert(false)}>
                  Cancel
                </Button>
              </div>
            ) : (
              <div>
                <Button variant="danger-secondary" disabled={pending} onClick={() => setConfirmingRevert(true)}>
                  Revert to original
                </Button>
              </div>
            )}
          </>
        )}
      </Card>

      <Card aria-labelledby="archive-heading" className="flex flex-col gap-3 p-5">
        <h2 id="archive-heading" className="text-h3 font-semibold text-navy">
          Archive parcel
        </h2>
        <p className="text-[15px] text-body">
          Hides the parcel from every screen, total, count and the map. Nothing is deleted: it is listed under Administration → Parcels →
          Archived, where it can be restored as it was.
          {props.hasSavedAction && " Its saved action tracker row is kept, and comes back if the parcel is restored."}
        </p>
        {confirmingArchive ? (
          <div className="flex flex-wrap items-center gap-3" role="group" aria-label="Confirm archive">
            <span className="text-sm font-semibold text-body" data-testid="archive-question">
              Archive {props.parcelId}?
              {props.hasSavedAction ? " Its saved action tracker row is kept but not shown until it is restored." : ""}
            </span>
            <Button variant="danger" disabled={pending} onClick={onArchive}>
              Confirm archive
            </Button>
            <Button variant="secondary" disabled={pending} onClick={() => setConfirmingArchive(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <div>
            <Button variant="danger-secondary" disabled={pending} onClick={() => setConfirmingArchive(true)}>
              Archive parcel
            </Button>
          </div>
        )}
      </Card>

      <Card aria-labelledby="history-heading" className="flex flex-col gap-3 p-5">
        <h2 id="history-heading" className="text-h3 font-semibold text-navy">
          History
        </h2>
        <p className="text-[13px] text-muted">
          Newest first. Only the latest change can be undone, and adding, archiving and restoring cannot be undone here. This is a change
          log for the demonstration, not an official record.
        </p>
        <p className="text-[13px]">
          <Link href="/admin/changes" className="text-teal underline underline-offset-2 hover:text-teal-hover">
            See all recent changes
          </Link>
        </p>
        {props.history.length === 0 ? (
          <p className="text-[15px] text-body" data-testid="history-empty">
            No changes yet: this parcel is as the seeded data recorded it.
          </p>
        ) : (
          <ol className="flex flex-col divide-y divide-line" aria-label="Changes, newest first" data-testid="history">
            {props.history.map((row) => (
              <li key={row.id} className="flex flex-wrap items-start justify-between gap-3 py-3" data-testid="history-entry">
                <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone="neutral">{row.label}</Pill>
                    <span className="text-[13px] text-muted">{row.meta}</span>
                  </div>
                  <p className="break-words text-[15px] text-body">{row.summary}</p>
                </div>
                {row === latest && row.undoable && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={pending}
                    aria-label={`Undo the latest change: ${row.summary}`}
                    onClick={() => call(() => undoChange(props.parcelId, row.id), "Undone. The parcel is as it was before that change.")}
                  >
                    Undo
                  </Button>
                )}
              </li>
            ))}
          </ol>
        )}
        {props.moreHistory && <p className="text-[13px] text-muted">Showing the latest {props.history.length} changes.</p>}
      </Card>
    </div>
  );
}

export interface FactsFormFieldsProps<Values extends FactsForm> {
  /** The form's accessible name. */
  label: string;
  /** The parcel's fixed state, shown as text; or, with `states`, the chosen one. */
  state: string;
  /** Ticket 39's Add form: the states to choose from. Without it the state is fixed. */
  states?: readonly Choice[];
  form: Values;
  ministries: readonly Choice[];
  utilisations: readonly Choice[];
  errors: FactsEditErrors & { state?: string };
  pending: boolean;
  submitLabel: string;
  onSave: (values: Values) => void;
}

/**
 * The Facts fields (ticket 37), shared by the edit page and the Add form
 * (ticket 39). On the Add form the state is chosen, and the lists start with
 * nothing chosen.
 */
export function FactsFormFields<Values extends FactsForm & { state?: string }>({
  label,
  state: fixedState,
  states,
  form,
  ministries,
  utilisations,
  errors,
  pending,
  submitLabel,
  onSave,
}: FactsFormFieldsProps<Values>) {
  const [values, setValues] = useState<Values>(form);
  const formRef = useRef<HTMLFormElement>(null);
  const state = states ? (values.state ?? "") : fixedState;

  // Move focus to the first field with an error after a refused save.
  const firstError = FIELD_ORDER.find((field) => errors[field] !== undefined);
  useEffect(() => {
    if (!firstError || pending) return;
    const id = firstError === "location" ? "fact-lat" : `fact-${firstError}`;
    formRef.current?.querySelector<HTMLElement>(`#${id}`)?.focus();
  }, [errors, firstError, pending]);

  function set(field: FactsFormField | "state") {
    return (event: { target: { value: string } }) => setValues((v) => ({ ...v, [field]: event.target.value }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    onSave(values);
  }

  const text = (field: Exclude<FactsFormField, "lat" | "lng">, hint?: string, inputMode?: "decimal" | "text") => (
    <TextField
      id={`fact-${field}`}
      name={field}
      label={FACT_LABELS[field]}
      value={values[field]}
      onChange={set(field)}
      error={errors[field]}
      hint={hint}
      inputMode={inputMode}
      autoComplete="off"
    />
  );

  const select = (field: "ministry" | "utilisation" | "state", choices: readonly Choice[], fieldLabel = "") => {
    const id = `fact-${field}`;
    const error = errors[field];
    return (
      <Field id={id} label={field === "state" ? fieldLabel : FACT_LABELS[field]}>
        <select
          id={id}
          name={field}
          value={values[field] ?? ""}
          onChange={set(field)}
          className={inputClass({ invalid: Boolean(error) })}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        >
          {/* The Add form starts with nothing chosen (ticket 39). */}
          {states && (
            <option value="" disabled>
              Choose…
            </option>
          )}
          {choices.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        {error && (
          <p id={`${id}-error`} className="text-[13px] font-semibold text-red-ink">
            {error}
          </p>
        )}
      </Field>
    );
  };

  const locationError = errors.location;
  return (
    <form ref={formRef} onSubmit={submit} noValidate aria-label={label} className="flex flex-col gap-4">
      {states ? (
        <div className="md:max-w-[calc(50%-0.5rem)]">{select("state", states, "State or federal territory")}</div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-body">State</span>
          <p className="text-[15px] text-ink" data-testid="fact-state">
            {state} <span className="text-[13px] text-muted">(fixed: the parcel ID carries the state&apos;s code)</span>
          </p>
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {text("district")}
        {select("ministry", ministries)}
        {text("areaHa", "Greater than 0, up to six decimal places.", "decimal")}
        {select("utilisation", utilisations)}
        {text("titleStatus", "Leave blank if it is not recorded.")}
        {/* Ticket 44 (D30): only the reference is stored, never the record. */}
        {text(
          "landRecordRef",
          `From the mock MyLAND source, such as ${landRecordRefPrefix(state) ?? "MOCK-SEL-"}00001. Leave blank if there is none.`,
        )}
        {text("annualHoldingCostMyr", "In ringgit. Leave blank if it is not recorded.", "decimal")}
        {text("indicativeValueMyr", "In ringgit. Leave blank if it is not recorded.", "decimal")}
      </div>
      <fieldset
        className="flex flex-col gap-3 rounded-control border border-line p-4"
        aria-describedby={`location-hint${locationError ? " location-error" : ""}`}
      >
        <legend className="px-1 text-[13px] font-semibold text-body">{FACT_LABELS.location}</legend>
        <p id="location-hint" className="text-[13px] text-muted">
          Illustrative only: one decimal place (about 11 km), inside {state || "the chosen state"} on the state map. Leave both blank if
          the location is not recorded.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            id="fact-lat"
            name="lat"
            label="Latitude (° N)"
            value={values.lat}
            onChange={set("lat")}
            error={errors.lat}
            inputMode="decimal"
            autoComplete="off"
            aria-invalid={errors.lat || locationError ? true : undefined}
          />
          <TextField
            id="fact-lng"
            name="lng"
            label="Longitude (° E)"
            value={values.lng}
            onChange={set("lng")}
            error={errors.lng}
            inputMode="decimal"
            autoComplete="off"
            aria-invalid={errors.lng || locationError ? true : undefined}
          />
        </div>
        {locationError && (
          <p id="location-error" className="text-[13px] font-semibold text-red-ink">
            {locationError}
          </p>
        )}
      </fieldset>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
