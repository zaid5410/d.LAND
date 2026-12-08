-- 0010_content_edits: administrators edit the learning figures, the banner's
-- second sentence and the Method prose in the app (ARCHITECTURE.md §9.2,
-- §10.8, §16; ticket 40, D28).
--
-- Forward-only. Once merged, this file is never edited.
--
-- - `learning_figure_rows`: the two learning figures (D24), moved from code
--   constants into the database. The seed writes them from
--   lib/config/kl-idle-figure.ts and ptp-idle-figure.ts. One row per ministry
--   (Kuala Lumpur, area in m²) or state (PTP, area in ha), with **no other
--   columns**, so the table cannot hold a lot-level fact: the "totals only"
--   rule of D24 is held by the schema.
-- - `site_text`: editable wording, one row per key. The keys are a fixed list
--   in lib/config/site-text.ts; a key with no row shows its default from
--   there. Every value passes the wording checks (lib/wording.ts) first.
-- - `change_log` gains the entities `figure` and `site_text`. A figure entry
--   holds the figure's whole rows before and after; a text entry holds
--   `{ "value": ... }` before and after.
-- - The app role may change a figure row's area (and its version), never add
--   or delete a row or change its lots, which would add or remove estimated
--   lots (D25). It may insert and update `site_text`, never delete from it.

CREATE TABLE learning_figure_rows (
  figure  text    NOT NULL,
  key     text    NOT NULL,
  lots    integer NOT NULL,
  area    numeric NOT NULL,
  version integer NOT NULL DEFAULT 0,

  PRIMARY KEY (figure, key),
  CONSTRAINT learning_figure_rows_figure_known CHECK (figure IN ('kl_idle_figure', 'ptp_idle_figure')),
  CONSTRAINT learning_figure_rows_key_not_blank CHECK (key ~ '\S'),
  CONSTRAINT learning_figure_rows_lots_positive CHECK (lots > 0),
  CONSTRAINT learning_figure_rows_area_positive CHECK (area > 0),
  CONSTRAINT learning_figure_rows_version_not_negative CHECK (version >= 0)
);

CREATE TABLE site_text (
  key        text        PRIMARY KEY,
  value      text        NOT NULL,
  version    integer     NOT NULL DEFAULT 0,
  updated_by uuid        NULL REFERENCES users (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT site_text_key_known
    CHECK (key IN ('banner.learning', 'figure.kl.note', 'figure.ptp.note', 'method.sources', 'method.limits')),
  CONSTRAINT site_text_value_not_blank CHECK (value ~ '\S'),
  CONSTRAINT site_text_version_not_negative CHECK (version >= 0)
);

ALTER TABLE change_log
  DROP CONSTRAINT change_log_entity_known,
  ADD CONSTRAINT change_log_entity_known CHECK (entity IN ('parcel', 'figure', 'site_text')),
  -- A figure or text change is an edit or an undo of one, with both sides.
  ADD CONSTRAINT change_log_content_shape
    CHECK (entity = 'parcel' OR (event IN ('update', 'undo') AND before IS NOT NULL));

-- The figures as the code constants hold them (lib/config/kl-idle-figure.ts
-- and ptp-idle-figure.ts), so a database that is migrated but not re-seeded,
-- such as production, has them at once. Totals only, as in the code: lots and
-- area per ministry (m²) or state (ha). The seed writes the same rows again;
-- tests/figures.test.ts checks the two match.
INSERT INTO learning_figure_rows (figure, key, lots, area) VALUES
  ('kl_idle_figure', 'KPKT', 1, 145719.21),
  ('kl_idle_figure', 'KKD', 1, 90800),
  ('kl_idle_figure', 'KPM', 4, 90194),
  ('kl_idle_figure', 'KPKM', 3, 47619),
  ('kl_idle_figure', 'JPM', 2, 42209),
  ('ptp_idle_figure', 'W.P. Labuan', 1, 101.3),
  ('ptp_idle_figure', 'Selangor', 3, 75.48609),
  ('ptp_idle_figure', 'Terengganu', 15, 23.90402),
  ('ptp_idle_figure', 'Negeri Sembilan', 2, 18.91235),
  ('ptp_idle_figure', 'W.P. Kuala Lumpur', 4, 5.5371),
  ('ptp_idle_figure', 'Perak', 5, 4.37249),
  ('ptp_idle_figure', 'Melaka', 20, 2.7151),
  ('ptp_idle_figure', 'Sabah', 1, 0.614),
  ('ptp_idle_figure', 'Sarawak', 1, 0.6055),
  ('ptp_idle_figure', 'Pahang', 1, 0.4046),
  ('ptp_idle_figure', 'Pulau Pinang', 1, 0.3785),
  ('ptp_idle_figure', 'Kelantan', 2, 0.3025),
  ('ptp_idle_figure', 'Johor', 2, 0.15075);

-- ---------------------------------------------------------------------------
-- What the app role may do (§16).
-- ---------------------------------------------------------------------------
GRANT SELECT ON learning_figure_rows TO dland_app;
GRANT UPDATE (area, version) ON learning_figure_rows TO dland_app;

GRANT SELECT, INSERT, UPDATE ON site_text TO dland_app;
