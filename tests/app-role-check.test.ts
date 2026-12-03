import { describe, expect, it } from "vitest";
import { appRoleProblems, EXPECTED_PRIVILEGES, type PrivilegeRow } from "../scripts/lib/app-role-check";

// Ticket 11: npm run db:check confirms the deployed app connects as a role
// with the dland_app rights only (ARCHITECTURE.md §16).

const ALL = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE"];

function rows(grant: (table: string, privilege: string) => boolean): PrivilegeRow[] {
  return Object.keys(EXPECTED_PRIVILEGES).flatMap((table) => ALL.map((privilege) => ({ table, privilege, granted: grant(table, privilege) })));
}
const exact = rows((table, privilege) => EXPECTED_PRIVILEGES[table]!.includes(privilege));

describe("appRoleProblems", () => {
  it("accepts a role with exactly the dland_app rights", () => {
    expect(appRoleProblems("dland_web", "neondb_owner", exact)).toEqual([]);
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
    );
    expect(problems).toEqual([
      "it can DELETE on parcels, which the app role must not",
      "it cannot UPDATE on action_rows, which the app needs",
    ]);
  });

  it("says to migrate first when the tables are missing", () => {
    expect(appRoleProblems("web", null, [])).toEqual(["the parcels table does not exist: run `npm run db:migrate` first"]);
  });
});
