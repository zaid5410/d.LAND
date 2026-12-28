import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seed } from "../../scripts/lib/seed";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// Ticket 11: `npm run db:check` connects as the app does and confirms the role
// has the dland_app rights only. Run as a real process, as on Vercel.

const run = promisify(execFile);
const fixture: unknown = JSON.parse(readFileSync(path.join(process.cwd(), "data", "parcels.json"), "utf8"));

let db: TestDatabase;
let appLogin: URL;

beforeAll(async () => {
  db = await createMigratedDatabase();
  const client = await db.connect();
  try {
    await seed(client, fixture);
  } finally {
    await client.end();
  }
  appLogin = new URL(await db.createAppLogin());
});

afterAll(async () => {
  await db?.drop();
});

async function check(env: Record<string, string>): Promise<{ code: number; stdout: string; stderr: string }> {
  const base = { ...process.env };
  for (const name of ["DATABASE_URL", "DATABASE_URL_UNPOOLED", "DATABASE_APP_USER", "DATABASE_APP_PASSWORD"]) delete base[name];
  return run(process.execPath, ["--conditions=react-server", "--import", "tsx", "scripts/check-app-db.ts"], {
    env: { ...base, ...env },
    // A missing .env.local is ignored; an existing one never overrides these.
    cwd: process.cwd(),
  }).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    (e: { code: number; stdout: string; stderr: string }) => e,
  );
}

describe("npm run db:check", () => {
  it("passes for the app login role and loads every parcel in the fixture", async () => {
    const result = await check({ DATABASE_URL: appLogin.toString() });
    expect(result.stderr).not.toMatch(/failed/);
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(new RegExp(`connected as ${appLogin.username}, which has the dland_app rights only\\. ${(fixture as unknown[]).length} parcels load`));
  });

  it("passes when the app role is swapped into an owner DATABASE_URL, as on Vercel", async () => {
    const result = await check({
      DATABASE_URL: db.url,
      DATABASE_APP_USER: appLogin.username,
      DATABASE_APP_PASSWORD: decodeURIComponent(appLogin.password),
    });
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(new RegExp(`connected as ${appLogin.username}`));
  });

  it("fails for a role that can change any user's role or status (ticket 21)", async () => {
    const wide = new URL(await db.createAppLogin());
    const client = await db.connect();
    try {
      await client.query(`GRANT UPDATE ON users TO ${wide.username}`);
    } finally {
      await client.end();
    }
    const result = await check({ DATABASE_URL: wide.toString() });
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/it can UPDATE on users, which the app role must not/);
    expect(result.stderr).toMatch(/it can UPDATE users\.email, which the app role must not/);
  });

  it("fails with a wider grant on parcels, and without the land record reference grant (ticket 44)", async () => {
    const wide = new URL(await db.createAppLogin());
    const client = await db.connect();
    try {
      await client.query(`GRANT UPDATE (estimate_of) ON parcels TO ${wide.username}`);
      const tooWide = await check({ DATABASE_URL: wide.toString() });
      expect(tooWide.code).toBe(1);
      expect(tooWide.stderr).toMatch(/it can UPDATE parcels\.estimate_of, which the app role must not/);

      // Taken from the app role for this check only, and given back after.
      await client.query("REVOKE UPDATE (land_record_ref) ON parcels FROM dland_app");
      const missing = await check({ DATABASE_URL: appLogin.toString() });
      expect(missing.code).toBe(1);
      expect(missing.stderr).toMatch(/it cannot UPDATE parcels\.land_record_ref, which the app needs/);
    } finally {
      await client.query("GRANT UPDATE (land_record_ref) ON parcels TO dland_app");
      await client.end();
    }
  });

  it("fails with a wider grant on the climate screening, and without one it needs (ticket 45)", async () => {
    const wide = new URL(await db.createAppLogin());
    const client = await db.connect();
    try {
      await client.query(`GRANT TRUNCATE ON screening_findings TO ${wide.username}`);
      const tooWide = await check({ DATABASE_URL: wide.toString() });
      expect(tooWide.code).toBe(1);
      expect(tooWide.stderr).toMatch(/it can TRUNCATE on screening_findings, which the app role must not/);

      // Taken from the app role for this check only, and given back after.
      await client.query("REVOKE DELETE ON screening_evidence FROM dland_app");
      const missing = await check({ DATABASE_URL: appLogin.toString() });
      expect(missing.code).toBe(1);
      expect(missing.stderr).toMatch(/it cannot DELETE on screening_evidence, which the app needs/);
    } finally {
      await client.query("GRANT DELETE ON screening_evidence TO dland_app");
      await client.end();
    }
  });

  it("fails with a wider grant on the emissions tables, and without one it needs (ticket 46)", async () => {
    const wide = new URL(await db.createAppLogin());
    const client = await db.connect();
    try {
      await client.query(`GRANT TRUNCATE ON option_emissions TO ${wide.username}`);
      const tooWide = await check({ DATABASE_URL: wide.toString() });
      expect(tooWide.code).toBe(1);
      expect(tooWide.stderr).toMatch(/it can TRUNCATE on option_emissions, which the app role must not/);

      // Taken from the app role for this check only, and given back after.
      await client.query("REVOKE DELETE ON emission_evidence FROM dland_app");
      const missing = await check({ DATABASE_URL: appLogin.toString() });
      expect(missing.code).toBe(1);
      expect(missing.stderr).toMatch(/it cannot DELETE on emission_evidence, which the app needs/);
    } finally {
      await client.query("GRANT DELETE ON emission_evidence TO dland_app");
      await client.end();
    }
  });

  it("fails for the owner role, without printing the connection string", async () => {
    const result = await check({ DATABASE_URL: db.url });
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/is the table owner/);
    expect(result.stderr + result.stdout).not.toContain(db.url);
  });
});
