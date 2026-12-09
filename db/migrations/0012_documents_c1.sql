-- 0012_documents_c1: document titles and file names also refuse C1 control
-- characters (U+0080–U+009F) (ARCHITECTURE.md §9.2; ticket 42, review round 1).
--
-- Forward-only. Once merged, this file is never edited.
--
-- 0011_documents.sql refuses `[[:cntrl:]]`, which covers C1 only in some
-- locales. These checks name the range explicitly. The app already refuses
-- the same set (lib/documents.ts), so no stored row can fail them. Kept as a
-- new migration because 0011 was already applied to this pull request's
-- preview database.

ALTER TABLE documents
  DROP CONSTRAINT documents_title_no_control,
  ADD CONSTRAINT documents_title_no_control
    CHECK (title !~ '[[:cntrl:]\u0080-\u009f]');

ALTER TABLE document_versions
  DROP CONSTRAINT document_versions_filename_safe,
  ADD CONSTRAINT document_versions_filename_safe
    CHECK (filename !~ '[[:cntrl:]\u0080-\u009f/\\";]');
