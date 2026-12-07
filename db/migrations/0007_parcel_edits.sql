-- 0007_parcel_edits: administrators edit a parcel's facts in the app
-- (ARCHITECTURE.md §9.2, §9.3, §10.7, §16; ticket 37, D27).
--
-- Forward-only. Once merged, this file is never edited.
--
-- Until now parcel data entered the database only through the seed (owner
-- role), and the app could only read it. From ticket 37 an administrator
-- corrects a parcel's facts in the app. Three things make that safe:
--
-- - `parcels.version`: every save names the version it was made from, and the
--   UPDATE itself checks it, so two edits from the same version cannot both
--   succeed (as `action_rows.version` does for the action tracker).
-- - `parcel_originals`: each parcel as data/parcels.json held it at the last
--   seed, written only by the seed, for "Revert to original".
-- - `change_log`: one row per saved change, with the whole parcel before and
--   after. The app may add rows and read them, never change or delete them.
--   It is not linked to `parcels`, so it survives archiving later (ticket
--   39). Only `npm run db:seed -- --discard-edits` (owner role) clears it.

ALTER TABLE parcels
  ADD COLUMN version    integer     NOT NULL DEFAULT 0,
  ADD COLUMN updated_at timestamptz NULL,
  ADD COLUMN updated_by uuid        NULL REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT parcels_version_not_negative CHECK (version >= 0);

CREATE TABLE parcel_originals (
  parcel_id text  PRIMARY KEY REFERENCES parcels (id) ON DELETE CASCADE,
  data      jsonb NOT NULL,

  CONSTRAINT parcel_originals_is_object CHECK (jsonb_typeof(data) = 'object'),
  CONSTRAINT parcel_originals_same_id CHECK (data ->> 'id' = parcel_id)
);

CREATE TABLE change_log (
  id         bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity     text        NOT NULL,
  entity_id  text        NOT NULL,
  event      text        NOT NULL,
  before     jsonb,
  after      jsonb       NOT NULL,
  summary    text        NOT NULL,
  undoes     bigint      NULL REFERENCES change_log (id),
  changed_by uuid        NULL REFERENCES users (id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),

  -- Later tickets add their entities and events with a new migration.
  CONSTRAINT change_log_entity_known CHECK (entity IN ('parcel')),
  CONSTRAINT change_log_event_known CHECK (event IN ('update', 'undo', 'revert')),
  CONSTRAINT change_log_entity_id_not_blank CHECK (entity_id ~ '\S'),
  CONSTRAINT change_log_summary_not_blank CHECK (summary ~ '\S'),
  -- An undo names the entry it reverses; nothing else does.
  CONSTRAINT change_log_undo_shape CHECK ((event = 'undo') = (undoes IS NOT NULL)),
  -- A parcel change records the whole parcel before and after.
  CONSTRAINT change_log_parcel_shape
    CHECK (entity <> 'parcel' OR (before IS NOT NULL AND after ->> 'id' = entity_id AND before ->> 'id' = entity_id))
);

-- A parcel's history, newest first, and "is this entry the parcel's latest?".
CREATE INDEX change_log_entity_idx ON change_log (entity, entity_id, id DESC);

-- ---------------------------------------------------------------------------
-- What the app role may do (§16). Column-level, so the app can change a
-- parcel's facts but never its ID, state, `estimate_of` or `synthetic`, and
-- can neither add nor delete parcels (ticket 39 decides that).
-- ---------------------------------------------------------------------------
GRANT UPDATE (
  district, ministry, area_ha, utilisation, title_status,
  annual_holding_cost_myr, indicative_value_myr, lat, lng,
  version, updated_at, updated_by
) ON parcels TO dland_app;

-- Read-only: only the seed writes the originals.
GRANT SELECT ON parcel_originals TO dland_app;

-- Append-only: no UPDATE or DELETE, so the app can never rewrite history.
GRANT SELECT, INSERT ON change_log TO dland_app;
GRANT USAGE ON SEQUENCE change_log_id_seq TO dland_app;
