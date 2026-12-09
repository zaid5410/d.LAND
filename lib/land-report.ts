import { CHECK_STATUS_LABELS } from "./assessment";
import { DOCUMENT_KIND_LABELS, isDocumentKind, type DocumentKind } from "./documents";
import { DISPLAY_TIME_ZONE, formatDate } from "./format";
import { CHECK_STATUSES, EVIDENCE_MAX, GATE1_CRITERIA, nextEvidenceId, OPTION_TEXT_MAX } from "./parcel-edit";
import type { CheckStatus, Evidence, Parcel } from "./types";
import { isIsoDate } from "./validation";

// Land reports (ticket 43; ARCHITECTURE.md §10.9, D29). Pure and browser-safe:
// the report form checks itself with validateLandReport and previews the
// outcome with applyLandReport, and the server runs the same two functions
// inside the write transaction (lib/db/land-reports.ts).
//
// A report records a site inspection: its date, a finding for some of the six
// Gate 1 criteria, the document versions each finding cites, and the options
// the findings apply to. Applying it replaces those options' checks for the
// criteria with findings, and adds one evidence item per cited document
// version (reusing the parcel's item for that version if it has one). It never
// changes ratings, costs or the parcel's facts.

export type Gate1Criterion = (typeof GATE1_CRITERIA)[number];

/** The earliest inspection date a report may give. */
export const EARLIEST_INSPECTION_DATE = "2000-01-01";
/** The most document versions one finding may cite. */
export const CITATIONS_MAX = 10;

/** What the status choice shows for a criterion the report leaves alone. */
export const NO_CHANGE_LABEL = "No change";

/** Shown when a report would leave the parcel exactly as it is. */
export const NOTHING_REPORTED = "Nothing to save: every finding already matches the chosen options.";

/** A document version the report may cite: a version of one of the parcel's active documents. */
export interface CitableDocument {
  id: string;
  title: string;
  kind: DocumentKind;
  /** Every version the document has, newest first. */
  versions: number[];
}

/** One document version a finding cites, as the report stores it. */
export interface Citation {
  documentId: string;
  version: number;
  /** The document's title and kind when the report was submitted. */
  title: string;
  kind: DocumentKind;
}

export interface Finding {
  criterion: Gate1Criterion;
  status: CheckStatus;
  reason: string;
  citations: Citation[];
}

/** A checked land report, as stored in `land_reports.report`. */
export interface LandReport {
  inspectionDate: string;
  /** The options the findings apply to, in the parcel's order. */
  optionIds: string[];
  /** Only the criteria given a finding, in GATE1_CRITERIA order. Never empty. */
  findings: Finding[];
}

/** One criterion in the form, by its position in GATE1_CRITERIA. Status `""` is No change. */
export interface FindingForm {
  status: string;
  reason: string;
  /** Citation keys: `<document id>:<version>` (citationKey). */
  citations: string[];
}

export interface LandReportForm {
  inspectionDate: string;
  options: string[];
  findings: FindingForm[];
}

/** What the report form submits: the form and the parcel version it was made from. */
export interface LandReportInput extends LandReportForm {
  version: number;
}

/**
 * Field-level messages keyed by the field's path in the form: `inspectionDate`,
 * `options`, `findings` (no finding given), `findings.<n>.status`,
 * `findings.<n>.reason`, `findings.<n>.citations`, `version`, and `form` for the
 * whole form.
 */
export type LandReportErrors = Record<string, string>;

export type LandReportResult = { ok: true; data: { report: LandReport; version: number } } | { ok: false; errors: LandReportErrors };

/** The form as it starts: no date, no option, every criterion at No change. */
export function emptyReportForm(): LandReportForm {
  return {
    inspectionDate: "",
    options: [],
    findings: GATE1_CRITERIA.map(() => ({ status: "", reason: "", citations: [] })),
  };
}

/** The form's key for a document version. */
export function citationKey(documentId: string, version: number): string {
  return `${documentId}:${version}`;
}

/** Today's date in Malaysia, as YYYY-MM-DD. */
export function malaysianToday(now: Date = new Date()): string {
  // en-CA writes dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone: DISPLAY_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const RELOAD = "The form could not be read. Reload the page and try again.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(record).every((key) => keys.includes(key)) && keys.every((key) => Object.hasOwn(record, key));
}

const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");

/**
 * Checks the land report form (ticket 43) against the parcel as stored and
 * the document versions it may cite (`citable`: the parcel's active
 * documents). `today` is today's date in Malaysia (malaysianToday), passed in
 * so the function stays pure. Text is trimmed.
 */
export function validateLandReport(input: unknown, parcel: Parcel, citable: readonly CitableDocument[], today: string): LandReportResult {
  if (!isRecord(input) || !hasOnlyKeys(input, ["inspectionDate", "options", "findings", "version"])) {
    return { ok: false, errors: { form: RELOAD } };
  }
  if (!Array.isArray(input.findings) || input.findings.length !== GATE1_CRITERIA.length) return { ok: false, errors: { form: RELOAD } };
  const errors: LandReportErrors = {};

  const version = input.version;
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) {
    errors.version = "The form is out of date. Reload the page and try again.";
  }

  // --- Inspection date -------------------------------------------------------
  const date = typeof input.inspectionDate === "string" ? input.inspectionDate.trim() : "";
  if (date === "") errors.inspectionDate = "Enter the date of the inspection.";
  else if (!isIsoDate(date)) errors.inspectionDate = "Enter a real date as YYYY-MM-DD, such as 2026-12-08.";
  else if (date > today) errors.inspectionDate = "The inspection date cannot be after today.";
  else if (date < EARLIEST_INSPECTION_DATE) errors.inspectionDate = `The inspection date cannot be before ${formatDate(EARLIEST_INSPECTION_DATE)}.`;

  // --- Options ---------------------------------------------------------------
  const optionIds: string[] = [];
  if (!isStringArray(input.options)) {
    errors.options = "Choose the options from the list.";
  } else {
    const chosen = new Set(input.options);
    if (chosen.size !== input.options.length) errors.options = "Choose each option at most once.";
    else if ([...chosen].some((id) => !parcel.options.some((o) => o.id === id))) {
      errors.options = "This parcel no longer has one of the chosen options. Reload the page and try again.";
    } else if (chosen.size === 0) errors.options = "Choose at least one option for the findings to apply to.";
    else optionIds.push(...parcel.options.filter((o) => chosen.has(o.id)).map((o) => o.id));
  }

  // --- Findings --------------------------------------------------------------
  const documents = new Map(citable.map((d) => [d.id, d]));
  const findings: Finding[] = [];
  for (const [i, raw] of (input.findings as unknown[]).entries()) {
    const path = `findings.${i}`;
    const criterion = GATE1_CRITERIA[i]!;
    if (!isRecord(raw) || !hasOnlyKeys(raw, ["status", "reason", "citations"])) return { ok: false, errors: { form: RELOAD } };
    if (raw.status === "") continue; // No change: whatever else was typed is not part of the report.
    if (typeof raw.status !== "string" || !(CHECK_STATUSES as readonly string[]).includes(raw.status)) {
      errors[`${path}.status`] = "Choose a status from the list.";
      continue;
    }
    const status = raw.status as CheckStatus;

    const reason = typeof raw.reason === "string" ? raw.reason.trim() : "";
    if (reason === "") errors[`${path}.reason`] = `Give the reason for “${CHECK_STATUS_LABELS[status]}”.`;
    else if (CONTROL.test(reason)) errors[`${path}.reason`] = "Remove line breaks, tabs and other control characters.";
    else if ([...reason].length > OPTION_TEXT_MAX) errors[`${path}.reason`] = `Use at most ${OPTION_TEXT_MAX} characters.`;

    const citations: Citation[] = [];
    if (!isStringArray(raw.citations)) {
      errors[`${path}.citations`] = "Choose the documents from the list.";
    } else if (new Set(raw.citations).size !== raw.citations.length) {
      errors[`${path}.citations`] = "Cite each document version at most once.";
    } else if (raw.citations.length > CITATIONS_MAX) {
      errors[`${path}.citations`] = `Cite at most ${CITATIONS_MAX} document versions for one finding.`;
    } else {
      for (const key of raw.citations) {
        const match = /^([0-9a-f-]{36}):([1-9]\d?)$/.exec(key);
        const doc = match ? documents.get(match[1]!) : undefined;
        const v = match ? Number(match[2]) : NaN;
        if (!doc || !doc.versions.includes(v)) {
          errors[`${path}.citations`] =
            "Cites a document that is not on this parcel, or that has been archived. Reload the page and choose again.";
          break;
        }
        citations.push({ documentId: doc.id, version: v, title: doc.title, kind: doc.kind });
      }
      if (!errors[`${path}.citations`] && citations.length === 0 && (status === "pass" || status === "fail")) {
        errors[`${path}.citations`] = `A “${CHECK_STATUS_LABELS[status]}” must cite at least one document.`;
      }
    }
    findings.push({ criterion, status, reason, citations });
  }
  const statusesValid = !Object.keys(errors).some((k) => /^findings\.\d+\.status$/.test(k));
  if (findings.length === 0 && statusesValid) errors.findings = "Give a finding for at least one criterion.";

  // Every chosen option must have the criterion's check (validateParcelEdit keeps them fixed).
  if (optionIds.length > 0) {
    for (const finding of findings) {
      for (const id of optionIds) {
        const option = parcel.options.find((o) => o.id === id)!;
        if (!option.checks.some((c) => c.criterion === finding.criterion)) {
          errors.options ??= `Option ${id} has no “${finding.criterion}” check, so this report cannot update it.`;
        }
      }
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const report: LandReport = { inspectionDate: date, optionIds, findings };

  const added = newEvidenceCount(parcel, report);
  if (parcel.evidence.length + added > EVIDENCE_MAX) {
    return {
      ok: false,
      errors: {
        form: `This report would add ${added} evidence items, taking the parcel past ${EVIDENCE_MAX}. Cite fewer new document versions, or remove unused evidence first.`,
      },
    };
  }
  return { ok: true, data: { report, version: version as number } };
}

/** Each cited document version once, in the order the findings first cite it. */
function citedVersions(report: LandReport): Citation[] {
  const seen = new Map<string, Citation>();
  for (const finding of report.findings) {
    for (const c of finding.citations) {
      const key = citationKey(c.documentId, c.version);
      if (!seen.has(key)) seen.set(key, c);
    }
  }
  return [...seen.values()];
}

function findLinked(evidence: readonly Evidence[], c: Citation): Evidence | undefined {
  return evidence.find((e) => e.documentId === c.documentId && e.documentVersion === c.version);
}

function newEvidenceCount(parcel: Parcel, report: LandReport): number {
  return citedVersions(report).filter((c) => !findLinked(parcel.evidence, c)).length;
}

/** The description of an evidence item a report adds for a document version. */
export function citationDescription(c: Pick<Citation, "title" | "version" | "kind">): string {
  return `“${c.title}”, version ${c.version} (${DOCUMENT_KIND_LABELS[c.kind].toLowerCase()})`;
}

/** The source of an evidence item a report adds. */
export function citationSource(inspectionDate: string): string {
  return `Land report, inspection of ${formatDate(inspectionDate)}`;
}

/**
 * The parcel as the report leaves it: an evidence item for each cited document
 * version (the parcel's own item for that version if it has one, otherwise a
 * new one with the next free `E<n>` ID), and each chosen option's checks for
 * the criteria with findings replaced by the findings. Everything else is
 * unchanged. `report` must come from validateLandReport for this parcel.
 */
export function applyLandReport(parcel: Parcel, report: LandReport): Parcel {
  const evidence = [...parcel.evidence];
  const idFor = new Map<string, string>();
  for (const c of citedVersions(report)) {
    let item = findLinked(evidence, c);
    if (!item) {
      item = {
        id: nextEvidenceId(evidence.map((e) => e.id)),
        description: citationDescription(c),
        source: citationSource(report.inspectionDate),
        asOf: report.inspectionDate,
        synthetic: true,
        documentId: c.documentId,
        documentVersion: c.version,
      };
      evidence.push(item);
    }
    idFor.set(citationKey(c.documentId, c.version), item.id);
  }
  const chosen = new Set(report.optionIds);
  const byCriterion = new Map(report.findings.map((f) => [f.criterion as string, f]));
  return {
    ...parcel,
    evidence,
    options: parcel.options.map((option) =>
      !chosen.has(option.id)
        ? option
        : {
            ...option,
            checks: option.checks.map((check) => {
              const finding = byCriterion.get(check.criterion);
              if (!finding) return check;
              return {
                criterion: check.criterion,
                status: finding.status,
                reason: finding.reason,
                evidenceIds: finding.citations.map((c) => idFor.get(citationKey(c.documentId, c.version))!),
              };
            }),
          },
    ),
  };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The change log line for a report, for example "Land report, inspection of
 * 8 Dec 2026: Ownership: Pass; Planning restrictions: Fail; on 2 options;
 * cites 3 document versions".
 */
export function landReportSummary(report: LandReport): string {
  const findings = report.findings.map((f) => `${f.criterion}: ${CHECK_STATUS_LABELS[f.status]}`).join("; ");
  const cited = citedVersions(report).length;
  const cites = cited === 0 ? "cites no documents" : `cites ${plural(cited, "document version", "document versions")}`;
  return `Land report, inspection of ${formatDate(report.inspectionDate)}: ${findings}; on ${plural(report.optionIds.length, "option", "options")}; ${cites}`;
}

/** An `undo` entry in the parcel's history: its ID, the entry it undoes, who and when. */
export interface UndoEntry {
  id: string;
  undoes: string;
  changedBy: string | null;
  changedAt: string;
}

export type ReportStatus =
  | { state: "in_effect" }
  /** `by` is null when the account that undid it is gone. */
  | { state: "undone"; by: string | null; at: string };

/**
 * Whether the report written by entry `entryId` is still in effect, from the
 * parcel's undo entries. An undo of the report makes it undone; an undo of
 * that undo puts it back in effect; and so on down the chain.
 */
export function reportStatus(entryId: string, undoEntries: readonly UndoEntry[]): ReportStatus {
  const undoOf = new Map(undoEntries.map((u) => [u.undoes, u]));
  let status: ReportStatus = { state: "in_effect" };
  let current = entryId;
  // Each step follows an entry with a larger ID, so the chain ends.
  for (let next = undoOf.get(current); next; next = undoOf.get(current)) {
    status = status.state === "in_effect" ? { state: "undone", by: next.changedBy, at: next.changedAt } : { state: "in_effect" };
    current = next.id;
  }
  return status;
}

/** One submitted report, as the report page lists it (lib/db/land-reports.ts reads it). */
export interface StoredLandReport {
  id: string;
  /** The change log entry that wrote it. */
  entryId: string;
  report: LandReport;
  /** The submitter's name, or null if the account is gone. */
  submittedBy: string | null;
  /** ISO timestamp. */
  submittedAt: string;
  status: ReportStatus;
}

/** Checks that a value read back from `land_reports.report` has the stored shape. */
export function isLandReport(value: unknown): value is LandReport {
  if (!isRecord(value) || typeof value.inspectionDate !== "string" || !isStringArray(value.optionIds) || !Array.isArray(value.findings)) {
    return false;
  }
  return value.findings.every(
    (f) =>
      isRecord(f) &&
      (GATE1_CRITERIA as readonly unknown[]).includes(f.criterion) &&
      (CHECK_STATUSES as readonly unknown[]).includes(f.status) &&
      typeof f.reason === "string" &&
      Array.isArray(f.citations) &&
      f.citations.every(
        (c) => isRecord(c) && typeof c.documentId === "string" && typeof c.version === "number" && typeof c.title === "string" && isDocumentKind(c.kind),
      ),
  );
}
