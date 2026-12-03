import { existsSync } from "node:fs";
import path from "node:path";

// Environment helpers for the database scripts (db:migrate, and later db:seed
// and db:reset). Connection strings are secrets (ARCHITECTURE.md §16): these
// helpers never print them.

/**
 * Loads `.env.local` if it exists, for local development. Variables already
 * set in the environment win, so CI and Vercel settings are never overridden.
 */
export function loadLocalEnv(file: string = path.join(process.cwd(), ".env.local")): void {
  if (existsSync(file)) process.loadEnvFile(file);
}

export class ConfigError extends Error {
  override name = "ConfigError";
}

/**
 * Returns the direct (unpooled) connection string from `DATABASE_URL_UNPOOLED`.
 *
 * Migrations need a direct connection: they hold a session-level advisory lock
 * and run multi-statement SQL, which a transaction-mode pooler such as Neon's
 * `-pooler` endpoint does not support.
 */
export function directDatabaseUrl(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const value = env.DATABASE_URL_UNPOOLED?.trim();
  if (!value) {
    throw new ConfigError(
      "DATABASE_URL_UNPOOLED is not set. Set it to the direct (unpooled) connection string, " +
        "for example in .env.local (see .env.example).",
    );
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    // Do not echo the value: it may hold a password.
    throw new ConfigError("DATABASE_URL_UNPOOLED is not a valid URL. Expected postgresql://user:password@host/database.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new ConfigError("DATABASE_URL_UNPOOLED must start with postgresql:// or postgres://.");
  }
  if (url.hostname.includes("-pooler")) {
    throw new ConfigError(
      `DATABASE_URL_UNPOOLED points at a pooled endpoint (${url.hostname}). Use the direct connection string, without "-pooler".`,
    );
  }
  return value;
}
