import { describe, expect, expectTypeOf, it } from "vitest";
import { SCORING_CONFIG, type ScoringConfig } from "@/lib/config/scoring";
import {
  APPROVAL_STATUSES,
  DIMENSIONS,
  PATHWAYS,
  type ApprovalStatus,
  type Dimension,
  type Outcome,
  type Pathway,
} from "@/lib/types";
import { makeOption, makeParcel, makeRatings } from "./helpers/builders";

// Ticket 2 acceptance criteria. The type-level assertions (expectTypeOf and
// the expect-error directives) are enforced by `npm run typecheck`; the
// runtime assertions run under `npm test`.

describe("SCORING_CONFIG", () => {
  it("weights sum to 100", () => {
    const total = Object.values(SCORING_CONFIG.weights).reduce((sum, w) => sum + w, 0);
    expect(total).toBe(100);
  });

  it("has a positive weight for every Dimension and no extra keys", () => {
    expect(Object.keys(SCORING_CONFIG.weights).sort()).toEqual([...DIMENSIONS].sort());
    for (const d of DIMENSIONS) {
      expect(SCORING_CONFIG.weights[d]).toBeGreaterThan(0);
    }
    expectTypeOf(SCORING_CONFIG.weights).toExtend<Record<Dimension, number>>();
  });

  it("gives an integer contribution for every weight and rating (D6)", () => {
    for (const d of DIMENSIONS) {
      for (let r = 0; r <= SCORING_CONFIG.ratingMax; r++) {
        expect(Number.isInteger((SCORING_CONFIG.weights[d] * r) / SCORING_CONFIG.ratingMax)).toBe(true);
      }
    }
  });

  it("has ordered bands within 0–100", () => {
    const { high, moderate } = SCORING_CONFIG.bands;
    expect(moderate).toBeGreaterThan(0);
    expect(high).toBeGreaterThan(moderate);
    expect(high).toBeLessThanOrEqual(100);
  });

  it("holds the confirmed material trade-off thresholds (D10)", () => {
    expect(SCORING_CONFIG.materialTradeOff).toEqual({ topMax: 1, baselineMin: 3 });
  });

  it("is versioned and marked illustrative", () => {
    expect(SCORING_CONFIG.version).toBe("2026-12-demo-1");
    expect(SCORING_CONFIG.status).toBe("illustrative, unvalidated");
    expectTypeOf(SCORING_CONFIG).toExtend<ScoringConfig>();
  });
});

describe("Pathway and outcomes (D7)", () => {
  it("does not accept further_review as an input Pathway", () => {
    expect(PATHWAYS).not.toContain("further_review");
    expect([...PATHWAYS].sort()).toEqual(["consider_disposal", "lease_shared", "repurpose", "retain"]);
    expectTypeOf<"further_review">().not.toExtend<Pathway>();
    // @ts-expect-error further_review is an output only
    makeOption({ pathway: "further_review" });
  });

  it("allows further_review as an outcome", () => {
    expectTypeOf<"further_review">().toExtend<Outcome>();
  });
});

describe("ApprovalStatus (D7)", () => {
  it("has exactly the four confirmed values and no approved", () => {
    expect([...APPROVAL_STATUSES]).toEqual(["not_started", "in_consultation", "pending_approval", "on_hold"]);
    expect(APPROVAL_STATUSES).not.toContain("approved");
    expectTypeOf<"approved">().not.toExtend<ApprovalStatus>();
    // @ts-expect-error there is no approved status
    const status: ApprovalStatus = "approved";
    expect(status).toBe("approved");
  });
});

describe("test builders", () => {
  it("makeParcel builds a synthetic parcel with a retain baseline", () => {
    const parcel = makeParcel();
    expect(parcel.options.map((o) => o.pathway)).toEqual(["retain"]);
    expect(parcel.evidence.every((e) => e.synthetic)).toBe(true);
  });

  it("makeOption rates every dimension and applies overrides", () => {
    const option = makeOption({ id: "OPT-X", ratings: makeRatings(5) });
    expect(option.id).toBe("OPT-X");
    expect(Object.keys(option.ratings).sort()).toEqual([...DIMENSIONS].sort());
    expect(Object.values(option.ratings).every((r) => r.value === 5)).toBe(true);
  });

  it("returns fresh objects each time", () => {
    const a = makeParcel();
    a.options[0]!.risks.push("mutated");
    expect(makeParcel().options[0]!.risks).toEqual([]);
  });
});
