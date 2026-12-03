// What the app's database role may and may not do (ARCHITECTURE.md §16;
// db/migrations/0002_app_role.sql). Used by `npm run db:check`.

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
};

/** Every way the connected role differs from the app role. Empty means it is right. */
export function appRoleProblems(role: string, tableOwner: string | null, rows: readonly PrivilegeRow[]): string[] {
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
  return problems;
}
