import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

// Checks that no database connection string or password, and no stored
// password hash, reaches the browser (ticket 11 and 21 acceptance;
// ARCHITECTURE.md §16). Run after `next build`, on
// every Vercel build, with the real environment variables of that build.
//
// Never prints a secret: findings name the file and which variable leaked.

/** Environment variables whose values must never appear in client files. */
export const SECRET_VARIABLES = ["DATABASE_URL", "DATABASE_URL_UNPOOLED", "DATABASE_APP_PASSWORD"] as const;

/** Any Postgres connection string with an embedded password. */
const CONNECTION_STRING = /postgres(?:ql)?:\/\/[^\s"'`:@/]+:[^\s"'`@/]+@/i;

/**
 * A stored password hash (lib/auth/password.ts, ticket 21). Password hashes are
 * only ever in the database, so one in a client file means user data leaked
 * into the build.
 */
const PASSWORD_HASH = /scrypt\$ln=\d+,r=\d+,p=\d+\$[A-Za-z0-9_-]{16,}\$[A-Za-z0-9_-]{16,}/;

/** Shorter values are too likely to match by chance (and are not real secrets). */
const MIN_SECRET_LENGTH = 8;

export interface Secret {
  /** The variable it came from, for example `DATABASE_URL (password)`. */
  label: string;
  value: string;
}

/**
 * The values to look for: each variable's whole value and, for connection
 * strings, the password on its own (in raw and percent-decoded form).
 */
export function secretsFrom(env: Readonly<Record<string, string | undefined>>): Secret[] {
  const secrets: Secret[] = [];
  const add = (label: string, value: string | undefined): void => {
    if (value && value.length >= MIN_SECRET_LENGTH && !secrets.some((s) => s.value === value)) secrets.push({ label, value });
  };
  for (const name of SECRET_VARIABLES) {
    const value = env[name]?.trim();
    if (!value) continue;
    add(name, value);
    try {
      const url = new URL(value);
      if (url.password) {
        add(`${name} (password)`, url.password);
        add(`${name} (password)`, decodeURIComponent(url.password));
      }
    } catch {
      // Not a URL (for example DATABASE_APP_PASSWORD): the whole value is enough.
    }
  }
  return secrets;
}

export interface Leak {
  file: string;
  what: string;
}

/** Finds leaks in one file's text. */
export function findLeaks(file: string, text: string, secrets: readonly Secret[]): Leak[] {
  const leaks: Leak[] = [];
  if (CONNECTION_STRING.test(text)) leaks.push({ file, what: "a Postgres connection string with a password" });
  if (PASSWORD_HASH.test(text)) leaks.push({ file, what: "a stored password hash" });
  for (const secret of secrets) {
    if (text.includes(secret.value)) leaks.push({ file, what: `the value of ${secret.label}` });
  }
  return leaks;
}

/** Built files that are sent to browsers: client assets and prerendered pages. */
export function clientFiles(nextDir: string): string[] {
  const files: string[] = [];
  const walk = (dir: string, keep: (file: string) => boolean): void => {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) walk(full, keep);
      else if (keep(full)) files.push(full);
    }
  };
  // Everything under static/ is served as is.
  walk(path.join(nextDir, "static"), () => true);
  // Prerendered HTML, RSC payloads and their headers. Server-only JavaScript
  // is not sent to browsers and is not scanned.
  // The app uses the App Router only, so there is no `server/pages` output; if
  // Pages Router routes are ever added, scan `server/pages` too.
  walk(path.join(nextDir, "server", "app"), (file) => /\.(html|rsc|body|meta|txt)$/.test(file));
  return files;
}

/** Scans a build. Throws if `.next/static` is missing, so a scan never passes by finding nothing. */
export function scanBuild(nextDir: string, secrets: readonly Secret[]): { scanned: number; leaks: Leak[] } {
  if (!statSync(path.join(nextDir, "static"), { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`${nextDir}/static not found: run \`npm run build\` first.`);
  }
  const files = clientFiles(nextDir);
  const leaks = files.flatMap((file) => findLeaks(path.relative(nextDir, file), readFileSync(file, "latin1"), secrets));
  return { scanned: files.length, leaks };
}
