import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import {
  assertMayModify,
  classifyTarget,
  describeTarget,
  GuardError,
  parseScriptArgs,
  PRODUCTION_NEON_ENDPOINT,
} from "../scripts/lib/guard";
import { SeedValidationError, toRows, validateFixture } from "../scripts/lib/seed";
import type { Parcel } from "../lib/types";
import { DIMENSIONS } from "../lib/types";

// Unit tests for ticket 9: the production guard and the parcel → row mapping.
// Seeding and resetting a real database are tested in tests/db/seed.test.ts.

const run = promisify(execFile);

const LOCAL = "postgresql://postgres:postgres@localhost:5432/postgres";
const CI = "postgresql://postgres:postgres@postgres:5432/dland";
const NEON_PROD = "postgresql://owner:s3cret-pw@ep-prod-main-111111.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
const NEON_PROD_POOLED = "postgresql://owner:s3cret-pw@ep-prod-main-111111-pooler.ap-southeast-1.aws.neon.tech/neondb";
const NEON_DEV = "postgresql://owner:s3cret-pw@ep-dev-branch-222222.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";

const fixture = JSON.parse(readFileSync(path.join(process.cwd(), "data", "parcels.json"), "utf8")) as Parcel[];

describe("parseScriptArgs", () => {
  it("accepts no arguments, or --allow-production", () => {
    expect(parseScriptArgs([], "db:seed")).toEqual({ allowProduction: false, discardEdits: false });
    expect(parseScriptArgs(["--allow-production"], "db:seed")).toEqual({ allowProduction: true, discardEdits: false });
    expect(parseScriptArgs(["--allow-production"], "db:reset")).toEqual({ allowProduction: true, discardEdits: false });
  });

  it("accepts --discard-edits for db:seed only (ticket 37)", () => {
    expect(parseScriptArgs(["--discard-edits"], "db:seed")).toEqual({ allowProduction: false, discardEdits: true });
    expect(parseScriptArgs(["--allow-production", "--discard-edits"], "db:seed")).toEqual({
      allowProduction: true,
      discardEdits: true,
    });
    expect(() => parseScriptArgs(["--discard-edits"], "db:reset")).toThrow(/The only option for db:reset is --allow-production/);
    expect(() => parseScriptArgs(["--discard"], "db:seed")).toThrow(/The options for db:seed are --allow-production and --discard-edits/);
  });

  it("rejects anything else, so a mistyped flag is not silently ignored", () => {
    expect(() => parseScriptArgs(["--allow-prod"], "db:seed")).toThrow(GuardError);
    expect(() => parseScriptArgs(["--allow-production=yes"], "db:reset")).toThrow(/unknown argument/);
  });
});

describe("classifyTarget", () => {
  it("treats hosts that are not Neon as local, whatever the endpoint setting", () => {
    expect(classifyTarget(LOCAL, null)).toEqual({ kind: "local" });
    expect(classifyTarget(CI, "ep-prod-main-111111")).toEqual({ kind: "local" });
    // A look-alike with a `neon` label is treated as Neon: the guard fails closed.
    expect(classifyTarget("postgresql://u:p@neon.tech.example.com/db", null).kind).toBe("production");
  });

  it("fails closed: with no production endpoint configured, every Neon host is production", () => {
    expect(classifyTarget(NEON_DEV, null).kind).toBe("production");
    expect(classifyTarget(NEON_PROD, null).kind).toBe("production");
  });

  it("is not fooled by a trailing dot on the host name", () => {
    const fqdn = NEON_PROD.replace(".neon.tech/", ".neon.tech./");
    expect(new URL(fqdn).hostname).toMatch(/\.$/);
    expect(classifyTarget(fqdn, null).kind).toBe("production");
    expect(classifyTarget(fqdn, "ep-prod-main-111111").kind).toBe("production");
    expect(classifyTarget(NEON_PROD.replace(".neon.tech/", ".neon.tech../"), "ep-prod-main-111111").kind).toBe("production");
  });

  it("treats any host with a neon label as Neon, failing closed", () => {
    expect(classifyTarget("postgresql://u:p@ep-x.us-east-2.aws.neon.build/db", null).kind).toBe("production");
    expect(classifyTarget("postgresql://u:p@ep-x.neon.example.org/db", null).kind).toBe("production");
    expect(classifyTarget("postgresql://u:p@neonatal-db.example.org/db", null)).toEqual({ kind: "local" });
  });

  it("recognises the production endpoint, pooled or direct, in any letter case", () => {
    expect(classifyTarget(NEON_PROD, "ep-prod-main-111111")).toMatchObject({ kind: "production", endpoint: "ep-prod-main-111111" });
    expect(classifyTarget(NEON_PROD_POOLED, "ep-prod-main-111111").kind).toBe("production");
    expect(classifyTarget(NEON_PROD.replace("ep-prod", "EP-PROD"), "ep-prod-main-111111").kind).toBe("production");
  });

  it("rejects query parameters that could send the connection to a different server than the one checked", () => {
    const sneaky = [
      `${LOCAL}?host=ep-prod-main-111111.ap-southeast-1.aws.neon.tech`,
      `${LOCAL}?HostAddr=10.0.0.1`,
      `${LOCAL}?service=prod`,
      `${LOCAL}?options=endpoint%3Dep-prod-main-111111`,
    ];
    for (const url of sneaky) expect(() => classifyTarget(url, "ep-prod-main-111111"), url).toThrow(GuardError);
    // Harmless parameters are fine.
    expect(classifyTarget(`${LOCAL}?sslmode=require&application_name=x`, null)).toEqual({ kind: "local" });
  });

  it("lets other Neon branches through once the production endpoint is known", () => {
    expect(classifyTarget(NEON_DEV, "ep-prod-main-111111")).toEqual({ kind: "neon", endpoint: "ep-dev-branch-222222" });
  });

  it("treats per-compute host names of the production endpoint as production", () => {
    for (const host of ["ep-prod-main-111111-dl1", "ep-prod-main-111111-dl1-pooler"]) {
      const url = `postgresql://owner:secret@${host}.ap-southeast-1.aws.neon.tech/neondb`;
      expect(classifyTarget(url, "ep-prod-main-111111").kind, host).toBe("production");
    }
    // A different endpoint whose ID merely shares a prefix is not production.
    expect(classifyTarget("postgresql://o:s@ep-prod-main-1111112.x.neon.tech/db", "ep-prod-main-111111").kind).toBe("neon");
  });

  it("records the Neon main branch's endpoint in the committed code (ticket 11)", () => {
    expect(PRODUCTION_NEON_ENDPOINT).toBe("ep-raspy-thunder-biixn2ri");
    const main = "postgresql://owner:secret@ep-raspy-thunder-biixn2ri.c-5.ap-southeast-1.aws.neon.tech/neondb";
    expect(classifyTarget(main).kind).toBe("production");
    expect(classifyTarget(NEON_DEV).kind).toBe("neon");
  });
});

describe("assertMayModify", () => {
  it("refuses production without --allow-production, and never echoes the connection string", () => {
    let error: unknown;
    try {
      assertMayModify(NEON_PROD, { allowProduction: false }, "db:seed", "ep-prod-main-111111");
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(GuardError);
    const message = (error as Error).message;
    expect(message).toContain("--allow-production");
    expect(message).toContain("Nothing was changed");
    expect(message).not.toContain("s3cret-pw");
    expect(message).not.toContain("owner");
  });

  it("allows production with --allow-production, and says so", () => {
    const target = assertMayModify(NEON_PROD, { allowProduction: true }, "db:reset", "ep-prod-main-111111");
    expect(describeTarget(target)).toMatch(/^PRODUCTION, Neon endpoint ep-prod-main-111111/);
  });

  it("allows local, CI and non-production Neon databases without the flag", () => {
    expect(assertMayModify(LOCAL, { allowProduction: false }, "db:seed", null).kind).toBe("local");
    expect(assertMayModify(NEON_DEV, { allowProduction: false }, "db:seed", "ep-prod-main-111111").kind).toBe("neon");
  });
});

describe("db:seed and db:reset refuse production from the command line", () => {
  // Spawns the real scripts against the committed PRODUCTION_NEON_ENDPOINT
  // (the Neon main branch). The guard runs before any connection is made, so
  // these need no database: the host here is never contacted, and the
  // password is made up.
  const REAL_PROD = "postgresql://owner:s3cret-pw@ep-raspy-thunder-biixn2ri.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
  for (const script of ["scripts/seed.ts", "scripts/reset.ts"]) {
    it(`${script} exits with an error, without printing the connection string`, async () => {
      const result = await run(process.execPath, ["--import", "tsx", script], {
        env: { ...process.env, DATABASE_URL_UNPOOLED: REAL_PROD },
      }).then(
        () => ({ code: 0, stderr: "", stdout: "" }),
        (e: { code: number; stderr: string; stdout: string }) => e,
      );
      expect(result.code).toBe(1);
      expect(result.stderr).toMatch(/refused: DATABASE_URL_UNPOOLED points at production/);
      expect(result.stderr + result.stdout).not.toContain("s3cret-pw");
      expect(result.stdout).not.toMatch(/Seeding|Resetting/);
    }, 30_000);
  }
});

describe("validateFixture", () => {
  it("accepts the real parcels.json", () => {
    expect(validateFixture(fixture).parcels).toHaveLength(fixture.length);
    expect(fixture.length).toBeGreaterThan(12);
  });

  it("rejects invalid data with every issue listed", () => {
    const broken = structuredClone(fixture) as unknown as Record<string, unknown>[];
    broken[0]!.areaHa = -1;
    broken[1]!.id = broken[0]!.id;
    let error: unknown;
    try {
      validateFixture(broken);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(SeedValidationError);
    const paths = (error as SeedValidationError).issues.map((issue) => issue.path);
    expect(paths).toEqual(expect.arrayContaining(["parcels[0].areaHa", "parcels[1].id"]));
  });
});

describe("toRows", () => {
  const rows = toRows(fixture);

  it("writes one row per parcel, evidence record, option, check, rating and citation", () => {
    const options = fixture.flatMap((p) => p.options);
    expect(rows.parcels).toHaveLength(fixture.length);
    expect(rows.evidence).toHaveLength(fixture.flatMap((p) => p.evidence).length);
    expect(rows.options).toHaveLength(options.length);
    expect(rows.option_checks).toHaveLength(options.flatMap((o) => o.checks).length);
    expect(rows.option_ratings).toHaveLength(options.length * DIMENSIONS.length);
    expect(rows.check_evidence).toHaveLength(options.flatMap((o) => o.checks.flatMap((c) => c.evidenceIds)).length);
    expect(rows.rating_evidence).toHaveLength(
      options.flatMap((o) => DIMENSIONS.flatMap((d) => o.ratings[d].evidenceIds)).length,
    );
    const findings = fixture.flatMap((p) => Object.values(p.screening ?? {}));
    expect(findings.length).toBeGreaterThan(0);
    expect(rows.screening_findings).toHaveLength(findings.length);
    expect(rows.screening_evidence).toHaveLength(findings.flatMap((f) => f.evidenceIds).length);
  });

  it("keeps array order in sort_order and position", () => {
    const first = fixture[0]!;
    const evidence = rows.evidence.filter((r) => r.parcel_id === first.id);
    expect(evidence.map((r) => [r.id, r.sort_order])).toEqual(first.evidence.map((e, i) => [e.id, i]));
    const options = rows.options.filter((r) => r.parcel_id === first.id);
    expect(options.map((r) => [r.id, r.sort_order])).toEqual(first.options.map((o, i) => [o.id, i]));
    const option = first.options[0]!;
    const checks = rows.option_checks.filter((r) => r.option_id === option.id);
    expect(checks.map((r) => [r.criterion, r.position])).toEqual(option.checks.map((c, i) => [c.criterion, i]));
  });

  it("keeps nulls as null, never 0 or an empty string", () => {
    const noTitle = fixture.find((p) => p.titleStatus === null)!;
    expect(rows.parcels.find((r) => r.id === noTitle.id)!.title_status).toBeNull();
    const nullRating = rows.option_ratings.find((r) => r.value === null);
    expect(nullRating).toBeDefined();
    const noLocation: Parcel = { ...fixture[0]!, location: null };
    expect(toRows([noLocation]).parcels[0]).toMatchObject({ lat: null, lng: null });
  });

  it("keeps negative annual net costs (a net income)", () => {
    const negative = fixture.flatMap((p) => p.options).filter((o) => o.annualNetCostMyr !== null && o.annualNetCostMyr < 0);
    expect(negative.length).toBeGreaterThan(0);
    for (const option of negative) {
      expect(rows.options.find((r) => r.id === option.id)!.annual_net_cost_myr).toBe(option.annualNetCostMyr);
    }
  });

  it("does not mutate its input", () => {
    const copy = structuredClone(fixture);
    toRows(copy);
    expect(copy).toEqual(fixture);
  });
});
