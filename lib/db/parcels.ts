import "server-only";
import {
  DIMENSIONS,
  EMISSION_SOURCES,
  SCREENING_FACTORS,
  type Check,
  type Dimension,
  type EmissionEstimate,
  type EmissionSource,
  type EstimateSource,
  type Evidence,
  type GreenUse,
  type LandOption,
  type Parcel,
  type Rating,
  type ScreeningFactor,
  type ScreeningFinding,
} from "../types";
import { validateParcels, type ValidationIssue } from "../validation";
import { isLookupId, withTransaction, type Queryable } from "./client";

// Loading parcels (ARCHITECTURE.md §9.5).
//
// Reads every parcel table, assembles `Parcel` objects in a stable order
// (parcel ID, then `sort_order`, then `position`), validates them with
// validateParcels(), and deep-freezes the result. Invalid data throws with
// every issue listed: it is never shown as if it were valid.
//
// All reads for one call happen in one read-only REPEATABLE READ transaction,
// so a seed running at the same time is seen either entirely or not at all.
//
// Archived parcels (ticket 39) are left out: every screen, total, count and
// the map read parcels through here, so they all drop them. Only the edit
// write path reads an archived parcel, to restore it (readParcelIn).

export class ParcelDataError extends Error {
  override name = "ParcelDataError";
  constructor(readonly issues: readonly ValidationIssue[]) {
    const errors = issues.filter((issue) => issue.severity === "error");
    super(
      `The parcel data in the database failed its checks (${errors.length} ${errors.length === 1 ? "error" : "errors"}):\n` +
        errors.map((issue) => `- ${issue.path}: ${issue.message}`).join("\n"),
    );
  }
}

/** All parcels that are not archived, ordered by parcel ID. */
export async function getParcels(): Promise<readonly Parcel[]> {
  const parcels = await withTransaction((client) => loadParcels(client, null, false), READ_SNAPSHOT);
  return deepFreeze(checked(parcels));
}

/** One parcel, or `null` if there is no parcel with this ID or it is archived. */
export async function getParcel(id: string): Promise<Parcel | null> {
  if (!isLookupId(id)) return null;
  const parcels = await withTransaction((client) => loadParcels(client, id, false), READ_SNAPSHOT);
  if (parcels.length === 0) return null;
  return deepFreeze(checked(parcels))[0] ?? null;
}

const READ_SNAPSHOT = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" as const;

/**
 * One parcel, read and validated on a connection that is already in a
 * transaction, or `null` if there is none. For the edit write path (ticket
 * 37, lib/db/parcel-edits.ts), which must read the parcel it has just locked
 * inside its own transaction. Not frozen: the caller builds the edit from it.
 * An archived parcel is read too (ticket 39): the caller decides what to do.
 */
export async function readParcelIn(client: Queryable, id: string): Promise<Parcel | null> {
  const parcels = await loadParcels(client, id, true);
  if (parcels.length === 0) return null;
  return checked(parcels)[0] ?? null;
}

function checked(parcels: Parcel[]): Parcel[] {
  const result = validateParcels(parcels);
  if (!result.ok) throw new ParcelDataError(result.issues);
  return result.data;
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------
//
// Every query takes the same two parameters: a parcel ID, or NULL for all
// parcels; and whether archived parcels are included (ticket 39). Numbers are
// cast to float8 so `pg` returns JavaScript numbers (it returns `numeric` as
// strings), and dates are formatted as YYYY-MM-DD text so no time zone is
// involved. IDs sort with the "C" collation, so the order does not depend on
// the server's locale.

const WHERE_PARCEL = `($1::text IS NULL OR parcel_id = $1::text)
   AND ($2::boolean OR parcel_id IN (SELECT id FROM parcels WHERE archived_at IS NULL))`;

interface ParcelRow {
  id: string;
  state: string;
  district: string;
  ministry: string;
  area_ha: number;
  utilisation: Parcel["utilisation"];
  title_status: string | null;
  annual_holding_cost_myr: number | null;
  indicative_value_myr: number | null;
  lat: number | null;
  lng: number | null;
  estimate_of: EstimateSource | null;
  land_record_ref: string | null;
}

interface EvidenceRow {
  parcel_id: string;
  id: string;
  description: string;
  source: string;
  as_of: string | null;
  synthetic: boolean;
  document_id: string | null;
  document_version: number | null;
}

interface OptionRow {
  parcel_id: string;
  id: string;
  pathway: LandOption["pathway"];
  capital_cost_myr: number | null;
  annual_net_cost_myr: number | null;
  funding_status: LandOption["fundingStatus"];
  risks: string[];
  non_monetised_impacts: string[];
  lead_agency: string | null;
  consulted_agencies: string[];
  required_approvals: string[];
  next_action: string;
  review_date: string | null;
  resilience_benefits: string[];
  green_use: GreenUse | null;
}

interface CheckRow {
  parcel_id: string;
  option_id: string;
  position: number;
  criterion: string;
  status: Check["status"];
  reason: string;
}

interface RatingRow {
  parcel_id: string;
  option_id: string;
  dimension: Dimension;
  value: Rating["value"];
  reason: string;
}

interface CheckEvidenceRow {
  parcel_id: string;
  option_id: string;
  check_position: number;
  evidence_id: string;
}

interface RatingEvidenceRow {
  parcel_id: string;
  option_id: string;
  dimension: Dimension;
  evidence_id: string;
}

interface EmissionRow {
  parcel_id: string;
  option_id: string;
  source: EmissionSource;
  tonnes_co2e: number | null;
  reason: string;
}

interface EmissionEvidenceRow {
  parcel_id: string;
  option_id: string;
  source: EmissionSource;
  evidence_id: string;
}

interface ScreeningRow {
  parcel_id: string;
  factor: ScreeningFactor;
  level: ScreeningFinding["level"];
  reason: string;
}

interface ScreeningEvidenceRow {
  parcel_id: string;
  factor: ScreeningFactor;
  evidence_id: string;
}

async function rows<Row>(client: Queryable, sql: string, parcelId: string | null, includeArchived: boolean): Promise<Row[]> {
  const result = await client.query(sql, [parcelId, includeArchived]);
  return result.rows as Row[];
}

async function loadParcels(client: Queryable, parcelId: string | null, includeArchived: boolean): Promise<Parcel[]> {
  // One connection runs queries one at a time, so these are sequential.
  const parcels = await rows<ParcelRow>(
    client,
    `SELECT id, state, district, ministry, area_ha::float8 AS area_ha, utilisation, title_status,
            annual_holding_cost_myr::float8 AS annual_holding_cost_myr,
            indicative_value_myr::float8 AS indicative_value_myr,
            lat::float8 AS lat, lng::float8 AS lng, estimate_of, land_record_ref
       FROM parcels
      WHERE ($1::text IS NULL OR id = $1::text) AND ($2::boolean OR archived_at IS NULL)
      ORDER BY id COLLATE "C"`,
    parcelId,
    includeArchived,
  );
  if (parcels.length === 0) return [];

  const evidence = await rows<EvidenceRow>(
    client,
    `SELECT parcel_id, id, description, source, to_char(as_of, 'YYYY-MM-DD') AS as_of, synthetic,
            document_id::text AS document_id, document_version
       FROM evidence WHERE ${WHERE_PARCEL}
      ORDER BY parcel_id COLLATE "C", sort_order`,
    parcelId,
    includeArchived,
  );
  const options = await rows<OptionRow>(
    client,
    `SELECT parcel_id, id, pathway, capital_cost_myr::float8 AS capital_cost_myr,
            annual_net_cost_myr::float8 AS annual_net_cost_myr, funding_status, risks,
            non_monetised_impacts, lead_agency, consulted_agencies, required_approvals, next_action,
            to_char(review_date, 'YYYY-MM-DD') AS review_date, resilience_benefits,
            green_use
       FROM options WHERE ${WHERE_PARCEL}
      ORDER BY parcel_id COLLATE "C", sort_order`,
    parcelId,
    includeArchived,
  );
  const checks = await rows<CheckRow>(
    client,
    `SELECT parcel_id, option_id, position, criterion, status, reason
       FROM option_checks WHERE ${WHERE_PARCEL}
      ORDER BY parcel_id COLLATE "C", option_id COLLATE "C", position`,
    parcelId,
    includeArchived,
  );
  const ratings = await rows<RatingRow>(
    client,
    `SELECT parcel_id, option_id, dimension, value, reason
       FROM option_ratings WHERE ${WHERE_PARCEL}
      ORDER BY parcel_id COLLATE "C", option_id COLLATE "C", dimension COLLATE "C"`,
    parcelId,
    includeArchived,
  );
  const checkEvidence = await rows<CheckEvidenceRow>(
    client,
    `SELECT parcel_id, option_id, check_position, evidence_id
       FROM check_evidence WHERE ${WHERE_PARCEL}
      ORDER BY parcel_id COLLATE "C", option_id COLLATE "C", check_position, position`,
    parcelId,
    includeArchived,
  );
  const ratingEvidence = await rows<RatingEvidenceRow>(
    client,
    `SELECT parcel_id, option_id, dimension, evidence_id
       FROM rating_evidence WHERE ${WHERE_PARCEL}
      ORDER BY parcel_id COLLATE "C", option_id COLLATE "C", dimension COLLATE "C", position`,
    parcelId,
    includeArchived,
  );

  const emissions = await rows<EmissionRow>(
    client,
    `SELECT parcel_id, option_id, source, tonnes_co2e::float8 AS tonnes_co2e, reason
       FROM option_emissions WHERE ${WHERE_PARCEL}`,
    parcelId,
    includeArchived,
  );
  const emissionEvidence = await rows<EmissionEvidenceRow>(
    client,
    `SELECT parcel_id, option_id, source, evidence_id
       FROM emission_evidence WHERE ${WHERE_PARCEL}
      ORDER BY parcel_id COLLATE "C", option_id COLLATE "C", source COLLATE "C", position`,
    parcelId,
    includeArchived,
  );

  const screening = await rows<ScreeningRow>(
    client,
    `SELECT parcel_id, factor, level, reason
       FROM screening_findings WHERE ${WHERE_PARCEL}`,
    parcelId,
    includeArchived,
  );
  const screeningEvidence = await rows<ScreeningEvidenceRow>(
    client,
    `SELECT parcel_id, factor, evidence_id
       FROM screening_evidence WHERE ${WHERE_PARCEL}
      ORDER BY parcel_id COLLATE "C", factor COLLATE "C", position`,
    parcelId,
    includeArchived,
  );

  return assemble({
    parcels,
    evidence,
    options,
    checks,
    ratings,
    checkEvidence,
    ratingEvidence,
    emissions,
    emissionEvidence,
    screening,
    screeningEvidence,
  });
}

// ---------------------------------------------------------------------------
// Assembly (rows → Parcel objects)
// ---------------------------------------------------------------------------

interface Tables {
  parcels: ParcelRow[];
  evidence: EvidenceRow[];
  options: OptionRow[];
  checks: CheckRow[];
  ratings: RatingRow[];
  checkEvidence: CheckEvidenceRow[];
  ratingEvidence: RatingEvidenceRow[];
  emissions: EmissionRow[];
  emissionEvidence: EmissionEvidenceRow[];
  screening: ScreeningRow[];
  screeningEvidence: ScreeningEvidenceRow[];
}

function key(...parts: (string | number)[]): string {
  return JSON.stringify(parts);
}

function push<T>(map: Map<string, T[]>, k: string, value: T): void {
  const list = map.get(k);
  if (list) list.push(value);
  else map.set(k, [value]);
}

/**
 * Builds Parcel objects from rows that are already sorted. Rows are only
 * regrouped, never reordered, so array order is the stored order. Anything
 * missing (for example a rating row) is left out, and validateParcels()
 * reports it.
 */
function assemble(t: Tables): Parcel[] {
  const evidenceByParcel = new Map<string, Evidence[]>();
  for (const row of t.evidence) {
    push(evidenceByParcel, row.parcel_id, {
      id: row.id,
      description: row.description,
      source: row.source,
      asOf: row.as_of,
      // The column is constrained to true; a false value would fail validation.
      synthetic: row.synthetic as true,
      // Only an item made by a land report has a document (ticket 43).
      ...(row.document_id !== null && row.document_version !== null
        ? { documentId: row.document_id, documentVersion: row.document_version }
        : {}),
    });
  }

  const evidenceIdsByCheck = new Map<string, string[]>();
  for (const row of t.checkEvidence) {
    push(evidenceIdsByCheck, key(row.parcel_id, row.option_id, row.check_position), row.evidence_id);
  }
  const checksByOption = new Map<string, Check[]>();
  for (const row of t.checks) {
    push(checksByOption, key(row.parcel_id, row.option_id), {
      criterion: row.criterion,
      status: row.status,
      reason: row.reason,
      evidenceIds: evidenceIdsByCheck.get(key(row.parcel_id, row.option_id, row.position)) ?? [],
    });
  }

  const evidenceIdsByRating = new Map<string, string[]>();
  for (const row of t.ratingEvidence) {
    push(evidenceIdsByRating, key(row.parcel_id, row.option_id, row.dimension), row.evidence_id);
  }
  const ratingsByOption = new Map<string, Partial<Record<Dimension, Rating>>>();
  for (const row of t.ratings) {
    const optionKey = key(row.parcel_id, row.option_id);
    const ratings = ratingsByOption.get(optionKey) ?? {};
    ratings[row.dimension] = {
      value: row.value,
      reason: row.reason,
      evidenceIds: evidenceIdsByRating.get(key(row.parcel_id, row.option_id, row.dimension)) ?? [],
    };
    ratingsByOption.set(optionKey, ratings);
  }

  const evidenceIdsByEstimate = new Map<string, string[]>();
  for (const row of t.emissionEvidence) {
    push(evidenceIdsByEstimate, key(row.parcel_id, row.option_id, row.source), row.evidence_id);
  }
  const estimates = new Map<string, EmissionEstimate>();
  for (const row of t.emissions) {
    const estimateKey = key(row.parcel_id, row.option_id, row.source);
    estimates.set(estimateKey, {
      tonnesCo2e: row.tonnes_co2e,
      reason: row.reason,
      evidenceIds: evidenceIdsByEstimate.get(estimateKey) ?? [],
    });
  }
  /** The recorded sources in their canonical order, or none (ticket 46). */
  const emissionsFor = (parcelId: string, optionId: string): Pick<LandOption, "emissions"> => {
    const recorded = EMISSION_SOURCES.flatMap((source) => {
      const estimate = estimates.get(key(parcelId, optionId, source));
      return estimate ? [[source, estimate] as const] : [];
    });
    return recorded.length === 0 ? {} : { emissions: Object.fromEntries(recorded) };
  };

  const optionsByParcel = new Map<string, LandOption[]>();
  for (const row of t.options) {
    const optionKey = key(row.parcel_id, row.id);
    const stored = ratingsByOption.get(optionKey) ?? {};
    // Dimensions in their canonical order; a missing one stays absent.
    const ratings = Object.fromEntries(
      DIMENSIONS.filter((dimension) => stored[dimension] !== undefined).map((dimension) => [dimension, stored[dimension]]),
    ) as Record<Dimension, Rating>;
    push(optionsByParcel, row.parcel_id, {
      id: row.id,
      pathway: row.pathway,
      checks: checksByOption.get(optionKey) ?? [],
      ratings,
      capitalCostMyr: row.capital_cost_myr,
      annualNetCostMyr: row.annual_net_cost_myr,
      fundingStatus: row.funding_status,
      risks: row.risks,
      nonMonetisedImpacts: row.non_monetised_impacts,
      leadAgency: row.lead_agency,
      consultedAgencies: row.consulted_agencies,
      requiredApprovals: row.required_approvals,
      nextAction: row.next_action,
      reviewDate: row.review_date,
      // Ticket 46: both absent when nothing is recorded, as in parcels.json.
      ...emissionsFor(row.parcel_id, row.id),
      ...(row.resilience_benefits.length === 0 ? {} : { resilienceBenefits: row.resilience_benefits }),
      // Ticket 47: absent when the option has no label.
      ...(row.green_use === null ? {} : { greenUse: row.green_use }),
    });
  }

  const evidenceIdsByFinding = new Map<string, string[]>();
  for (const row of t.screeningEvidence) push(evidenceIdsByFinding, key(row.parcel_id, row.factor), row.evidence_id);
  const findings = new Map<string, ScreeningFinding>();
  for (const row of t.screening) {
    findings.set(key(row.parcel_id, row.factor), {
      level: row.level,
      reason: row.reason,
      evidenceIds: evidenceIdsByFinding.get(key(row.parcel_id, row.factor)) ?? [],
    });
  }
  /** The recorded conditions in their canonical order, or none (ticket 45). */
  const screeningFor = (parcelId: string): Pick<Parcel, "screening"> => {
    const recorded = SCREENING_FACTORS.flatMap((factor) => {
      const finding = findings.get(key(parcelId, factor));
      return finding ? [[factor, finding] as const] : [];
    });
    return recorded.length === 0 ? {} : { screening: Object.fromEntries(recorded) };
  };

  return t.parcels.map((row) => ({
    id: row.id,
    state: row.state,
    district: row.district,
    ministry: row.ministry,
    areaHa: row.area_ha,
    utilisation: row.utilisation,
    titleStatus: row.title_status,
    annualHoldingCostMyr: row.annual_holding_cost_myr,
    indicativeValueMyr: row.indicative_value_myr,
    location: row.lat === null || row.lng === null ? null : { lat: row.lat, lng: row.lng },
    evidence: evidenceByParcel.get(row.id) ?? [],
    options: optionsByParcel.get(row.id) ?? [],
    // Absent, not undefined, on a synthetic parcel, so it matches parcels.json.
    ...(row.estimate_of === null ? {} : { estimateOf: row.estimate_of }),
    // Ticket 44: absent when there is none, as in parcels.json.
    ...(row.land_record_ref === null ? {} : { landRecordRef: row.land_record_ref }),
    // Ticket 45: absent when nothing is recorded, as in parcels.json.
    ...screeningFor(row.id),
  }));
}

/** Freezes `value` and everything inside it, so nothing downstream can change it. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
