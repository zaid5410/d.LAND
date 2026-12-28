"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { TextField } from "@/components/auth/form-parts";
import { Button, Field, inputClass } from "@/components/ui";
import { CHECK_STATUS_LABELS } from "@/lib/assessment";
import { EMISSION_GUIDANCE, EMISSION_LABELS, unitOf } from "@/lib/carbon";
import { DIMENSION_LABELS, PATHWAY_LABELS, recommendParcel } from "@/lib/decision-engine";
import { documentHref } from "@/lib/documents";
import { GREEN_USE_LABELS, NO_GREEN_USE } from "@/lib/green-use";
import {
  CHECK_STATUSES,
  compareOutcomes,
  EVIDENCE_MAX,
  FUNDING_STATUSES,
  GATE1_CRITERIA,
  LIST_ITEMS_MAX,
  newEvidenceForm,
  newOptionForm,
  OPTION_FIELD_LABELS,
  OPTION_LIST_FIELDS,
  OPTION_TEXT_MAX,
  OPTIONS_MAX,
  optionsToForm,
  validateOptionsEdit,
  type CheckForm,
  type EmissionForm,
  type EvidenceForm,
  type OptionForm,
  type OptionsForm,
  type RatingForm,
} from "@/lib/parcel-edit";
import { FUNDING_LABELS } from "@/lib/scenarios";
import { screeningCitationsOf, screeningCoverage } from "@/lib/screening";
import {
  DIMENSIONS,
  EMISSION_SOURCES,
  GREEN_USES,
  PATHWAYS,
  RESILIENCE_BENEFITS_MAX,
  RESILIENCE_BENEFIT_TEXT_MAX,
  type Dimension,
  type EmissionSource,
  type Parcel,
  type Pathway,
} from "@/lib/types";
import { OutcomePreview } from "./outcome-preview";

// The Options and evidence tab (ticket 38; ARCHITECTURE.md §10.7, D27).
//
// The whole form is held in state and checked as it is edited with the same
// pure validator the server runs (validateOptionsEdit), so a field shows its
// message beside it straight away, and the outcome preview runs the engine on
// the draft only when the draft is valid. Saving sends the form as it is; the
// server validates again against the parcel as stored, inside its transaction.

const PREVIEW_DELAY_MS = 400;
export const PREVIEW_INVALID = "Fix the highlighted fields to see the outcome.";

/** The DOM id for a field path, such as `options.1.checks.4.reason`. */
export function fieldId(path: string): string {
  return `opt-${path.replaceAll(".", "-")}`;
}

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export interface OptionsEditorProps {
  parcel: Parcel;
  version: number;
  pending: boolean;
  onSave: (form: OptionsForm) => void;
  /** Tells the page a save was stopped here, with field errors, so it can say so. */
  onInvalid: (message: string) => void;
}

/** "Option 2 (Repurpose)", for messages and labels. */
function optionName(form: OptionsForm, index: number): string {
  const option = form.options[index];
  const pathway = option && (PATHWAYS as readonly string[]).includes(option.pathway) ? PATHWAY_LABELS[option.pathway as Pathway] : "option";
  return `Option ${index + 1} (${pathway})`;
}

/** A field path in words, for the error summary. */
function describePath(path: string, form: OptionsForm, criteriaOf: (index: number) => readonly string[]): string {
  const parts = path.split(".");
  if (parts[0] === "evidence" && parts.length > 2) {
    const item = form.evidence[Number(parts[1])];
    const name = item?.id ?? `New evidence ${Number(parts[1]) + 1}`;
    const field = { description: "Description", source: "Source", asOf: "As of" }[parts[2] as "description" | "source" | "asOf"];
    return `Evidence ${name}: ${field}`;
  }
  if (parts[0] === "options" && parts.length > 2) {
    const index = Number(parts[1]);
    const name = optionName(form, index);
    if (parts[2] === "checks") {
      const criterion = criteriaOf(index)[Number(parts[3])] ?? "Check";
      return `${name}: ${criterion} ${parts[4] === "evidence" ? "evidence" : parts[4]}`;
    }
    if (parts[2] === "ratings") return `${name}: ${DIMENSION_LABELS[parts[3] as Dimension]} rating ${parts[4] === "value" ? "value" : parts[4]}`;
    if (parts[2] === "emissions") return `${name}: ${EMISSION_LABELS[parts[3] as EmissionSource]} emissions ${parts[4]}`;
    return `${name}: ${OPTION_FIELD_LABELS[parts[2] as keyof typeof OPTION_FIELD_LABELS] ?? parts[2]}`;
  }
  return path === "options" ? "Options" : path === "evidence" ? "Evidence" : "Form";
}

export function OptionsEditor({ parcel, version, pending, onSave, onInvalid }: OptionsEditorProps) {
  const [form, setForm] = useState<OptionsForm>(() => optionsToForm(parcel));
  const [submitted, setSubmitted] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [newPathway, setNewPathway] = useState<Pathway>("repurpose");
  const counter = useRef(0);
  const summaryRef = useRef<HTMLDivElement>(null);

  const storedOptions = useMemo(() => new Map(parcel.options.map((o) => [o.id, o])), [parcel]);
  const criteriaOf = (index: number): readonly string[] => {
    const option = form.options[index];
    const stored = option?.id ? storedOptions.get(option.id) : undefined;
    return stored ? stored.checks.map((c) => c.criterion) : GATE1_CRITERIA;
  };

  // The same check the server runs, on every edit. Version errors cannot
  // happen here (the page sends the version it loaded), so they are ignored.
  const live = useMemo(() => validateOptionsEdit({ ...form, version }, parcel), [form, version, parcel]);
  const errors: Record<string, string> = live.ok ? {} : Object.fromEntries(Object.entries(live.errors).filter(([key]) => key !== "version"));
  const errorList = Object.entries(errors);

  // The preview: the engine on the stored parcel and on the draft.
  const draft = useDebounced(live, PREVIEW_DELAY_MS);
  const savedRec = useMemo(() => recommendParcel(parcel), [parcel]);
  const comparison = useMemo(
    () => (draft.ok ? compareOutcomes(savedRec, recommendParcel({ ...parcel, evidence: draft.data.evidence, options: draft.data.options })) : null),
    [draft, savedRec, parcel],
  );
  const announcement =
    comparison === null
      ? PREVIEW_INVALID
      : comparison.changed
        ? `Outcome preview updated. Draft outcome: ${comparison.parcel.after}. ${[...comparison.parcelChanges, ...comparison.options.flatMap((o) => o.changes.map((c) => `${o.pathway} ${c}`))].length} changes.`
        : `Outcome preview: no change. Outcome: ${comparison.parcel.after}.`;

  function update(change: (form: OptionsForm) => OptionsForm) {
    setForm((f) => change(structuredClone(f)));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (!live.ok && errorList.length > 0) {
      onInvalid("Nothing was saved. Correct the fields listed at the top of the form.");
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    onSave(form);
  }

  // Items a land report linked to a document version (ticket 43): the link is kept, never edited here.
  const linkedEvidence = new Map(
    parcel.evidence.flatMap((e) => (e.documentId !== undefined && e.documentVersion !== undefined ? [[e.id, { id: e.documentId, version: e.documentVersion }] as const] : [])),
  );
  const evidenceChoices = form.evidence.map((e) => ({ key: e.key, label: e.id ?? `New ${form.evidence.filter((x) => x.id === null).indexOf(e) + 1}` }));

  const preview = (prefix: string) => <OutcomePreview comparison={comparison} invalidMessage={PREVIEW_INVALID} idPrefix={prefix} />;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <form onSubmit={submit} noValidate aria-label={`Options and evidence of ${parcel.id}`} className="flex min-w-0 flex-col gap-5" data-testid="options-form">
        {submitted && errorList.length > 0 && (
          <div
            ref={summaryRef}
            tabIndex={-1}
            role="alert"
            className="flex flex-col gap-2 rounded-control border border-red-line bg-red-wash px-3 py-2.5 outline-offset-2"
            data-testid="options-error-summary"
          >
            <p className="text-sm font-semibold text-red-ink">
              {errorList.length === 1 ? "1 field needs" : `${errorList.length} fields need`} attention before saving:
            </p>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px] text-red-ink">
              {errorList.map(([path, message]) => (
                <li key={path}>
                  <a href={`#${fieldId(path)}`} className="font-semibold text-red-ink underline">
                    {describePath(path, form, criteriaOf)}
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

        {/* ---------------- Evidence ---------------- */}
        <fieldset id={fieldId("evidence")} tabIndex={-1} className="flex flex-col gap-3 rounded-card border border-line p-4">
          <legend className="px-1 text-h3 font-semibold text-navy">Evidence</legend>
          <p className="text-[13px] text-muted">
            Synthetic or invented items only. IDs are given on saving. An item a check, rating or emissions estimate still cites cannot be removed.
          </p>
          {errors.evidence && <ErrorText id={`${fieldId("evidence")}-error`}>{errors.evidence}</ErrorText>}
          <ol className="flex flex-col gap-3" aria-label="Evidence items">
            {form.evidence.map((item, i) => (
              <EvidenceItem
                key={item.key}
                item={item}
                index={i}
                label={evidenceChoices[i]!.label}
                linked={item.id === null ? undefined : linkedEvidence.get(item.id)}
                screenedBy={item.id === null ? [] : screeningCitationsOf(parcel, item.id)}
                errors={errors}
                onChange={(field, value) =>
                  update((f) => {
                    f.evidence[i]![field] = value;
                    return f;
                  })
                }
                onRemove={() =>
                  update((f) => {
                    f.evidence.splice(i, 1);
                    return f;
                  })
                }
              />
            ))}
          </ol>
          <div>
            <Button
              variant="secondary"
              disabled={form.evidence.length >= EVIDENCE_MAX}
              onClick={() =>
                update((f) => {
                  counter.current += 1;
                  f.evidence.push(newEvidenceForm(`new-evidence-${counter.current}`));
                  return f;
                })
              }
            >
              Add evidence item
            </Button>
          </div>
        </fieldset>

        {/* ---------------- Options ---------------- */}
        {errors.options && <ErrorText id={`${fieldId("options")}-error`}>{errors.options}</ErrorText>}
        {form.options.map((option, i) => (
          <OptionSection
            key={option.key}
            option={option}
            index={i}
            name={optionName(form, i)}
            criteria={criteriaOf(i)}
            evidence={evidenceChoices}
            screening={{ href: `/assessment/${parcel.id}#screening`, coverage: screeningCoverage(parcel).text }}
            errors={errors}
            confirming={confirmRemove === option.key}
            canRemove={form.options.length > 1}
            onChange={(change) =>
              update((f) => {
                change(f.options[i]!);
                return f;
              })
            }
            onAskRemove={() => setConfirmRemove(option.key)}
            onCancelRemove={() => setConfirmRemove(null)}
            onRemove={() => {
              setConfirmRemove(null);
              update((f) => {
                f.options.splice(i, 1);
                return f;
              });
            }}
          />
        ))}

        <div className="flex flex-wrap items-end gap-3 rounded-card border border-dashed border-field p-4">
          <Field id="new-option-pathway" label="Pathway for a new option">
            <select
              id="new-option-pathway"
              value={newPathway}
              onChange={(e) => setNewPathway(e.target.value as Pathway)}
              className={inputClass()}
            >
              {PATHWAYS.map((p) => (
                <option key={p} value={p}>
                  {PATHWAY_LABELS[p]}
                </option>
              ))}
            </select>
          </Field>
          <Button
            variant="secondary"
            disabled={form.options.length >= OPTIONS_MAX}
            onClick={() =>
              update((f) => {
                counter.current += 1;
                f.options.push(newOptionForm(`new-option-${counter.current}`, newPathway));
                return f;
              })
            }
          >
            Add option
          </Button>
          <p className="basis-full text-[13px] text-muted">
            A new option starts with every Gate 1 check unknown, every rating unknown and no emissions assessed. At most {OPTIONS_MAX} options.
          </p>
        </div>

        <div className="lg:hidden">{preview("narrow")}</div>

        <div>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save options and evidence"}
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
    <p id={id} className="text-[13px] font-semibold text-red-ink">
      {children}
    </p>
  );
}

export function SelectField({
  path,
  label,
  value,
  choices,
  error,
  hint,
  onChange,
}: {
  path: string;
  label: string;
  value: string;
  choices: readonly { value: string; label: string }[];
  error?: string;
  hint?: string;
  onChange: (value: string) => void;
}) {
  const id = fieldId(path);
  return (
    <Field id={id} label={label}>
      {hint && (
        <p id={`${id}-hint`} className="text-[13px] text-muted">
          {hint}
        </p>
      )}
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass({ invalid: Boolean(error) })}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined}
      >
        {choices.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
      {error && <ErrorText id={`${id}-error`}>{error}</ErrorText>}
    </Field>
  );
}

function TextAreaField({
  path,
  label,
  hint,
  value,
  error,
  onChange,
}: {
  path: string;
  label: string;
  hint: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  const id = fieldId(path);
  const describedBy = [`${id}-hint`, error ? `${id}-error` : null].filter(Boolean).join(" ");
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold text-body">
        {label}
      </label>
      <p id={`${id}-hint`} className="text-[13px] text-muted">
        {hint}
      </p>
      <textarea
        id={id}
        value={value}
        rows={3}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputClass({ invalid: Boolean(error) })} resize-y`}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
      />
      {error && <ErrorText id={`${id}-error`}>{error}</ErrorText>}
    </div>
  );
}

export function Text({
  path,
  label,
  value,
  error,
  hint,
  inputMode,
  type,
  onChange,
}: {
  path: string;
  label: string;
  value: string;
  error?: string;
  hint?: string;
  inputMode?: "decimal" | "text";
  type?: string;
  onChange: (value: string) => void;
}) {
  return (
    <TextField
      id={fieldId(path)}
      label={label}
      value={value}
      error={error}
      hint={hint}
      inputMode={inputMode}
      type={type}
      autoComplete="off"
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** Checkboxes for the evidence a check, rating or estimate cites. Keys no longer in the list stay, marked removed, so they can be cleared. */
export function Citations({
  path,
  legend,
  selected,
  evidence,
  error,
  onChange,
}: {
  path: string;
  legend: string;
  selected: readonly string[];
  evidence: readonly { key: string; label: string }[];
  error?: string;
  onChange: (keys: string[]) => void;
}) {
  const id = fieldId(path);
  const known = new Set(evidence.map((e) => e.key));
  const choices = [...evidence, ...selected.filter((key) => !known.has(key)).map((key) => ({ key, label: `${key} (removed)` }))];
  return (
    <fieldset id={id} tabIndex={-1} className="flex flex-col gap-1.5" aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="text-[13px] font-semibold text-body">{legend}</legend>
      {choices.length === 0 ? (
        <p className="text-[13px] text-muted">No evidence items yet.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {choices.map((choice, i) => {
            const checked = selected.includes(choice.key);
            return (
              <label
                key={choice.key}
                className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-control border px-3 text-[13px] font-semibold text-body ${
                  error && checked && !known.has(choice.key) ? "border-red" : "border-field"
                }`}
              >
                <input
                  id={`${id}-${i}`}
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => onChange(e.target.checked ? [...selected, choice.key] : selected.filter((k) => k !== choice.key))}
                  className="size-4 accent-teal"
                />
                {choice.label}
              </label>
            );
          })}
        </div>
      )}
      {error && <ErrorText id={`${id}-error`}>{error}</ErrorText>}
    </fieldset>
  );
}

function EvidenceItem({
  item,
  index,
  label,
  linked,
  screenedBy,
  errors,
  onChange,
  onRemove,
}: {
  item: EvidenceForm;
  index: number;
  label: string;
  /** The document version a land report linked this item to (ticket 43). */
  linked?: { id: string; version: number };
  /** The climate screening conditions that cite this item (ticket 45). It cannot be removed until they stop. */
  screenedBy: readonly string[];
  errors: Record<string, string>;
  onChange: (field: "description" | "source" | "asOf", value: string) => void;
  onRemove: () => void;
}) {
  const path = `evidence.${index}`;
  const screenedId = `${fieldId(path)}-screened`;
  return (
    <li className="flex flex-col gap-3 rounded-control border border-line p-3" data-testid="evidence-item">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold text-ink">{item.id === null ? `${label}: added, its ID is given on saving` : `Evidence ${label}`}</h3>
        <Button
          variant="danger-secondary"
          size="sm"
          disabled={screenedBy.length > 0}
          onClick={onRemove}
          aria-label={`Remove evidence ${label}`}
          aria-describedby={screenedBy.length > 0 ? screenedId : undefined}
        >
          Remove
        </Button>
      </div>
      {screenedBy.length > 0 && (
        <p id={screenedId} className="text-[13px] text-muted" data-testid="evidence-screened">
          Cited by the climate screening ({screenedBy.join(", ")}), so it cannot be removed here. Remove the citation on the Climate
          screening tab first.
        </p>
      )}
      {linked && (
        <p className="text-[13px] text-muted" data-testid="evidence-linked">
          Added by a land report: it cites{" "}
          <a href={documentHref(linked.id, linked.version)} download className="font-semibold text-teal-ink underline">
            version {linked.version} of a parcel document
          </a>
          . The link to the document is kept when you edit the text.
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Text path={`${path}.description`} label="Description" value={item.description} error={errors[`${path}.description`]} onChange={(v) => onChange("description", v)} />
        <Text path={`${path}.source`} label="Source" value={item.source} error={errors[`${path}.source`]} onChange={(v) => onChange("source", v)} />
        <Text
          path={`${path}.asOf`}
          label="As of"
          hint="YYYY-MM-DD. Leave blank if it is not recorded."
          value={item.asOf}
          error={errors[`${path}.asOf`]}
          onChange={(v) => onChange("asOf", v)}
        />
      </div>
    </li>
  );
}

const STATUS_CHOICES = CHECK_STATUSES.map((s) => ({ value: s, label: CHECK_STATUS_LABELS[s] }));
const RATING_CHOICES = [{ value: "", label: "Unknown" }, ...[0, 1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }))];
const PATHWAY_CHOICES = PATHWAYS.map((p) => ({ value: p, label: PATHWAY_LABELS[p] }));
const GREEN_USE_CHOICES = [{ value: "", label: NO_GREEN_USE }, ...GREEN_USES.map((u) => ({ value: u, label: GREEN_USE_LABELS[u] }))];
const FUNDING_CHOICES = FUNDING_STATUSES.map((s) => ({ value: s, label: FUNDING_LABELS[s] }));

type TextOptionField = "capitalCostMyr" | "annualNetCostMyr" | "leadAgency" | "nextAction" | "reviewDate";

function OptionSection({
  option,
  index,
  name,
  criteria,
  evidence,
  screening,
  errors,
  confirming,
  canRemove,
  onChange,
  onAskRemove,
  onCancelRemove,
  onRemove,
}: {
  option: OptionForm;
  index: number;
  name: string;
  criteria: readonly string[];
  evidence: readonly { key: string; label: string }[];
  /** The climate screening, for reference beside the sustainability rating (ticket 45). */
  screening: { href: string; coverage: string };
  errors: Record<string, string>;
  confirming: boolean;
  canRemove: boolean;
  onChange: (change: (option: OptionForm) => void) => void;
  onAskRemove: () => void;
  onCancelRemove: () => void;
  onRemove: () => void;
}) {
  const path = `options.${index}`;
  const headingId = `${fieldId(path)}-heading`;
  const set = (field: TextOptionField | "pathway" | "fundingStatus" | (typeof OPTION_LIST_FIELDS)[number] | "resilienceBenefits" | "greenUse") => (value: string) =>
    onChange((o) => {
      o[field] = value;
    });
  const setCheck = (j: number, change: (check: CheckForm) => void) => onChange((o) => change(o.checks[j]!));
  const setRating = (d: Dimension, change: (rating: RatingForm) => void) => onChange((o) => change(o.ratings[d]));
  const setEmission = (s: EmissionSource, change: (emission: EmissionForm) => void) => onChange((o) => change(o.emissions[s]));

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4 rounded-card border border-line bg-white p-4" data-testid="option-section">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={headingId} className="text-h3 font-semibold text-navy">
          {name}
          <span className="ml-2 break-all text-[13px] font-normal text-muted">{option.id ?? "ID given on saving"}</span>
        </h3>
        {confirming ? (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Confirm removing ${name}`}>
            <span className="text-sm font-semibold text-body">Remove {name}?</span>
            <Button variant="danger" size="sm" onClick={onRemove}>
              Confirm remove
            </Button>
            <Button variant="secondary" size="sm" onClick={onCancelRemove}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button variant="danger-secondary" size="sm" disabled={!canRemove} onClick={onAskRemove} aria-label={`Remove ${name}`}>
            Remove option
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <SelectField path={`${path}.pathway`} label="Pathway" value={option.pathway} choices={PATHWAY_CHOICES} error={errors[`${path}.pathway`]} onChange={set("pathway")} />
        <SelectField
          path={`${path}.fundingStatus`}
          label="Funding status"
          value={option.fundingStatus}
          choices={FUNDING_CHOICES}
          error={errors[`${path}.fundingStatus`]}
          onChange={set("fundingStatus")}
        />
        <Text
          path={`${path}.capitalCostMyr`}
          label={OPTION_FIELD_LABELS.capitalCostMyr}
          hint="Indicative. Leave blank if it is not recorded."
          inputMode="decimal"
          value={option.capitalCostMyr}
          error={errors[`${path}.capitalCostMyr`]}
          onChange={set("capitalCostMyr")}
        />
        <Text
          path={`${path}.annualNetCostMyr`}
          label={OPTION_FIELD_LABELS.annualNetCostMyr}
          hint="Indicative. A minus sign means a net income. Blank if not recorded."
          value={option.annualNetCostMyr}
          error={errors[`${path}.annualNetCostMyr`]}
          onChange={set("annualNetCostMyr")}
        />
        <Text
          path={`${path}.leadAgency`}
          label={OPTION_FIELD_LABELS.leadAgency}
          hint="Leave blank if it is not recorded."
          value={option.leadAgency}
          error={errors[`${path}.leadAgency`]}
          onChange={set("leadAgency")}
        />
        <Text
          path={`${path}.reviewDate`}
          label={OPTION_FIELD_LABELS.reviewDate}
          hint="YYYY-MM-DD. Leave blank if there is none."
          value={option.reviewDate}
          error={errors[`${path}.reviewDate`]}
          onChange={set("reviewDate")}
        />
        <SelectField
          path={`${path}.greenUse`}
          label={OPTION_FIELD_LABELS.greenUse}
          hint="The option's main use only. It changes no score or check."
          value={option.greenUse}
          choices={GREEN_USE_CHOICES}
          error={errors[`${path}.greenUse`]}
          onChange={set("greenUse")}
        />
      </div>
      <Text path={`${path}.nextAction`} label={OPTION_FIELD_LABELS.nextAction} value={option.nextAction} error={errors[`${path}.nextAction`]} onChange={set("nextAction")} />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {OPTION_LIST_FIELDS.map((field) => (
          <TextAreaField
            key={field}
            path={`${path}.${field}`}
            label={OPTION_FIELD_LABELS[field]}
            hint={`One per line, at most ${LIST_ITEMS_MAX}, each up to ${OPTION_TEXT_MAX} characters.`}
            value={option[field]}
            error={errors[`${path}.${field}`]}
            onChange={set(field)}
          />
        ))}
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-[15px] font-semibold text-ink">Gate 1 checks</legend>
        <p className="text-[13px] text-muted">The six criteria are fixed. A fail or not applicable check needs a reason.</p>
        {option.checks.map((check, j) => {
          const checkPath = `${path}.checks.${j}`;
          const criterion = criteria[j] ?? `Check ${j + 1}`;
          return (
            <div key={criterion} className="flex flex-col gap-3 rounded-control border border-line p-3" data-testid="check-row">
              <p className="text-[15px] font-semibold text-ink">{criterion}</p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-[200px_minmax(0,1fr)]">
                <SelectField
                  path={`${checkPath}.status`}
                  label={`${criterion}: status`}
                  value={check.status}
                  choices={STATUS_CHOICES}
                  error={errors[`${checkPath}.status`]}
                  onChange={(v) => setCheck(j, (c) => void (c.status = v))}
                />
                <Text
                  path={`${checkPath}.reason`}
                  label={`${criterion}: reason`}
                  value={check.reason}
                  error={errors[`${checkPath}.reason`]}
                  onChange={(v) => setCheck(j, (c) => void (c.reason = v))}
                />
              </div>
              <Citations
                path={`${checkPath}.evidence`}
                legend={`${criterion}: evidence cited`}
                selected={check.evidence}
                evidence={evidence}
                error={errors[`${checkPath}.evidence`]}
                onChange={(keys) => setCheck(j, (c) => void (c.evidence = keys))}
              />
            </div>
          );
        })}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-[15px] font-semibold text-ink">Ratings</legend>
        <p className="text-[13px] text-muted">0 to 5, or Unknown when it is not known. Unknown is never the same as 0.</p>
        {DIMENSIONS.map((d) => {
          const ratingPath = `${path}.ratings.${d}`;
          const rating = option.ratings[d];
          const label = DIMENSION_LABELS[d];
          return (
            <div key={d} className="flex flex-col gap-3 rounded-control border border-line p-3" data-testid="rating-row">
              <p className="text-[15px] font-semibold text-ink">{label}</p>
              {d === "sustainability" && (
                // A new tab, so the unsaved draft on this page is kept.
                <p className="text-[13px] text-muted" data-testid="screening-reference">
                  For reference, the{" "}
                  <a href={screening.href} target="_blank" rel="noopener" className="font-semibold text-teal-ink underline">
                    climate screening (opens in a new tab)
                  </a>
                  : {screening.coverage}. Nothing is filled in from it.
                </p>
              )}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-[200px_minmax(0,1fr)]">
                <SelectField
                  path={`${ratingPath}.value`}
                  label={`${label}: rating`}
                  value={rating.value}
                  choices={RATING_CHOICES}
                  error={errors[`${ratingPath}.value`]}
                  onChange={(v) => setRating(d, (r) => void (r.value = v))}
                />
                <Text
                  path={`${ratingPath}.reason`}
                  label={`${label}: reason`}
                  value={rating.reason}
                  error={errors[`${ratingPath}.reason`]}
                  onChange={(v) => setRating(d, (r) => void (r.reason = v))}
                />
              </div>
              <Citations
                path={`${ratingPath}.evidence`}
                legend={`${label}: evidence cited`}
                selected={rating.evidence}
                evidence={evidence}
                error={errors[`${ratingPath}.evidence`]}
                onChange={(keys) => setRating(d, (r) => void (r.evidence = keys))}
              />
            </div>
          );
        })}
      </fieldset>

      <fieldset className="flex flex-col gap-3" data-testid="emissions-fields">
        <legend className="mb-2 text-[15px] font-semibold text-ink">Likely emissions</legend>
        <p className="text-[13px] text-muted">
          Typed estimates from invented data only, until decision D26. Leave the figure blank when a source is not assessed: blank is never
          the same as 0. Any figure, 0 included, needs a reason that says how it was worked out, and evidence. They change no score or
          outcome.
        </p>
        {EMISSION_SOURCES.map((s) => {
          const emissionPath = `${path}.emissions.${s}`;
          const emission = option.emissions[s];
          const label = EMISSION_LABELS[s];
          return (
            <div key={s} className="flex flex-col gap-3 rounded-control border border-line p-3" data-testid="emission-row">
              <div>
                <p className="text-[15px] font-semibold text-ink">{label}</p>
                <p className="text-[13px] text-muted">{EMISSION_GUIDANCE[s]}.</p>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-[200px_minmax(0,1fr)]">
                <Text
                  path={`${emissionPath}.tonnes`}
                  label={`${label}: ${unitOf(s)}`}
                  hint="Blank if not assessed."
                  inputMode="decimal"
                  value={emission.tonnes}
                  error={errors[`${emissionPath}.tonnes`]}
                  onChange={(v) => setEmission(s, (e) => void (e.tonnes = v))}
                />
                <Text
                  path={`${emissionPath}.reason`}
                  label={`${label} emissions: reason`}
                  hint="How the figure was worked out, or why there is none."
                  value={emission.reason}
                  error={errors[`${emissionPath}.reason`]}
                  onChange={(v) => setEmission(s, (e) => void (e.reason = v))}
                />
              </div>
              <Citations
                path={`${emissionPath}.evidence`}
                legend={`${label} emissions: evidence cited`}
                selected={emission.evidence}
                evidence={evidence}
                error={errors[`${emissionPath}.evidence`]}
                onChange={(keys) => setEmission(s, (e) => void (e.evidence = keys))}
              />
            </div>
          );
        })}
      </fieldset>
      <TextAreaField
        path={`${path}.resilienceBenefits`}
        label={OPTION_FIELD_LABELS.resilienceBenefits}
        hint={`In words, not tonnes: shade, flood storage, habitat. One per line, at most ${RESILIENCE_BENEFITS_MAX}, each up to ${RESILIENCE_BENEFIT_TEXT_MAX} characters.`}
        value={option.resilienceBenefits}
        error={errors[`${path}.resilienceBenefits`]}
        onChange={set("resilienceBenefits")}
      />
    </section>
  );
}
