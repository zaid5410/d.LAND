import "server-only";
import { Pool, type PoolClient, type QueryResultRow } from "pg";

// The database connection for the app (ARCHITECTURE.md §5, §16, D17).
//
// One `pg` connection pool per server process, created on first use from
// DATABASE_URL: the pooled connection string of a role in `dland_app`, which
// can read and write data but not change the schema. Nothing in this module
// prints the connection string, which is a secret.
//
// On Vercel the Neon integration fills DATABASE_URL with the owner role for
// every branch, and each preview has its own host. So there the app's login
// role comes from DATABASE_APP_USER and DATABASE_APP_PASSWORD, and replaces
// the user and password in DATABASE_URL (ARCHITECTURE.md §13, §16).

export class DatabaseConfigError extends Error {
  override name = "DatabaseConfigError";
}

/**
 * Reads and checks DATABASE_URL, without ever echoing its value. If
 * DATABASE_APP_USER and DATABASE_APP_PASSWORD are set, returns DATABASE_URL
 * with its user and password replaced by them; setting only one is an error.
 */
export function appDatabaseUrl(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const value = env.DATABASE_URL?.trim();
  if (!value) {
    throw new DatabaseConfigError(
      "DATABASE_URL is not set. Set it to the app role's pooled connection string (see .env.example).",
    );
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new DatabaseConfigError("DATABASE_URL is not a valid URL. Expected postgresql://user:password@host/database.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new DatabaseConfigError("DATABASE_URL must start with postgresql:// or postgres://.");
  }
  const user = env.DATABASE_APP_USER?.trim();
  const password = env.DATABASE_APP_PASSWORD?.trim();
  if (!user && !password) return value;
  if (!user || !password) {
    throw new DatabaseConfigError(
      "Set both DATABASE_APP_USER and DATABASE_APP_PASSWORD, or neither. Only one of them is set.",
    );
  }
  // `pg` percent-decodes the user and password. The URL setters leave a
  // literal `%` alone, so encode both fully first (`%41` must stay `%41`).
  url.username = encodeURIComponent(user);
  url.password = encodeURIComponent(password);
  return url.toString();
}

// Kept on globalThis so that `next dev` hot reloads reuse one pool instead of
// opening a new one on every edit.
const holder = globalThis as typeof globalThis & { __dlandPool?: Pool };

/** The shared pool, created on first use. */
export function getPool(): Pool {
  if (!holder.__dlandPool) {
    const pool = new Pool({
      connectionString: appDatabaseUrl(),
      application_name: "dland-app",
      // Small: Vercel runs many function instances, and Neon's pooler sits behind them.
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
    // An idle client can lose its connection (for example when Neon suspends
    // the compute). Without a listener that error would crash the process.
    pool.on("error", (error) => {
      // The SQLSTATE code and the driver's message only: never the connection string.
      const code = (error as { code?: unknown }).code;
      console.error(`d.LAND database pool: an idle connection failed${typeof code === "string" ? ` (${code})` : ""}: ${error.message}`);
    });
    holder.__dlandPool = pool;
  }
  return holder.__dlandPool;
}

/** The longest ID worth looking up. Real parcel IDs are about 10 characters. */
export const MAX_ID_LENGTH = 64;

/**
 * Whether `value` could be a stored ID, so it is worth a query. Anything else
 * (not a string, empty, very long, or containing a NUL character, which
 * Postgres rejects in text parameters) cannot match a row.
 */
export function isLookupId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_ID_LENGTH && !value.includes("\u0000");
}

/** Closes the pool. The next query opens a new one. For tests and shutdown. */
export async function closePool(): Promise<void> {
  const pool = holder.__dlandPool;
  holder.__dlandPool = undefined;
  await pool?.end();
}

export type Queryable = Pick<PoolClient, "query">;

/** Runs a parameterised query on the pool. */
export async function query<Row extends QueryResultRow>(text: string, values: readonly unknown[] = []): Promise<Row[]> {
  const result = await getPool().query<Row>(text, values as unknown[]);
  return result.rows;
}

/**
 * Runs `work` in one transaction on one pooled connection. Commits if it
 * returns, rolls back if it throws (and rethrows). `begin` sets the isolation
 * level, for example "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY".
 */
export async function withTransaction<T>(
  work: (client: Queryable) => Promise<T>,
  begin: "BEGIN" | "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" = "BEGIN",
): Promise<T> {
  const client = await getPool().connect();
  let broken = false;
  // While checked out, a client that loses its connection emits "error". The
  // pool's listener only covers idle clients, and an unheard "error" event
  // would crash the process. The failed query rejects as well, so the error
  // reaches the caller through `work`; this listener only marks the client
  // as unusable.
  const onError = (): void => {
    broken = true;
  };
  client.on("error", onError);
  try {
    await client.query(begin);
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // The connection is unusable; discard it rather than return it to the pool.
      // The original error is the one that matters, so it is rethrown below.
      broken = true;
    }
    throw error;
  } finally {
    client.off("error", onError);
    client.release(broken);
  }
}
