import { describe, expect, it } from "vitest";
import { appDatabaseUrl, DatabaseConfigError } from "../lib/db/client";

// Ticket 10: reading DATABASE_URL for the app's pool (lib/db/client.ts). No
// database is needed: these only check the configuration errors, and that
// they never echo the connection string, which is a secret (§16).

const SECRET = "s3cret-password";

describe("appDatabaseUrl", () => {
  it("returns a postgres URL, trimmed", () => {
    const url = `postgresql://app:${SECRET}@db.example.test/dland?sslmode=require`;
    expect(appDatabaseUrl({ DATABASE_URL: `  ${url}\n` })).toBe(url);
    expect(appDatabaseUrl({ DATABASE_URL: "postgres://app@localhost/dland" })).toBe("postgres://app@localhost/dland");
  });

  it.each([
    ["unset", undefined, /DATABASE_URL is not set/],
    ["blank", "   ", /DATABASE_URL is not set/],
    ["not a URL", `postgresql://app:${SECRET}@[bad-host/dland`, /not a valid URL/],
    ["another protocol", `mysql://app:${SECRET}@db.example.test/dland`, /must start with postgresql:\/\//],
  ])("rejects a value that is %s, without echoing it", (_name, value, message) => {
    let error: unknown;
    try {
      appDatabaseUrl({ DATABASE_URL: value });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(DatabaseConfigError);
    expect((error as Error).message).toMatch(message);
    expect((error as Error).message).not.toContain(SECRET);
  });
});
