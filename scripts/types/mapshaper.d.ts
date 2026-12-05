// The one mapshaper call scripts/build-geo.ts makes. mapshaper ships no types.
declare module "mapshaper" {
  const mapshaper: {
    /** Runs mapshaper commands on in-memory files, and resolves to the output files by name. */
    applyCommands(commands: string, input: Record<string, string>): Promise<Record<string, string | Uint8Array>>;
  };
  export default mapshaper;
}
