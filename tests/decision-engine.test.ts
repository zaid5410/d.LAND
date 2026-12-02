import { describe, expect, expectTypeOf, it } from "vitest";
import { SCORING_CONFIG, type ScoringConfig } from "@/lib/config/scoring";
import {
  evaluateGate1,
  evaluateGate2,
  evaluateGate3,
  GATE3_ADVISORY_NOTICE,
  scoreBand,
  type BlockedGate1,
  type EligibleGate1,
  type Gate2Assessed,
  type Gate2NotAssessed,
} from "@/lib/decision-engine";
import type { Dimension, Gate2Result, LandOption, Rating } from "@/lib/types";
import { DIMENSIONS } from "@/lib/types";
import { makeCheck, makeOption, makeRating, makeRatings } from "./helpers/builders";

// Ticket 5: Gates 1–3 and scoreBand() (ARCHITECTURE.md §8.2, §8.3, §8.6, D6,
// D8). The §12.1 rows for Gates 1–3 are marked "§12.1" below. The type-level
// assertions are enforced by `npm run typecheck`.

/** Runs Gate 1 then Gate 2, the way the engine chains them. */
function gate2For(option: LandOption, config?: ScoringConfig): Gate2Result {
  return evaluateGate2(option, evaluateGate1(option), config);
}

/** An eligible option rated per dimension. */
function ratedOption(values: Record<Dimension, Rating["value"]>): LandOption {
  const ratings = Object.fromEntries(
    DIMENSIONS.map((d) => [d, makeRating(values[d])]),
  ) as Record<Dimension, Rating>;
  return makeOption({ ratings });
}

/** Recursively freezes a value, so any mutation by the engine throws. */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

describe("evaluateGate1", () => {
  it("is eligible when every check passes", () => {
    const result = evaluateGate1(makeOption({ checks: [makeCheck(), makeCheck({ criterion: "Zoning" })] }));
    expect(result.status).toBe("eligible");
    expect(result.blocking).toEqual([]);
    expect(result.checks).toHaveLength(2);
  });

  it("§12.1 Gate 1 fail: restricted, with the fails as blocking", () => {
    const fail = makeCheck({ criterion: "Rights and encroachment", status: "fail", reason: "Encroached" });
    const unknown = makeCheck({ criterion: "Environmental constraints", status: "unknown" });
    const result = evaluateGate1(makeOption({ checks: [makeCheck(), unknown, fail] }));
    expect(result.status).toBe("restricted");
    // A fail outranks an unknown; only the fails are blocking.
    expect(result.blocking).toEqual([fail]);
    expect(result.checks).toEqual([makeCheck(), unknown, fail]);
  });

  it("§12.1 Gate 1 unknown: verification_required, with the unknowns as blocking", () => {
    const unknown = makeCheck({ criterion: "Ownership", status: "unknown" });
    const result = evaluateGate1(makeOption({ checks: [makeCheck(), unknown] }));
    expect(result.status).toBe("verification_required");
    expect(result.blocking).toEqual([unknown]);
  });

  it("§12.1 not_applicable with a reason is non-blocking", () => {
    const na = makeCheck({ criterion: "Environmental constraints", status: "not_applicable", reason: "No river" });
    const result = evaluateGate1(makeOption({ checks: [makeCheck(), na] }));
    expect(result.status).toBe("eligible");
    expect(result.blocking).toEqual([]);
    expect(result.checks).toEqual([makeCheck(), na]);
  });

  it("is eligible when every check is not_applicable", () => {
    const na = makeCheck({ status: "not_applicable", reason: "Not relevant here" });
    expect(evaluateGate1(makeOption({ checks: [na] })).status).toBe("eligible");
  });

  it("§12.1 zero checks: verification_required", () => {
    const result = evaluateGate1(makeOption({ checks: [] }));
    expect(result.status).toBe("verification_required");
    expect(result.blocking).toEqual([]);
    expect(result.checks).toEqual([]);
  });

  it("carries every check with its evidence, in input order", () => {
    const checks = [
      makeCheck({ criterion: "A", evidenceIds: ["EV-1"] }),
      makeCheck({ criterion: "B", status: "fail", evidenceIds: ["EV-2", "EV-3"] }),
      makeCheck({ criterion: "C", status: "unknown", evidenceIds: [] }),
    ];
    expect(evaluateGate1(makeOption({ checks })).checks).toEqual(checks);
  });
});

describe("evaluateGate2", () => {
  it("§12.1 all five ratings = 5: score 100, band high", () => {
    const result = gate2For(makeOption({ ratings: makeRatings(5) }));
    expect(result).toMatchObject({ status: "complete", score: 100, band: "high" });
  });

  it("§12.1 all five ratings = 0: score 0, band low", () => {
    const result = gate2For(makeOption({ ratings: makeRatings(0) }));
    expect(result).toMatchObject({ status: "complete", score: 0, band: "low" });
  });

  it("gives one contribution per dimension: weight × rating / 5, with reason and evidence", () => {
    const ratings = makeRatings(4, {
      publicNeed: makeRating(2, { reason: "Low demand", evidenceIds: ["EV-9"] }),
    });
    const result = gate2For(makeOption({ ratings }));
    if (result.status !== "complete") throw new Error(`expected complete, got ${result.status}`);
    expect(result.contributions.map((c) => c.dimension)).toEqual([...DIMENSIONS]);
    expect(result.contributions[0]).toEqual({
      dimension: "publicNeed",
      weight: 25,
      rating: 2,
      points: 10,
      reason: "Low demand",
      evidenceIds: ["EV-9"],
    });
    expect(result.contributions.map((c) => c.points)).toEqual([10, 16, 16, 16, 12]);
    expect(result.score).toBe(70);
    expect(result.band).toBe("moderate");
  });

  it("§12.1 any rating null: incomplete, no score, missing dimension listed", () => {
    const ratings = makeRatings(5, { sustainability: makeRating(null), socialBenefit: makeRating(null) });
    const result = gate2For(makeOption({ ratings }));
    expect(result.status).toBe("incomplete");
    if (result.status !== "incomplete") return;
    expect(result.missing).toEqual(["sustainability", "socialBenefit"]);
    expect(result).not.toHaveProperty("score");
    expect(result).not.toHaveProperty("band");
    // Known dimensions still show their points; unknown ones show null, never 0.
    expect(result.contributions.map((c) => c.points)).toEqual([25, 20, 20, null, null]);
  });

  it("treats a rating of 0 as known, not missing", () => {
    const result = gate2For(makeOption({ ratings: makeRatings(5, { readiness: makeRating(0) }) }));
    expect(result).toMatchObject({ status: "complete", score: 80 });
  });

  it("§12.1 Gate 1 fail with all ratings 5: not_assessed, no score", () => {
    const option = makeOption({ ratings: makeRatings(5), checks: [makeCheck({ status: "fail" })] });
    const gate1 = evaluateGate1(option);
    expect(gate1.status).toBe("restricted");
    expect(evaluateGate2(option, gate1)).toEqual({ status: "not_assessed", reason: "gate1_not_eligible" });
  });

  it("§12.1 Gate 1 unknown and zero checks: not_assessed", () => {
    const unknown = makeOption({ ratings: makeRatings(5), checks: [makeCheck({ status: "unknown" })] });
    const unchecked = makeOption({ ratings: makeRatings(5), checks: [] });
    expect(gate2For(unknown).status).toBe("not_assessed");
    expect(gate2For(unchecked).status).toBe("not_assessed");
  });

  it("refuses a Gate 1 result that does not belong to the option (D8)", () => {
    const restricted = makeOption({ ratings: makeRatings(5), checks: [makeCheck({ status: "fail" })] });
    const forged: EligibleGate1 = { status: "eligible", blocking: [], checks: [] };
    expect(() => evaluateGate2(restricted, forged)).toThrow(/says "eligible" but the option is "restricted"/);
  });

  it.each([
    [49, { publicNeed: 5, fiscalValue: 3, readiness: 0, sustainability: 0, socialBenefit: 4 }, "low"],
    [50, { publicNeed: 2, fiscalValue: 5, readiness: 5, sustainability: 0, socialBenefit: 0 }, "moderate"],
    [74, { publicNeed: 5, fiscalValue: 5, readiness: 5, sustainability: 0, socialBenefit: 3 }, "moderate"],
    [75, { publicNeed: 0, fiscalValue: 5, readiness: 5, sustainability: 5, socialBenefit: 5 }, "high"],
  ] as const)("§12.1 band boundary: score %i is %s", (score, values, band) => {
    expect(gate2For(ratedOption(values))).toMatchObject({ status: "complete", score, band });
  });

  it("produces an integer score for every combination of ratings 0–5 (D6)", () => {
    // Weights 25/20/20/20/15 give 5r, 4r, 4r, 4r, 3r per dimension.
    const values = [0, 1, 2, 3, 4, 5] as const;
    for (const a of values)
      for (const b of values)
        for (const c of values) {
          const result = gate2For(
            ratedOption({ publicNeed: a, fiscalValue: b, readiness: c, sustainability: a, socialBenefit: b }),
          );
          if (result.status !== "complete") throw new Error("expected complete");
          expect(Number.isInteger(result.score)).toBe(true);
          expect(result.score).toBe(5 * a + 4 * b + 4 * c + 4 * a + 3 * b);
        }
  });

  it("uses an injected config for weights and bands", () => {
    const config: ScoringConfig = {
      ...SCORING_CONFIG,
      version: "test-equal-weights",
      weights: { publicNeed: 20, fiscalValue: 20, readiness: 20, sustainability: 20, socialBenefit: 20 },
      bands: { high: 90, moderate: 30 },
    };
    const result = gate2For(makeOption({ ratings: makeRatings(4) }), config);
    expect(result).toMatchObject({ status: "complete", score: 80, band: "moderate" });
  });

  it("throws when a config would give a non-integer score (D6)", () => {
    const config: ScoringConfig = {
      ...SCORING_CONFIG,
      version: "test-fractional",
      weights: { publicNeed: 26, fiscalValue: 19, readiness: 20, sustainability: 20, socialBenefit: 15 },
    };
    const option = ratedOption({ publicNeed: 1, fiscalValue: 0, readiness: 0, sustainability: 0, socialBenefit: 0 });
    expect(() => gate2For(option, config)).toThrow(/test-fractional.*non-integer score \(5\.2\)/);
  });
});

describe("scoreBand", () => {
  it.each([
    [0, "low"],
    [49, "low"],
    [50, "moderate"],
    [74, "moderate"],
    [75, "high"],
    [100, "high"],
  ] as const)("§12.1 %i → %s", (score, band) => {
    expect(scoreBand(score)).toBe(band);
  });

  it("uses an injected config's bands", () => {
    const config: ScoringConfig = { ...SCORING_CONFIG, bands: { high: 80, moderate: 40 } };
    expect(scoreBand(79, config)).toBe("moderate");
    expect(scoreBand(80, config)).toBe("high");
    expect(scoreBand(39, config)).toBe("low");
  });
});

describe("evaluateGate3", () => {
  it("maps the responsibility fields and attaches the advisory notice", () => {
    const option = makeOption({
      leadAgency: "Synthetic Lands Office",
      consultedAgencies: ["Synthetic Council", "Synthetic Drainage Dept"],
      requiredApprovals: ["Synthetic planning permission"],
      nextAction: "Commission a site survey",
      reviewDate: "2027-03-31",
    });
    expect(evaluateGate3(option)).toEqual({
      leadAgency: "Synthetic Lands Office",
      consultedAgencies: ["Synthetic Council", "Synthetic Drainage Dept"],
      requiredApprovals: ["Synthetic planning permission"],
      nextAction: "Commission a site survey",
      reviewDate: "2027-03-31",
      advisoryNotice: GATE3_ADVISORY_NOTICE,
    });
  });

  it("always attaches the notice, also with no lead agency, approvals or review date", () => {
    const result = evaluateGate3(
      makeOption({ leadAgency: null, consultedAgencies: [], requiredApprovals: [], reviewDate: null }),
    );
    expect(result.advisoryNotice).toBe(GATE3_ADVISORY_NOTICE);
    expect(result).toMatchObject({ leadAgency: null, reviewDate: null, requiredApprovals: [] });
  });

  it("attaches the notice unconditionally, also to a restricted option", () => {
    const restricted = makeOption({ checks: [makeCheck({ status: "fail" })] });
    expect(evaluateGate3(restricted).advisoryNotice).toBe(GATE3_ADVISORY_NOTICE);
  });

  it("states that the result is advisory and uses no approval wording (§11)", () => {
    expect(GATE3_ADVISORY_NOTICE).toMatch(/advisory/i);
    expect(GATE3_ADVISORY_NOTICE).toMatch(/outside d\.LAND/);
    expect(GATE3_ADVISORY_NOTICE).not.toMatch(/\bapproved\b|recommended action|savings|\blive\b/i);
  });
});

describe("purity", () => {
  it("does not mutate a frozen input and gives deep-equal output on repeat calls", () => {
    const option = deepFreeze(
      makeOption({
        checks: [makeCheck(), makeCheck({ status: "not_applicable", reason: "n/a" })],
        ratings: makeRatings(4),
        consultedAgencies: ["Synthetic Council"],
        requiredApprovals: ["Synthetic permit"],
      }),
    );
    const run = () => {
      const gate1 = evaluateGate1(option);
      return { gate1, gate2: evaluateGate2(option, gate1), gate3: evaluateGate3(option) };
    };
    expect(run()).toEqual(run());
  });

  it("returns arrays that are not shared with the input", () => {
    const option = makeOption({ consultedAgencies: ["A"], requiredApprovals: ["B"] });
    const gate1 = evaluateGate1(option);
    const gate2 = evaluateGate2(option, gate1);
    const gate3 = evaluateGate3(option);

    gate1.checks[0]!.evidenceIds.push("EV-MUTATED");
    gate3.consultedAgencies.push("C");
    gate3.requiredApprovals.push("D");
    if (gate2.status === "complete") gate2.contributions[0]!.evidenceIds.push("EV-MUTATED");

    expect(option.checks[0]!.evidenceIds).toEqual(["EV-TEST-1"]);
    expect(option.ratings.publicNeed.evidenceIds).toEqual(["EV-TEST-1"]);
    expect(option.consultedAgencies).toEqual(["A"]);
    expect(option.requiredApprovals).toEqual(["B"]);
  });
});

describe("types (D8: no score for a non-eligible option)", () => {
  it("only the complete variant of Gate2Result carries a score", () => {
    const result = gate2For(makeOption()) as Gate2Result;
    // @ts-expect-error a score cannot be read before narrowing to `complete`
    void result.score;
    if (result.status === "complete") expectTypeOf(result.score).toEqualTypeOf<number>();
    expect(result.status).toBe("complete");
  });

  it("a blocked Gate 1 result can only produce not_assessed", () => {
    const option = makeOption({ checks: [makeCheck({ status: "unknown" })] });
    const gate1 = evaluateGate1(option);
    if (gate1.status === "eligible") throw new Error("expected a blocked option");
    const blocked: BlockedGate1 = { ...gate1, status: gate1.status };
    const result = evaluateGate2(option, blocked);
    expectTypeOf(result).toEqualTypeOf<Gate2NotAssessed>();
    // @ts-expect-error not_assessed has no score
    void result.score;
    expect(result.status).toBe("not_assessed");
  });

  it("an eligible Gate 1 result produces complete or incomplete, never not_assessed", () => {
    const option = makeOption();
    const gate1 = evaluateGate1(option);
    if (gate1.status !== "eligible") throw new Error("expected an eligible option");
    const eligible: EligibleGate1 = { ...gate1, status: gate1.status };
    expectTypeOf(evaluateGate2(option, eligible)).toEqualTypeOf<Gate2Assessed>();
  });
});
