import { describe, expect, expectTypeOf, it } from "vitest";
import { SCORING_CONFIG, type ScoringConfig } from "@/lib/config/scoring";
import {
  ADVISORY_NOTICE,
  assessOption,
  COST_BASIS_LABEL,
  evaluateGate1,
  evaluateGate2,
  evaluateGate3,
  recommendParcel,
  scoreBand,
  type BlockedGate1Result,
  type NotAssessedGate2Result,
} from "@/lib/decision-engine";
import {
  DIMENSIONS,
  PATHWAYS,
  type Dimension,
  type Gate1Result,
  type Gate2Result,
  type LandOption,
  type Parcel,
  type Rating,
} from "@/lib/types";
import { makeCheck, makeOption, makeParcel, makeRating, makeRatings } from "./helpers/builders";

// Ticket 5: Gates 1–3 (ARCHITECTURE.md §8.2, §8.3, §8.6, §12.1).
// Ticket 6: baseline comparison and recommendation (§8.4, §8.5, D10).
// Type-level assertions are enforced by `npm run typecheck`.

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

function gate2For(option: LandOption, config?: ScoringConfig): Gate2Result {
  return evaluateGate2(option, evaluateGate1(option), config);
}

describe("evaluateGate1", () => {
  it("is eligible when every check passes", () => {
    const result = evaluateGate1(makeOption({ checks: [makeCheck(), makeCheck({ criterion: "Zoning" })] }));
    expect(result.status).toBe("eligible");
    expect(result.blocking).toEqual([]);
    expect(result.checks).toHaveLength(2);
  });

  it("is restricted on any fail, with the fails as blocking", () => {
    const fail = makeCheck({ criterion: "Encroachment", status: "fail" });
    const unknown = makeCheck({ criterion: "Flood", status: "unknown" });
    const result = evaluateGate1(makeOption({ checks: [makeCheck(), unknown, fail] }));
    expect(result.status).toBe("restricted");
    expect(result.blocking).toEqual([fail]);
    expect(result.checks).toEqual([makeCheck(), unknown, fail]);
  });

  it("requires verification on any unknown, with the unknowns as blocking", () => {
    const a = makeCheck({ criterion: "Flood", status: "unknown" });
    const b = makeCheck({ criterion: "Heritage", status: "unknown" });
    const result = evaluateGate1(makeOption({ checks: [a, makeCheck(), b] }));
    expect(result.status).toBe("verification_required");
    expect(result.blocking).toEqual([a, b]);
  });

  it("treats not_applicable (with a reason) as non-blocking", () => {
    const na = makeCheck({ criterion: "Coastal reserve", status: "not_applicable", reason: "Inland site" });
    const result = evaluateGate1(makeOption({ checks: [makeCheck(), na] }));
    expect(result.status).toBe("eligible");
    expect(result.blocking).toEqual([]);
  });

  it("is eligible when every check is not_applicable", () => {
    const na = makeCheck({ status: "not_applicable", reason: "Inland site" });
    expect(evaluateGate1(makeOption({ checks: [na] })).status).toBe("eligible");
  });

  it("requires verification with zero checks", () => {
    const result = evaluateGate1(makeOption({ checks: [] }));
    expect(result.status).toBe("verification_required");
    expect(result.blocking).toEqual([]);
    expect(result.checks).toEqual([]);
  });

  it("does not mutate a frozen input and does not alias its checks array", () => {
    const option = deepFreeze(makeOption({ checks: [makeCheck({ status: "fail" })] }));
    const result = evaluateGate1(option);
    expect(result.checks).not.toBe(option.checks);
    expect(evaluateGate1(option)).toEqual(result);
  });
});

describe("evaluateGate2", () => {
  it("scores all 5s as 100, high", () => {
    const result = gate2For(makeOption({ ratings: makeRatings(5) }));
    expect(result).toMatchObject({ status: "complete", score: 100, band: "high" });
  });

  it("scores all 0s as 0, low", () => {
    const result = gate2For(makeOption({ ratings: makeRatings(0) }));
    expect(result).toMatchObject({ status: "complete", score: 0, band: "low" });
  });

  it("lists every contribution with weight, points, reason and evidence", () => {
    const result = gate2For(makeOption({ ratings: makeRatings(4) }));
    if (result.status !== "complete") throw new Error("expected complete");
    expect(result.contributions.map((c) => c.dimension)).toEqual([...DIMENSIONS]);
    for (const c of result.contributions) {
      expect(c.weight).toBe(SCORING_CONFIG.weights[c.dimension]);
      expect(c.rating).toBe(4);
      expect(c.points).toBe((c.weight * 4) / 5);
      expect(c.reason).toBe("Synthetic test rating");
      expect(c.evidenceIds).toEqual(["EV-TEST-1"]);
    }
    expect(result.score).toBe(80);
  });

  it("is incomplete with the missing dimensions and no score when a rating is null", () => {
    const ratings = makeRatings(5, { fiscalValue: makeRating(null), socialBenefit: makeRating(null) });
    const result = gate2For(makeOption({ ratings }));
    expect(result.status).toBe("incomplete");
    if (result.status !== "incomplete") return;
    expect(result.missing).toEqual(["fiscalValue", "socialBenefit"]);
    expect(result).not.toHaveProperty("score");
    expect(result).not.toHaveProperty("band");
    const fiscal = result.contributions.find((c) => c.dimension === "fiscalValue");
    expect(fiscal).toMatchObject({ rating: null, points: null });
  });

  it("treats a null rating as unknown, not as 0", () => {
    const withNull = gate2For(makeOption({ ratings: makeRatings(5, { readiness: makeRating(null) }) }));
    const withZero = gate2For(makeOption({ ratings: makeRatings(5, { readiness: makeRating(0) }) }));
    expect(withNull.status).toBe("incomplete");
    expect(withZero).toMatchObject({ status: "complete", score: 80 });
  });

  it("is not_assessed when Gate 1 fails, even with all 5s", () => {
    const option = makeOption({ ratings: makeRatings(5), checks: [makeCheck({ status: "fail" })] });
    const gate1 = evaluateGate1(option);
    expect(gate1.status).toBe("restricted");
    expect(evaluateGate2(option, gate1)).toEqual({ status: "not_assessed", reason: "gate1_not_eligible" });
  });

  it("is not_assessed when Gate 1 has an unknown", () => {
    const option = makeOption({ ratings: makeRatings(5), checks: [makeCheck({ status: "unknown" })] });
    expect(gate2For(option)).toEqual({ status: "not_assessed", reason: "gate1_not_eligible" });
  });

  it("is not_assessed with zero checks", () => {
    expect(gate2For(makeOption({ ratings: makeRatings(5), checks: [] })).status).toBe("not_assessed");
  });

  it("cannot be tricked into scoring by a forged eligible Gate 1 result", () => {
    const blocked = makeOption({ ratings: makeRatings(5), checks: [makeCheck({ status: "fail" })] });
    const forged: Gate1Result = { status: "eligible", blocking: [], checks: [] };
    expect(evaluateGate2(blocked, forged).status).toBe("not_assessed");
    const borrowed = evaluateGate1(makeOption());
    expect(evaluateGate2(blocked, borrowed).status).toBe("not_assessed");
  });

  it("uses an injected config", () => {
    const config: ScoringConfig = {
      ...SCORING_CONFIG,
      weights: { publicNeed: 20, fiscalValue: 20, readiness: 20, sustainability: 20, socialBenefit: 20 },
      bands: { high: 90, moderate: 60 },
    };
    const ratings = makeRatings(4, { publicNeed: makeRating(5) });
    expect(gate2For(makeOption({ ratings }), config)).toMatchObject({ score: 84, band: "moderate" });
  });

  it("throws rather than rounding when a config gives a non-integer score (D6)", () => {
    const config: ScoringConfig = {
      ...SCORING_CONFIG,
      version: "test-fractional",
      weights: { publicNeed: 21, fiscalValue: 20, readiness: 20, sustainability: 20, socialBenefit: 19 },
    };
    const ratings = makeRatings(0, { publicNeed: makeRating(1) });
    expect(() => gate2For(makeOption({ ratings }), config)).toThrow(/non-integer score/);
  });

  it("does not mutate a frozen input and is deterministic", () => {
    const option = deepFreeze(makeOption({ ratings: makeRatings(3, { readiness: makeRating(null) }) }));
    const first = gate2For(option);
    expect(gate2For(option)).toEqual(first);
    if (first.status !== "incomplete") throw new Error("expected incomplete");
    expect(first.contributions[0]?.evidenceIds).not.toBe(option.ratings.publicNeed.evidenceIds);
  });

  it("types a blocked Gate 1 result as not_assessed only (D8)", () => {
    const option = makeOption({ checks: [makeCheck({ status: "fail" })] });
    const gate1 = evaluateGate1(option);
    if (gate1.status === "eligible") throw new Error("expected blocked");
    const result = evaluateGate2(option, gate1);
    expectTypeOf(gate1).toExtend<BlockedGate1Result>();
    expectTypeOf(result).toEqualTypeOf<NotAssessedGate2Result>();
    // @ts-expect-error a blocked option has no score, so reading one does not compile.
    void result.score;
  });

  it("types an unnarrowed result so a score can only be read after checking it is complete", () => {
    const result = gate2For(makeOption());
    // @ts-expect-error score exists only on the complete variant.
    void result.score;
    if (result.status === "complete") expectTypeOf(result.score).toBeNumber();
  });
});

describe("scoreBand", () => {
  it.each([
    [49, "low"],
    [50, "moderate"],
    [74, "moderate"],
    [75, "high"],
    [0, "low"],
    [100, "high"],
  ] as const)("bands %i as %s", (score, band) => {
    expect(scoreBand(score)).toBe(band);
  });

  it("reaches the 49/50/74/75 boundaries through real ratings", () => {
    // publicNeed 25, fiscalValue 20, readiness 20, sustainability 20, socialBenefit 15.
    const cases: [Record<string, 0 | 1 | 2 | 3 | 4 | 5>, number, string][] = [
      [{ publicNeed: 5, fiscalValue: 3, readiness: 3, sustainability: 0, socialBenefit: 0 }, 49, "low"],
      [{ publicNeed: 2, fiscalValue: 4, readiness: 4, sustainability: 2, socialBenefit: 0 }, 50, "moderate"],
      [{ publicNeed: 5, fiscalValue: 4, readiness: 3, sustainability: 3, socialBenefit: 3 }, 74, "moderate"],
      [{ publicNeed: 4, fiscalValue: 4, readiness: 3, sustainability: 3, socialBenefit: 5 }, 75, "high"],
    ];
    for (const [values, score, band] of cases) {
      const ratings = makeRatings(0);
      for (const d of DIMENSIONS) ratings[d] = makeRating(values[d] ?? 0);
      expect(gate2For(makeOption({ ratings }))).toMatchObject({ status: "complete", score, band });
    }
  });

  it("uses injected bands", () => {
    const config: ScoringConfig = { ...SCORING_CONFIG, bands: { high: 90, moderate: 40 } };
    expect(scoreBand(89, config)).toBe("moderate");
    expect(scoreBand(39, config)).toBe("low");
    expect(scoreBand(90, config)).toBe("high");
  });
});

describe("evaluateGate3", () => {
  it("maps the responsibility fields and always attaches the advisory notice", () => {
    const option = makeOption({
      leadAgency: "Synthetic Lands Office",
      consultedAgencies: ["Synthetic Planning Dept"],
      requiredApprovals: ["Synthetic State Executive Council decision"],
      nextAction: "Commission a site survey",
      reviewDate: "2027-03-31",
    });
    expect(evaluateGate3(option)).toEqual({
      leadAgency: "Synthetic Lands Office",
      consultedAgencies: ["Synthetic Planning Dept"],
      requiredApprovals: ["Synthetic State Executive Council decision"],
      nextAction: "Commission a site survey",
      reviewDate: "2027-03-31",
      advisoryNotice: ADVISORY_NOTICE,
    });
  });

  it("keeps nulls and still attaches the notice, even for a blocked option", () => {
    const option = makeOption({ leadAgency: null, reviewDate: null, checks: [makeCheck({ status: "fail" })] });
    const result = evaluateGate3(option);
    expect(result.leadAgency).toBeNull();
    expect(result.reviewDate).toBeNull();
    expect(result.advisoryNotice).toBe(ADVISORY_NOTICE);
  });

  it("does not alias the input arrays", () => {
    const option = deepFreeze(makeOption({ consultedAgencies: ["A"], requiredApprovals: ["B"] }));
    const result = evaluateGate3(option);
    expect(result.consultedAgencies).not.toBe(option.consultedAgencies);
    expect(result.requiredApprovals).not.toBe(option.requiredApprovals);
  });

  it("uses no wording that implies approval or savings (§11)", () => {
    expect(ADVISORY_NOTICE).not.toMatch(/\bapproved\b|recommended action|savings|\blive\b/i);
    expect(ADVISORY_NOTICE.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Ticket 6: baseline comparison and recommendation
// ---------------------------------------------------------------------------

type Value = Rating["value"];

/**
 * Ratings in dimension order: publicNeed 25, fiscalValue 20, readiness 20,
 * sustainability 20, socialBenefit 15. Score = 5a + 4b + 4c + 4d + 3e.
 */
function ratingsOf(a: Value, b: Value, c: Value, d: Value, e: Value): Record<Dimension, Rating> {
  return {
    publicNeed: makeRating(a),
    fiscalValue: makeRating(b),
    readiness: makeRating(c),
    sustainability: makeRating(d),
    socialBenefit: makeRating(e),
  };
}

const failing = [
  makeCheck({
    criterion: "Encroachment",
    status: "fail",
    reason: "Structures on site",
  }),
];

/** Retain baseline scoring 60 (every rating 3). */
const retain = (overrides: Partial<LandOption> = {}) =>
  makeOption({ id: "OPT-RETAIN", pathway: "retain", ...overrides });
/** A repurpose option scoring 80 (every rating 4). */
const repurpose = (overrides: Partial<LandOption> = {}) =>
  makeOption({
    id: "OPT-REPURPOSE",
    pathway: "repurpose",
    ratings: makeRatings(4),
    ...overrides,
  });
const lease = (overrides: Partial<LandOption> = {}) =>
  makeOption({
    id: "OPT-LEASE",
    pathway: "lease_shared",
    ratings: makeRatings(4),
    ...overrides,
  });

const parcelWith = (...options: LandOption[]): Parcel => makeParcel({ options });

describe("assessOption", () => {
  it("runs Gates 1–3 and compares a non-retain option with the baseline", () => {
    const base = retain({
      risks: ["Building decays"],
      nonMonetisedImpacts: ["Site stays closed"],
    });
    const option = repurpose({
      capitalCostMyr: 2_000_000,
      annualNetCostMyr: -50_000,
      fundingStatus: "unconfirmed",
      risks: ["Funding gap"],
      nonMonetisedImpacts: ["Community space"],
    });
    const result = assessOption(option, base);
    expect(result.optionId).toBe("OPT-REPURPOSE");
    expect(result.pathway).toBe("repurpose");
    expect(result.gate1.status).toBe("eligible");
    expect(result.gate2).toMatchObject({ status: "complete", score: 80 });
    expect(result.gate3.advisoryNotice).toBe(ADVISORY_NOTICE);
    expect(result.vsBaseline).toEqual({
      baselineOptionId: "OPT-RETAIN",
      scoreDifference: 20,
      option: {
        optionId: "OPT-REPURPOSE",
        pathway: "repurpose",
        score: 80,
        capitalCostMyr: 2_000_000,
        annualNetCostMyr: -50_000,
        fundingStatus: "unconfirmed",
        risks: ["Funding gap"],
        nonMonetisedImpacts: ["Community space"],
      },
      baseline: {
        optionId: "OPT-RETAIN",
        pathway: "retain",
        score: 60,
        capitalCostMyr: 0,
        annualNetCostMyr: 10_000,
        fundingStatus: "not_required",
        risks: ["Building decays"],
        nonMonetisedImpacts: ["Site stays closed"],
      },
    });
  });

  it("has no comparison for the baseline itself or when there is no baseline", () => {
    const base = retain();
    expect(assessOption(base, base).vsBaseline).toBeNull();
    expect(assessOption(repurpose(), null).vsBaseline).toBeNull();
  });

  it("gives no score difference when the option is blocked at Gate 1, but still shows costs and risks", () => {
    const result = assessOption(
      repurpose({ checks: failing, ratings: makeRatings(5), risks: ["Legal"] }),
      retain(),
    );
    expect(result.gate2.status).toBe("not_assessed");
    expect(result.vsBaseline?.scoreDifference).toBeNull();
    expect(result.vsBaseline?.option.score).toBeNull();
    expect(result.vsBaseline?.option.risks).toEqual(["Legal"]);
    expect(result.vsBaseline?.baseline.score).toBe(60);
  });

  it("gives no score difference when either side is incomplete", () => {
    const incomplete = ratingsOf(4, 4, 4, null, 4);
    expect(assessOption(repurpose({ ratings: incomplete }), retain()).vsBaseline?.scoreDifference).toBeNull();
    const result = assessOption(repurpose(), retain({ ratings: incomplete }));
    expect(result.vsBaseline?.scoreDifference).toBeNull();
    expect(result.vsBaseline?.option.score).toBe(80);
    expect(result.vsBaseline?.baseline.score).toBeNull();
  });

  it("does not score a blocked baseline", () => {
    const result = assessOption(repurpose(), retain({ checks: failing, ratings: makeRatings(5) }));
    expect(result.vsBaseline?.baseline.score).toBeNull();
    expect(result.vsBaseline?.scoreDifference).toBeNull();
  });

  it("keeps a negative difference and uses an injected config", () => {
    const config: ScoringConfig = {
      ...SCORING_CONFIG,
      weights: {
        publicNeed: 20,
        fiscalValue: 20,
        readiness: 20,
        sustainability: 20,
        socialBenefit: 20,
      },
    };
    const result = assessOption(repurpose({ ratings: makeRatings(2) }), retain(), config);
    expect(result.vsBaseline?.option.score).toBe(40);
    expect(result.vsBaseline?.baseline.score).toBe(60);
    expect(result.vsBaseline?.scoreDifference).toBe(-20);
  });

  it("does not mutate a frozen input or alias its arrays", () => {
    const option = deepFreeze(repurpose({ risks: ["R"], nonMonetisedImpacts: ["N"] }));
    const base = deepFreeze(retain({ risks: ["BR"], nonMonetisedImpacts: ["BN"] }));
    const result = assessOption(option, base);
    expect(result.vsBaseline?.option.risks).not.toBe(option.risks);
    expect(result.vsBaseline?.option.nonMonetisedImpacts).not.toBe(option.nonMonetisedImpacts);
    expect(result.vsBaseline?.baseline.risks).not.toBe(base.risks);
    expect(result.vsBaseline?.baseline.nonMonetisedImpacts).not.toBe(base.nonMonetisedImpacts);
    expect(assessOption(option, base)).toEqual(result);
  });

  it("exports the indicative / modelled cost label", () => {
    expect(COST_BASIS_LABEL).toBe("Indicative / modelled");
  });
});

describe("recommendParcel", () => {
  it("suggests the single top option for review when nothing is flagged", () => {
    const result = recommendParcel(parcelWith(retain(), repurpose(), lease({ ratings: makeRatings(3) })));
    expect(result.parcelId).toBe("DL-TST-001");
    expect(result.outcome).toBe("repurpose");
    expect(result.suggestedOptionIds).toEqual(["OPT-REPURPOSE"]);
    expect(result.flags).toEqual([]);
    expect(result.blockingChecks).toEqual([]);
    expect(result.missingEvidence).toEqual([]);
    expect(result.assessments.map((a) => a.optionId)).toEqual(["OPT-RETAIN", "OPT-REPURPOSE", "OPT-LEASE"]);
    expect(result.scoringVersion).toBe(SCORING_CONFIG.version);
    expect(result.rationale).toEqual([
      "Option Repurpose suggested for review: highest complete score among eligible options (80, high). Not an approval.",
      "Option Retain: eligible for comparative appraisal; scores 60 (moderate).",
      "Option Repurpose: eligible for comparative appraisal; scores 80 (high), 20 points above retain (baseline).",
      "Option Lease / shared use: eligible for comparative appraisal; scores 60 (moderate), level with retain (baseline).",
    ]);
  });

  it("keeps strategic retention: retain on top gives outcome retain", () => {
    const result = recommendParcel(parcelWith(retain({ ratings: makeRatings(5) }), repurpose()));
    expect(result.outcome).toBe("retain");
    expect(result.suggestedOptionIds).toEqual(["OPT-RETAIN"]);
    expect(result.flags).toEqual([]);
    expect(result.rationale[0]).toBe(
      "Retain (status quo) has the highest complete score among eligible options (100, high); strategic retention is kept.",
    );
    expect(result.rationale).toContain(
      "Option Repurpose: eligible for comparative appraisal; scores 80 (high), 20 points below retain (baseline).",
    );
  });

  it("never auto-selects through a tie: both IDs suggested, outcome further_review", () => {
    const result = recommendParcel(parcelWith(retain(), repurpose(), lease()));
    expect(result.flags).toEqual(["tie"]);
    expect(result.outcome).toBe("further_review");
    expect(result.suggestedOptionIds).toEqual(["OPT-REPURPOSE", "OPT-LEASE"]);
    expect(result.rationale[0]).toBe("Further review: no option can be suggested yet.");
    expect(result.rationale).toContain(
      "Options Repurpose and Lease / shared use tie on 80; the engine does not choose between tied options.",
    );
  });

  it("lists a three-way tie in source order", () => {
    const result = recommendParcel(parcelWith(retain({ ratings: makeRatings(4) }), repurpose(), lease()));
    expect(result.suggestedOptionIds).toEqual(["OPT-RETAIN", "OPT-REPURPOSE", "OPT-LEASE"]);
    expect(result.outcome).toBe("further_review");
    expect(result.rationale).toContain(
      "Options Retain, Repurpose and Lease / shared use tie on 80; the engine does not choose between tied options.",
    );
  });

  it("does not let a blocked option with a higher raw rating win, or tie", () => {
    const result = recommendParcel(
      parcelWith(retain(), repurpose(), lease({ checks: failing, ratings: makeRatings(5) })),
    );
    expect(result.outcome).toBe("repurpose");
    expect(result.suggestedOptionIds).toEqual(["OPT-REPURPOSE"]);
    expect(result.flags).toEqual([]);
  });

  it("sends a parcel with no eligible option to further review with every blocking check", () => {
    const unknown = makeCheck({
      criterion: "Ownership",
      status: "unknown",
      reason: "No title record",
    });
    const result = recommendParcel(
      parcelWith(retain({ checks: [unknown] }), repurpose({ checks: failing }), lease({ checks: [] })),
    );
    expect(result.outcome).toBe("further_review");
    expect(result.flags).toEqual(["no_eligible_options"]);
    expect(result.suggestedOptionIds).toEqual([]);
    expect(result.blockingChecks).toEqual([
      { optionId: "OPT-RETAIN", check: unknown },
      { optionId: "OPT-REPURPOSE", check: failing[0] },
    ]);
    expect(result.assessments.every((a) => a.gate2.status === "not_assessed")).toBe(true);
    expect(result.rationale).toEqual([
      "Further review: no option can be suggested yet.",
      "Option Retain needs verification: Ownership = unknown — No title record",
      "Option Repurpose restricted: Encroachment = fail — Structures on site",
      "Option Lease / shared use needs verification: no Gate 1 checks recorded.",
      "No option passed Gate 1.",
    ]);
  });

  it("lists blocking checks for blocked options even when another option is eligible", () => {
    const result = recommendParcel(parcelWith(retain(), repurpose({ checks: failing })));
    expect(result.outcome).toBe("retain");
    expect(result.blockingChecks).toEqual([{ optionId: "OPT-REPURPOSE", check: failing[0] }]);
  });

  it("sends a parcel with missing evidence on an eligible option to further review, suggesting nothing", () => {
    const result = recommendParcel(
      parcelWith(
        retain({ ratings: makeRatings(5) }),
        repurpose({ ratings: ratingsOf(4, null, 4, null, 4) }),
        // A blocked option's unknown rating is not missing evidence: it is never scored.
        lease({ checks: failing, ratings: ratingsOf(null, 4, 4, 4, 4) }),
      ),
    );
    expect(result.outcome).toBe("further_review");
    expect(result.flags).toEqual(["missing_evidence"]);
    expect(result.suggestedOptionIds).toEqual([]);
    expect(result.missingEvidence).toEqual([
      { optionId: "OPT-REPURPOSE", dimension: "fiscalValue" },
      { optionId: "OPT-REPURPOSE", dimension: "sustainability" },
    ]);
    expect(result.rationale).toContain(
      "Option Repurpose cannot be scored: no rating for Fiscal value, Sustainability.",
    );
    expect(result.rationale).toContain(
      "Eligible options cannot be compared until missing ratings are recorded.",
    );
  });

  it("flags a top score of 49 as low, but not 50", () => {
    const low = recommendParcel(parcelWith(retain({ ratings: ratingsOf(5, 3, 3, 0, 0) })));
    expect(low.flags).toEqual(["low_score"]);
    expect(low.outcome).toBe("further_review");
    expect(low.suggestedOptionIds).toEqual(["OPT-RETAIN"]);
    expect(low.rationale).toContain("Top score 49 is below 50 (low).");

    const moderate = recommendParcel(parcelWith(retain({ ratings: ratingsOf(2, 4, 4, 2, 0) })));
    expect(moderate.flags).toEqual([]);
    expect(moderate.outcome).toBe("retain");
  });

  it("takes the low-score threshold from the config bands", () => {
    const config: ScoringConfig = {
      ...SCORING_CONFIG,
      version: "test-2",
      bands: { high: 90, moderate: 65 },
    };
    const result = recommendParcel(parcelWith(retain()), config);
    expect(result.flags).toEqual(["low_score"]);
    expect(result.scoringVersion).toBe("test-2");
    expect(result.rationale).toContain("Top score 60 is below 65 (low).");
  });

  describe("material trade-off (D10)", () => {
    // 25 + 20 + 20 + 20 + 3 = 88, but socialBenefit is 1.
    const weakSocial = (overrides: Partial<LandOption> = {}) =>
      repurpose({ ratings: ratingsOf(5, 5, 5, 5, 1), ...overrides });

    it("is raised when the top option rates ≤ 1 where the baseline rates ≥ 3", () => {
      const result = recommendParcel(parcelWith(retain(), weakSocial()));
      expect(result.flags).toEqual(["material_trade_off"]);
      expect(result.outcome).toBe("further_review");
      expect(result.suggestedOptionIds).toEqual(["OPT-REPURPOSE"]);
      expect(result.rationale).toContain(
        "Material trade-off: Option Repurpose rates 1 on Social benefit, where retain (baseline) rates 3.",
      );
    });

    it("is not raised when the top option rates 2, or the baseline rates 2", () => {
      expect(
        recommendParcel(parcelWith(retain(), repurpose({ ratings: ratingsOf(5, 5, 5, 5, 2) }))).flags,
      ).toEqual([]);
      const base = retain({ ratings: ratingsOf(3, 3, 3, 3, 2) });
      expect(recommendParcel(parcelWith(base, weakSocial())).flags).toEqual([]);
    });

    it("compares raw baseline ratings even when the baseline is blocked at Gate 1", () => {
      const result = recommendParcel(parcelWith(retain({ checks: failing }), weakSocial()));
      expect(result.flags).toEqual(["material_trade_off"]);
    });

    it("is never triggered by an unknown baseline rating", () => {
      const base = retain({
        checks: failing,
        ratings: ratingsOf(3, 3, 3, 3, null),
      });
      const result = recommendParcel(parcelWith(base, weakSocial()));
      expect(result.flags).toEqual([]);
      expect(result.outcome).toBe("repurpose");
    });

    it("is checked for every top option in a tie", () => {
      const result = recommendParcel(
        parcelWith(retain(), weakSocial(), lease({ ratings: ratingsOf(5, 5, 5, 5, 1) })),
      );
      expect(result.flags).toEqual(["tie", "material_trade_off"]);
      expect(result.rationale.filter((r) => r.startsWith("Material trade-off"))).toHaveLength(2);
    });

    it("only checks top options", () => {
      const result = recommendParcel(
        parcelWith(retain(), repurpose(), lease({ ratings: ratingsOf(4, 4, 4, 4, 0) })),
      );
      expect(result.flags).toEqual([]);
      expect(result.outcome).toBe("repurpose");
    });

    it("uses the thresholds from the config", () => {
      const config: ScoringConfig = {
        ...SCORING_CONFIG,
        materialTradeOff: { topMax: 0, baselineMin: 3 },
      };
      expect(recommendParcel(parcelWith(retain(), weakSocial()), config).flags).toEqual([]);
    });
  });

  it("flags no_baseline and goes to further review when there is no retain option", () => {
    const result = recommendParcel(parcelWith(repurpose(), lease({ ratings: makeRatings(3) })));
    expect(result.flags).toEqual(["no_baseline"]);
    expect(result.outcome).toBe("further_review");
    expect(result.suggestedOptionIds).toEqual(["OPT-REPURPOSE"]);
    expect(result.assessments.every((a) => a.vsBaseline === null)).toBe(true);
    expect(result.rationale).toContain("No retain option to compare against.");
  });

  it("adds no_baseline alongside other flags", () => {
    const result = recommendParcel(parcelWith(repurpose({ checks: failing })));
    expect(result.flags).toEqual(["no_eligible_options", "no_baseline"]);
  });

  it("uses the first retain option as the baseline and names same-pathway options by ID", () => {
    const second = retain({ id: "OPT-RETAIN-2", ratings: makeRatings(4) });
    const result = recommendParcel(parcelWith(retain(), second));
    expect(result.assessments[0]!.vsBaseline).toBeNull();
    expect(result.assessments[1]!.vsBaseline).toMatchObject({
      baselineOptionId: "OPT-RETAIN",
      scoreDifference: 20,
    });
    expect(result.outcome).toBe("retain");
    expect(result.suggestedOptionIds).toEqual(["OPT-RETAIN-2"]);
    expect(result.rationale[0]).toContain("strategic retention");
    expect(result.rationale).toContain(
      "Option Retain (OPT-RETAIN-2): eligible for comparative appraisal; scores 80 (high), 20 points above retain (baseline).",
    );
  });

  it("is deterministic and does not mutate a frozen input", () => {
    const parcel = deepFreeze(
      parcelWith(
        retain(),
        repurpose(),
        lease({ checks: failing }),
        makeOption({
          id: "OPT-DISPOSAL",
          pathway: "consider_disposal",
          ratings: ratingsOf(4, null, 4, 4, 4),
        }),
      ),
    );
    const snapshot = JSON.stringify(parcel);
    const first = recommendParcel(parcel);
    const second = recommendParcel(parcel);
    expect(second).toEqual(first);
    expect(JSON.stringify(parcel)).toBe(snapshot);
  });

  it("never outputs an approved state or approval wording", () => {
    const parcels = [
      parcelWith(retain(), repurpose()),
      parcelWith(retain(), repurpose(), lease()),
      parcelWith(retain({ ratings: makeRatings(5) })),
      parcelWith(repurpose({ checks: failing })),
      parcelWith(retain(), repurpose({ ratings: ratingsOf(5, 5, 5, 5, 1) })),
    ];
    for (const parcel of parcels) {
      const result = recommendParcel(parcel);
      expect([...PATHWAYS, "further_review"]).toContain(result.outcome);
      for (const line of result.rationale) {
        expect(line).not.toMatch(/\bapproved\b|recommended action|savings|\blive\b/i);
      }
    }
  });
});
