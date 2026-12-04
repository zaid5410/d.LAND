import { describe, expect, it } from "vitest";
import {
  appRoleProblems,
  EXPECTED_COLUMN_PRIVILEGES,
  EXPECTED_PRIVILEGES,
  type ColumnPrivilegeRow,
  type PrivilegeRow,
} from "../scripts/lib/app-role-check";

// Ticket 11: npm run db:check confirms the deployed app connects as a role
// with the dland_app rights only (ARCHITECTURE.md §16).

const ALL = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE"];

function rows(grant: (table: string, privilege: string) => boolean): PrivilegeRow[] {
  return Object.keys(EXPECTED_PRIVILEGES).flatMap((table) => ALL.map((privilege) => ({ table, privilege, granted: grant(table, privilege) })));
}
const exact = rows((table, privilege) => EXPECTED_PRIVILEGES[table]!.includes(privilege));

const USERS_COLUMNS = [
  "id", "email", "name", "password_hash", "role", "status", "must_change_password", "failed_logins",
  "locked_until", "created_at", "activated_at", "activated_by", "last_sign_in_at",
];
function columnRows(grant: (column: string, privilege: string) => boolean): ColumnPrivilegeRow[] {
  return ["INSERT", "UPDATE"].flatMap((privilege) =>
    USERS_COLUMNS.map((column) => ({ table: "users", column, privilege, granted: grant(column, privilege) })),
  );
}
const exactColumns = columnRows((column, privilege) => EXPECTED_COLUMN_PRIVILEGES.users![privilege]!.includes(column));

describe("appRoleProblems", () => {
  it("accepts a role with exactly the dland_app rights", () => {
    expect(appRoleProblems("dland_web", "neondb_owner", exact, exactColumns)).toEqual([]);
  });

  it("rejects the table owner, even before looking at privileges", () => {
    const problems = appRoleProblems("neondb_owner", "neondb_owner", rows(() => true));
    expect(problems[0]).toMatch(/table owner \(neondb_owner\)/);
    expect(problems.some((p) => p.includes("UPDATE on parcels"))).toBe(true);
  });

  it("reports extra and missing rights", () => {
    const problems = appRoleProblems(
      "web",
      "owner",
      exact.map((r) =>
        (r.table === "parcels" && r.privilege === "DELETE") || (r.table === "action_rows" && r.privilege === "UPDATE")
          ? { ...r, granted: !r.granted }
          : r,
      ),
      exactColumns,
    );
    expect(problems).toEqual([
      "it can DELETE on parcels, which the app role must not",
      "it cannot UPDATE on action_rows, which the app needs",
    ]);
  });

  it("expects read-only users and read, insert and delete on sessions (ticket 21)", () => {
    expect(EXPECTED_PRIVILEGES.users).toEqual(["SELECT"]);
    expect(EXPECTED_PRIVILEGES.sessions).toEqual(["SELECT", "INSERT", "DELETE"]);
    expect(EXPECTED_COLUMN_PRIVILEGES.users!.INSERT).toEqual(["email", "name", "password_hash"]);
  });

  it("expects updates to the sign-in counters and, for account administration, status, role, password and activation (ticket 22)", () => {
    expect([...EXPECTED_COLUMN_PRIVILEGES.users!.UPDATE!].sort()).toEqual(
      [
        "activated_at",
        "activated_by",
        "failed_logins",
        "last_sign_in_at",
        "locked_until",
        "must_change_password",
        "password_hash",
        "role",
        "status",
      ].sort(),
    );
    // Never the account's identity.
    for (const column of ["id", "email", "name", "created_at"]) {
      expect(EXPECTED_COLUMN_PRIVILEGES.users!.UPDATE).not.toContain(column);
    }
  });

  it("accepts exactly the column rights on users", () => {
    expect(appRoleProblems("dland_web", "owner", exact, exactColumns)).toEqual([]);
  });

  it("reports a column right on users that is too wide or missing", () => {
    const problems = appRoleProblems(
      "web",
      "owner",
      exact,
      exactColumns.map((r) =>
        (r.column === "email" && r.privilege === "UPDATE") || (r.column === "failed_logins" && r.privilege === "UPDATE")
          ? { ...r, granted: !r.granted }
          : r,
      ),
    );
    expect(problems).toEqual([
      "it can UPDATE users.email, which the app role must not",
      "it cannot UPDATE users.failed_logins, which the app needs",
    ]);
  });

  it("reports expected columns that were never checked, so a renamed column cannot pass", () => {
    const problems = appRoleProblems("web", "owner", exact, exactColumns.filter((r) => r.column !== "locked_until"));
    expect(problems).toEqual(["users.locked_until was not checked for UPDATE: run `npm run db:migrate` first"]);
  });

  it("says to migrate first when the tables are missing", () => {
    expect(appRoleProblems("web", null, [])).toEqual(["the parcels table does not exist: run `npm run db:migrate` first"]);
  });
});
