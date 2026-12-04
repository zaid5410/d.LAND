import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { clientFiles, findLeaks, scanBuild, secretsFrom } from "../scripts/lib/bundle-check";

// Ticket 11: no connection string or database password in files sent to
// browsers (npm run check:bundle, run on every Vercel build).

const PASSWORD = "Np4ssw0rd-owner-xyz";
const APP_PASSWORD = "app-role-pw-1234567";
const ENV = {
  DATABASE_URL: `postgresql://neondb_owner:${PASSWORD}@ep-x-123456-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`,
  DATABASE_URL_UNPOOLED: `postgresql://neondb_owner:${PASSWORD}@ep-x-123456.ap-southeast-1.aws.neon.tech/neondb`,
  DATABASE_APP_PASSWORD: APP_PASSWORD,
};

describe("findLeaks: stored password hashes (ticket 21)", () => {
  const HASH = "scrypt$ln=17,r=8,p=1$c2FsdHNhbHRzYWx0c2FsdA$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g";

  it("reports a password hash in a client file", () => {
    expect(findLeaks("server/app/index.html", `<p>${HASH}</p>`, [])).toEqual([
      { file: "server/app/index.html", what: "a stored password hash" },
    ]);
  });

  it("does not report the hash format described in code or comments", () => {
    const source = "// scrypt$ln=17,r=8,p=1$<salt, base64url>$<hash, base64url>\nconst F=/^scrypt\\$ln=(\\d{1,2})/;";
    expect(findLeaks("static/chunks/a.js", source, [])).toEqual([]);
  });
});

describe("secretsFrom", () => {
  it("collects whole values and connection-string passwords, without duplicates", () => {
    const labels = secretsFrom(ENV).map((s) => s.label);
    expect(labels).toEqual(["DATABASE_URL", "DATABASE_URL (password)", "DATABASE_URL_UNPOOLED", "DATABASE_APP_PASSWORD"]);
  });

  it("ignores unset, blank and very short values", () => {
    expect(secretsFrom({ DATABASE_URL: " ", DATABASE_APP_PASSWORD: "short" })).toEqual([]);
  });

  it("also looks for a percent-decoded password", () => {
    const values = secretsFrom({ DATABASE_URL: "postgresql://u:a%40b%3Ac-long-pw@h/db" }).map((s) => s.value);
    expect(values).toContain("a@b:c-long-pw");
  });
});

describe("findLeaks", () => {
  const secrets = secretsFrom(ENV);

  it("finds a secret value and names the variable, not the value", () => {
    const leaks = findLeaks("static/chunks/a.js", `var x="${APP_PASSWORD}"`, secrets);
    expect(leaks).toEqual([{ file: "static/chunks/a.js", what: "the value of DATABASE_APP_PASSWORD" }]);
    expect(JSON.stringify(leaks)).not.toContain(APP_PASSWORD);
  });

  it("finds any Postgres connection string with a password, even one not in the environment", () => {
    expect(findLeaks("a.html", "postgres://someone:hunter22@db.example/x", [])).toHaveLength(1);
    expect(findLeaks("a.html", "POSTGRESQL://u:p@h/db", [])).toHaveLength(1);
  });

  it("passes clean text, including a postgres URL without a password", () => {
    expect(findLeaks("a.js", "see postgresql://localhost/dland and DATABASE_URL", secrets)).toEqual([]);
  });
});

describe("scanBuild", () => {
  let dir = "";
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function build(files: Record<string, string>): string {
    dir = mkdtempSync(path.join(tmpdir(), "dland-next-"));
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(path.join(dir, name), text);
    }
    return dir;
  }

  it("scans client assets and prerendered pages, but not server JavaScript", () => {
    const next = build({
      "static/chunks/app.js": "ok",
      "server/app/index.html": "ok",
      "server/app/index.rsc": "ok",
      "server/app/method.segments/x.rsc": "ok",
      "server/app/page.js": `const url = process.env.DATABASE_URL; // "${APP_PASSWORD}" would be a server-side concern`,
    });
    const scanned = clientFiles(next).map((f) => path.relative(next, f)).sort();
    expect(scanned).toEqual(["server/app/index.html", "server/app/index.rsc", "server/app/method.segments/x.rsc", "static/chunks/app.js"]);
    expect(scanBuild(next, secretsFrom(ENV)).leaks).toEqual([]);
  });

  it("reports a leak in a prerendered page", () => {
    const next = build({ "static/chunks/app.js": "ok", "server/app/index.html": `<p>${ENV.DATABASE_URL}</p>` });
    const { leaks } = scanBuild(next, secretsFrom(ENV));
    expect(leaks.map((l) => l.file)).toEqual(["server/app/index.html", "server/app/index.html", "server/app/index.html"]);
  });

  it("fails rather than passing when there is no build", () => {
    const next = build({ "server/app/index.html": "ok" });
    expect(() => scanBuild(next, [])).toThrow(/run `npm run build` first/);
  });
});
