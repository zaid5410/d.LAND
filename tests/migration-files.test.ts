import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ConfigError, directDatabaseUrl } from "../scripts/lib/env";
import { checksum, controlsTransaction, loadMigrations, MigrationError, MIGRATIONS_DIR } from "../scripts/lib/migrations";

// Unit tests for the migration runner's file handling and configuration
// (ticket 8). The runner against a real database is in tests/db/.

const dirs: string[] = [];

async function dirWith(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "dland-migrations-"));
  dirs.push(dir);
  for (const [name, sql] of Object.entries(files)) await writeFile(path.join(dir, name), sql);
  return dir;
}

afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe("loadMigrations", () => {
  it("finds the repository's migrations, numbered from 0001 without gaps", async () => {
    const migrations = await loadMigrations(MIGRATIONS_DIR);
    expect(migrations.slice(0, 2).map((m) => m.file)).toEqual(["0001_init.sql", "0002_app_role.sql"]);
    migrations.forEach((m, i) => expect(m.version).toBe(String(i + 1).padStart(4, "0")));
  });

  it("sorts by number and ignores files that are not SQL", async () => {
    const dir = await dirWith({ "0002_b.sql": "SELECT 2;", "0001_a.sql": "SELECT 1;", "README.md": "notes" });
    const migrations = await loadMigrations(dir);
    expect(migrations.map((m) => [m.version, m.file, m.sql])).toEqual([
      ["0001", "0001_a.sql", "SELECT 1;"],
      ["0002", "0002_b.sql", "SELECT 2;"],
    ]);
  });

  it.each(["1_init.sql", "0003-add.sql", "0003_Add.sql", "0003_.sql", "init.sql"])("rejects the misnamed file %s", async (file) => {
    const dir = await dirWith({ [file]: "SELECT 1;" });
    await expect(loadMigrations(dir)).rejects.toThrow(MigrationError);
  });

  it("rejects two files with the same number", async () => {
    const dir = await dirWith({ "0001_a.sql": "SELECT 1;", "0001_b.sql": "SELECT 2;" });
    await expect(loadMigrations(dir)).rejects.toThrow(/share the number 0001/);
  });

  it.each([
    "BEGIN;\nCREATE TABLE t (id int);\nCOMMIT;",
    "CREATE TABLE t (id int);\ncommit",
    "START TRANSACTION; SELECT 1;",
    "SELECT 1; ROLLBACK;",
    "SELECT 1;\n  end;",
    "SAVEPOINT s; SELECT 1;",
  ])("rejects a migration that controls its own transaction: %j", async (sql) => {
    expect(controlsTransaction(sql)).toBe(true);
    const dir = await dirWith({ "0001_a.sql": sql });
    await expect(loadMigrations(dir)).rejects.toThrow(/contains its own BEGIN, COMMIT/);
  });

  it.each([
    "DO $$\nBEGIN\n  IF true THEN\n    PERFORM 1;\n  END IF;\nEND;\n$$;",
    "CREATE FUNCTION f() RETURNS int LANGUAGE plpgsql AS $body$ BEGIN RETURN 1; END; $body$;",
    "-- BEGIN; COMMIT;\nSELECT 1;",
    "/* BEGIN; */ SELECT 1;",
    "SELECT 'BEGIN; COMMIT;';",
    "CREATE TABLE begin_dates (id int);",
  ])("allows transaction words inside bodies, comments, strings and names: %j", (sql) => {
    expect(controlsTransaction(sql)).toBe(false);
  });

  it("gives the same checksum whatever the line endings", () => {
    expect(checksum("SELECT 1;\r\nSELECT 2;\r\n")).toBe(checksum("SELECT 1;\nSELECT 2;\n"));
    expect(checksum("SELECT 1;")).not.toBe(checksum("SELECT 2;"));
  });

  it("keeps the schema free of derived columns (D13)", async () => {
    const sql = await readFile(path.join(MIGRATIONS_DIR, "0001_init.sql"), "utf8");
    const code = sql.replace(/--.*$/gm, "");
    expect(code).not.toMatch(/\b\w*(score|band|gate|recommend|outcome)\w*\s+(numeric|text|integer|smallint|boolean)/i);
  });
});

describe("directDatabaseUrl", () => {
  const url = "postgresql://owner:secret-password@ep-example-123456.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";

  it("returns DATABASE_URL_UNPOOLED", () => {
    expect(directDatabaseUrl({ DATABASE_URL_UNPOOLED: url })).toBe(url);
  });

  it.each([
    ["missing", {}],
    ["blank", { DATABASE_URL_UNPOOLED: "  " }],
    ["not a URL", { DATABASE_URL_UNPOOLED: "host=localhost secret-password" }],
    ["not Postgres", { DATABASE_URL_UNPOOLED: "mysql://u:secret-password@localhost/db" }],
    ["a pooled endpoint", { DATABASE_URL_UNPOOLED: url.replace("123456.", "123456-pooler.") }],
  ])("refuses a value that is %s, without printing it", (_label, env) => {
    let error: unknown;
    try {
      directDatabaseUrl(env);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as Error).message).not.toContain("secret-password");
  });

  it("does not fall back to the pooled DATABASE_URL", () => {
    expect(() => directDatabaseUrl({ DATABASE_URL: url })).toThrow(/DATABASE_URL_UNPOOLED is not set/);
  });
});
