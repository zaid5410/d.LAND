// npm run check:bundle: fails if a database connection string or password is
// in any file sent to browsers (ticket 11; ARCHITECTURE.md §16). Runs after
// `next build` in the Vercel build command, with that build's real
// environment variables. Prints file names only, never a secret.

import path from "node:path";
import { scanBuild, secretsFrom } from "./lib/bundle-check";

try {
  const secrets = secretsFrom(process.env);
  const { scanned, leaks } = scanBuild(path.join(process.cwd(), ".next"), secrets);
  if (leaks.length > 0) {
    console.error(`check:bundle failed: secrets found in files sent to browsers:`);
    for (const leak of leaks) console.error(`- ${leak.file}: ${leak.what}`);
    process.exitCode = 1;
  } else {
    console.log(`check:bundle: ${scanned} client files scanned, no connection strings, database passwords or password hashes (${secrets.length} secret values checked).`);
  }
} catch (error) {
  console.error(`check:bundle failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
