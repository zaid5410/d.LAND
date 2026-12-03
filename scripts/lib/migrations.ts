import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { ClientBase } from "pg";

// Migration runner (ARCHITECTURE.md §9.3, D12).
//
// Migrations are forward-only, numbered SQL files in db/migrations/
// (`0001_init.sql`, `0002_….sql`). Each pending file is applied in its own
// transaction and recorded in `schema_migrations`, with a checksum so an
// edited migration is caught instead of silently ignored.

export const MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations");

/** `0001_init.sql` → version `0001`, name `init`. Lower-case words joined by `_`. */
const FILE_PATTERN = /^(\d{4})_([a-z0-9]+(?:_[a-z0-9]+)*)\.sql$/;

/**
 * Advisory lock, so two runs against the same database (for example two
 * deployments building at once) apply migrations one at a time. db:seed and
 * db:reset take the same lock, so they never overlap a migration.
 * Any fixed number works; this one spells "dLAND" in ASCII.
 */
export const LOCK_KEY = 0x644c414e44;

export interface Migration {
  /** Four digits, for example `0001`. */
  version: string;
  /** File name, for example `0001_init.sql`. */
  file: string;
  sql: string;
  /** SHA-256 of the file, with line endings normalised to `\n`. */
  checksum: string;
}

export interface MigrationResult {
  /** Files applied by this run, in order. */
  applied: string[];
  /** Versions recorded in the database that have no file here (the database is ahead of this code). */
  unknown: string[];
}

export class MigrationError extends Error {
  override name = "MigrationError";
}

/**
 * True if the SQL controls its own transaction (BEGIN, COMMIT, ROLLBACK, END,
 * START TRANSACTION, SAVEPOINT). The runner wraps each file in a transaction,
 * so such a statement would commit part of a migration or end the wrapper
 * early. Comments, string literals and dollar-quoted bodies (for example a
 * `DO $$ BEGIN … END $$` block) are ignored.
 */
export function controlsTransaction(sql: string): boolean {
  const code = sql
    .replace(/\$(\w*)\$[\s\S]*?\$\1\$/g, "''")
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/--[^\n]*/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  return code
    .split(";")
    .some((statement) => /^\s*(BEGIN|COMMIT|ROLLBACK|END|ABORT|START\s+TRANSACTION|SAVEPOINT|RELEASE)\b/i.test(statement));
}

export function checksum(sql: string): string {
  return createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");
}

/**
 * Reads every migration in `dir`, sorted by version. Rejects files that look
 * like migrations but are misnamed, two files with the same number, and files
 * that control their own transaction.
 */
export async function loadMigrations(dir: string = MIGRATIONS_DIR): Promise<Migration[]> {
  const files = (await readdir(dir)).filter((file) => file.endsWith(".sql")).sort();
  const migrations: Migration[] = [];
  const seen = new Map<string, string>();
  for (const file of files) {
    const match = FILE_PATTERN.exec(file);
    if (!match) {
      throw new MigrationError(
        `Migration file "${file}" is misnamed: use four digits, an underscore and a lower-case name, for example 0003_add_index.sql.`,
      );
    }
    const version = match[1]!;
    const clash = seen.get(version);
    if (clash !== undefined) {
      throw new MigrationError(`Migrations "${clash}" and "${file}" share the number ${version}.`);
    }
    seen.set(version, file);
    const sql = await readFile(path.join(dir, file), "utf8");
    if (controlsTransaction(sql)) {
      throw new MigrationError(
        `Migration "${file}" contains its own BEGIN, COMMIT or similar. Remove it: the runner applies each file in one transaction.`,
      );
    }
    migrations.push({ version, file, sql, checksum: checksum(sql) });
  }
  return migrations;
}

/**
 * Applies every migration not yet recorded in `schema_migrations`, in order,
 * each in its own transaction. Running it again changes nothing.
 *
 * Stops with an error, before applying anything, if a migration that was
 * already applied has since been edited (its checksum differs): merged
 * migrations are never edited (§9.3). If a migration fails, its transaction
 * is rolled back, earlier migrations stay applied, and the error is thrown.
 *
 * `client` must be a direct (unpooled) connection: the advisory lock is held
 * for the whole session.
 */
export async function migrate(
  client: ClientBase,
  migrations: readonly Migration[],
  log: (message: string) => void = () => {},
): Promise<MigrationResult> {
  await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version    text        PRIMARY KEY,
        file       text        NOT NULL,
        checksum   text        NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const { rows } = await client.query<{ version: string; file: string; checksum: string }>(
      "SELECT version, file, checksum FROM schema_migrations ORDER BY version",
    );
    const applied = new Map(rows.map((row) => [row.version, row]));

    for (const migration of migrations) {
      const recorded = applied.get(migration.version);
      if (recorded && recorded.checksum !== migration.checksum) {
        throw new MigrationError(
          `Migration ${migration.file} has changed since it was applied (as ${recorded.file}). ` +
            "Applied migrations must never be edited: undo the edit and add a new numbered migration instead.",
        );
      }
    }

    const known = new Set(migrations.map((m) => m.version));
    const unknown = rows.map((row) => row.version).filter((version) => !known.has(version));
    for (const version of unknown) {
      log(`Warning: the database has migration ${version}, which this code does not include (the database is ahead of this branch).`);
    }

    const done: string[] = [];
    for (const migration of migrations) {
      if (applied.has(migration.version)) continue;
      await client.query("BEGIN");
      try {
        await client.query(migration.sql);
        await client.query("INSERT INTO schema_migrations (version, file, checksum) VALUES ($1, $2, $3)", [
          migration.version,
          migration.file,
          migration.checksum,
        ]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch((rollbackError: unknown) => {
          log(`Warning: rollback failed: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`);
        });
        const reason = error instanceof Error ? error.message : String(error);
        throw new MigrationError(`Migration ${migration.file} failed and was rolled back: ${reason}`, {
          cause: error,
        });
      }
      done.push(migration.file);
      log(`Applied ${migration.file}`);
    }
    return { applied: done, unknown };
  } finally {
    // The lock also ends with the session. If unlocking fails, report it but
    // do not hide the error (if any) that got us here.
    await client.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]).catch((error: unknown) => {
      log(`Warning: could not release the migration lock: ${error instanceof Error ? error.message : String(error)}`);
    });
  }
}
