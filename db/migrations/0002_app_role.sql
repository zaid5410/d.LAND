-- 0002_app_role: the least-privilege role the app connects with (ARCHITECTURE.md §16).
--
-- Two database roles:
-- - The owner role runs migrations and seeding (DATABASE_URL_UNPOOLED). It owns
--   every table, so it is the only role that can change the schema.
-- - `dland_app` can read the parcel data and save action tracker edits, and
--   nothing else. It cannot log in:
--   the login role the app uses (DATABASE_URL) is created outside Git, with its
--   password, in each environment (Neon console in ticket 11, the test setup in
--   CI) and made a member of `dland_app`. No password is ever in this file.
--
-- Roles are shared by every database in a Postgres cluster, so the role is
-- created only if it does not exist yet.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dland_app') THEN
    CREATE ROLE dland_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;

-- Nobody but the owner may create objects in the schema. (The default since
-- Postgres 15; stated here so it does not depend on how the database was made.)
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO dland_app;

-- No ownership, so no ALTER, DROP or CREATE INDEX, and no TRUNCATE.
--
-- Parcel data is loaded by the seed script (owner role); the app only reads it.
GRANT SELECT ON
  parcels, evidence, options, option_checks, option_ratings, check_evidence, rating_evidence
TO dland_app;

-- The action tracker is the only data the app writes (§10.4): saved edits, and
-- an append-only change log (no UPDATE or DELETE on history).
GRANT SELECT, INSERT, UPDATE, DELETE ON action_rows TO dland_app;
GRANT SELECT, INSERT ON action_history TO dland_app;

-- `action_history.id` is an identity column, so inserting a row draws from its sequence.
GRANT USAGE ON SEQUENCE action_history_id_seq TO dland_app;

-- The app never reads or writes the migration log.
REVOKE ALL ON schema_migrations FROM dland_app;

-- Tables added by later migrations do NOT get access automatically: each new
-- migration grants exactly what the app needs on the tables it adds.
