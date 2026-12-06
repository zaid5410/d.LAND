// The source-file guard (ticket 35; ARCHITECTURE.md §16, D24).
//
// The learning figures (tickets 33 and 34) are totals compiled from lists the
// owner holds: a JKPTG WPKL PDF and a MyLand extract. Those lists name lots,
// titles and places, so they must never be committed. `npm run check:files`
// runs checkTrackedFiles() on every tracked file, in CI straight after
// `npm ci`, so a source list cannot reach `main` by mistake.
//
// The check is an allowed list, not a blocked list: a file type the repository
// has never held fails until a reviewed pull request adds it here.

import path from "node:path";

/** The file types the repository holds. Add one only in a reviewed pull request. */
export const ALLOWED_EXTENSIONS: readonly string[] = Object.freeze([
  ".ts",
  ".tsx",
  ".mts",
  ".mjs",
  ".json",
  ".md",
  ".css",
  ".sql",
  ".yml",
]);

/** Files allowed at exactly these paths, whatever their extension. */
export const ALLOWED_FILES: readonly string[] = Object.freeze([".gitignore", ".nvmrc", ".env.example", "app/favicon.ico"]);

/**
 * The formats a source list arrives in: PDF, spreadsheets, delimited text,
 * Word files and archives. `.gitignore` ignores the same set.
 */
export const SOURCE_LIST_EXTENSIONS: readonly string[] = Object.freeze([
  ".pdf",
  ".xls",
  ".xlsx",
  ".xlsm",
  ".ods",
  ".csv",
  ".tsv",
  ".doc",
  ".docx",
  ".zip",
  ".7z",
  ".rar",
]);

/**
 * Words from the source lists' names (*Senarai Tanah Terbiar …*, *Senarai
 * Tanah Milik Persekutuan …*, and the MyLand system). A path containing one is
 * rejected whatever its extension, so a list converted to JSON or Markdown is
 * caught too.
 */
export const SOURCE_LIST_NAMES: readonly string[] = Object.freeze(["senarai", "terbiar", "myland"]);

export const REASONS = Object.freeze({
  sourceFormat:
    "a source-list format (PDF, spreadsheet, CSV, Word file or archive): the lists behind the learning figures must never be committed (D24)",
  sourceName: "its name contains the name of a source list: the lists behind the learning figures must never be committed (D24)",
  notAllowed:
    "its file type is not on the allowed list in scripts/lib/tracked-files.ts; add it there in a reviewed pull request if it is needed",
});

export interface FileProblem {
  path: string;
  reason: string;
}

/** Returns each path that breaks the rules, with its reason, in the order given. Paths use `/`, as `git ls-files` prints them. */
export function checkTrackedFiles(paths: readonly string[]): FileProblem[] {
  const problems: FileProblem[] = [];
  for (const file of paths) {
    const lower = file.toLowerCase();
    const ext = path.posix.extname(lower);
    if (SOURCE_LIST_EXTENSIONS.includes(ext)) {
      problems.push({ path: file, reason: REASONS.sourceFormat });
    } else if (SOURCE_LIST_NAMES.some((name) => lower.includes(name))) {
      problems.push({ path: file, reason: REASONS.sourceName });
    } else if (!ALLOWED_FILES.includes(file) && !ALLOWED_EXTENSIONS.includes(ext)) {
      problems.push({ path: file, reason: REASONS.notAllowed });
    }
  }
  return problems;
}

/** Splits the output of `git ls-files -z` into paths. */
export function parseLsFiles(output: string): string[] {
  return output.split("\0").filter((p) => p.length > 0);
}
