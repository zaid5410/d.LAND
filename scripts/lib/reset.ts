import type { ClientBase } from "pg";
import type { Parcel } from "../../lib/types";
import { LOCK_KEY, migrate, type Migration } from "./migrations";
import { writeParcels, type SeedSummary } from "./seed";

// db:reset (ARCHITECTURE.md §9.3): drop, migrate, seed.
//
// "Drop" removes every table, view, sequence and function in the `public`
// schema that the connected (owner) role owns, including `schema_migrations`.
// It does not drop the schema itself (on Neon the owner role may not own it)
// and never touches roles: `dland_app` is shared by every database in the
// cluster, so it stays, and re-running 0002_app_role.sql grants it access to
// the new tables again.

export class ResetError extends Error {
  override name = "ResetError";
}

/**
 * Drops the d.LAND schema objects owned by the current role, in one
 * transaction. Names come from the system catalogue and are quoted with
 * `format('%I')`; nothing is taken from input.
 */
export async function dropSchema(client: ClientBase): Promise<void> {
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]);
    await client.query(`
      DO $$
      DECLARE
        item record;
      BEGIN
        FOR item IN
          SELECT c.relname, c.relkind
          FROM pg_catalog.pg_class c
          JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public'
            AND pg_catalog.pg_get_userbyid(c.relowner) = current_user
            AND c.relkind IN ('r', 'p', 'v', 'm')
            AND NOT c.relispartition
        LOOP
          EXECUTE format(
            CASE item.relkind
              WHEN 'v' THEN 'DROP VIEW IF EXISTS public.%I CASCADE'
              WHEN 'm' THEN 'DROP MATERIALIZED VIEW IF EXISTS public.%I CASCADE'
              ELSE 'DROP TABLE IF EXISTS public.%I CASCADE'
            END,
            item.relname);
        END LOOP;

        -- Sequences left over (identity sequences went with their tables).
        FOR item IN
          SELECT c.relname
          FROM pg_catalog.pg_class c
          JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relkind = 'S'
            AND pg_catalog.pg_get_userbyid(c.relowner) = current_user
        LOOP
          EXECUTE format('DROP SEQUENCE IF EXISTS public.%I CASCADE', item.relname);
        END LOOP;

        FOR item IN
          SELECT p.oid::regprocedure AS signature, p.prokind
          FROM pg_catalog.pg_proc p
          JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p')
            AND pg_catalog.pg_get_userbyid(p.proowner) = current_user
        LOOP
          EXECUTE format(
            CASE item.prokind WHEN 'p' THEN 'DROP PROCEDURE IF EXISTS %s CASCADE' ELSE 'DROP FUNCTION IF EXISTS %s CASCADE' END,
            item.signature);
        END LOOP;
      END
      $$`);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {
      // A failed rollback ends the session, which rolls back anyway.
    });
    throw new ResetError(`dropping the schema failed and was rolled back: ${(error as Error).message}`, { cause: error });
  }
}

export interface ResetSummary {
  migrations: string[];
  seed: SeedSummary;
}

/**
 * Drops, migrates and seeds. `parcels` must already be validated, so a bad
 * fixture is caught before anything is dropped. Each step commits on its own:
 * if migrating or seeding fails, the database is left empty or part-migrated,
 * and running db:reset again recovers it.
 */
export async function resetDatabase(
  client: ClientBase,
  migrations: readonly Migration[],
  parcels: readonly Parcel[],
  log: (message: string) => void = () => {},
): Promise<ResetSummary> {
  await dropSchema(client);
  log("Dropped the d.LAND schema.");
  const { applied } = await migrate(client, migrations, log);
  const seed = await writeParcels(client, parcels);
  return { migrations: applied, seed };
}
