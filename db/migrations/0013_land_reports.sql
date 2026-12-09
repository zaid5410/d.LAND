-- 0013_land_reports: land reports that update a parcel's Gate 1 checks,
-- citing its documents as evidence (ARCHITECTURE.md §9.2, §10.9, §16;
-- ticket 43, D29).
--
-- Forward-only. Once merged, this file is never edited.
--
-- - `evidence` gains `document_id` and `document_version`: both null, or both
--   set and naming a version of a document on the same parcel. The two
--   foreign keys hold that: one to the version, one to the document with its
--   parcel (a new unique key on `documents`).
-- - `land_reports`: one submitted report, kept for good. It names the parcel
--   `change_log` entry that wrote its checks and evidence, so Undo (a later
--   `undo` entry naming that entry) shows it as undone without changing it.
--   It cascades from `parcels` and from `change_log`, so a re-seed with
--   --discard-edits clears reports too.
-- - `change_log` gains the event `report` (a parcel entry, held by the
--   existing parcel shape rule: before and after set).
-- - The app role may read land reports and add one, naming only its parcel,
--   entry, report and submitter. It can never change or delete one. Its
--   existing table-wide rights on `evidence` cover the new columns.

ALTER TABLE documents
  ADD CONSTRAINT documents_id_parcel_unique UNIQUE (id, parcel_id);

ALTER TABLE evidence
  ADD COLUMN document_id      uuid    NULL,
  ADD COLUMN document_version integer NULL,
  ADD CONSTRAINT evidence_document_both_or_neither
    CHECK ((document_id IS NULL) = (document_version IS NULL)),
  ADD CONSTRAINT evidence_document_version_fk
    FOREIGN KEY (document_id, document_version)
    REFERENCES document_versions (document_id, version) ON DELETE CASCADE,
  ADD CONSTRAINT evidence_document_parcel_fk
    FOREIGN KEY (document_id, parcel_id)
    REFERENCES documents (id, parcel_id) ON DELETE CASCADE;

CREATE TABLE land_reports (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  parcel_id     text        NOT NULL REFERENCES parcels (id) ON DELETE CASCADE,
  change_log_id bigint      NOT NULL UNIQUE REFERENCES change_log (id) ON DELETE CASCADE,
  report        jsonb       NOT NULL,
  submitted_by  uuid        NULL REFERENCES users (id) ON DELETE SET NULL,
  submitted_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT land_reports_report_object CHECK (jsonb_typeof(report) = 'object')
);

-- A parcel's reports, newest first.
CREATE INDEX land_reports_parcel_idx ON land_reports (parcel_id, submitted_at DESC, id);

ALTER TABLE change_log
  DROP CONSTRAINT change_log_event_known,
  ADD CONSTRAINT change_log_event_known
    CHECK (event IN ('update', 'undo', 'revert', 'create', 'archive', 'restore', 'upload', 'report')),
  -- A report is always a parcel change.
  ADD CONSTRAINT change_log_report_shape CHECK (event <> 'report' OR entity = 'parcel');

-- ---------------------------------------------------------------------------
-- What the app role may do (§16).
-- ---------------------------------------------------------------------------
GRANT SELECT ON land_reports TO dland_app;
GRANT INSERT (parcel_id, change_log_id, report, submitted_by) ON land_reports TO dland_app;
