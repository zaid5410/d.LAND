import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { loadMigrations, migrate } from "../../scripts/lib/migrations";

// Integration-test helpers (ARCHITECTURE.md §12.2).
//
// Tests run against a real, disposable Postgres: the CI service container, or
// a local one. Each test file gets its own fresh database, created through the
// server named in DATABASE_URL_UNPOOLED (or DATABASE_URL) and dropped after,
// so tests never touch data they did not create.

/** The server to create test databases on. Never a Neon database. */
export function adminUrl(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const value = env.DATABASE_URL_UNPOOLED?.trim() || env.DATABASE_URL?.trim();
  if (!value) {
    throw new Error(
      "npm run test:db needs a disposable Postgres: set DATABASE_URL_UNPOOLED (or DATABASE_URL), " +
        "for example postgresql://postgres:postgres@localhost:5432/postgres.",
    );
  }
  if (new URL(value).hostname.endsWith(".neon.tech")) {
    // Tests create and drop databases and roles: never run them against Neon.
    throw new Error("npm run test:db refuses to run against Neon. Point it at a local or CI Postgres.");
  }
  return value;
}

function withDatabase(url: string, database: string): string {
  const next = new URL(url);
  next.pathname = `/${database}`;
  return next.toString();
}

function uniqueName(prefix: string): string {
  return `${prefix}_${randomBytes(6).toString("hex")}`;
}

export interface TestDatabase {
  name: string;
  url: string;
  /** A new, connected client for this database. The caller ends it. */
  connect(url?: string): Promise<Client>;
  /** Drops the database and any login roles made for it. */
  drop(): Promise<void>;
  /** Creates a login role that is a member of `dland_app`, and returns its connection string. */
  createAppLogin(): Promise<string>;
}

async function connectTo(url: string): Promise<Client> {
  const client = new Client({ connectionString: url, application_name: "dland-test" });
  await client.connect();
  return client;
}

/** Creates an empty database. Migrations are not applied. */
export async function createEmptyDatabase(): Promise<TestDatabase> {
  const server = adminUrl();
  const name = uniqueName("dland_test");
  const logins: string[] = [];
  const admin = await connectTo(server);
  try {
    // Identifiers cannot be parameters; `name` is generated above, never input.
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }
  const url = withDatabase(server, name);

  return {
    name,
    url,
    connect: (target = url) => connectTo(target),
    async createAppLogin() {
      const role = uniqueName("dland_app_login");
      const password = randomBytes(18).toString("hex");
      const client = await connectTo(url);
      try {
        await client.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}' IN ROLE dland_app`);
      } finally {
        await client.end();
      }
      logins.push(role);
      const login = new URL(url);
      login.username = role;
      login.password = password;
      return login.toString();
    },
    async drop() {
      const client = await connectTo(server);
      try {
        await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
        for (const role of logins) await client.query(`DROP ROLE IF EXISTS ${role}`);
      } finally {
        await client.end();
      }
    },
  };
}

/** Creates a database and applies every migration in db/migrations/. */
export async function createMigratedDatabase(): Promise<TestDatabase> {
  const db = await createEmptyDatabase();
  const client = await db.connect();
  try {
    await migrate(client, await loadMigrations());
  } finally {
    await client.end();
  }
  return db;
}
