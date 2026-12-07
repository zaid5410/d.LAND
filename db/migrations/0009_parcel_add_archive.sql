-- 0009_parcel_add_archive: administrators add and archive parcels in the app
-- (ARCHITECTURE.md §9.2, §10.7, §16; ticket 39, D27).
--
-- Forward-only. Once merged, this file is never edited.
--
-- - `parcels.archived_at` and `archived_by`: an archived parcel stays in every
--   table and is left out when parcels are read (lib/db/parcels.ts). Nothing
--   is deleted, and it can be restored.
-- - `parcels.created_by`: who added a parcel in the app; null for seeded ones.
-- - `change_log` gains the events `create`, `archive` and `restore`. A
--   `create` entry has no `before`: there was no parcel.
-- - The app role may now insert a parcel, but only the columns a new parcel
--   needs: `synthetic`, `estimate_of` and `version` keep their defaults (true,
--   NULL, 0), so the app can never add a non-synthetic parcel or an estimated
--   lot. It may set and clear the archive columns. It still cannot delete a
--   parcel, write `parcel_originals` or rewrite `change_log`.

ALTER TABLE parcels
  ADD COLUMN archived_at timestamptz NULL,
  ADD COLUMN archived_by uuid        NULL REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN created_by  uuid        NULL REFERENCES users (id) ON DELETE SET NULL,
  -- Who archived it is recorded only for an archived parcel (it may be null
  -- there too, once that account is deleted).
  ADD CONSTRAINT parcels_archived_by_only_if_archived CHECK (archived_by IS NULL OR archived_at IS NOT NULL);

ALTER TABLE change_log
  DROP CONSTRAINT change_log_event_known,
  ADD CONSTRAINT change_log_event_known
    CHECK (event IN ('update', 'undo', 'revert', 'create', 'archive', 'restore')),
  DROP CONSTRAINT change_log_parcel_shape,
  -- A parcel change records the whole parcel after it, and before it unless
  -- it is the parcel's creation.
  ADD CONSTRAINT change_log_parcel_shape
    CHECK (
      entity <> 'parcel'
      OR (
        after ->> 'id' = entity_id
        AND (before IS NULL) = (event = 'create')
        AND (before IS NULL OR before ->> 'id' = entity_id)
      )
    );

-- ---------------------------------------------------------------------------
-- What the app role may do (§16).
-- ---------------------------------------------------------------------------
GRANT INSERT (
  id, state, district, ministry, area_ha, utilisation, title_status,
  annual_holding_cost_myr, indicative_value_myr, lat, lng,
  created_by, updated_at, updated_by
) ON parcels TO dland_app;

GRANT UPDATE (archived_at, archived_by) ON parcels TO dland_app;
