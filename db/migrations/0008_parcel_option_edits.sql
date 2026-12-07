-- 0008_parcel_option_edits: administrators edit a parcel's options, Gate 1
-- checks, ratings and evidence in the app (ARCHITECTURE.md §9.4, §10.7, §16;
-- ticket 38, D27).
--
-- Forward-only. Once merged, this file is never edited.
--
-- A save replaces the parcel's rows in the six tables under `parcels`, in the
-- same transaction that checks and bumps `parcels.version` and appends the
-- `change_log` entry (lib/db/parcel-edits.ts). So the app role needs to add,
-- change and delete those rows. Nothing else changes: it still cannot add or
-- delete a parcel, change a parcel's `id`, `state`, `estimate_of` or
-- `synthetic`, write `parcel_originals`, or rewrite `change_log`. The tables'
-- own constraints (0001_init.sql) still hold every row to §9.4: evidence is
-- synthetic only, a citation names evidence on the same parcel, and so on.
-- No new table or column.

GRANT INSERT, UPDATE, DELETE ON
  evidence,
  options,
  option_checks,
  option_ratings,
  check_evidence,
  rating_evidence
TO dland_app;
