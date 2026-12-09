import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ClientBase } from "pg";
import { FIGURE_IDS, seedFigureRows } from "../../lib/figures";
import { insertTable, TABLES, toRows } from "../../lib/parcel-rows";
import type { Parcel } from "../../lib/types";
import { validateParcels, type ValidationIssue } from "../../lib/validation";
import { LOCK_KEY } from "./migrations";

// Seeding (ARCHITECTURE.md §9.3): load data/parcels.json into the database.
//
// The fixture is validated first; if it is invalid, nothing is written and
// every issue is reported. If it is valid, all parcel data is replaced, each
// parcel is kept as its original for "Revert to original" (ticket 37), and the
// saved action tracker edits are cleared, in ONE transaction, so a failure at
// any point leaves the previous data untouched. The same transaction writes
// the two learning figures' rows from the code constants (ticket 40), and
// clears the edited wording (`site_text`), so every text shows its default.
// Documents and their versions (ticket 42) go with their parcels, by cascade;
// every upload is in the change log, so they too are only discarded with
// `discardEdits`. A seed refuses to replace edits administrators saved in the app unless told
// to discard them.

// The row helpers moved to lib/parcel-rows.ts (ticket 38); re-exported for the seed tests.
export { toRows, type SeedRows } from "../../lib/parcel-rows";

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

export interface SeedSummary {
  parcels: number;
  options: number;
  evidence: number;
  /** Saved action tracker edits that were cleared. */
  clearedActionRows: number;
  /** Change log entries that were cleared (only with `discardEdits`; ticket 37). */
  discardedEdits: number;
  /** Learning figure rows written (ticket 40). */
  figureRows: number;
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
    // Cascades to every table under `parcels`, documents and their versions
    // included (ticket 42).
    await client.query("DELETE FROM parcels");
    for (const { table, columns } of TABLES) await insertTable(client, table, columns, rows[table]);
    // The learning figures, from the code constants (ticket 40, D24), and the
    // wording back to its defaults. Edits to either are in the change log,
    // so they are only discarded with `discardEdits`.
    await client.query("DELETE FROM learning_figure_rows");
    await client.query("DELETE FROM site_text");
    let figureRows = 0;
    for (const figure of FIGURE_IDS) {
      for (const row of seedFigureRows(figure)) {
        await client.query("INSERT INTO learning_figure_rows (figure, key, lots, area) VALUES ($1, $2, $3, $4)", [
          figure,
          row.key,
          row.lots,
          row.area,
        ]);
        figureRows += 1;
      }
    }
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
      figureRows,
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
