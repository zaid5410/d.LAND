-- 0004_action_history_user: who made each action tracker change
-- (ARCHITECTURE.md §9.2, §10.4; ticket 22).
--
-- Forward-only. Once merged, this file is never edited.
--
-- `changed_by` names the signed-in user who saved an edit or reset the
-- tracker. Rows written before this migration have no user, so the column is
-- nullable. Deleting an account keeps its history rows and clears the name
-- (ON DELETE SET NULL). The change log is still a demo aid, not an audit
-- trail (§16).

ALTER TABLE action_history
  ADD COLUMN changed_by uuid REFERENCES users (id) ON DELETE SET NULL;

-- The action tracker reads the latest update of each parcel.
CREATE INDEX action_history_latest_update_idx ON action_history (parcel_id, id DESC) WHERE event = 'update';

-- No new grant: dland_app already has table-wide SELECT and INSERT on
-- action_history (0002_app_role.sql), which covers the new column. It still
-- cannot UPDATE or DELETE history, so a name cannot be changed afterwards.
