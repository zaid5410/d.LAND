-- 0014_land_record_ref: a parcel's reference to its land record in the mock
-- MyLAND source (ARCHITECTURE.md §9.2, §10.10, §16; ticket 44, D30).
--
-- Forward-only. Once merged, this file is never edited.
--
-- - `parcels.land_record_ref`: the reference only, never the record. Its form
--   is MOCK-<state code>-<nnnnn>, so a real reference cannot be stored. That
--   the code is the parcel's own state is checked by validateParcels(), which
--   knows the state codes.
-- - An estimated lot (D25) has no land record: it is a share of a learning
--   figure, not a lot.
-- - The app role may set the reference when it edits or adds a parcel.

ALTER TABLE parcels
  ADD COLUMN land_record_ref text NULL,
  ADD CONSTRAINT parcels_land_record_ref_form
    CHECK (land_record_ref IS NULL OR land_record_ref ~ '^MOCK-[A-Z]{3}-[0-9]{5}$'),
  ADD CONSTRAINT parcels_land_record_ref_not_estimated
    CHECK (land_record_ref IS NULL OR estimate_of IS NULL);

-- ---------------------------------------------------------------------------
-- What the app role may do (§16).
-- ---------------------------------------------------------------------------
GRANT UPDATE (land_record_ref) ON parcels TO dland_app;
GRANT INSERT (land_record_ref) ON parcels TO dland_app;
