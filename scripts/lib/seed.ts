import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ClientBase } from "pg";
import { DIMENSIONS, type Parcel } from "../../lib/types";
import { validateParcels, type ValidationIssue } from "../../lib/validation";
import { LOCK_KEY } from "./migrations";

// Seeding (ARCHITECTURE.md §9.3): load data/parcels.json into the database.
//
// The fixture is validated first; if it is invalid, nothing is written and
// every issue is reported. If it is valid, all parcel data is replaced, each
// parcel is kept as its original for "Revert to original" (ticket 37), and the
// saved action tracker edits are cleared, in ONE transaction, so a failure at
// any point leaves the previous data untouched. A seed refuses to replace
// edits administrators saved in the app unless told to discard them.

export const PARCELS_FILE = path.join(process.cwd(), "data", "parcels.json");

export class SeedValidationError extends Error {
  override name = "SeedValidationError";
  constructor(readonly issues: ValidationIssue[]) {
    const errors = issues.filter((issue) => issue.severity === "error").length;
    super(`the parcel data is invalid (${errors} ${errors === 1 ? "error" : "errors"}). Nothing was changed.`);
  }
}

export class SeedError extends Error {
  override name = "SeedError";
}

/**
 * The database holds administrators' saved edits (ticket 37), which a seed
 * would replace. Nothing was changed.
 */
export class SeedEditsError extends SeedError {
  override name = "SeedEditsError";
  constructor(readonly entries: number) {
    super(
      `the database holds ${entries} saved ${entries === 1 ? "change" : "changes"} made in the app (the change log), ` +
        "which seeding would discard. Revert the parcels in the app instead, or run again with --discard-edits " +
        "to discard them and clear the change log. Nothing was changed.",
    );
  }
}

/** Reads and parses the fixture. Validation is separate (`validateFixture`). */
export async function readFixture(file: string = PARCELS_FILE): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    throw new SeedError(`could not read ${path.relative(process.cwd(), file) || file}: ${(error as Error).message}`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new SeedError(`${path.relative(process.cwd(), file) || file} is not valid JSON: ${(error as Error).message}`);
  }
}

/** Validates the fixture, throwing SeedValidationError (with every issue) if it is invalid. */
export function validateFixture(input: unknown): { parcels: Parcel[]; warnings: ValidationIssue[] } {
  const result = validateParcels(input);
  if (!result.ok) throw new SeedValidationError(result.issues);
  return { parcels: result.data, warnings: result.warnings };
}

// ---------------------------------------------------------------------------
// Parcel objects → table rows (pure)
// ---------------------------------------------------------------------------

/** One row per table, with the column names of db/migrations/0001_init.sql. */
export interface SeedRows {
  parcels: Record<string, unknown>[];
  evidence: Record<string, unknown>[];
  options: Record<string, unknown>[];
  option_checks: Record<string, unknown>[];
  option_ratings: Record<string, unknown>[];
  check_evidence: Record<string, unknown>[];
  rating_evidence: Record<string, unknown>[];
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
    });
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
const TABLES: readonly { table: keyof SeedRows; columns: readonly (readonly [string, string])[] }[] = [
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
];

/**
 * Inserts all rows of one table in a single statement. The rows travel as one
 * JSON parameter and are unpacked by `jsonb_to_recordset`, so the query is
 * parameterised and a whole table costs one round trip (useful over the
 * network to Neon). JSON numbers are exact decimals in `jsonb`, so a value
 * such as 4.2 is stored as exactly 4.2.
 */
async function insertTable(client: ClientBase, table: string, columns: readonly (readonly [string, string])[], rows: unknown[]) {
  if (rows.length === 0) return;
  const names = columns.map(([name]) => name).join(", ");
  const definition = columns.map(([name, type]) => `${name} ${type}`).join(", ");
  await client.query(`INSERT INTO ${table} (${names}) SELECT ${names} FROM jsonb_to_recordset($1::jsonb) AS r(${definition})`, [
    JSON.stringify(rows),
  ]);
}

export interface SeedSummary {
  parcels: number;
  options: number;
  evidence: number;
  /** Saved action tracker edits that were cleared. */
  clearedActionRows: number;
  /** Change log entries that were cleared (only with `discardEdits`; ticket 37). */
  discardedEdits: number;
}

export interface WriteOptions {
  /**
   * Replace the data even if administrators have saved edits in the app, and
   * clear the change log (`--discard-edits`, ticket 37). Without it, a
   * database with change log entries is left untouched.
   */
  discardEdits?: boolean;
}

/**
 * Replaces all parcel data with `parcels`, records each parcel as its
 * original (`parcel_originals`, ticket 37) and clears `action_rows`, in one
 * transaction on `client`. On any error the transaction is rolled back and
 * the error rethrown, so the previous data is untouched.
 *
 * If administrators have saved edits in the app (`change_log` has entries),
 * it throws SeedEditsError and changes nothing, unless `discardEdits` is set;
 * then it clears the change log too.
 *
 * `parcels` must already be validated (`validateFixture`); the database
 * constraints are a second check. Deleting the parcels also deletes, by
 * cascade, their `update` entries in `action_history`; `reset` entries have
 * no parcel and are kept (§9.2).
 */
export async function writeParcels(
  client: ClientBase,
  parcels: readonly Parcel[],
  { discardEdits = false }: WriteOptions = {},
): Promise<SeedSummary> {
  const rows = toRows(parcels);
  await client.query("BEGIN");
  try {
    // Waits for a migration or another seed on the same database to finish.
    await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]);
    // Locks the change log against new entries until the seed commits, so an
    // edit saved in the app at this moment cannot slip in unseen.
    await client.query("LOCK TABLE change_log IN SHARE MODE");
    const edits = await client.query<{ n: number }>("SELECT count(*)::int AS n FROM change_log");
    const entries = edits.rows[0]?.n ?? 0;
    if (entries > 0 && !discardEdits) throw new SeedEditsError(entries);
    if (entries > 0) await client.query("DELETE FROM change_log");
    const cleared = await client.query("DELETE FROM action_rows");
    await client.query("DELETE FROM parcels");
    for (const { table, columns } of TABLES) await insertTable(client, table, columns, rows[table]);
    // Each parcel exactly as validated, for "Revert to original" (ticket 37).
    await client.query(
      `INSERT INTO parcel_originals (parcel_id, data)
       SELECT p ->> 'id', p FROM jsonb_array_elements($1::jsonb) AS p`,
      [JSON.stringify(parcels)],
    );
    await client.query("COMMIT");
    return {
      parcels: rows.parcels.length,
      options: rows.options.length,
      evidence: rows.evidence.length,
      clearedActionRows: cleared.rowCount ?? 0,
      discardedEdits: entries,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {
      // The original error matters more; a failed rollback ends the session,
      // which rolls the transaction back anyway.
    });
    if (error instanceof SeedEditsError) throw error;
    throw new SeedError(`seeding failed and was rolled back, so the previous data is untouched: ${(error as Error).message}`, {
      cause: error,
    });
  }
}

/** Throws a clear error if the schema has not been migrated yet. */
export async function assertMigrated(client: ClientBase): Promise<void> {
  const { rows } = await client.query<{ ready: boolean }>(
    "SELECT to_regclass('schema_migrations') IS NOT NULL AND to_regclass('parcels') IS NOT NULL AS ready",
  );
  if (!rows[0]?.ready) {
    throw new SeedError("the database has no d.LAND schema yet. Run npm run db:migrate first (or npm run db:reset).");
  }
}

/** Validates `input`, then writes it. Nothing touches the database if validation fails. */
export async function seed(
  client: ClientBase,
  input: unknown,
  options: WriteOptions = {},
): Promise<SeedSummary & { warnings: ValidationIssue[] }> {
  const { parcels, warnings } = validateFixture(input);
  await assertMigrated(client);
  return { ...(await writeParcels(client, parcels, options)), warnings };
}

/** One line per issue, for the terminal. */
export function formatIssues(issues: readonly ValidationIssue[]): string {
  return issues.map((issue) => `  ${issue.severity === "error" ? "error  " : "warning"} ${issue.path}: ${issue.message}`).join("\n");
}
