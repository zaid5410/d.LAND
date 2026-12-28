// What the app's database role may and may not do (ARCHITECTURE.md §16;
// db/migrations/0002_app_role.sql, 0003_accounts.sql, 0005_account_admin.sql,
// 0007_parcel_edits.sql, 0009_parcel_add_archive.sql, 0010_content_edits.sql,
// 0011_documents.sql, 0013_land_reports.sql, 0014_land_record_ref.sql,
// 0015_climate_screening.sql and 0016_option_emissions.sql).
// Used by `npm run db:check`.

export interface PrivilegeRow {
  table: string;
  privilege: string;
  granted: boolean;
}

/** The rights `dland_app` must have: exactly these, on these tables. */
export const EXPECTED_PRIVILEGES: Readonly<Record<string, readonly string[]>> = {
  // Table-wide: read only. From ticket 37 the app updates a parcel's facts,
  // granted on named columns (EXPECTED_COLUMN_PRIVILEGES).
  parcels: ["SELECT"],
  // Written only by the seed (ticket 37).
  parcel_originals: ["SELECT"],
  // Append-only: the app can never rewrite or delete an entry (ticket 37).
  change_log: ["SELECT", "INSERT"],
  // Ticket 40: the learning figures. Read only table-wide; the area and
  // version are updated on named columns (EXPECTED_COLUMN_PRIVILEGES). Never
  // an insert or delete, which would add or remove estimated lots (D25).
  learning_figure_rows: ["SELECT"],
  // Ticket 40: editable wording. Never deleted by the app.
  site_text: ["SELECT", "INSERT", "UPDATE"],
  // Ticket 42: documents. Read only table-wide; a new document and its
  // archive mark are granted on named columns (EXPECTED_COLUMN_PRIVILEGES).
  // Never deleted by the app.
  documents: ["SELECT"],
  // Ticket 42: every uploaded file, kept for good. The app adds a version and
  // can never change or delete one.
  document_versions: ["SELECT", "INSERT"],
  // Ticket 43: land reports, kept for good. Read only table-wide; a new
  // report is granted on named columns (EXPECTED_COLUMN_PRIVILEGES). Never
  // changed or deleted by the app.
  land_reports: ["SELECT"],
  // Ticket 45: the climate screening, replaced with the parcel's other rows
  // when an administrator saves it.
  screening_findings: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  screening_evidence: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  // Ticket 46: each option's likely emissions, replaced with the parcel's
  // other rows when an administrator saves its options.
  option_emissions: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  emission_evidence: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  action_rows: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  action_history: ["SELECT", "INSERT"],
  schema_migrations: [],
  // Table-wide: read only. Inserts and updates are granted on named columns
  // (EXPECTED_COLUMN_PRIVILEGES), so a table-wide INSERT or UPDATE is too much.
  users: ["SELECT"],
  sessions: ["SELECT", "INSERT", "DELETE"],
};

/** The table-level privileges db:check asks about. */
export const CHECKED_PRIVILEGES = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE"] as const;

/**
 * Column-level rights on `parcels` and `users`. On `users`, the app may insert
 * only a new account's name, email and password hash (0003_accounts.sql). It may update the
 * sign-in counters (0003), and, for account administration and password
 * changes, the status, role, password and activation columns
 * (0005_account_admin.sql; ticket 22). It can never change an account's ID,
 * email, name or creation time. Every other column must be refused.
 */
export const EXPECTED_COLUMN_PRIVILEGES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  // Ticket 37 (0007_parcel_edits.sql): an administrator corrects a parcel's
  // facts in the app. Never its ID, state, `estimate_of` or `synthetic`.
  // Ticket 39 (0009_parcel_add_archive.sql): an administrator adds a parcel,
  // naming only the columns a new parcel needs, so `synthetic`, `estimate_of`
  // and `version` keep their defaults; and archives or restores one. Still no
  // DELETE (EXPECTED_PRIVILEGES).
  // Ticket 44 (0014_land_record_ref.sql): an administrator sets a parcel's
  // mock land record reference, when editing or adding it.
  parcels: {
    INSERT: [
      "id",
      "state",
      "district",
      "ministry",
      "area_ha",
      "utilisation",
      "title_status",
      "annual_holding_cost_myr",
      "indicative_value_myr",
      "lat",
      "lng",
      "land_record_ref",
      "created_by",
      "updated_at",
      "updated_by",
    ],
    UPDATE: [
      "district",
      "ministry",
      "area_ha",
      "utilisation",
      "title_status",
      "annual_holding_cost_myr",
      "indicative_value_myr",
      "lat",
      "lng",
      "land_record_ref",
      "version",
      "updated_at",
      "updated_by",
      "archived_at",
      "archived_by",
    ],
  },
  // Ticket 40 (0010_content_edits.sql): an administrator changes a figure
  // row's area; never its figure, key or number of lots.
  learning_figure_rows: {
    UPDATE: ["area", "version"],
  },
  // Ticket 42 (0011_documents.sql): an administrator adds a document, without
  // choosing its ID or adding it archived, and archives or restores it.
  documents: {
    INSERT: ["parcel_id", "title", "kind", "created_by"],
    UPDATE: ["archived_at", "archived_by"],
  },
  // Ticket 43 (0013_land_reports.sql): an administrator submits a land
  // report, without choosing its ID or its time.
  land_reports: {
    INSERT: ["parcel_id", "change_log_id", "report", "submitted_by"],
  },
  users: {
    INSERT: ["email", "name", "password_hash"],
    UPDATE: [
      "failed_logins",
      "locked_until",
      "last_sign_in_at",
      "status",
      "role",
      "password_hash",
      "must_change_password",
      "activated_at",
      "activated_by",
    ],
  },
};

export interface ColumnPrivilegeRow {
  table: string;
  column: string;
  privilege: string;
  granted: boolean;
}

/** Every way the connected role differs from the app role. Empty means it is right. */
export function appRoleProblems(
  role: string,
  tableOwner: string | null,
  rows: readonly PrivilegeRow[],
  columnRows: readonly ColumnPrivilegeRow[] = [],
): string[] {
  const problems: string[] = [];
  if (tableOwner === null) {
    problems.push("the parcels table does not exist: run `npm run db:migrate` first");
    return problems;
  }
  if (role === tableOwner) {
    problems.push(
      `it is the table owner (${role}), not the app role. Set DATABASE_APP_USER and DATABASE_APP_PASSWORD, or put the app role in DATABASE_URL`,
    );
  }
  for (const row of rows) {
    const expected = EXPECTED_PRIVILEGES[row.table];
    if (!expected) continue;
    const shouldHave = expected.includes(row.privilege);
    if (row.granted && !shouldHave) problems.push(`it can ${row.privilege} on ${row.table}, which the app role must not`);
    if (!row.granted && shouldHave) problems.push(`it cannot ${row.privilege} on ${row.table}, which the app needs`);
  }
  for (const row of columnRows) {
    const expected = EXPECTED_COLUMN_PRIVILEGES[row.table]?.[row.privilege];
    if (!expected) continue;
    const shouldHave = expected.includes(row.column);
    const where = `${row.table}.${row.column}`;
    if (row.granted && !shouldHave) problems.push(`it can ${row.privilege} ${where}, which the app role must not`);
    if (!row.granted && shouldHave) problems.push(`it cannot ${row.privilege} ${where}, which the app needs`);
  }
  // A column that no longer exists would pass silently, so each expected one must have been checked.
  for (const [table, byPrivilege] of Object.entries(EXPECTED_COLUMN_PRIVILEGES)) {
    for (const [privilege, columns] of Object.entries(byPrivilege)) {
      for (const column of columns) {
        if (!columnRows.some((r) => r.table === table && r.column === column && r.privilege === privilege)) {
          problems.push(`${table}.${column} was not checked for ${privilege}: run \`npm run db:migrate\` first`);
        }
      }
    }
  }
  return problems;
}
