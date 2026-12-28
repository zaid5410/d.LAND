-- 0016_option_emissions: each option's likely emissions and climate
-- resilience benefits (ARCHITECTURE.md §9.2, §10.11, §16; ticket 46, D32).
--
-- Forward-only. Once merged, this file is never edited.
--
-- - `option_emissions`: one row per option and source with something recorded.
--   No row means "Not assessed". A null figure is also "Not assessed": the row
--   exists only to keep its reason and citations. A 0 is a recorded estimate.
--   The unit follows from the source (operations are tonnes of CO2 equivalent
--   a year, the others one-off tonnes), so it is not stored.
-- - `emission_evidence`: the evidence an estimate cites, like
--   `rating_evidence`, so an estimate cannot cite another parcel's evidence.
-- - `options.resilience_benefits`: climate resilience benefits, in words.
-- - There is no column for a total, a difference or a measured amount.
-- - No row is added, so every option starts as not assessed.
-- - That a figure cites at least one evidence item is checked by
--   validateParcels(), as it spans two tables.

CREATE TABLE option_emissions (
  parcel_id    text    NOT NULL,
  option_id    text    NOT NULL,
  source       text    NOT NULL,
  -- Null means not assessed, never 0.
  tonnes_co2e  numeric NULL,
  reason       text    NOT NULL,

  PRIMARY KEY (parcel_id, option_id, source),
  FOREIGN KEY (parcel_id, option_id) REFERENCES options (parcel_id, id) ON DELETE CASCADE,
  CONSTRAINT option_emissions_source_known
    CHECK (source IN ('land_clearing', 'construction', 'infrastructure', 'operations')),
  -- The upper limit also refuses 'NaN' and 'Infinity', which numeric sorts above every number.
  CONSTRAINT option_emissions_tonnes_range CHECK (tonnes_co2e >= 0 AND tonnes_co2e <= 1000000),
  CONSTRAINT option_emissions_reason_not_blank CHECK (reason ~ '\S')
);

CREATE TABLE emission_evidence (
  parcel_id   text    NOT NULL,
  option_id   text    NOT NULL,
  source      text    NOT NULL,
  position    integer NOT NULL,
  evidence_id text    NOT NULL,

  PRIMARY KEY (parcel_id, option_id, source, position),
  CONSTRAINT emission_evidence_cited_once UNIQUE (parcel_id, option_id, source, evidence_id),
  CONSTRAINT emission_evidence_position_range CHECK (position >= 0),
  FOREIGN KEY (parcel_id, option_id, source)
    REFERENCES option_emissions (parcel_id, option_id, source) ON DELETE CASCADE,
  CONSTRAINT emission_evidence_same_parcel FOREIGN KEY (parcel_id, evidence_id)
    REFERENCES evidence (parcel_id, id) ON DELETE CASCADE
);

-- From evidence back to its citations (used when evidence rows are replaced).
CREATE INDEX emission_evidence_evidence_idx ON emission_evidence (parcel_id, evidence_id);

ALTER TABLE options ADD COLUMN resilience_benefits text[] NOT NULL DEFAULT '{}';

-- ---------------------------------------------------------------------------
-- What the app role may do (§16): the same as on the other tables under a
-- parcel (0008_parcel_option_edits.sql, whose grant on `options` covers the
-- new column). A save replaces the parcel's rows.
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON option_emissions, emission_evidence TO dland_app;
