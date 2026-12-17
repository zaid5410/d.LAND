import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Ticket 10: lib/db/ is the only code that talks to the database, and it must
// never reach a client bundle. Every module starts with `import "server-only"`,
// which makes `next build` fail if a client component imports it. Vitest
// replaces that package with an empty module, so this test checks the import
// is still there.

const DB_DIR = path.join(process.cwd(), "lib", "db");
const files = readdirSync(DB_DIR, { recursive: true, encoding: "utf8" }).filter((file) => /\.(ts|tsx)$/.test(file));

/** The source with leading comments and blank lines removed. */
function firstStatement(source: string): string {
  return source
    .replace(/^(\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*/, "")
    .split("\n", 1)[0]!
    .trim();
}

describe("lib/db/ modules", () => {
  it("exist", () => {
    expect(files).toEqual(expect.arrayContaining(["actions.ts", "client.ts", "parcels.ts", "sessions.ts", "users.ts"]));
  });

  it.each(files)("%s starts with import \"server-only\"", (file) => {
    const source = readFileSync(path.join(DB_DIR, file), "utf8");
    expect(firstStatement(source)).toMatch(/^import ["']server-only["'];?$/);
  });
});

// Ticket 21: the auth modules that read cookies and sessions are server-only too.
// Ticket 44: the land record source the app uses, so the records never reach a browser bundle.
describe.each(["lib/auth/session.ts", "lib/auth/accounts.ts", "lib/land-records/server.ts"])("%s", (file) => {
  it('starts with import "server-only"', () => {
    const source = readFileSync(path.join(process.cwd(), file), "utf8");
    expect(firstStatement(source)).toMatch(/^import ["']server-only["'];?$/);
  });
});
