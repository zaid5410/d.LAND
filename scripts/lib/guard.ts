// Production guard for db:seed and db:reset (ARCHITECTURE.md §9.3).
//
// Both scripts replace data, so they refuse to run against the production
// database (the Neon `main` branch) unless `--allow-production` is passed.
//
// A Neon connection string names the branch's compute endpoint
// (`ep-…`), not the branch, so production is recognised by its endpoint ID.
// If PRODUCTION_NEON_ENDPOINT is ever set back to null, the guard fails
// closed: EVERY Neon database is then treated as production. Databases that
// are not on Neon (a local or CI Postgres) are never production.

/**
 * The compute endpoint ID of the Neon `main` branch (project `d.LAND`),
 * recorded in ticket 11. Not a secret: it is part of the host name and gives
 * no access without a password. If it is `null`, every Neon database counts
 * as production.
 */
export const PRODUCTION_NEON_ENDPOINT: string | null = "ep-raspy-thunder-biixn2ri";

export const ALLOW_PRODUCTION_FLAG = "--allow-production";

export class GuardError extends Error {
  override name = "GuardError";
}

export const DISCARD_EDITS_FLAG = "--discard-edits";

export interface ScriptOptions {
  allowProduction: boolean;
  /**
   * db:seed only (ticket 37): replace the data even though administrators
   * have saved edits in the app, and clear the change log.
   */
  discardEdits: boolean;
}

/**
 * Parses the command-line arguments of db:seed and db:reset. Unknown
 * arguments are rejected. Only db:seed takes --discard-edits: db:reset drops
 * everything anyway.
 */
export function parseScriptArgs(args: readonly string[], script: string): ScriptOptions {
  const accepted = script === "db:seed" ? [ALLOW_PRODUCTION_FLAG, DISCARD_EDITS_FLAG] : [ALLOW_PRODUCTION_FLAG];
  let allowProduction = false;
  let discardEdits = false;
  for (const arg of args) {
    if (arg === ALLOW_PRODUCTION_FLAG) allowProduction = true;
    else if (arg === DISCARD_EDITS_FLAG && accepted.includes(arg)) discardEdits = true;
    else {
      const options = accepted.length === 1 ? `The only option for ${script} is ${accepted[0]}.` : `The options for ${script} are ${accepted.join(" and ")}.`;
      throw new GuardError(`unknown argument "${arg}". ${options}`);
    }
  }
  return { allowProduction, discardEdits };
}

export type Target =
  /** Not a Neon host: a local or CI Postgres. */
  | { kind: "local" }
  /** A Neon branch that is known not to be production. */
  | { kind: "neon"; endpoint: string }
  /** The production branch, or a Neon branch that cannot be told apart from it. */
  | { kind: "production"; endpoint: string; reason: string };

/**
 * Works out what kind of database a connection string points at, from its
 * host name only. Never returns or throws the connection string itself.
 */
export function classifyTarget(connectionString: string, productionEndpoint: string | null = PRODUCTION_NEON_ENDPOINT): Target {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new GuardError("The connection string is not a valid URL.");
  }
  // The guard judges the host in the URL, so nothing else may choose where the
  // driver connects: `pg` honours `?host=` (and libpq-style `hostaddr` and
  // `service`), and Neon can pick an endpoint from `options=endpoint=…`.
  for (const [key, value] of url.searchParams) {
    const name = key.toLowerCase();
    if (name === "host" || name === "hostaddr" || name === "service" || (name === "options" && /endpoint\s*=/i.test(value))) {
      throw new GuardError(
        `the connection string sets "${key}" in its query string, which can change the server it connects to. ` +
          "Put the host in the URL itself (postgresql://user:password@host/database) and remove that parameter.",
      );
    }
  }
  // A fully qualified name may end in a dot (`….neon.tech.`); DNS ignores it, so must we.
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  // Fail closed: any host with a `neon` label counts as Neon, not only `*.neon.tech`.
  if (!host.split(".").includes("neon")) return { kind: "local" };

  // `ep-cool-darkness-123456.ap-southeast-1.aws.neon.tech`, or the pooled
  // `ep-cool-darkness-123456-pooler.…`: the endpoint is the first label.
  const endpoint = (host.split(".")[0] ?? "").replace(/-pooler$/, "");
  if (productionEndpoint === null) {
    return {
      kind: "production",
      endpoint,
      reason:
        "PRODUCTION_NEON_ENDPOINT in scripts/lib/guard.ts is not set, so every Neon database counts as production",
    };
  }
  // Neon also serves an endpoint under per-compute names such as
  // `ep-cool-darkness-123456-dl1(-pooler)`, so any `<endpoint>-…` label is the
  // same endpoint. Endpoint IDs end in a random suffix, so no other endpoint
  // can start with the production ID followed by a hyphen.
  const production = productionEndpoint.toLowerCase();
  if (endpoint === production || endpoint.startsWith(`${production}-`)) {
    return { kind: "production", endpoint, reason: "this is the Neon main (production) branch" };
  }
  return { kind: "neon", endpoint };
}

/**
 * Throws unless the script may run against `connectionString`. Production
 * needs `--allow-production`. Returns the target so the script can say what it
 * is about to change.
 */
export function assertMayModify(
  connectionString: string,
  options: Pick<ScriptOptions, "allowProduction">,
  script: string,
  productionEndpoint: string | null = PRODUCTION_NEON_ENDPOINT,
): Target {
  const target = classifyTarget(connectionString, productionEndpoint);
  if (target.kind === "production" && !options.allowProduction) {
    throw new GuardError(
      `DATABASE_URL_UNPOOLED points at production: ${target.reason}. ` +
        `Nothing was changed. To run it against production deliberately, pass ${ALLOW_PRODUCTION_FLAG}: ` +
        `npm run ${script} -- ${ALLOW_PRODUCTION_FLAG}`,
    );
  }
  return target;
}

/** One line describing the target, without the host or any credentials. */
export function describeTarget(target: Target): string {
  switch (target.kind) {
    case "local":
      return "a non-Neon Postgres (local or CI)";
    case "neon":
      return `Neon endpoint ${target.endpoint}`;
    case "production":
      return `PRODUCTION, Neon endpoint ${target.endpoint} (${ALLOW_PRODUCTION_FLAG} was passed)`;
  }
}
