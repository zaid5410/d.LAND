"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { Button, Callout } from "@/components/ui";
import {
  NOT_ASSESSED,
  SCREENING_GUIDANCE,
  SCREENING_LABELS,
  SCREENING_LEVEL_LABELS,
  screeningToForm,
  validateScreeningEdit,
  type ScreeningFindingForm,
  type ScreeningForm,
} from "@/lib/screening";
import { SCREENING_FACTORS, SCREENING_LEVELS, type Parcel, type ScreeningFactor } from "@/lib/types";
import { Citations, fieldId, SelectField, Text } from "./options-editor";

// The Climate screening tab (ticket 45; ARCHITECTURE.md §10.11, D31). The form
// is checked with the same pure validator the server runs. Errors show from
// the first save on, beside their field and in a summary at the top; typed
// values are kept. There is no outcome preview: the screening changes no
// outcome, and the tab says so.

const LEVEL_CHOICES = [{ value: "", label: NOT_ASSESSED }, ...SCREENING_LEVELS.map((l) => ({ value: l, label: SCREENING_LEVEL_LABELS[l] }))];
const FIELD_LABELS: Readonly<Record<string, string>> = { level: "level of concern", reason: "reason", evidence: "evidence" };

/** `flood_exposure.evidence` in words: "Flood exposure: evidence". */
function describePath(path: string): string {
  const [factor, field] = path.split(".");
  const label = SCREENING_LABELS[factor as ScreeningFactor];
  return label === undefined || field === undefined ? "Form" : `${label}: ${FIELD_LABELS[field] ?? field}`;
}

export interface ScreeningEditorProps {
  parcel: Parcel;
  pending: boolean;
  onSave: (form: ScreeningForm) => void;
  /** Tells the page a save was stopped here, with field errors, so it can say so. */
  onInvalid: (message: string) => void;
}

export function ScreeningEditor({ parcel, pending, onSave, onInvalid }: ScreeningEditorProps) {
  const [form, setForm] = useState<ScreeningForm>(() => screeningToForm(parcel));
  const [submitted, setSubmitted] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const checked = useMemo(() => validateScreeningEdit(form, parcel), [form, parcel]);
  const errors = submitted && !checked.ok ? checked.errors : {};
  const errorList = Object.entries(errors);
  const evidence = parcel.evidence.map((e) => ({ key: e.id, label: `${e.id} · ${e.description}` }));

  function set(factor: ScreeningFactor, change: Partial<ScreeningFindingForm>) {
    setForm((f) => ({ ...f, [factor]: { ...f[factor], ...change } }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (!checked.ok) {
      onInvalid("Nothing was saved. Correct the fields listed at the top of the form.");
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    onSave(form);
  }

  return (
    <form onSubmit={submit} noValidate aria-label={`Climate screening of ${parcel.id}`} className="flex min-w-0 flex-col gap-5" data-testid="screening-form">
      {errorList.length > 0 && (
        <div
          ref={summaryRef}
          tabIndex={-1}
          role="alert"
          className="flex flex-col gap-2 rounded-control border border-red-line bg-red-wash px-3 py-2.5 outline-offset-2"
          data-testid="screening-error-summary"
        >
          <p className="text-sm font-semibold text-red-ink">
            {errorList.length === 1 ? "1 field needs" : `${errorList.length} fields need`} attention before saving:
          </p>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px] text-red-ink">
            {errorList.map(([path, message]) => (
              <li key={path}>
                <a href={`#${fieldId(`screening.${path}`)}`} className="font-semibold text-red-ink underline">
                  {describePath(path)}
                </a>
                : {message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Callout tone="info" role={null}>
        The screening does not change the outcome, any rating or any score, so there is no outcome preview here. Enter synthetic or
        invented findings only until decision D26.
      </Callout>
      <p className="text-[13px] text-muted">
        A level needs a reason and at least one evidence item, low concern included. Leave a condition as {NOT_ASSESSED} when nobody has
        looked at it. Evidence items are added on the{" "}
        <Link href={`/admin/parcels/${parcel.id}/edit?tab=options`} className="font-semibold text-teal-ink underline">
          Options and evidence tab
        </Link>
        : save here first.
      </p>

      {SCREENING_FACTORS.map((factor) => {
        const label = SCREENING_LABELS[factor];
        const finding = form[factor];
        const path = `screening.${factor}`;
        return (
          <fieldset key={factor} className="flex min-w-0 flex-col gap-3 rounded-card border border-line p-4" data-testid={`screening-field-${factor}`}>
            <legend className="px-1 text-h3 font-semibold text-navy">{label}</legend>
            <p className="text-[13px] text-muted">High concern means: {SCREENING_GUIDANCE[factor].toLowerCase()}.</p>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-[280px_minmax(0,1fr)]">
              <SelectField
                path={`${path}.level`}
                label={`${label}: level of concern`}
                value={finding.level}
                choices={LEVEL_CHOICES}
                error={errors[`${factor}.level`]}
                onChange={(level) => set(factor, { level })}
              />
              <Text
                path={`${path}.reason`}
                label={`${label}: reason`}
                value={finding.reason}
                error={errors[`${factor}.reason`]}
                onChange={(reason) => set(factor, { reason })}
              />
            </div>
            <Citations
              path={`${path}.evidence`}
              legend={`${label}: evidence cited`}
              selected={finding.evidence}
              evidence={evidence}
              error={errors[`${factor}.evidence`]}
              onChange={(keys) => set(factor, { evidence: keys })}
            />
          </fieldset>
        );
      })}

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save climate screening"}
        </Button>
      </div>
    </form>
  );
}
