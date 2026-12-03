// npm run db:check: connects exactly as the app does (lib/db/client.ts,
// DATABASE_URL plus DATABASE_APP_USER / DATABASE_APP_PASSWORD if set) and
// checks that the app's role has the rights of `dland_app` and no more
// (ARCHITECTURE.md §16, ticket 11). Read-only: it only asks Postgres about
// privileges and counts parcels. Never prints a connection string.
//
// Run with the `react-server` condition (see package.json) so that lib/db/
// can import `server-only`, as it does inside Next.js.

import { loadLocalEnv } from "./lib/env";
import { appRoleProblems, type PrivilegeRow } from "./lib/app-role-check";

async function main(): Promise<void> {
  loadLocalEnv();
  // Imported after .env.local is loaded; the pool reads the environment on first use.
  const { closePool, query } = await import("../lib/db/client");
  const { getParcels } = await import("../lib/db/parcels");
  try {
    const [who] = await query<{ role: string; owner: string | null }>(
      "SELECT current_user AS role, (SELECT tableowner::text FROM pg_tables WHERE schemaname = 'public' AND tablename = 'parcels') AS owner",
    );
    const privileges = await query<PrivilegeRow>(
      `SELECT t.name AS "table", p.privilege, has_table_privilege(current_user, format('public.%I', t.name), p.privilege) AS granted
         FROM unnest($1::text[]) AS t(name), unnest($2::text[]) AS p(privilege)`,
      [["parcels", "action_rows", "action_history", "schema_migrations"], ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE"]],
    );
    const problems = appRoleProblems(who?.role ?? "", who?.owner ?? null, privileges);
    if (problems.length > 0) {
      console.error(`db:check failed for role ${who?.role ?? "(unknown)"}:`);
      for (const problem of problems) console.error(`- ${problem}`);
      process.exitCode = 1;
      return;
    }
    const parcels = await getParcels();
    console.log(`db:check: connected as ${who?.role}, which has the dland_app rights only. ${parcels.length} parcels load and pass validation.`);
  } finally {
    await closePool();
  }
}

main().catch((error: unknown) => {
  console.error(`db:check failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
