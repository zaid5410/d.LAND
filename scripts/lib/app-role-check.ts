// What the app's database role may and may not do (ARCHITECTURE.md §16;
// db/migrations/0002_app_role.sql, 0003_accounts.sql and 0005_account_admin.sql). Used by
// `npm run db:check`.

export interface PrivilegeRow {
  table: string;
  privilege: string;
  granted: boolean;
}

/** The rights `dland_app` must have: exactly these, on these tables. */
export const EXPECTED_PRIVILEGES: Readonly<Record<string, readonly string[]>> = {
  parcels: ["SELECT"],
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
 * Column-level rights on `users`. The app may insert only a new account's
 * name, email and password hash (0003_accounts.sql). It may update the
 * sign-in counters (0003), and, for account administration and password
 * changes, the status, role, password and activation columns
 * (0005_account_admin.sql; ticket 22). It can never change an account's ID,
 * email, name or creation time. Every other column must be refused.
 */
export const EXPECTED_COLUMN_PRIVILEGES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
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
