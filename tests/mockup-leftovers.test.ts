import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Ticket 20: the clickable mockup's hand-written data (lib/mock-data.ts) is
// deleted, and no source file refers to it.

const root = path.resolve(__dirname, "..");
const SOURCE_DIRS = ["app", "components", "lib", "scripts", "db", "data"];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|js|mjs|json|sql)$/.test(name) ? [full] : [];
  });
}

describe("mockup leftovers", () => {
  it("lib/mock-data.ts is deleted", () => {
    expect(existsSync(path.join(root, "lib/mock-data.ts"))).toBe(false);
  });

  it("no source file refers to mock-data", () => {
    const files = SOURCE_DIRS.filter((d) => existsSync(path.join(root, d))).flatMap((d) => sourceFiles(path.join(root, d)));
    expect(files.length).toBeGreaterThan(0);
    const offenders = files.filter((f) => readFileSync(f, "utf8").includes("mock-data")).map((f) => path.relative(root, f));
    expect(offenders).toEqual([]);
  });
});
