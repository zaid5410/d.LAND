// Runs once when a Next.js server starts, before it handles a request
// (ticket 44; ARCHITECTURE.md §10.10, D30).
//
// Checks LAND_RECORD_SOURCE and the mock land record file. "mock" (or unset)
// is the only accepted setting. Anything else, or a broken mock file, stops
// the app here, with a message naming D26, instead of reaching a land record
// source that has not been agreed. On the Node.js server the process exits;
// elsewhere (and in tests, where NEXT_RUNTIME is not set) the error is thrown,
// and Next.js then serves no page.

export async function register(): Promise<void> {
  const { landRecordSource } = await import("./lib/land-records/server");
  try {
    landRecordSource();
  } catch (error) {
    if (process.env.NEXT_RUNTIME === "nodejs") {
      console.error(`d.LAND cannot start: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
    throw error;
  }
}
