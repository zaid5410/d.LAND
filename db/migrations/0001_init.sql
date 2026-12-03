-- 0001_init: the d.LAND schema (ARCHITECTURE.md §9.2).
--
-- Forward-only. Once merged, this file is never edited; a change needs a new
-- numbered file (§9.3). The migration runner applies it in one transaction.
--
-- Design rules:
-- - Null means unknown: missing facts are NULL, never 0 or an empty string.
--   Text that is set must contain a non-space character.
-- - Every child table cascades from `parcels`, so a re-seed cannot leave
--   orphaned rows.
-- - Facts only: there are no score, band, gate or recommendation columns (D13).
--   The decision engine computes those on every request.
-- - Array order in parcels.json is kept with `sort_order` / `position` columns,
--   so the data reads back exactly as it was seeded.
-- - Numbers must be finite: Postgres `numeric` also accepts NaN and ±Infinity,
--   which the checks below reject.

-- ---------------------------------------------------------------------------
-- Helper: a text array holds only non-empty text (no NULL, no blank entries)
-- and has at most one dimension. CHECK constraints cannot use subqueries, so
-- this small immutable function does the work.
-- ---------------------------------------------------------------------------
CREATE FUNCTION dland_is_text_list(items text[]) RETURNS boolean
  LANGUAGE sql
  IMMUTABLE
  STRICT
  PARALLEL SAFE
  SET search_path = pg_catalog
AS $$
  SELECT coalesce(array_ndims(items), 1) = 1
     AND coalesce(bool_and(item IS NOT NULL AND item ~ '\S'), true)
  FROM unnest(items) AS item
$$;

-- ---------------------------------------------------------------------------
-- parcels
-- ---------------------------------------------------------------------------
CREATE TABLE parcels (
  id                      text    PRIMARY KEY,
  state                   text    NOT NULL,
  district                text    NOT NULL,
  ministry                text    NOT NULL,
  area_ha                 numeric NOT NULL,
  utilisation             text    NOT NULL,
  title_status            text,
  annual_holding_cost_myr numeric,
  indicative_value_myr    numeric,
  lat                     numeric,
  lng                     numeric,
  synthetic               boolean NOT NULL DEFAULT true,

  CONSTRAINT parcels_id_not_blank       CHECK (id ~ '\S'),
  CONSTRAINT parcels_state_not_blank    CHECK (state ~ '\S'),
  CONSTRAINT parcels_district_not_blank CHECK (district ~ '\S'),
  CONSTRAINT parcels_ministry_not_blank CHECK (ministry ~ '\S'),
  -- `< 'Infinity'` also excludes NaN, which Postgres sorts above Infinity.
  CONSTRAINT parcels_area_ha_positive   CHECK (area_ha > 0 AND area_ha < 'Infinity'),
  CONSTRAINT parcels_utilisation_known
    CHECK (utilisation IN ('idle', 'underutilised', 'utilised', 'unknown')),
  CONSTRAINT parcels_title_status_not_blank CHECK (title_status ~ '\S'),
  CONSTRAINT parcels_annual_holding_cost_myr_range
    CHECK (annual_holding_cost_myr >= 0 AND annual_holding_cost_myr < 'Infinity'),
  CONSTRAINT parcels_indicative_value_myr_range
    CHECK (indicative_value_myr >= 0 AND indicative_value_myr < 'Infinity'),
  -- A location is both coordinates or neither.
  CONSTRAINT parcels_location_both_or_neither CHECK ((lat IS NULL) = (lng IS NULL)),
  -- Inside Malaysia's bounding box (lib/validation.ts MALAYSIA_BOUNDS).
  CONSTRAINT parcels_lat_in_malaysia CHECK (lat BETWEEN 0.8 AND 7.4),
  CONSTRAINT parcels_lng_in_malaysia CHECK (lng BETWEEN 99.6 AND 119.3),
  -- This demonstration holds synthetic data only.
  CONSTRAINT parcels_synthetic_only CHECK (synthetic)
);

-- ---------------------------------------------------------------------------
-- evidence
-- ---------------------------------------------------------------------------
CREATE TABLE evidence (
  parcel_id   text    NOT NULL REFERENCES parcels (id) ON DELETE CASCADE,
  id          text    NOT NULL,
  sort_order  integer NOT NULL,
  description text    NOT NULL,
  source      text    NOT NULL,
  as_of       date,
  synthetic   boolean NOT NULL DEFAULT true,

  PRIMARY KEY (parcel_id, id),
  CONSTRAINT evidence_sort_order_unique UNIQUE (parcel_id, sort_order),
  CONSTRAINT evidence_sort_order_range CHECK (sort_order >= 0),
  CONSTRAINT evidence_id_not_blank CHECK (id ~ '\S'),
  CONSTRAINT evidence_description_not_blank CHECK (description ~ '\S'),
  CONSTRAINT evidence_source_not_blank CHECK (source ~ '\S'),
  CONSTRAINT evidence_synthetic_only CHECK (synthetic)
);

-- ---------------------------------------------------------------------------
-- options
-- ---------------------------------------------------------------------------
CREATE TABLE options (
  parcel_id             text    NOT NULL REFERENCES parcels (id) ON DELETE CASCADE,
  id                    text    NOT NULL,
  sort_order            integer NOT NULL,
  pathway               text    NOT NULL,
  capital_cost_myr      numeric,
  annual_net_cost_myr   numeric,
  funding_status        text    NOT NULL,
  risks                 text[]  NOT NULL DEFAULT '{}',
  non_monetised_impacts text[]  NOT NULL DEFAULT '{}',
  lead_agency           text,
  consulted_agencies    text[]  NOT NULL DEFAULT '{}',
  required_approvals    text[]  NOT NULL DEFAULT '{}',
  next_action           text    NOT NULL,
  review_date           date,

  PRIMARY KEY (parcel_id, id),
  CONSTRAINT options_sort_order_unique UNIQUE (parcel_id, sort_order),
  CONSTRAINT options_sort_order_range CHECK (sort_order >= 0),
  CONSTRAINT options_id_not_blank CHECK (id ~ '\S'),
  -- `further_review` is an engine outcome, never an input pathway (D7).
  CONSTRAINT options_pathway_known
    CHECK (pathway IN ('retain', 'repurpose', 'lease_shared', 'consider_disposal')),
  CONSTRAINT options_capital_cost_myr_range
    CHECK (capital_cost_myr >= 0 AND capital_cost_myr < 'Infinity'),
  -- May be negative: a negative annual net cost is a net income.
  CONSTRAINT options_annual_net_cost_myr_finite
    CHECK (annual_net_cost_myr > '-Infinity' AND annual_net_cost_myr < 'Infinity'),
  CONSTRAINT options_funding_status_known
    CHECK (funding_status IN ('identified', 'unconfirmed', 'not_required')),
  CONSTRAINT options_risks_text_list CHECK (dland_is_text_list(risks)),
  CONSTRAINT options_non_monetised_impacts_text_list CHECK (dland_is_text_list(non_monetised_impacts)),
  CONSTRAINT options_lead_agency_not_blank CHECK (lead_agency ~ '\S'),
  CONSTRAINT options_consulted_agencies_text_list CHECK (dland_is_text_list(consulted_agencies)),
  CONSTRAINT options_required_approvals_text_list CHECK (dland_is_text_list(required_approvals)),
  CONSTRAINT options_next_action_not_blank CHECK (next_action ~ '\S')
);

-- ---------------------------------------------------------------------------
-- option_checks (Gate 1 checks, in order)
-- ---------------------------------------------------------------------------
CREATE TABLE option_checks (
  parcel_id text    NOT NULL,
  option_id text    NOT NULL,
  position  integer NOT NULL,
  criterion text    NOT NULL,
  status    text    NOT NULL,
  reason    text    NOT NULL,

  PRIMARY KEY (parcel_id, option_id, position),
  FOREIGN KEY (parcel_id, option_id) REFERENCES options (parcel_id, id) ON DELETE CASCADE,
  CONSTRAINT option_checks_position_range CHECK (position >= 0),
  CONSTRAINT option_checks_criterion_not_blank CHECK (criterion ~ '\S'),
  CONSTRAINT option_checks_status_known CHECK (status IN ('pass', 'fail', 'unknown', 'not_applicable')),
  -- A failed or not-applicable check must say why.
  CONSTRAINT option_checks_reason_required
    CHECK (status NOT IN ('fail', 'not_applicable') OR reason ~ '\S')
);

-- ---------------------------------------------------------------------------
-- option_ratings (Gate 2 ratings, one row per dimension)
-- ---------------------------------------------------------------------------
CREATE TABLE option_ratings (
  parcel_id text     NOT NULL,
  option_id text     NOT NULL,
  dimension text     NOT NULL,
  -- NULL means unknown, never zero.
  value     smallint,
  reason    text     NOT NULL,

  PRIMARY KEY (parcel_id, option_id, dimension),
  FOREIGN KEY (parcel_id, option_id) REFERENCES options (parcel_id, id) ON DELETE CASCADE,
  -- The domain's Dimension keys (lib/types.ts), stored as written there.
  CONSTRAINT option_ratings_dimension_known
    CHECK (dimension IN ('publicNeed', 'fiscalValue', 'readiness', 'sustainability', 'socialBenefit')),
  CONSTRAINT option_ratings_value_range CHECK (value BETWEEN 0 AND 5)
);

-- ---------------------------------------------------------------------------
-- Evidence links. The evidence key includes parcel_id, so a check or rating
-- can only cite evidence recorded on its own parcel.
-- ---------------------------------------------------------------------------
CREATE TABLE check_evidence (
  parcel_id      text    NOT NULL,
  option_id      text    NOT NULL,
  check_position integer NOT NULL,
  position       integer NOT NULL,
  evidence_id    text    NOT NULL,

  PRIMARY KEY (parcel_id, option_id, check_position, position),
  CONSTRAINT check_evidence_cited_once UNIQUE (parcel_id, option_id, check_position, evidence_id),
  CONSTRAINT check_evidence_position_range CHECK (position >= 0),
  FOREIGN KEY (parcel_id, option_id, check_position)
    REFERENCES option_checks (parcel_id, option_id, position) ON DELETE CASCADE,
  CONSTRAINT check_evidence_same_parcel FOREIGN KEY (parcel_id, evidence_id)
    REFERENCES evidence (parcel_id, id) ON DELETE CASCADE
);

CREATE TABLE rating_evidence (
  parcel_id   text    NOT NULL,
  option_id   text    NOT NULL,
  dimension   text    NOT NULL,
  position    integer NOT NULL,
  evidence_id text    NOT NULL,

  PRIMARY KEY (parcel_id, option_id, dimension, position),
  CONSTRAINT rating_evidence_cited_once UNIQUE (parcel_id, option_id, dimension, evidence_id),
  CONSTRAINT rating_evidence_position_range CHECK (position >= 0),
  FOREIGN KEY (parcel_id, option_id, dimension)
    REFERENCES option_ratings (parcel_id, option_id, dimension) ON DELETE CASCADE,
  CONSTRAINT rating_evidence_same_parcel FOREIGN KEY (parcel_id, evidence_id)
    REFERENCES evidence (parcel_id, id) ON DELETE CASCADE
);

-- Foreign-key lookups from evidence back to its citations (used when
-- evidence rows are deleted or replaced).
CREATE INDEX check_evidence_evidence_idx ON check_evidence (parcel_id, evidence_id);
CREATE INDEX rating_evidence_evidence_idx ON rating_evidence (parcel_id, evidence_id);

-- ---------------------------------------------------------------------------
-- action_rows: saved action tracker edits (§10.4). Default rows are computed
-- and never stored; a parcel has a row here only once it has been edited.
-- ---------------------------------------------------------------------------
CREATE TABLE action_rows (
  parcel_id          text        PRIMARY KEY REFERENCES parcels (id) ON DELETE CASCADE,
  responsible_agency text        NOT NULL,
  next_action        text        NOT NULL,
  approval_status    text        NOT NULL,
  due_date           date,
  review_trigger     text        NOT NULL,
  version            integer     NOT NULL,
  updated_at         timestamptz NOT NULL DEFAULT now(),

  -- Same limits as validateActionEdit (lib/validation.ts ACTION_TEXT_MAX = 500).
  CONSTRAINT action_rows_responsible_agency_length
    CHECK (responsible_agency ~ '\S' AND char_length(responsible_agency) <= 500),
  CONSTRAINT action_rows_next_action_length
    CHECK (next_action ~ '\S' AND char_length(next_action) <= 500),
  CONSTRAINT action_rows_review_trigger_length
    CHECK (review_trigger ~ '\S' AND char_length(review_trigger) <= 500),
  -- Deliberately no `approved` status: authorisation is outside the MVP (D7).
  CONSTRAINT action_rows_approval_status_known
    CHECK (approval_status IN ('not_started', 'in_consultation', 'pending_approval', 'on_hold')),
  -- Version 0 is a default row that was never saved, so a stored row is 1 or more.
  CONSTRAINT action_rows_version_saved CHECK (version >= 1)
);

-- ---------------------------------------------------------------------------
-- action_history: a demo change log, not an audit trail (no user identities).
-- ---------------------------------------------------------------------------
CREATE TABLE action_history (
  id         bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  parcel_id  text        REFERENCES parcels (id) ON DELETE CASCADE,
  event      text        NOT NULL,
  before     jsonb,
  after      jsonb,
  changed_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT action_history_event_known CHECK (event IN ('update', 'reset')),
  -- An update is about one parcel and records the saved row; a reset covers
  -- every parcel and has no parcel ID.
  CONSTRAINT action_history_update_shape
    CHECK (event <> 'update' OR (parcel_id IS NOT NULL AND after IS NOT NULL)),
  CONSTRAINT action_history_reset_shape
    CHECK (event <> 'reset' OR parcel_id IS NULL)
);

CREATE INDEX action_history_parcel_idx ON action_history (parcel_id);
