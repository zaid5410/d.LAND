import { DIMENSIONS, EMISSION_SOURCES, SCREENING_FACTORS, type Parcel } from "./types";

// Parcel objects → database rows, and the one way they are written
// (ARCHITECTURE.md §9.2, §9.3, §10.7). Shared by the seed (scripts/lib/seed.ts,
// every parcel) and the parcel edit write path (lib/db/parcel-edits.ts, one
// parcel; ticket 38), so both write exactly the same rows. Pure apart from
// `insertTable`, which takes the connection it writes on. No "server-only":
// the seed script runs outside Next.js; nothing in a browser imports this.

/** Anything with pg's `query(text, values)`: a client or a pool. */
export interface RowWriter {
  query(text: string, values?: unknown[]): Promise<unknown>;
}

// ---------------------------------------------------------------------------
// Parcel objects → table rows (pure)
// ---------------------------------------------------------------------------

/** One row per table, with the column names of db/migrations/. */
export interface SeedRows {
  parcels: Record<string, unknown>[];
  evidence: Record<string, unknown>[];
  options: Record<string, unknown>[];
  option_checks: Record<string, unknown>[];
  option_ratings: Record<string, unknown>[];
  check_evidence: Record<string, unknown>[];
  rating_evidence: Record<string, unknown>[];
  option_emissions: Record<string, unknown>[];
  emission_evidence: Record<string, unknown>[];
  screening_findings: Record<string, unknown>[];
  screening_evidence: Record<string, unknown>[];
}

/**
 * Flattens parcels into table rows. Array order is kept in `sort_order`
 * (evidence, options) and `position` (checks and evidence citations), so the
 * data reads back in the order it was written (§9.3). Nulls stay null.
 */
export function toRows(parcels: readonly Parcel[]): SeedRows {
  const rows: SeedRows = {
    parcels: [],
    evidence: [],
    options: [],
    option_checks: [],
    option_ratings: [],
    check_evidence: [],
    rating_evidence: [],
    option_emissions: [],
    emission_evidence: [],
    screening_findings: [],
    screening_evidence: [],
  };
  for (const parcel of parcels) {
    rows.parcels.push({
      id: parcel.id,
      state: parcel.state,
      district: parcel.district,
      ministry: parcel.ministry,
      area_ha: parcel.areaHa,
      utilisation: parcel.utilisation,
      title_status: parcel.titleStatus,
      annual_holding_cost_myr: parcel.annualHoldingCostMyr,
      indicative_value_myr: parcel.indicativeValueMyr,
      lat: parcel.location?.lat ?? null,
      lng: parcel.location?.lng ?? null,
      synthetic: true,
      estimate_of: parcel.estimateOf ?? null,
      land_record_ref: parcel.landRecordRef ?? null,
    });
    parcel.evidence.forEach((evidence, sortOrder) => {
      rows.evidence.push({
        parcel_id: parcel.id,
        id: evidence.id,
        sort_order: sortOrder,
        description: evidence.description,
        source: evidence.source,
        as_of: evidence.asOf,
        synthetic: evidence.synthetic,
        document_id: evidence.documentId ?? null,
        document_version: evidence.documentVersion ?? null,
      });
    });
    parcel.options.forEach((option, sortOrder) => {
      rows.options.push({
        parcel_id: parcel.id,
        id: option.id,
        sort_order: sortOrder,
        pathway: option.pathway,
        capital_cost_myr: option.capitalCostMyr,
        annual_net_cost_myr: option.annualNetCostMyr,
        funding_status: option.fundingStatus,
        risks: option.risks,
        non_monetised_impacts: option.nonMonetisedImpacts,
        lead_agency: option.leadAgency,
        consulted_agencies: option.consultedAgencies,
        required_approvals: option.requiredApprovals,
        next_action: option.nextAction,
        review_date: option.reviewDate,
        resilience_benefits: option.resilienceBenefits ?? [],
        green_use: option.greenUse ?? null,
      });
      option.checks.forEach((check, checkPosition) => {
        rows.option_checks.push({
          parcel_id: parcel.id,
          option_id: option.id,
          position: checkPosition,
          criterion: check.criterion,
          status: check.status,
          reason: check.reason,
        });
        check.evidenceIds.forEach((evidenceId, position) => {
          rows.check_evidence.push({
            parcel_id: parcel.id,
            option_id: option.id,
            check_position: checkPosition,
            position,
            evidence_id: evidenceId,
          });
        });
      });
      for (const dimension of DIMENSIONS) {
        const rating = option.ratings[dimension];
        rows.option_ratings.push({
          parcel_id: parcel.id,
          option_id: option.id,
          dimension,
          value: rating.value,
          reason: rating.reason,
        });
        rating.evidenceIds.forEach((evidenceId, position) => {
          rows.rating_evidence.push({
            parcel_id: parcel.id,
            option_id: option.id,
            dimension,
            position,
            evidence_id: evidenceId,
          });
        });
      }
      // Ticket 46: a source with nothing recorded has no row.
      for (const source of EMISSION_SOURCES) {
        const estimate = option.emissions?.[source];
        if (!estimate) continue;
        const key = { parcel_id: parcel.id, option_id: option.id, source };
        rows.option_emissions.push({ ...key, tonnes_co2e: estimate.tonnesCo2e, reason: estimate.reason });
        estimate.evidenceIds.forEach((evidenceId, position) => {
          rows.emission_evidence.push({ ...key, position, evidence_id: evidenceId });
        });
      }
    });
    // Ticket 45: a condition with nothing recorded has no row.
    for (const factor of SCREENING_FACTORS) {
      const finding = parcel.screening?.[factor];
      if (!finding) continue;
      rows.screening_findings.push({ parcel_id: parcel.id, factor, level: finding.level, reason: finding.reason });
      finding.evidenceIds.forEach((evidenceId, position) => {
        rows.screening_evidence.push({ parcel_id: parcel.id, factor, position, evidence_id: evidenceId });
      });
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

/**
 * Column lists with their SQL types, in insert order (parents before
 * children). Fixed in code: table and column names are never taken from input.
 */
export const TABLES: readonly { table: keyof SeedRows; columns: readonly (readonly [string, string])[] }[] = [
  {
    table: "parcels",
    columns: [
      ["id", "text"],
      ["state", "text"],
      ["district", "text"],
      ["ministry", "text"],
      ["area_ha", "numeric"],
      ["utilisation", "text"],
      ["title_status", "text"],
      ["annual_holding_cost_myr", "numeric"],
      ["indicative_value_myr", "numeric"],
      ["lat", "numeric"],
      ["lng", "numeric"],
      ["synthetic", "boolean"],
      ["estimate_of", "text"],
      ["land_record_ref", "text"],
    ],
  },
  {
    table: "evidence",
    columns: [
      ["parcel_id", "text"],
      ["id", "text"],
      ["sort_order", "integer"],
      ["description", "text"],
      ["source", "text"],
      ["as_of", "date"],
      ["synthetic", "boolean"],
      ["document_id", "uuid"],
      ["document_version", "integer"],
    ],
  },
  {
    table: "options",
    columns: [
      ["parcel_id", "text"],
      ["id", "text"],
      ["sort_order", "integer"],
      ["pathway", "text"],
      ["capital_cost_myr", "numeric"],
      ["annual_net_cost_myr", "numeric"],
      ["funding_status", "text"],
      ["risks", "text[]"],
      ["non_monetised_impacts", "text[]"],
      ["lead_agency", "text"],
      ["consulted_agencies", "text[]"],
      ["required_approvals", "text[]"],
      ["next_action", "text"],
      ["review_date", "date"],
      ["resilience_benefits", "text[]"],
      ["green_use", "text"],
    ],
  },
  {
    table: "option_checks",
    columns: [
      ["parcel_id", "text"],
      ["option_id", "text"],
      ["position", "integer"],
      ["criterion", "text"],
      ["status", "text"],
      ["reason", "text"],
    ],
  },
  {
    table: "option_ratings",
    columns: [
      ["parcel_id", "text"],
      ["option_id", "text"],
      ["dimension", "text"],
      ["value", "smallint"],
      ["reason", "text"],
    ],
  },
  {
    table: "check_evidence",
    columns: [
      ["parcel_id", "text"],
      ["option_id", "text"],
      ["check_position", "integer"],
      ["position", "integer"],
      ["evidence_id", "text"],
    ],
  },
  {
    table: "rating_evidence",
    columns: [
      ["parcel_id", "text"],
      ["option_id", "text"],
      ["dimension", "text"],
      ["position", "integer"],
      ["evidence_id", "text"],
    ],
  },
  {
    table: "option_emissions",
    columns: [
      ["parcel_id", "text"],
      ["option_id", "text"],
      ["source", "text"],
      ["tonnes_co2e", "numeric"],
      ["reason", "text"],
    ],
  },
  {
    table: "emission_evidence",
    columns: [
      ["parcel_id", "text"],
      ["option_id", "text"],
      ["source", "text"],
      ["position", "integer"],
      ["evidence_id", "text"],
    ],
  },
  {
    table: "screening_findings",
    columns: [
      ["parcel_id", "text"],
      ["factor", "text"],
      ["level", "text"],
      ["reason", "text"],
    ],
  },
  {
    table: "screening_evidence",
    columns: [
      ["parcel_id", "text"],
      ["factor", "text"],
      ["position", "integer"],
      ["evidence_id", "text"],
    ],
  },
];

/**
 * Inserts all rows of one table in a single statement. The rows travel as one
 * JSON parameter and are unpacked by `jsonb_to_recordset`, so the query is
 * parameterised and a whole table costs one round trip (useful over the
 * network to Neon). JSON numbers are exact decimals in `jsonb`, so a value
 * such as 4.2 is stored as exactly 4.2.
 */
export async function insertTable(client: RowWriter, table: string, columns: readonly (readonly [string, string])[], rows: unknown[]) {
  if (rows.length === 0) return;
  const names = columns.map(([name]) => name).join(", ");
  const definition = columns.map(([name, type]) => `${name} ${type}`).join(", ");
  await client.query(`INSERT INTO ${table} (${names}) SELECT ${names} FROM jsonb_to_recordset($1::jsonb) AS r(${definition})`, [
    JSON.stringify(rows),
  ]);
}
