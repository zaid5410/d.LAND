import { describe, expect, it } from "vitest";
import { appDatabaseUrl, DatabaseConfigError, isLookupId, MAX_ID_LENGTH } from "../lib/db/client";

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

  // Ticket 11: on Vercel the Neon integration sets DATABASE_URL to the owner
  // role, and the app logs in as its own role on the same host (§13, §16).
  describe("with DATABASE_APP_USER and DATABASE_APP_PASSWORD", () => {
    const OWNER_URL = `postgresql://neondb_owner:${SECRET}@ep-preview-333333-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`;

    it("keeps the host, database and options but logs in as the app role", () => {
      const result = new URL(
        appDatabaseUrl({ DATABASE_URL: OWNER_URL, DATABASE_APP_USER: " dland_web ", DATABASE_APP_PASSWORD: "app-pw\n" }),
      );
      expect(result.username).toBe("dland_web");
      expect(result.password).toBe("app-pw");
      expect(result.host).toBe("ep-preview-333333-pooler.ap-southeast-1.aws.neon.tech");
      expect(result.pathname).toBe("/neondb");
      expect(result.searchParams.get("sslmode")).toBe("require");
      expect(result.toString()).not.toContain(SECRET);
    });

    it("percent-encodes reserved characters in the password", () => {
      const result = new URL(
        appDatabaseUrl({ DATABASE_URL: OWNER_URL, DATABASE_APP_USER: "dland_web", DATABASE_APP_PASSWORD: "a@b:c/d#e" }),
      );
      expect(decodeURIComponent(result.password)).toBe("a@b:c/d#e");
      // A literal "%" must survive pg's percent-decoding unchanged.
      const percent = new URL(
        appDatabaseUrl({ DATABASE_URL: OWNER_URL, DATABASE_APP_USER: "web%41", DATABASE_APP_PASSWORD: "pw%41%zz" }),
      );
      expect(decodeURIComponent(percent.password)).toBe("pw%41%zz");
      expect(decodeURIComponent(percent.username)).toBe("web%41");
      expect(result.host).toBe("ep-preview-333333-pooler.ap-southeast-1.aws.neon.tech");
    });

    it("leaves DATABASE_URL unchanged when both are unset or blank", () => {
      expect(appDatabaseUrl({ DATABASE_URL: OWNER_URL, DATABASE_APP_USER: " ", DATABASE_APP_PASSWORD: "" })).toBe(OWNER_URL);
    });

    it.each([
      ["only the user", { DATABASE_APP_USER: "dland_web" }],
      ["only the password", { DATABASE_APP_PASSWORD: "app-pw" }],
    ])("rejects %s, without echoing anything secret", (_name, extra) => {
      let error: unknown;
      try {
        appDatabaseUrl({ DATABASE_URL: OWNER_URL, ...extra });
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(DatabaseConfigError);
      expect((error as Error).message).toMatch(/both DATABASE_APP_USER and DATABASE_APP_PASSWORD/);
      expect((error as Error).message).not.toContain(SECRET);
      expect((error as Error).message).not.toContain("app-pw");
    });
  });
});

describe("isLookupId", () => {
  it("accepts an ID that could be stored", () => {
    expect(isLookupId("DL-SEL-001")).toBe(true);
    expect(isLookupId("x".repeat(MAX_ID_LENGTH))).toBe(true);
  });

  it.each([
    ["not a string", 42],
    ["empty", ""],
    ["too long", "x".repeat(MAX_ID_LENGTH + 1)],
    ["containing NUL", "DL-SEL-001\u0000"],
  ])("rejects an ID that is %s", (_name, value) => {
    expect(isLookupId(value)).toBe(false);
  });
});
