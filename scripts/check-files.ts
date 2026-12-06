// npm run check:files: fails if a tracked file is a source list, or of a type
// not on the allowed list (ticket 35; ARCHITECTURE.md §16, D24). CI runs it
// straight after `npm ci`. Checks the files Git tracks (`git ls-files`),
// including staged ones, so it can also be run before a commit.

import { execFileSync } from "node:child_process";
import { checkTrackedFiles, parseLsFiles } from "./lib/tracked-files";

try {
  const paths = parseLsFiles(execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }));
  if (paths.length === 0) throw new Error("git ls-files returned no files; run this inside the repository");
  const problems = checkTrackedFiles(paths);
  if (problems.length > 0) {
    console.error(`check:files failed: ${problems.length} tracked file(s) not allowed:`);
    for (const problem of problems) console.error(`- ${problem.path}: ${problem.reason}`);
    console.error("If a source list was pushed, removing it in a new commit is not enough: tell the owner (README, \"Source files\").");
    process.exitCode = 1;
  } else {
    console.log(`check:files: ${paths.length} tracked files, none a source list or of a type off the allowed list.`);
  }
} catch (error) {
  console.error(`check:files failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
