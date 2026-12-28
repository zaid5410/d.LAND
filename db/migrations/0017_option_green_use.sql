-- 0017_option_green_use: one label per option for a green or interim use
-- (ARCHITECTURE.md §9.2, §10.11; ticket 47, D33).
--
-- Forward-only. Once merged, this file is never edited.
--
-- - Null means nobody has labelled the option, so every option already stored
--   starts without one.
-- - A label is not a pathway: options.pathway and its values do not change.
-- - A disposal option carries no label, because a buyer's use is not controlled.
-- - A temporary community use needs a review date.
-- - No new grant: 0008_parcel_option_edits.sql's grant on `options` covers it.

ALTER TABLE options
  ADD COLUMN green_use text NULL,
  ADD CONSTRAINT options_green_use_known
    CHECK (green_use IN ('green_space', 'flood_retention', 'green_corridor', 'habitat', 'temporary_community')),
  ADD CONSTRAINT options_green_use_not_disposal
    CHECK (green_use IS NULL OR pathway <> 'consider_disposal'),
  ADD CONSTRAINT options_temporary_use_review_date
    CHECK (green_use IS DISTINCT FROM 'temporary_community' OR review_date IS NOT NULL);
