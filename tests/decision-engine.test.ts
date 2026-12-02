import { describe, expect, expectTypeOf, it } from "vitest";
import { SCORING_CONFIG, type ScoringConfig } from "@/lib/config/scoring";
import {
  ADVISORY_NOTICE,
  evaluateGate1,
  evaluateGate2,
  evaluateGate3,
  scoreBand,
  type BlockedGate1Result,
  type NotAssessedGate2Result,
} from "@/lib/decision-engine";
import { DIMENSIONS, type Gate1Result, type Gate2Result, type LandOption } from "@/lib/types";
import { makeCheck, makeOption, makeRating, makeRatings } from "./helpers/builders";

// Ticket 5: Gates 1–3 (ARCHITECTURE.md §8.2, §8.3, §8.6, §12.1).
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
