-- 0015_climate_screening: each parcel's carbon and climate screening
-- (ARCHITECTURE.md §9.2, §10.11, §16; ticket 45, D31).
--
-- Forward-only. Once merged, this file is never edited.
--
-- - `screening_findings`: one row per parcel and condition with something
--   recorded. No row means "Not assessed". A null level is also "Not
--   assessed": the row exists only to keep its reason and citations.
-- - `screening_evidence`: the evidence a finding cites, like `check_evidence`,
--   so a finding cannot cite another parcel's evidence.
-- - There is no score, total or overall level: the screening is evidence for
--   people to read, and nothing is calculated from it.
-- - No row is added, so every parcel starts as not assessed.
-- - That a level cites at least one evidence item is checked by
--   validateParcels(), as it spans two tables.

CREATE TABLE screening_findings (
  parcel_id text NOT NULL REFERENCES parcels (id) ON DELETE CASCADE,
  factor    text NOT NULL,
  -- Null means not assessed, never low.
  level     text NULL,
  reason    text NOT NULL,

  PRIMARY KEY (parcel_id, factor),
  CONSTRAINT screening_findings_factor_known
    CHECK (factor IN ('vegetation', 'soil', 'drainage', 'flood_exposure', 'heat', 'ecological_value', 'surrounding_land_use')),
  CONSTRAINT screening_findings_level_known CHECK (level IN ('low', 'moderate', 'high')),
  CONSTRAINT screening_findings_reason_not_blank CHECK (reason ~ '\S')
);

CREATE TABLE screening_evidence (
  parcel_id   text    NOT NULL,
  factor      text    NOT NULL,
  position    integer NOT NULL,
  evidence_id text    NOT NULL,

  PRIMARY KEY (parcel_id, factor, position),
  CONSTRAINT screening_evidence_cited_once UNIQUE (parcel_id, factor, evidence_id),
  CONSTRAINT screening_evidence_position_range CHECK (position >= 0),
  FOREIGN KEY (parcel_id, factor)
    REFERENCES screening_findings (parcel_id, factor) ON DELETE CASCADE,
  CONSTRAINT screening_evidence_same_parcel FOREIGN KEY (parcel_id, evidence_id)
    REFERENCES evidence (parcel_id, id) ON DELETE CASCADE
);

-- From evidence back to its citations (used when evidence rows are replaced).
CREATE INDEX screening_evidence_evidence_idx ON screening_evidence (parcel_id, evidence_id);

-- ---------------------------------------------------------------------------
-- What the app role may do (§16): the same as on the other tables under a
-- parcel (0008_parcel_option_edits.sql). A save replaces the parcel's rows.
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON screening_findings, screening_evidence TO dland_app;
