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
const PARCELS_COLUMNS = [
  "id", "state", "district", "ministry", "area_ha", "utilisation", "title_status", "annual_holding_cost_myr",
  "indicative_value_myr", "lat", "lng", "synthetic", "estimate_of", "version", "updated_at", "updated_by",
  "archived_at", "archived_by", "created_by", "land_record_ref",
];
const FIGURE_COLUMNS = ["figure", "key", "lots", "area", "version"];
const DOCUMENTS_COLUMNS = ["id", "parcel_id", "title", "kind", "created_by", "created_at", "archived_at", "archived_by"];
const LAND_REPORTS_COLUMNS = ["id", "parcel_id", "change_log_id", "report", "submitted_by", "submitted_at"];
const COLUMNS: Readonly<Record<string, readonly string[]>> = {
  land_reports: LAND_REPORTS_COLUMNS,
  parcels: PARCELS_COLUMNS,
  users: USERS_COLUMNS,
  learning_figure_rows: FIGURE_COLUMNS,
  documents: DOCUMENTS_COLUMNS,
};
function columnRows(grant: (column: string, privilege: string, table: string) => boolean): ColumnPrivilegeRow[] {
  return Object.entries(COLUMNS).flatMap(([table, columns]) =>
    ["INSERT", "UPDATE"].flatMap((privilege) =>
      columns.map((column) => ({ table, column, privilege, granted: grant(column, privilege, table) })),
    ),
  );
}
const exactColumns = columnRows((column, privilege, table) => EXPECTED_COLUMN_PRIVILEGES[table]?.[privilege]?.includes(column) ?? false);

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
        r.table === "users" &&
        ((r.column === "email" && r.privilege === "UPDATE") || (r.column === "failed_logins" && r.privilege === "UPDATE"))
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

  it("expects updates to a parcel's facts, never its identity (ticket 37), and no table-wide insert or delete", () => {
    expect(EXPECTED_PRIVILEGES.parcels).toEqual(["SELECT"]);
    expect(EXPECTED_PRIVILEGES.parcel_originals).toEqual(["SELECT"]);
    expect(EXPECTED_PRIVILEGES.change_log).toEqual(["SELECT", "INSERT"]);
    for (const column of ["id", "state", "estimate_of", "synthetic"]) {
      expect(EXPECTED_COLUMN_PRIVILEGES.parcels!.UPDATE).not.toContain(column);
    }
  });

  it("expects inserts of a new parcel's columns only, and archive updates (ticket 39)", () => {
    for (const column of ["synthetic", "estimate_of", "version", "archived_at", "archived_by"]) {
      expect(EXPECTED_COLUMN_PRIVILEGES.parcels!.INSERT).not.toContain(column);
    }
    expect(EXPECTED_COLUMN_PRIVILEGES.parcels!.INSERT).toContain("created_by");
    expect(EXPECTED_COLUMN_PRIVILEGES.parcels!.UPDATE).toEqual(expect.arrayContaining(["archived_at", "archived_by"]));
    expect(EXPECTED_COLUMN_PRIVILEGES.parcels!.UPDATE).not.toContain("created_by");
  });

  it("reports a parcel column the app could change but must not (ticket 37)", () => {
    const problems = appRoleProblems(
      "web",
      "owner",
      exact,
      exactColumns.map((r) => (r.table === "parcels" && r.column === "state" && r.privilege === "UPDATE" ? { ...r, granted: true } : r)),
    );
    expect(problems).toEqual(["it can UPDATE parcels.state, which the app role must not"]);
  });

  it("expects a parcel's land record reference to be set on update and insert, and reports it missing (ticket 44)", () => {
    expect(EXPECTED_COLUMN_PRIVILEGES.parcels!.UPDATE).toContain("land_record_ref");
    expect(EXPECTED_COLUMN_PRIVILEGES.parcels!.INSERT).toContain("land_record_ref");
    const problems = appRoleProblems(
      "web",
      "owner",
      exact,
      exactColumns.map((r) => (r.table === "parcels" && r.column === "land_record_ref" && r.privilege === "UPDATE" ? { ...r, granted: false } : r)),
    );
    expect(problems).toEqual(["it cannot UPDATE parcels.land_record_ref, which the app needs"]);
  });

  it("expects a figure row's area to be changed, never its lots, and no insert or delete; text read, inserted and updated (ticket 40)", () => {
    expect(EXPECTED_PRIVILEGES.learning_figure_rows).toEqual(["SELECT"]);
    expect(EXPECTED_COLUMN_PRIVILEGES.learning_figure_rows).toEqual({ UPDATE: ["area", "version"] });
    expect(EXPECTED_PRIVILEGES.site_text).toEqual(["SELECT", "INSERT", "UPDATE"]);
    const problems = appRoleProblems(
      "web",
      "owner",
      exact,
      exactColumns.map((r) =>
        r.table === "learning_figure_rows" && r.column === "lots" && r.privilege === "UPDATE" ? { ...r, granted: true } : r,
      ),
    );
    expect(problems).toEqual(["it can UPDATE learning_figure_rows.lots, which the app role must not"]);
  });

  it("expects documents to be added and archived on named columns, and versions only added, never changed or deleted (ticket 42)", () => {
    expect(EXPECTED_PRIVILEGES.documents).toEqual(["SELECT"]);
    expect(EXPECTED_PRIVILEGES.document_versions).toEqual(["SELECT", "INSERT"]);
    expect(EXPECTED_COLUMN_PRIVILEGES.documents).toEqual({
      INSERT: ["parcel_id", "title", "kind", "created_by"],
      UPDATE: ["archived_at", "archived_by"],
    });
    const widened = appRoleProblems(
      "web",
      "owner",
      exact.map((r) => (r.table === "document_versions" && r.privilege === "DELETE" ? { ...r, granted: true } : r)),
      exactColumns.map((r) =>
        r.table === "documents" && r.privilege === "INSERT" && (r.column === "id" || r.column === "archived_at") ? { ...r, granted: true } : r,
      ),
    );
    expect(widened).toEqual([
      "it can DELETE on document_versions, which the app role must not",
      "it can INSERT documents.id, which the app role must not",
      "it can INSERT documents.archived_at, which the app role must not",
    ]);
  });

  it("expects land reports to be read and added on named columns only, never changed or deleted (ticket 43)", () => {
    expect(EXPECTED_PRIVILEGES.land_reports).toEqual(["SELECT"]);
    expect(EXPECTED_COLUMN_PRIVILEGES.land_reports).toEqual({ INSERT: ["parcel_id", "change_log_id", "report", "submitted_by"] });
    const widened = appRoleProblems(
      "web",
      "owner",
      exact.map((r) => (r.table === "land_reports" && (r.privilege === "UPDATE" || r.privilege === "DELETE") ? { ...r, granted: true } : r)),
      exactColumns.map((r) =>
        r.table === "land_reports" && r.privilege === "INSERT" && (r.column === "id" || r.column === "submitted_at") ? { ...r, granted: true } : r,
      ),
    );
    expect(widened).toEqual([
      "it can UPDATE on land_reports, which the app role must not",
      "it can DELETE on land_reports, which the app role must not",
      "it can INSERT land_reports.id, which the app role must not",
      "it can INSERT land_reports.submitted_at, which the app role must not",
    ]);
  });

  it("says to migrate first when the tables are missing", () => {
    expect(appRoleProblems("web", null, [])).toEqual(["the parcels table does not exist: run `npm run db:migrate` first"]);
  });
});
