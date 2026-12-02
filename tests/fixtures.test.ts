import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import { evaluateGate1 } from "@/lib/decision-engine";
import type { Dimension, Parcel } from "@/lib/types";
import { DIMENSIONS } from "@/lib/types";
import { MALAYSIA_BOUNDS, validateParcels } from "@/lib/validation";

// Ticket 3: the synthetic seed data (ARCHITECTURE.md §9.1).
//
// Until the decision engine is complete (ticket 6), most required cases are
// checked against the data directly. The checks that need the engine are
// listed as `it.todo` and are switched on as those tickets land (ticket 5's
// Gate 1 checks are on). Ticket 6 is not done until every required case below
// is found from the engine's output.

// validateParcels() types the data (JSON imports widen "retain" to string).
const validation = validateParcels(parcelsJson);
if (!validation.ok) {
  throw new Error(`data/parcels.json is invalid:\n${JSON.stringify(validation.issues, null, 2)}`);
}
const parcels: Parcel[] = validation.data;

const WEIGHTS: Record<Dimension, number> = {
  publicNeed: 25,
  fiscalValue: 20,
  readiness: 20,
  sustainability: 20,
  socialBenefit: 15,
};

const options = parcels.flatMap((p) => p.options.map((o) => ({ parcel: p, option: o })));

type Option = Parcel["options"][number];

/** Weighted rating total, ignoring Gate 1 and treating unknown as 0. Test-only. */
const rawTotal = (o: Option) =>
  DIMENSIONS.reduce((sum, d) => sum + ((o.ratings[d].value ?? 0) * WEIGHTS[d]) / 5, 0);

/**
 * Options that would pass Gate 1 and get a complete Gate 2 score (§8.2–8.3):
 * at least one check, none fail or unknown, and no null rating. A stand-in
 * until the engine exists; ticket 6 replaces these checks with engine output.
 */
const fullyScored = (p: Parcel) =>
  p.options.filter(
    (o) =>
      o.checks.length > 0 &&
      o.checks.every((c) => c.status === "pass" || c.status === "not_applicable") &&
      DIMENSIONS.every((d) => o.ratings[d].value !== null),
  );

/** Fully scored options sharing the highest total. */
const topOptions = (p: Parcel) => {
  const scored = fullyScored(p);
  if (scored.length === 0) return [];
  const best = Math.max(...scored.map(rawTotal));
  return scored.filter((o) => rawTotal(o) === best);
};

describe("data/parcels.json: shape and labelling", () => {
  it("passes validateParcels() with no issues and no warnings", () => {
    expect(validation.ok && validation.warnings).toEqual([]);
  });

  it("has 12 parcels with unique synthetic IDs", () => {
    expect(parcels).toHaveLength(12);
    const ids = parcels.map((p) => p.id);
    expect(new Set(ids).size).toBe(12);
    for (const id of ids) expect(id).toMatch(/^DL-[A-Z]{3}-\d{3}$/);
  });

  it("marks every evidence record synthetic", () => {
    for (const p of parcels) {
      expect(p.evidence.length).toBeGreaterThan(0);
      for (const e of p.evidence) expect(e.synthetic).toBe(true);
    }
  });

  it("gives every parcel exactly one retain option (the baseline)", () => {
    for (const p of parcels) {
      expect(p.options.filter((o) => o.pathway === "retain"), p.id).toHaveLength(1);
    }
  });

  it("uses option and evidence IDs that are unique within their parcel and resolve", () => {
    for (const p of parcels) {
      const evidenceIds = p.evidence.map((e) => e.id);
      expect(new Set(evidenceIds).size, p.id).toBe(evidenceIds.length);
      const optionIds = p.options.map((o) => o.id);
      expect(new Set(optionIds).size, p.id).toBe(optionIds.length);
      for (const o of p.options) {
        expect(Object.keys(o.ratings).sort(), o.id).toEqual([...DIMENSIONS].sort());
        const refs = [
          ...o.checks.flatMap((c) => c.evidenceIds),
          ...Object.values(o.ratings).flatMap((r) => r.evidenceIds),
        ];
        for (const ref of refs) expect(evidenceIds, `${o.id} → ${ref}`).toContain(ref);
      }
    }
  });

  it("uses only rounded, illustrative coordinates inside Malaysia", () => {
    for (const p of parcels) {
      if (p.location === null) continue;
      const { lat, lng } = p.location;
      // One decimal place (about 11 km): illustrative, never an exact site.
      expect(Math.round(lat * 10) / 10, p.id).toBe(lat);
      expect(Math.round(lng * 10) / 10, p.id).toBe(lng);
      expect(lat, p.id).toBeGreaterThanOrEqual(MALAYSIA_BOUNDS.minLat);
      expect(lat, p.id).toBeLessThanOrEqual(MALAYSIA_BOUNDS.maxLat);
      expect(lng, p.id).toBeGreaterThanOrEqual(MALAYSIA_BOUNDS.minLng);
      expect(lng, p.id).toBeLessThanOrEqual(MALAYSIA_BOUNDS.maxLng);
    }
  });

  it("includes a parcel with no location and one with no holding cost", () => {
    expect(parcels.some((p) => p.location === null)).toBe(true);
    expect(parcels.some((p) => p.annualHoldingCostMyr === null)).toBe(true);
  });
});

describe("data/parcels.json: required cases visible in the data (§9.1)", () => {
  it("community space: a repurpose option with a strong social benefit rating", () => {
    expect(
      options.some(
        ({ option }) => option.pathway === "repurpose" && (option.ratings.socialBenefit.value ?? 0) >= 4,
      ),
    ).toBe(true);
  });

  it("green space: a repurpose option with a high sustainability rating and recorded flood uncertainty", () => {
    expect(
      options.some(
        ({ option }) =>
          option.pathway === "repurpose" &&
          (option.ratings.sustainability.value ?? 0) >= 4 &&
          /flood/i.test(option.ratings.sustainability.reason),
      ),
    ).toBe(true);
  });

  it("housing / encroachment: an option failing or unknown on rights and encroachment", () => {
    expect(
      options.some(({ option }) =>
        option.checks.some(
          (c) => /encroachment/i.test(c.criterion) && (c.status === "fail" || c.status === "unknown"),
        ),
      ),
    ).toBe(true);
  });

  it("legal fail: at least one option with a failing check", () => {
    expect(options.some(({ option }) => option.checks.some((c) => c.status === "fail"))).toBe(true);
  });

  it("unknown title: titleStatus null with an unknown ownership check", () => {
    expect(
      parcels.some(
        (p) =>
          p.titleStatus === null &&
          p.options.some((o) =>
            o.checks.some((c) => /ownership|title/i.test(c.criterion) && c.status === "unknown"),
          ),
      ),
    ).toBe(true);
  });

  it("flood-risk uncertainty: a null sustainability rating or an unknown environmental check", () => {
    expect(
      options.some(
        ({ option }) =>
          option.ratings.sustainability.value === null ||
          option.checks.some((c) => /environment/i.test(c.criterion) && c.status === "unknown"),
      ),
    ).toBe(true);
  });

  it("favourable score blocked by law: DL-WPK-002's highest-rated option has a failing check", () => {
    // Raw weighted rating total, ignoring Gate 1. The engine never shows this
    // number for a restricted option; it is used here only to find the option.
    const parcel = parcels.find((p) => p.id === "DL-WPK-002");
    expect(parcel).toBeDefined();
    const highest = [...parcel!.options].sort((a, b) => rawTotal(b) - rawTotal(a))[0]!;
    expect(highest.checks.some((c) => c.status === "fail")).toBe(true);
  });

  it("complete competing options: a parcel with two or more eligible, fully scored options", () => {
    expect(parcels.some((p) => fullyScored(p).length >= 2)).toBe(true);
  });

  it("tie: a parcel whose two top eligible options have equal scores", () => {
    expect(parcels.some((p) => topOptions(p).length >= 2)).toBe(true);
  });

  it("strategic retention: a parcel whose single top eligible option is retain", () => {
    expect(
      parcels.some((p) => {
        const top = topOptions(p);
        return top.length === 1 && top[0]!.pathway === "retain" && rawTotal(top[0]!) >= 50;
      }),
    ).toBe(true);
  });
});

describe("data/parcels.json: checks switched on by later tickets", () => {
  // Ticket 5
  const gate1 = (parcelId: string, optionId: string) => {
    const option = parcels.find((p) => p.id === parcelId)?.options.find((o) => o.id === optionId);
    if (!option) throw new Error(`${optionId} is missing from ${parcelId}`);
    return evaluateGate1(option);
  };

  it("DL-WPK-002 is blocked at Gate 1: its repurpose option is restricted", () => {
    const result = gate1("DL-WPK-002", "DL-WPK-002-repurpose");
    expect(result.status).toBe("restricted");
    expect(result.blocking.map((c) => c.criterion)).toEqual(["Rights and encroachment"]);
  });

  it("legal fail: at least one option is restricted at Gate 1", () => {
    expect(options.some(({ option }) => evaluateGate1(option).status === "restricted")).toBe(true);
  });

  it("unknown title: every option on DL-PNG-006 needs verification at Gate 1", () => {
    const parcel = parcels.find((p) => p.id === "DL-PNG-006");
    expect(parcel?.titleStatus).toBeNull();
    expect(parcel!.options.length).toBeGreaterThan(0);
    for (const option of parcel!.options) {
      const result = evaluateGate1(option);
      expect(result.status, option.id).toBe("verification_required");
      expect(result.blocking.map((c) => c.criterion), option.id).toContain("Ownership");
    }
  });

  // Ticket 6: every required case found from recommendParcel() output
  it.todo("DL-SEL-001 suggests its repurpose option (79 · high) with no flags");
  it.todo("strategic retention: a parcel whose outcome is retain");
  it.todo("complete competing options: a parcel with two or more eligible, fully scored options");
  it.todo("tie: a parcel with two top options on equal scores and the tie flag");
  it.todo("flood-risk uncertainty: a parcel flagged missing_evidence for sustainability");
  it.todo("favourable score blocked by law: DL-WPK-002's highest-rated option is restricted");
  it.todo("community space, green space and housing cases are found from engine output");
  it.todo("no parcel carries the no_baseline flag");
});
