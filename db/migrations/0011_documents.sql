-- 0011_documents: sample documents on each parcel, uploaded by administrators
-- and downloaded by any signed-in user (ARCHITECTURE.md §9.2, §10.9, §16;
-- ticket 42, D29).
--
-- Forward-only. Once merged, this file is never edited.
--
-- - `documents`: one per document on a parcel, with a title and a kind. It is
--   archived, never deleted. It cascades from `parcels`, so a re-seed (which
--   needs --discard-edits once anything is logged) clears documents too.
-- - `document_versions`: every uploaded file, kept for good. The bytes are
--   stored here (`bytea`), never in the repository or on a public URL. At
--   most 4 MB a file (the owner's decision of 9 Dec 2026: Vercel refuses a
--   request body over 4.5 MB) and 10 versions a document. `sample` must be
--   true until D26 is decided: nothing real goes in.
-- - `change_log` gains the entity `document` and the event `upload`. A
--   document entry is an upload, an archive or a restore, with the document
--   as it is after, and before unless it is the document's first upload.
-- - The app role may read both tables, add a document (but not choose its ID
--   or add it archived), set or clear its archive mark, and add a version. It
--   can never change or delete a version, or delete a document.

CREATE TABLE documents (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  parcel_id   text        NOT NULL REFERENCES parcels (id) ON DELETE CASCADE,
  title       text        NOT NULL,
  kind        text        NOT NULL,
  created_by  uuid        NULL REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz NULL,
  archived_by uuid        NULL REFERENCES users (id) ON DELETE SET NULL,

  CONSTRAINT documents_title_not_blank CHECK (title ~ '\S'),
  CONSTRAINT documents_title_length CHECK (char_length(title) <= 120),
  -- Control characters: C0 and DEL, and C1 (U+0080–U+009F) named explicitly,
  -- since [[:cntrl:]] covers C1 only in some locales. The app refuses the
  -- same set (lib/documents.ts).
  CONSTRAINT documents_title_no_control CHECK (title !~ '[[:cntrl:]\u0080-\u009f]'),
  CONSTRAINT documents_kind_known
    CHECK (kind IN ('title_search', 'site_report', 'valuation', 'plan', 'photo', 'other')),
  -- Who archived it is recorded only for an archived document.
  CONSTRAINT documents_archived_by_only_if_archived CHECK (archived_by IS NULL OR archived_at IS NOT NULL)
);

-- A parcel's documents, in the order they were added.
CREATE INDEX documents_parcel_idx ON documents (parcel_id, created_at, id);

CREATE TABLE document_versions (
  document_id uuid        NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  version     integer     NOT NULL,
  filename    text        NOT NULL,
  media_type  text        NOT NULL,
  size_bytes  integer     NOT NULL,
  sha256      text        NOT NULL,
  content     bytea       NOT NULL,
  sample      boolean     NOT NULL,
  uploaded_by uuid        NULL REFERENCES users (id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (document_id, version),
  CONSTRAINT document_versions_version_range CHECK (version BETWEEN 1 AND 10),
  CONSTRAINT document_versions_filename_not_blank CHECK (filename ~ '\S'),
  CONSTRAINT document_versions_filename_length CHECK (char_length(filename) <= 120),
  CONSTRAINT document_versions_filename_safe CHECK (filename !~ '[[:cntrl:]\u0080-\u009f/\\";]'),
  CONSTRAINT document_versions_media_type_known
    CHECK (media_type IN ('application/pdf', 'image/png', 'image/jpeg')),
  CONSTRAINT document_versions_size_range CHECK (size_bytes BETWEEN 1 AND 4194304),
  CONSTRAINT document_versions_size_matches CHECK (octet_length(content) = size_bytes),
  CONSTRAINT document_versions_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  -- Until D26 is approved, every document is an invented sample.
  CONSTRAINT document_versions_sample_only CHECK (sample)
);

ALTER TABLE change_log
  DROP CONSTRAINT change_log_entity_known,
  ADD CONSTRAINT change_log_entity_known CHECK (entity IN ('parcel', 'figure', 'site_text', 'document')),
  DROP CONSTRAINT change_log_event_known,
  ADD CONSTRAINT change_log_event_known
    CHECK (event IN ('update', 'undo', 'revert', 'create', 'archive', 'restore', 'upload')),
  -- The same rule as 0010 for figures and texts, now naming them, so that
  -- document entries are held by their own rule below.
  DROP CONSTRAINT change_log_content_shape,
  ADD CONSTRAINT change_log_content_shape
    CHECK (entity NOT IN ('figure', 'site_text') OR (event IN ('update', 'undo') AND before IS NOT NULL)),
  -- A document change records the document after it, and before it unless it
  -- is the document's first upload.
  ADD CONSTRAINT change_log_document_shape
    CHECK (
      entity <> 'document'
      OR (
        event IN ('upload', 'archive', 'restore')
        AND after ->> 'id' = entity_id
        AND (before IS NOT NULL OR event = 'upload')
        AND (before IS NULL OR before ->> 'id' = entity_id)
      )
    );

-- ---------------------------------------------------------------------------
-- What the app role may do (§16).
-- ---------------------------------------------------------------------------
GRANT SELECT ON documents, document_versions TO dland_app;
GRANT INSERT (parcel_id, title, kind, created_by) ON documents TO dland_app;
GRANT UPDATE (archived_at, archived_by) ON documents TO dland_app;
GRANT INSERT ON document_versions TO dland_app;
