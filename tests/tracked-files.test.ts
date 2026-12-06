import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  ALLOWED_FILES,
  checkTrackedFiles,
  parseLsFiles,
  REASONS,
  SOURCE_LIST_EXTENSIONS,
} from "../scripts/lib/tracked-files";

// Ticket 35: the source lists behind the learning figures (tickets 33 and 34,
// D24) are never committed. npm run check:files, run in CI.

const git = (args: string[]) => execFileSync("git", args, { encoding: "utf8" });

describe("checkTrackedFiles", () => {
  it("passes every file tracked in the repository today", () => {
    const tracked = parseLsFiles(git(["ls-files", "-z"]));
    expect(tracked.length).toBeGreaterThan(100);
    expect(checkTrackedFiles(tracked)).toEqual([]);
  });

  it.each([
    "list.pdf",
    "docs/source.pdf",
    "Data/LIST.PDF",
    "extract.xlsx",
    "data/extract.XLS",
    "tmp/extract.xlsm",
    "extract.ods",
    "lib/config/rows.csv",
    "rows.tsv",
    "notes.doc",
    "notes.DOCX",
    "bundle.zip",
    "bundle.7z",
    "bundle.rar",
  ])("rejects the source-list format %s", (file) => {
    expect(checkTrackedFiles([file])).toEqual([{ path: file, reason: REASONS.sourceFormat }]);
  });

  it.each(["notes.txt", "Dockerfile", "scripts/run.sh", "public/logo.png", "lib/.hidden"])(
    "rejects %s, whose type is not on the allowed list",
    (file) => {
      expect(checkTrackedFiles([file])).toEqual([{ path: file, reason: REASONS.notAllowed }]);
    },
  );

  it.each([
    "data/senarai-tanah.json",
    "docs/Senarai Tanah Terbiar.md",
    "lib/config/terbiar.ts",
    "myland/rows.json",
    "data/MyLand-extract.json",
  ])("rejects %s, whose name contains a source list's name", (file) => {
    expect(checkTrackedFiles([file])).toEqual([{ path: file, reason: REASONS.sourceName }]);
  });

  it("allows the listed files only at their own paths", () => {
    expect(checkTrackedFiles([...ALLOWED_FILES])).toEqual([]);
    expect(checkTrackedFiles(["public/other.ico", "lib/.nvmrc", "app/.env.example"])).toEqual([
      { path: "public/other.ico", reason: REASONS.notAllowed },
      { path: "lib/.nvmrc", reason: REASONS.notAllowed },
      { path: "app/.env.example", reason: REASONS.notAllowed },
    ]);
  });

  it("names the decision in both source-list reasons", () => {
    expect(REASONS.sourceFormat).toMatch(/\(D24\)$/);
    expect(REASONS.sourceName).toMatch(/\(D24\)$/);
  });
});

describe("parseLsFiles", () => {
  it("splits NUL-separated output, keeping spaces in names", () => {
    expect(parseLsFiles("a.ts\0docs/my file.md\0")).toEqual(["a.ts", "docs/my file.md"]);
    expect(parseLsFiles("")).toEqual([]);
  });
});

describe(".gitignore", () => {
  it.each(SOURCE_LIST_EXTENSIONS.flatMap((ext) => [`list${ext}`, `data/LIST${ext.toUpperCase()}`]))(
    "ignores %s",
    (file) => {
      // git check-ignore exits 0 and prints the path when the path is ignored.
      expect(git(["check-ignore", "--no-index", file]).trim()).toBe(file);
    },
  );
});
