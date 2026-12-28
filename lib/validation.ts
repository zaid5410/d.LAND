import type {
  ApprovalStatus,
  Check,
  CheckStatus,
  EmissionEstimate,
  Evidence,
  FundingStatus,
  LandOption,
  Parcel,
  Rating,
  ScreeningFinding,
  Utilisation,
} from "./types";
import {
  APPROVAL_STATUSES,
  DIMENSIONS,
  EMISSION_SOURCES,
  EMISSION_TONNES_MAX,
  ESTIMATE_SOURCES,
  ESTIMATED_DISTRICT,
  GREEN_USES,
  PATHWAYS,
  RESILIENCE_BENEFIT_TEXT_MAX,
  RESILIENCE_BENEFITS_MAX,
  SCREENING_FACTORS,
  SCREENING_LEVELS,
} from "./types";
import { isStateName, STATE_NAMES } from "./config/geography";
import { isMinistryCode, MINISTRY_CODES } from "./config/ministries";
import { greenUseNeedsReviewDate } from "./green-use";
import { isLandRecordRef, LAND_RECORD_REF_EXAMPLE, landRecordRefPrefix, refMatchesState } from "./land-records/reference";

// Hand-written, pure validators (ARCHITECTURE.md §9.4, D4).
//
// validateParcels() checks the seed file and every load from the database.
// validateActionEdit() checks an action tracker edit before it is saved.
// Neither has I/O, randomness or a clock: the same input gives the same result.

// ---------------------------------------------------------------------------
// Shared constants
// ---------------------------------------------------------------------------

/**
 * Malaysia's bounding box, in degrees. Illustrative parcel locations must lie
 * inside it. The database constraint (ticket 8) uses the same values.
 */
export const MALAYSIA_BOUNDS = {
  minLat: 0.8,
  maxLat: 7.4,
  minLng: 99.6,
  maxLng: 119.3,
} as const;

/** Longest allowed text in an action tracker field, in characters. */
export const ACTION_TEXT_MAX = 500;

const RATING_MAX = 5;

export const UTILISATIONS: readonly Utilisation[] = ["idle", "underutilised", "utilised", "unknown"];
const CHECK_STATUSES: readonly CheckStatus[] = ["pass", "fail", "unknown", "not_applicable"];
const FUNDING_STATUSES: readonly FundingStatus[] = ["identified", "unconfirmed", "not_required"];

// Every field, in the order of the types. Fields outside these lists are
// rejected, so a typo (for example `areaHA`) cannot pass unnoticed.
const PARCEL_KEYS = [
  "id",
  "state",
  "district",
  "ministry",
  "areaHa",
  "utilisation",
  "titleStatus",
  "annualHoldingCostMyr",
  "indicativeValueMyr",
  "location",
  "evidence",
  "options",
] as const satisfies readonly (keyof Parcel)[];
// Optional parcel fields: absent when not set (ticket 36, D25; ticket 44, D30; ticket 45, D31).
const OPTIONAL_PARCEL_KEYS = ["estimateOf", "landRecordRef", "screening"] as const satisfies readonly (keyof Parcel)[];
const LOCATION_KEYS = ["lat", "lng"] as const;
const EVIDENCE_KEYS = [
  "id",
  "description",
  "source",
  "asOf",
  "synthetic",
] as const satisfies readonly (keyof Evidence)[];
// Set together, only on an item made by a land report (ticket 43).
const OPTIONAL_EVIDENCE_KEYS = ["documentId", "documentVersion"] as const satisfies readonly (keyof Evidence)[];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The most versions a document can have (ticket 42). */
const DOCUMENT_VERSION_MAX = 10;
const OPTION_KEYS = [
  "id",
  "pathway",
  "checks",
  "ratings",
  "capitalCostMyr",
  "annualNetCostMyr",
  "fundingStatus",
  "risks",
  "nonMonetisedImpacts",
  "leadAgency",
  "consultedAgencies",
  "requiredApprovals",
  "nextAction",
  "reviewDate",
] as const satisfies readonly (keyof LandOption)[];
// Optional option fields: absent when nothing is recorded (tickets 46 and 47, D32 and D33).
const OPTIONAL_OPTION_KEYS = ["emissions", "resilienceBenefits", "greenUse"] as const satisfies readonly (keyof LandOption)[];
const EMISSION_KEYS = ["tonnesCo2e", "reason", "evidenceIds"] as const satisfies readonly (keyof EmissionEstimate)[];
const CHECK_KEYS = ["criterion", "status", "reason", "evidenceIds"] as const satisfies readonly (keyof Check)[];
const SCREENING_KEYS = ["level", "reason", "evidenceIds"] as const satisfies readonly (keyof ScreeningFinding)[];
const RATING_KEYS = ["value", "reason", "evidenceIds"] as const satisfies readonly (keyof Rating)[];

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;

function isPlainObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function describe(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  if (typeof value === "string") return JSON.stringify(value.length > 40 ? `${value.slice(0, 40)}…` : value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return typeof value;
}

function listOf(values: readonly string[]): string {
  return values.map((v) => `"${v}"`).join(", ");
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** True for a real calendar date written as YYYY-MM-DD (for example 2026-12-02). */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1]!;
}

/** Length in characters (Unicode code points), as Postgres `char_length` counts it. */
function charLength(value: string): number {
  return [...value].length;
}

// ---------------------------------------------------------------------------
// validateParcels
// ---------------------------------------------------------------------------

export type IssueSeverity = "error" | "warning";

export interface ValidationIssue {
  /** Where the problem is, for example `parcels[3].options[1].checks[0].reason`. */
  path: string;
  message: string;
  /** Errors make the data invalid. Warnings are reported but do not. */
  severity: IssueSeverity;
}

export type ParcelValidationResult =
  | { ok: true; data: Parcel[]; warnings: ValidationIssue[] }
  /** Every error and warning found, in document order. */
  | { ok: false; issues: ValidationIssue[] };

/** Collects issues while walking the input. */
class Issues {
  readonly list: ValidationIssue[] = [];

  error(path: string, message: string): void {
    this.list.push({ path, message, severity: "error" });
  }

  warning(path: string, message: string): void {
    this.list.push({ path, message, severity: "warning" });
  }

  /** Checks `value` is an object with exactly `keys`. Returns it, or null if it is not an object. */
  object(value: unknown, path: string, keys: readonly string[], optionalKeys: readonly string[] = []): Json | null {
    if (!isPlainObject(value)) {
      this.error(path, `must be an object, got ${describe(value)}`);
      return null;
    }
    for (const key of keys) {
      if (!Object.hasOwn(value, key)) this.error(`${path}.${key}`, "is required");
    }
    for (const key of Object.keys(value)) {
      if (!keys.includes(key) && !optionalKeys.includes(key)) this.error(`${path}.${key}`, "is not a known field");
    }
    return value;
  }

  /** Returns the array, or an empty one after reporting an error. */
  array(value: unknown, path: string): unknown[] {
    if (value === undefined) return []; // already reported as missing
    if (!Array.isArray(value)) {
      this.error(path, `must be an array, got ${describe(value)}`);
      return [];
    }
    return value;
  }

  /** A string with at least one non-space character. */
  text(value: unknown, path: string): string | null {
    if (value === undefined) return null;
    if (typeof value !== "string") {
      this.error(path, `must be text, got ${describe(value)}`);
      return null;
    }
    if (value.trim() === "") {
      this.error(path, "must not be empty");
      return null;
    }
    return this.storable(value, path);
  }

  /** Any string, including an empty one. */
  anyText(value: unknown, path: string): string | null {
    if (value === undefined) return null;
    if (typeof value !== "string") {
      this.error(path, `must be text, got ${describe(value)}`);
      return null;
    }
    return this.storable(value, path);
  }

  /**
   * Postgres cannot store a NUL character (U+0000) in text, so a seed would
   * fail at the database with an unclear error. Reject it here instead.
   */
  private storable(value: string, path: string): string | null {
    if (value.includes("\u0000")) {
      this.error(path, "contains a NUL character (U+0000), which the database cannot store");
      return null;
    }
    return value;
  }

  /** `null` (unknown) or non-empty text. Empty text is not a stand-in for unknown. */
  nullableText(value: unknown, path: string): void {
    if (value === null || value === undefined) return;
    if (typeof value !== "string") {
      this.error(path, `must be text or null, got ${describe(value)}`);
    } else if (value.trim() === "") {
      this.error(path, "must not be empty; use null when it is not known");
    } else {
      this.storable(value, path);
    }
  }

  /** An array of non-empty strings. */
  textList(value: unknown, path: string): void {
    this.array(value, path).forEach((item, i) => this.text(item, `${path}[${i}]`));
  }

  /** `null`, or a finite number, optionally at least zero. */
  nullableAmount(value: unknown, path: string, { signed }: { signed: boolean }): void {
    if (value === null || value === undefined) return;
    if (typeof value !== "number" || !Number.isFinite(value)) {
      this.error(path, `must be a finite number or null, got ${describe(value)}`);
    } else if (!signed && value < 0) {
      this.error(path, `must not be negative, got ${value}`);
    }
  }

  nullableDate(value: unknown, path: string): void {
    if (value === null || value === undefined) return;
    if (!isIsoDate(value)) {
      this.error(path, `must be a calendar date written YYYY-MM-DD, or null, got ${describe(value)}`);
    }
  }

  oneOf<T extends string>(value: unknown, path: string, allowed: readonly T[]): T | null {
    if (value === undefined) return null;
    if (typeof value === "string" && (allowed as readonly string[]).includes(value)) return value as T;
    this.error(path, `must be one of ${listOf(allowed)}, got ${describe(value)}`);
    return null;
  }

  /** Reports IDs that appear more than once. */
  unique(ids: { id: string; path: string }[], what: string, scope: string): void {
    const seen = new Map<string, string>();
    for (const { id, path } of ids) {
      const first = seen.get(id);
      if (first === undefined) seen.set(id, path);
      else this.error(path, `duplicate ${what} "${id}" ${scope} (first used at ${first})`);
    }
  }

  /** `evidenceIds`: each refers to evidence on the same parcel, at most once. */
  evidenceRefs(value: unknown, path: string, parcelEvidenceIds: ReadonlySet<string>): void {
    const seen = new Set<string>();
    this.array(value, path).forEach((ref, i) => {
      const refPath = `${path}[${i}]`;
      const id = this.text(ref, refPath);
      if (id === null) return;
      if (seen.has(id)) this.error(refPath, `lists evidence "${id}" more than once`);
      seen.add(id);
      if (!parcelEvidenceIds.has(id)) {
        this.error(refPath, `refers to evidence "${id}", which is not on this parcel`);
      }
    });
  }
}

function validateLocation(issues: Issues, value: unknown, path: string): void {
  if (value === null || value === undefined) return;
  const location = issues.object(value, path, LOCATION_KEYS);
  if (!location) return;
  const { minLat, maxLat, minLng, maxLng } = MALAYSIA_BOUNDS;
  const ranges = { lat: [minLat, maxLat], lng: [minLng, maxLng] } as const;
  for (const key of LOCATION_KEYS) {
    const coordinate = location[key];
    const [min, max] = ranges[key];
    if (coordinate === undefined) continue;
    if (typeof coordinate !== "number" || !Number.isFinite(coordinate)) {
      issues.error(`${path}.${key}`, `must be a finite number, got ${describe(coordinate)}`);
    } else if (coordinate < min || coordinate > max) {
      issues.error(`${path}.${key}`, `${coordinate} is outside Malaysia (${key} ${min} to ${max})`);
    }
  }
}

/** Validates one parcel's evidence and returns the IDs that checks and ratings may cite. */
function validateEvidence(issues: Issues, value: unknown, path: string): Set<string> {
  const ids: { id: string; path: string }[] = [];
  issues.array(value, path).forEach((item, i) => {
    const itemPath = `${path}[${i}]`;
    const evidence = issues.object(item, itemPath, EVIDENCE_KEYS, OPTIONAL_EVIDENCE_KEYS);
    if (!evidence) return;
    const id = issues.text(evidence.id, `${itemPath}.id`);
    if (id !== null) ids.push({ id, path: `${itemPath}.id` });
    issues.text(evidence.description, `${itemPath}.description`);
    issues.text(evidence.source, `${itemPath}.source`);
    issues.nullableDate(evidence.asOf, `${itemPath}.asOf`);
    if (evidence.synthetic !== undefined && evidence.synthetic !== true) {
      issues.error(
        `${itemPath}.synthetic`,
        `must be true: this demonstration holds synthetic data only, got ${describe(evidence.synthetic)}`,
      );
    }
    validateDocumentLink(issues, evidence, itemPath);
  });
  issues.unique(ids, "evidence ID", "on this parcel");
  return new Set(ids.map((entry) => entry.id));
}

/**
 * An evidence item's document link (ticket 43): `documentId` and
 * `documentVersion` are both absent or both present, a lower-case UUID and a
 * version from 1 to 10.
 */
function validateDocumentLink(issues: Issues, evidence: Json, path: string): void {
  const hasId = Object.hasOwn(evidence, "documentId");
  const hasVersion = Object.hasOwn(evidence, "documentVersion");
  if (hasId !== hasVersion) {
    issues.error(`${path}.${hasId ? "documentVersion" : "documentId"}`, "must be given with the other document field, or neither");
    return;
  }
  if (!hasId) return;
  if (typeof evidence.documentId !== "string" || !UUID.test(evidence.documentId)) {
    issues.error(`${path}.documentId`, `must be a document ID (a UUID), got ${describe(evidence.documentId)}`);
  }
  const version = evidence.documentVersion;
  if (!(Number.isInteger(version) && (version as number) >= 1 && (version as number) <= DOCUMENT_VERSION_MAX)) {
    issues.error(`${path}.documentVersion`, `must be a whole number from 1 to ${DOCUMENT_VERSION_MAX}, got ${describe(version)}`);
  }
}

function validateCheck(issues: Issues, value: unknown, path: string, evidenceIds: ReadonlySet<string>): void {
  const check = issues.object(value, path, CHECK_KEYS);
  if (!check) return;
  issues.text(check.criterion, `${path}.criterion`);
  const status = issues.oneOf(check.status, `${path}.status`, CHECK_STATUSES);
  const reason = issues.anyText(check.reason, `${path}.reason`);
  if ((status === "fail" || status === "not_applicable") && reason !== null && reason.trim() === "") {
    issues.error(`${path}.reason`, `must explain why the check is "${status}"`);
  }
  issues.evidenceRefs(check.evidenceIds, `${path}.evidenceIds`, evidenceIds);
}

function validateRatings(issues: Issues, value: unknown, path: string, evidenceIds: ReadonlySet<string>): void {
  // All five dimensions must be present: a missing rating is `value: null`, not an absent key.
  const ratings = issues.object(value, path, DIMENSIONS);
  if (!ratings) return;
  for (const dimension of DIMENSIONS) {
    const ratingPath = `${path}.${dimension}`;
    if (ratings[dimension] === undefined) continue;
    const rating = issues.object(ratings[dimension], ratingPath, RATING_KEYS);
    if (!rating) continue;
    const ratingValue = rating.value;
    if (
      ratingValue !== null &&
      ratingValue !== undefined &&
      !(Number.isInteger(ratingValue) && (ratingValue as number) >= 0 && (ratingValue as number) <= RATING_MAX)
    ) {
      issues.error(
        `${ratingPath}.value`,
        `must be a whole number from 0 to ${RATING_MAX}, or null when unknown, got ${describe(ratingValue)}`,
      );
    }
    issues.anyText(rating.reason, `${ratingPath}.reason`);
    issues.evidenceRefs(rating.evidenceIds, `${ratingPath}.evidenceIds`, evidenceIds);
  }
}

function validateOption(issues: Issues, value: unknown, path: string, evidenceIds: ReadonlySet<string>): Json | null {
  const option = issues.object(value, path, OPTION_KEYS, OPTIONAL_OPTION_KEYS);
  if (!option) return null;
  issues.text(option.id, `${path}.id`);
  if (option.pathway === "further_review") {
    issues.error(`${path}.pathway`, `"further_review" is an engine outcome, not an option; use one of ${listOf(PATHWAYS)}`);
  } else {
    issues.oneOf(option.pathway, `${path}.pathway`, PATHWAYS);
  }
  issues.array(option.checks, `${path}.checks`).forEach((check, i) =>
    validateCheck(issues, check, `${path}.checks[${i}]`, evidenceIds),
  );
  validateRatings(issues, option.ratings, `${path}.ratings`, evidenceIds);
  issues.nullableAmount(option.capitalCostMyr, `${path}.capitalCostMyr`, { signed: false });
  // A negative annual net cost is a net income, so it is allowed.
  issues.nullableAmount(option.annualNetCostMyr, `${path}.annualNetCostMyr`, { signed: true });
  issues.oneOf(option.fundingStatus, `${path}.fundingStatus`, FUNDING_STATUSES);
  issues.textList(option.risks, `${path}.risks`);
  issues.textList(option.nonMonetisedImpacts, `${path}.nonMonetisedImpacts`);
  issues.nullableText(option.leadAgency, `${path}.leadAgency`);
  issues.textList(option.consultedAgencies, `${path}.consultedAgencies`);
  issues.textList(option.requiredApprovals, `${path}.requiredApprovals`);
  issues.text(option.nextAction, `${path}.nextAction`);
  issues.nullableDate(option.reviewDate, `${path}.reviewDate`);
  validateEmissions(issues, option, path, evidenceIds);
  validateResilienceBenefits(issues, option, path);
  validateGreenUse(issues, option, path);
  return option;
}

/**
 * An option's likely emissions (ticket 46, D32), when there are any: at least
 * one known source, each with a reason. A figure also needs evidence, 0
 * included: 0 is an estimate to be shown, not a default.
 */
function validateEmissions(issues: Issues, option: Json, path: string, evidenceIds: ReadonlySet<string>): void {
  if (!Object.hasOwn(option, "emissions")) return;
  const emissionsPath = `${path}.emissions`;
  const emissions = issues.object(option.emissions, emissionsPath, [], EMISSION_SOURCES);
  if (!emissions) return;
  if (Object.keys(emissions).length === 0) issues.error(emissionsPath, "must be absent when no source is recorded");
  for (const source of EMISSION_SOURCES) {
    if (!Object.hasOwn(emissions, source)) continue;
    const estimatePath = `${emissionsPath}.${source}`;
    const estimate = issues.object(emissions[source], estimatePath, EMISSION_KEYS);
    if (!estimate) continue;
    const tonnes = estimate.tonnesCo2e;
    const tonnesPath = `${estimatePath}.tonnesCo2e`;
    issues.nullableAmount(tonnes, tonnesPath, { signed: false });
    if (typeof tonnes === "number" && Number.isFinite(tonnes)) {
      if (tonnes > EMISSION_TONNES_MAX) issues.error(tonnesPath, `must be at most ${EMISSION_TONNES_MAX}, got ${tonnes}`);
      else if (Math.round(tonnes * 100) / 100 !== tonnes) issues.error(tonnesPath, `must have at most two decimal places, got ${tonnes}`);
    }
    issues.text(estimate.reason, `${estimatePath}.reason`);
    issues.evidenceRefs(estimate.evidenceIds, `${estimatePath}.evidenceIds`, evidenceIds);
    if (typeof tonnes === "number" && Array.isArray(estimate.evidenceIds) && estimate.evidenceIds.length === 0) {
      issues.error(`${estimatePath}.evidenceIds`, "must cite at least one evidence item for an estimate");
    }
  }
}

/** An option's climate resilience benefits (ticket 46), when there are any: a short list in words. */
function validateResilienceBenefits(issues: Issues, option: Json, path: string): void {
  if (!Object.hasOwn(option, "resilienceBenefits")) return;
  const benefitsPath = `${path}.resilienceBenefits`;
  const benefits = option.resilienceBenefits;
  if (!Array.isArray(benefits)) {
    issues.error(benefitsPath, `must be an array, got ${describe(benefits)}`);
    return;
  }
  if (benefits.length === 0) issues.error(benefitsPath, "must be absent when no benefit is recorded");
  if (benefits.length > RESILIENCE_BENEFITS_MAX) {
    issues.error(benefitsPath, `must list at most ${RESILIENCE_BENEFITS_MAX} benefits, got ${benefits.length}`);
  }
  benefits.forEach((item: unknown, i) => {
    const text = issues.text(item === undefined ? null : item, `${benefitsPath}[${i}]`);
    if (text !== null && charLength(text) > RESILIENCE_BENEFIT_TEXT_MAX) {
      issues.error(`${benefitsPath}[${i}]`, `must be ${RESILIENCE_BENEFIT_TEXT_MAX} characters or fewer, got ${charLength(text)}`);
    }
  });
}

/**
 * An option's green or interim use (ticket 47, D33), when it has one: a known
 * label, never on a disposal option, and with a review date when temporary.
 */
function validateGreenUse(issues: Issues, option: Json, path: string): void {
  if (!Object.hasOwn(option, "greenUse")) return;
  const greenUse = issues.oneOf(option.greenUse ?? null, `${path}.greenUse`, GREEN_USES);
  if (greenUse === null) return;
  if (option.pathway === "consider_disposal") {
    issues.error(`${path}.greenUse`, "must be absent on a disposal option, because a buyer's use is not controlled");
  }
  if (greenUseNeedsReviewDate(greenUse) && option.reviewDate === null) {
    issues.error(`${path}.reviewDate`, "must be set for a temporary community use");
  }
}

function validateParcel(issues: Issues, value: unknown, path: string): string | null {
  const parcel = issues.object(value, path, PARCEL_KEYS, OPTIONAL_PARCEL_KEYS);
  if (!parcel) return null;
  const id = issues.text(parcel.id, `${path}.id`);
  const state = issues.text(parcel.state, `${path}.state`);
  if (state !== null && !isStateName(state)) {
    issues.error(
      `${path}.state`,
      `must be one of the 16 states and federal territories (${listOf(STATE_NAMES)}), got ${describe(state)}`,
    );
  }
  issues.text(parcel.district, `${path}.district`);
  const ministry = issues.text(parcel.ministry, `${path}.ministry`);
  if (ministry !== null && !isMinistryCode(ministry)) {
    issues.error(
      `${path}.ministry`,
      `must be a ministry code listed in lib/config/ministries.ts (${listOf(MINISTRY_CODES)}), got ${describe(ministry)}`,
    );
  }

  const area = parcel.areaHa;
  if (area !== undefined && (typeof area !== "number" || !Number.isFinite(area) || area <= 0)) {
    issues.error(`${path}.areaHa`, `must be a finite number greater than 0, got ${describe(area)}`);
  }
  issues.oneOf(parcel.utilisation, `${path}.utilisation`, UTILISATIONS);
  issues.nullableText(parcel.titleStatus, `${path}.titleStatus`);
  issues.nullableAmount(parcel.annualHoldingCostMyr, `${path}.annualHoldingCostMyr`, { signed: false });
  issues.nullableAmount(parcel.indicativeValueMyr, `${path}.indicativeValueMyr`, { signed: false });
  validateLocation(issues, parcel.location, `${path}.location`);
  validateEstimate(issues, parcel, path);
  validateLandRecordRef(issues, parcel, path);

  const evidenceIds = validateEvidence(issues, parcel.evidence, `${path}.evidence`);
  validateScreening(issues, parcel, path, evidenceIds);

  const optionIds: { id: string; path: string }[] = [];
  let hasRetain = false;
  issues.array(parcel.options, `${path}.options`).forEach((item, i) => {
    const optionPath = `${path}.options[${i}]`;
    const option = validateOption(issues, item, optionPath, evidenceIds);
    if (!option) return;
    if (typeof option.id === "string" && option.id.trim() !== "") {
      optionIds.push({ id: option.id, path: `${optionPath}.id` });
    }
    if (option.pathway === "retain") hasRetain = true;
  });
  issues.unique(optionIds, "option ID", "on this parcel");

  if (Array.isArray(parcel.options) && !hasRetain) {
    issues.warning(
      `${path}.options`,
      "has no retain option, so other options cannot be compared with the status quo (no_baseline)",
    );
  }
  return id === null ? null : id;
}

/**
 * The carbon and climate screening (ticket 45, D31), when there is one: at
 * least one known condition, each with a reason. A level also needs evidence,
 * low included: low is a finding to be shown, not a default.
 */
function validateScreening(issues: Issues, parcel: Json, path: string, evidenceIds: ReadonlySet<string>): void {
  if (!Object.hasOwn(parcel, "screening")) return;
  const screeningPath = `${path}.screening`;
  const screening = issues.object(parcel.screening, screeningPath, [], SCREENING_FACTORS);
  if (!screening) return;
  if (Object.keys(screening).length === 0) issues.error(screeningPath, "must be absent when no condition is recorded");
  for (const factor of SCREENING_FACTORS) {
    if (!Object.hasOwn(screening, factor)) continue;
    const findingPath = `${screeningPath}.${factor}`;
    const finding = issues.object(screening[factor], findingPath, SCREENING_KEYS);
    if (!finding) continue;
    const level = finding.level === null ? null : issues.oneOf(finding.level, `${findingPath}.level`, SCREENING_LEVELS);
    issues.text(finding.reason, `${findingPath}.reason`);
    issues.evidenceRefs(finding.evidenceIds, `${findingPath}.evidenceIds`, evidenceIds);
    if (level !== null && Array.isArray(finding.evidenceIds) && finding.evidenceIds.length === 0) {
      issues.error(`${findingPath}.evidenceIds`, `must cite at least one evidence item for the level "${level}"`);
    }
  }
}

/**
 * A land record reference (ticket 44, D30), when there is one: the mock form
 * MOCK-<state code>-<nnnnn>, with the parcel's own state code. An estimated
 * lot has none: it is a share of a learning figure, not a lot.
 */
function validateLandRecordRef(issues: Issues, parcel: Json, path: string): void {
  if (!Object.hasOwn(parcel, "landRecordRef")) return;
  const ref = parcel.landRecordRef;
  const refPath = `${path}.landRecordRef`;
  if (!isLandRecordRef(ref)) {
    issues.error(refPath, `must have the form MOCK-<state code>-<five digits>, such as ${LAND_RECORD_REF_EXAMPLE}, got ${describe(ref)}`);
    return;
  }
  if (typeof parcel.state === "string" && isStateName(parcel.state) && !refMatchesState(ref, parcel.state)) {
    issues.error(refPath, `must start with ${landRecordRefPrefix(parcel.state)}, the parcel's own state code, got ${describe(ref)}`);
  }
  if (Object.hasOwn(parcel, "estimateOf")) {
    issues.error(refPath, "must be absent on an estimated lot: it is a share of a learning figure, not a lot");
  }
}

/**
 * An estimated lot (ticket 36, D25) is built from a learning figure's totals
 * only, so it is idle, has no location and no district: anything more would
 * have to come from the source lists, which never enter d.LAND.
 */
function validateEstimate(issues: Issues, parcel: Json, path: string): void {
  if (!Object.hasOwn(parcel, "estimateOf")) return;
  const source = issues.oneOf(parcel.estimateOf, `${path}.estimateOf`, ESTIMATE_SOURCES);
  if (source === null) return;
  if (parcel.utilisation !== "idle") {
    issues.error(`${path}.utilisation`, `must be "idle" on an estimated lot, got ${describe(parcel.utilisation)}`);
  }
  if (parcel.location !== null) {
    issues.error(`${path}.location`, `must be null on an estimated lot, got ${describe(parcel.location)}`);
  }
  if (parcel.district !== ESTIMATED_DISTRICT) {
    issues.error(`${path}.district`, `must be "${ESTIMATED_DISTRICT}" on an estimated lot, got ${describe(parcel.district)}`);
  }
}

/**
 * Checks parcel data against every rule in ARCHITECTURE.md §9.4.
 *
 * Returns the data, typed, only when there are no errors. Warnings (a parcel
 * with no retain option) do not stop the data being used, but are returned so
 * the seed script can print them. On failure, every error and warning found is
 * listed, so a broken file can be fixed in one pass.
 */
export function validateParcels(input: unknown): ParcelValidationResult {
  const issues = new Issues();
  if (!Array.isArray(input)) {
    issues.error("parcels", `must be an array of parcels, got ${describe(input)}`);
    return { ok: false, issues: issues.list };
  }

  const parcelIds: { id: string; path: string }[] = [];
  input.forEach((item, i) => {
    const path = `parcels[${i}]`;
    const id = validateParcel(issues, item, path);
    if (id !== null) parcelIds.push({ id, path: `${path}.id` });
  });
  issues.unique(parcelIds, "parcel ID", "in the data");

  if (issues.list.some((issue) => issue.severity === "error")) {
    return { ok: false, issues: issues.list };
  }
  // Every field and value has been checked above, and unknown fields were
  // rejected, so the input now matches the Parcel type exactly.
  return { ok: true, data: input as Parcel[], warnings: issues.list };
}

// ---------------------------------------------------------------------------
// validateActionEdit
// ---------------------------------------------------------------------------

/** An action tracker edit, as the editor form submits it (§10.4). */
export interface ActionEdit {
  parcelId: string;
  responsibleAgency: string;
  nextAction: string;
  approvalStatus: ApprovalStatus;
  /** ISO date (YYYY-MM-DD), or null if none is set. */
  dueDate: string | null;
  reviewTrigger: string;
  /** The row version the edit was made from, for the conflict check. 0 for a default row. */
  version: number;
}

export type ActionEditField = keyof ActionEdit;

/** One message per field, for the form. `form` is for problems that belong to no single field. */
export type ActionEditErrors = Partial<Record<ActionEditField | "form", string>>;

export type ActionEditResult = { ok: true; data: ActionEdit } | { ok: false; errors: ActionEditErrors };

const ACTION_EDIT_KEYS = [
  "parcelId",
  "responsibleAgency",
  "nextAction",
  "approvalStatus",
  "dueDate",
  "reviewTrigger",
  "version",
] as const satisfies readonly ActionEditField[];

const ACTION_TEXT_FIELDS = [
  ["responsibleAgency", "Responsible agency"],
  ["nextAction", "Next action"],
  ["reviewTrigger", "Review trigger"],
] as const satisfies readonly (readonly [ActionEditField, string])[];

/** Display names for approval statuses (simulated). There is no "approved" (D7). */
export const APPROVAL_STATUS_LABELS: Readonly<Record<ApprovalStatus, string>> = {
  not_started: "Not started",
  in_consultation: "In consultation",
  pending_approval: "Pending approval",
  on_hold: "On hold",
};

/**
 * Checks an action tracker edit before it is saved (§9.4, §10.4).
 *
 * `knownParcelIds` are the parcels that exist; the caller loads them, so this
 * function stays pure. Text fields are trimmed, and the trimmed values are
 * returned. A blank `dueDate` (an empty date input) means no due date.
 * Errors are short, field-level messages for the editor form.
 */
export function validateActionEdit(
  input: unknown,
  knownParcelIds: ReadonlySet<string> | readonly string[],
): ActionEditResult {
  if (!isPlainObject(input)) {
    return { ok: false, errors: { form: "The edit could not be read. Reload the page and try again." } };
  }

  const errors: ActionEditErrors = {};
  const unknown = Object.keys(input).filter((key) => !(ACTION_EDIT_KEYS as readonly string[]).includes(key));
  if (unknown.length > 0) {
    errors.form = `The edit has fields this form does not accept: ${unknown.join(", ")}.`;
  }

  const known = knownParcelIds instanceof Set ? knownParcelIds : new Set(knownParcelIds);
  const { parcelId } = input;
  if (typeof parcelId !== "string" || !known.has(parcelId)) {
    errors.parcelId = "This parcel does not exist. Reload the page to see the current list.";
  }

  const text: Partial<Record<ActionEditField, string>> = {};
  for (const [field, label] of ACTION_TEXT_FIELDS) {
    const value = input[field];
    if (typeof value !== "string" || value.trim() === "") {
      errors[field] = `${label} is required.`;
      continue;
    }
    const trimmed = value.trim();
    if (trimmed.includes("\u0000")) {
      // Postgres cannot store a NUL character in text, so it would fail on save.
      errors[field] = `${label} contains a character that cannot be saved. Remove it and try again.`;
      continue;
    }
    const length = charLength(trimmed);
    if (length > ACTION_TEXT_MAX) {
      errors[field] = `${label} must be ${ACTION_TEXT_MAX} characters or fewer (it has ${length}).`;
      continue;
    }
    text[field] = trimmed;
  }

  const { approvalStatus } = input;
  if (typeof approvalStatus !== "string" || !(APPROVAL_STATUSES as readonly string[]).includes(approvalStatus)) {
    // There is deliberately no "approved" status (D7).
    const choices = APPROVAL_STATUSES.map((s) => APPROVAL_STATUS_LABELS[s]).join(", ");
    errors.approvalStatus = `Choose one of: ${choices}.`;
  }

  let dueDate: string | null = null;
  const rawDueDate = input.dueDate;
  const trimmedDueDate = typeof rawDueDate === "string" ? rawDueDate.trim() : rawDueDate;
  if (isIsoDate(trimmedDueDate)) {
    dueDate = trimmedDueDate;
  } else if (trimmedDueDate !== null && trimmedDueDate !== "") {
    // Anything else, including a missing field, is an error.
    errors.dueDate = "Enter a real date as YYYY-MM-DD, or leave it blank.";
  }

  const { version } = input;
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) {
    errors.version = "The edit is missing its row version. Reload the page and try again.";
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: {
      parcelId: parcelId as string,
      responsibleAgency: text.responsibleAgency!,
      nextAction: text.nextAction!,
      approvalStatus: approvalStatus as ApprovalStatus,
      dueDate,
      reviewTrigger: text.reviewTrigger!,
      version: version as number,
    },
  };
}

// ---------------------------------------------------------------------------
// validateSignUp
// ---------------------------------------------------------------------------

/** Fewest and most characters a password may have (§10.6). */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
/** Longest name, in characters (§9.2). */
export const NAME_MAX_LENGTH = 100;
/** Longest email address, in characters (RFC 5321). */
export const EMAIL_MAX_LENGTH = 254;

/** The sign-up form, as submitted (§10.6). */
export interface SignUpInput {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export type SignUpField = keyof SignUpInput;

/** One message per field, for the form. `form` is for problems that belong to no single field. */
export type SignUpErrors = Partial<Record<SignUpField | "form", string>>;

/** A valid sign-up: the name trimmed, the email normalised, and the password exactly as typed. */
export interface SignUp {
  name: string;
  email: string;
  password: string;
}

export type SignUpResult = { ok: true; data: SignUp } | { ok: false; errors: SignUpErrors };

// One @, with no spaces and something either side, and a dot in the domain.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A control character (U+0000–U+001F or U+007F), including NUL, which Postgres cannot store. */
function hasControlCharacter(value: string): boolean {
  return /[\u0000-\u001f\u007f]/.test(value);
}

/** Whether an already-normalised email address has the shape sign-up accepts. */
export function isEmailAddress(email: string): boolean {
  return EMAIL_PATTERN.test(email) && !hasControlCharacter(email) && charLength(email) <= EMAIL_MAX_LENGTH;
}

/**
 * Trims and lower-cases an email address, which is how it is stored (§9.2).
 * Sign-in uses this too, so `  Aisha@Example.GOV.my ` finds aisha@example.gov.my.
 */
export function normaliseEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Why a new password is not allowed (12–128 characters, no control characters), or null if it is. */
function newPasswordError(password: string): string | null {
  const length = charLength(password);
  if (password === "") return "Enter a password.";
  if (hasControlCharacter(password)) return "Your password contains a character that cannot be used. Remove it and try again.";
  if (length < PASSWORD_MIN_LENGTH) return `Your password must be at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (length > PASSWORD_MAX_LENGTH) return `Your password must be ${PASSWORD_MAX_LENGTH} characters or fewer.`;
  return null;
}

/**
 * Checks the sign-up form (§10.6). Pure: the caller checks whether the email
 * is already taken. Names are trimmed and 1–100 characters; emails are
 * trimmed, lower-cased and at most 254 characters; passwords are 12–128
 * characters, are not trimmed, and must match their confirmation. No field
 * may contain a NUL or other control character (§9.4).
 *
 * Messages never repeat the password.
 */
export function validateSignUp(input: unknown): SignUpResult {
  if (!isPlainObject(input)) {
    return { ok: false, errors: { form: "The form could not be read. Reload the page and try again." } };
  }
  const errors: SignUpErrors = {};
  const text = (key: SignUpField): string | null => (typeof input[key] === "string" ? (input[key] as string) : null);

  const rawName = text("name");
  const name = rawName?.trim() ?? "";
  if (name === "") errors.name = "Enter your name.";
  else if (hasControlCharacter(name)) errors.name = "Your name contains a character that cannot be saved. Remove it and try again.";
  else if (charLength(name) > NAME_MAX_LENGTH) errors.name = `Your name must be ${NAME_MAX_LENGTH} characters or fewer.`;

  const rawEmail = text("email");
  const email = rawEmail === null ? "" : normaliseEmail(rawEmail);
  if (email === "") errors.email = "Enter your email address.";
  else if (hasControlCharacter(email) || !EMAIL_PATTERN.test(email)) errors.email = "Enter an email address like name@example.gov.my.";
  else if (charLength(email) > EMAIL_MAX_LENGTH) errors.email = `Your email address must be ${EMAIL_MAX_LENGTH} characters or fewer.`;

  const password = text("password") ?? "";
  const passwordError = newPasswordError(password);
  if (passwordError) errors.password = passwordError;

  const confirmPassword = text("confirmPassword") ?? "";
  if (confirmPassword === "") errors.confirmPassword = "Enter your password again.";
  else if (confirmPassword !== password) errors.confirmPassword = "The passwords do not match.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, data: { name, email, password } };
}

// ---------------------------------------------------------------------------
// validatePasswordChange (ticket 22)
// ---------------------------------------------------------------------------

/** The change-password form, as submitted (/account/password). */
export interface PasswordChangeInput {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export type PasswordChangeField = keyof PasswordChangeInput;

/** One message per field, for the form. `form` is for problems that belong to no single field. */
export type PasswordChangeErrors = Partial<Record<PasswordChangeField | "form", string>>;

export type PasswordChangeResult =
  | { ok: true; data: { currentPassword: string; newPassword: string } }
  | { ok: false; errors: PasswordChangeErrors };

/**
 * Checks the change-password form (§10.6). Pure: the caller checks the
 * current password against the stored hash. The new password follows the
 * sign-up rules (12–128 characters, no control characters, not trimmed),
 * must match its confirmation, and must differ from the current one, so a
 * temporary password cannot be kept. Messages never repeat a password.
 */
export function validatePasswordChange(input: unknown): PasswordChangeResult {
  if (!isPlainObject(input)) {
    return { ok: false, errors: { form: "The form could not be read. Reload the page and try again." } };
  }
  const errors: PasswordChangeErrors = {};
  const text = (key: PasswordChangeField): string => (typeof input[key] === "string" ? (input[key] as string) : "");

  const currentPassword = text("currentPassword");
  if (currentPassword === "") errors.currentPassword = "Enter your current password.";

  const newPassword = text("newPassword");
  const newError = newPasswordError(newPassword);
  if (newError) errors.newPassword = newError.replace("Enter a password.", "Enter a new password.");
  else if (newPassword === currentPassword) errors.newPassword = "Your new password must be different from your current password.";

  const confirmPassword = text("confirmPassword");
  if (confirmPassword === "") errors.confirmPassword = "Enter your new password again.";
  else if (confirmPassword !== newPassword) errors.confirmPassword = "The passwords do not match.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, data: { currentPassword, newPassword } };
}
