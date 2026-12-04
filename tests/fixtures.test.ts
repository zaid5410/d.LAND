import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import originalParcelsJson from "./data/original-parcels.json";
import { STATE_NAMES, STATES } from "@/lib/config/geography";
import { MINISTRY_CODES } from "@/lib/config/ministries";
import type { Dimension, Parcel, Utilisation } from "@/lib/types";
import { DIMENSIONS, PATHWAYS } from "@/lib/types";
import { evaluateGate1, recommendParcel } from "@/lib/decision-engine";
import { MALAYSIA_BOUNDS, validateParcels } from "@/lib/validation";

// Ticket 3: the synthetic seed data (ARCHITECTURE.md §9.1), expanded in
// ticket 23 to cover every state and federal territory (D19).
//
// The first two groups check the data itself. The last group finds every
// required case from the decision engine's output: Gate 1 (ticket 5) and
// recommendParcel() (ticket 6).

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
 * The green-space case (§9.1) needs a green-space use and flood uncertainty
 * that is still open. Matching "flood" alone also matched settled statements
 * such as "Low flood exposure" on other parcels.
 */
const isGreenSpaceWithFloodUncertainty = (reason: string) =>
  /green space/i.test(reason) && /flood/i.test(reason) && /not yet|pending|unknown|uncertain|depends on/i.test(reason);

const recommendations = parcels.map((p) => recommendParcel(p));
const recommendationFor = (id: string) => {
  const r = recommendations.find((rec) => rec.parcelId === id);
  if (!r) throw new Error(`No parcel ${id}`);
  return r;
};

describe("data/parcels.json: shape and labelling", () => {
  it("passes validateParcels() with no issues and no warnings", () => {
    expect(validation.ok && validation.warnings).toEqual([]);
  });

  it("has unique synthetic IDs in the DL-<state code>-<number> pattern, numbered in file order", () => {
    const ids = parcels.map((p) => p.id);
    expect(new Set(ids).size).toBe(parcels.length);
    parcels.forEach((p, i) => {
      const code = STATES.find((s) => s.name === p.state)?.code;
      // Numbers run 001, 002, … in file order, so each is used once.
      expect(p.id).toBe(`DL-${code}-${String(i + 1).padStart(3, "0")}`);
    });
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

// Rough boxes around each state and federal territory, in degrees, used only
// to check that an illustrative location is in the stated state. They are
// deliberately loose (neighbouring boxes overlap) and are not boundaries.
const STATE_BOXES: Record<string, { lat: [number, number]; lng: [number, number] }> = {
  Johor: { lat: [1.2, 2.9], lng: [102.4, 104.6] },
  Kedah: { lat: [5.1, 6.5], lng: [99.6, 101.1] },
  Kelantan: { lat: [4.5, 6.3], lng: [101.3, 102.7] },
  Melaka: { lat: [2.0, 2.6], lng: [101.9, 102.6] },
  "Negeri Sembilan": { lat: [2.4, 3.3], lng: [101.7, 102.7] },
  Pahang: { lat: [2.4, 4.8], lng: [101.3, 103.5] },
  Perak: { lat: [3.6, 5.9], lng: [100.3, 101.9] },
  Perlis: { lat: [6.3, 6.8], lng: [100.1, 100.4] },
  "Pulau Pinang": { lat: [5.1, 5.6], lng: [100.1, 100.6] },
  Sabah: { lat: [4.0, 7.4], lng: [115.3, 119.3] },
  Sarawak: { lat: [0.8, 5.1], lng: [109.6, 115.7] },
  Selangor: { lat: [2.6, 3.9], lng: [100.7, 101.9] },
  Terengganu: { lat: [3.9, 5.9], lng: [102.3, 103.6] },
  "W.P. Kuala Lumpur": { lat: [3.0, 3.3], lng: [101.6, 101.8] },
  "W.P. Putrajaya": { lat: [2.9, 3.0], lng: [101.6, 101.8] },
  "W.P. Labuan": { lat: [5.2, 5.4], lng: [115.1, 115.3] },
};

const UTILISATIONS: readonly Utilisation[] = ["idle", "underutilised", "utilised", "unknown"];

describe("data/parcels.json: coverage of Malaysia (ticket 23, D19)", () => {
  it("has a parcel in every one of the 16 states and federal territories, and in no other", () => {
    expect(new Set(parcels.map((p) => p.state))).toEqual(new Set(STATE_NAMES));
  });

  it("uses at least 10 ministries, each listed in lib/config/ministries.ts", () => {
    const used = new Set(parcels.map((p) => p.ministry));
    expect(used.size).toBeGreaterThanOrEqual(10);
    for (const code of used) expect(MINISTRY_CODES).toContain(code);
  });

  it("has each utilisation value in at least 8 states", () => {
    for (const utilisation of UTILISATIONS) {
      const states = new Set(parcels.filter((p) => p.utilisation === utilisation).map((p) => p.state));
      expect(states.size, utilisation).toBeGreaterThanOrEqual(8);
    }
  });

  it("places each illustrative location roughly inside the stated state", () => {
    expect(Object.keys(STATE_BOXES).sort()).toEqual([...STATE_NAMES].sort());
    for (const p of parcels) {
      if (p.location === null) continue;
      const box = STATE_BOXES[p.state]!;
      expect(p.location.lat, p.id).toBeGreaterThanOrEqual(box.lat[0]);
      expect(p.location.lat, p.id).toBeLessThanOrEqual(box.lat[1]);
      expect(p.location.lng, p.id).toBeGreaterThanOrEqual(box.lng[0]);
      expect(p.location.lng, p.id).toBeLessThanOrEqual(box.lng[1]);
    }
  });

  it("gives W.P. Labuan a location, so it appears on the map", () => {
    expect(parcels.some((p) => p.state === "W.P. Labuan" && p.location !== null)).toBe(true);
  });
});

describe("data/parcels.json: the 12 original parcels are unchanged (ticket 23)", () => {
  // tests/data/original-parcels.json is the file as it stood before ticket 23.
  const stored = readFileSync(new URL("./data/original-parcels.json", import.meta.url), "utf8");
  const current = readFileSync(new URL("../data/parcels.json", import.meta.url), "utf8");

  it("keeps the 12 original parcels first, deep-equal to the stored copy", () => {
    expect(originalParcelsJson).toHaveLength(12);
    expect(parcelsJson.slice(0, 12)).toEqual(originalParcelsJson);
  });

  it("keeps their text byte for byte: the file still starts with the stored copy", () => {
    // The stored copy ends "  }\n]\n"; the current file continues "  },\n  {".
    const storedParcels = stored.replace(/\n\]\n$/, "");
    expect(storedParcels).not.toBe(stored);
    expect(current.startsWith(storedParcels)).toBe(true);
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
    const found = options.filter(
      ({ option }) =>
        option.pathway === "repurpose" &&
        (option.ratings.sustainability.value ?? 0) >= 4 &&
        isGreenSpaceWithFloodUncertainty(option.ratings.sustainability.reason),
    );
    expect(found.map(({ parcel }) => parcel.id)).toEqual(["DL-TRG-012"]);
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
});

describe("data/parcels.json: checks switched on by later tickets", () => {
  // Ticket 5
  it("DL-WPK-002 is blocked at Gate 1: its repurpose option is restricted", () => {
    const parcel = parcels.find((p) => p.id === "DL-WPK-002");
    const repurpose = parcel?.options.filter((o) => o.pathway === "repurpose") ?? [];
    expect(repurpose.length).toBeGreaterThan(0);
    for (const o of repurpose) expect(evaluateGate1(o).status).toBe("restricted");
  });

  it("legal fail: at least one option is restricted at Gate 1", () => {
    expect(options.some(({ option }) => evaluateGate1(option).status === "restricted")).toBe(true);
  });

  it("unknown title: every option on DL-PNG-006 needs verification at Gate 1", () => {
    const parcel = parcels.find((p) => p.id === "DL-PNG-006");
    expect(parcel?.options.length).toBeGreaterThan(0);
    for (const o of parcel?.options ?? []) expect(evaluateGate1(o).status).toBe("verification_required");
  });

  // Ticket 6: every required case found from recommendParcel() output
  it("DL-SEL-001 suggests its repurpose option (79 · high) with no flags", () => {
    const r = recommendationFor("DL-SEL-001");
    expect(r.outcome).toBe("repurpose");
    expect(r.suggestedOptionIds).toEqual(["DL-SEL-001-repurpose"]);
    expect(r.flags).toEqual([]);
    const top = r.assessments.find((a) => a.optionId === "DL-SEL-001-repurpose");
    expect(top?.gate2).toMatchObject({ status: "complete", score: 79, band: "high" });
  });

  it("strategic retention: a parcel whose outcome is retain", () => {
    expect(recommendations.some((r) => r.outcome === "retain" && r.flags.length === 0)).toBe(true);
  });

  it("complete competing options: a parcel with two or more eligible, fully scored options", () => {
    const fullyScored = (r: (typeof recommendations)[number]) =>
      r.assessments.filter((a) => a.gate1.status === "eligible" && a.gate2.status === "complete");
    expect(recommendations.some((r) => fullyScored(r).length >= 2)).toBe(true);
  });

  it("tie: a parcel with two top options on equal scores and the tie flag", () => {
    const tied = recommendations.filter((r) => r.flags.includes("tie"));
    expect(tied.length).toBeGreaterThan(0);
    for (const r of tied) {
      expect(r.outcome).toBe("further_review");
      expect(r.suggestedOptionIds.length).toBeGreaterThanOrEqual(2);
      const scores = r.suggestedOptionIds.map((id) => {
        const gate2 = r.assessments.find((a) => a.optionId === id)?.gate2;
        return gate2?.status === "complete" ? gate2.score : null;
      });
      expect(new Set(scores).size, r.parcelId).toBe(1);
      expect(scores[0], r.parcelId).not.toBeNull();
    }
  });

  it("flood-risk uncertainty: a parcel flagged missing_evidence for sustainability", () => {
    expect(
      recommendations.some(
        (r) =>
          r.outcome === "further_review" &&
          r.flags.includes("missing_evidence") &&
          r.missingEvidence.some((m) => m.dimension === "sustainability"),
      ),
    ).toBe(true);
  });

  it("favourable score blocked by law: DL-WPK-002's highest-rated option is restricted", () => {
    // Raw weighted rating total, ignoring Gate 1, is used only to find the
    // option; the engine never shows a score for it.
    const parcel = parcels.find((p) => p.id === "DL-WPK-002")!;
    const highest = [...parcel.options].sort((a, b) => rawTotal(b) - rawTotal(a))[0]!;
    const r = recommendationFor("DL-WPK-002");
    const assessment = r.assessments.find((a) => a.optionId === highest.id)!;
    expect(assessment.gate1.status).toBe("restricted");
    expect(assessment.gate2.status).toBe("not_assessed");
    expect(r.suggestedOptionIds).not.toContain(highest.id);
    expect(r.blockingChecks.some((b) => b.optionId === highest.id && b.check.status === "fail")).toBe(true);
    expect(r.outcome).toBe("further_review");
  });

  it("community space, green space and housing cases are found from engine output", () => {
    const scored = recommendations.flatMap((r) =>
      r.assessments.filter((a) => a.pathway === "repurpose" && a.gate2.status === "complete"),
    );
    const contribution = (a: (typeof scored)[number], d: Dimension) =>
      a.gate2.status === "complete" ? a.gate2.contributions.find((c) => c.dimension === d) : undefined;

    // Community space: an eligible, scored repurpose option with strong social benefit.
    expect(scored.some((a) => (contribution(a, "socialBenefit")?.rating ?? 0) >= 4)).toBe(true);

    // Green space: an eligible, scored repurpose option with high sustainability and flood uncertainty.
    const greenSpace = recommendations.filter((r) =>
      r.assessments.some((a) => {
        if (a.pathway !== "repurpose" || a.gate2.status !== "complete") return false;
        const c = contribution(a, "sustainability");
        return (c?.rating ?? 0) >= 4 && isGreenSpaceWithFloodUncertainty(c?.reason ?? "");
      }),
    );
    expect(greenSpace.map((r) => r.parcelId)).toEqual(["DL-TRG-012"]);

    // Housing / encroachment: a rights-and-encroachment check blocking an option.
    expect(
      recommendations.some((r) => r.blockingChecks.some((b) => /encroachment/i.test(b.check.criterion))),
    ).toBe(true);
  });

  it("no parcel carries the no_baseline flag", () => {
    for (const r of recommendations) expect(r.flags, r.parcelId).not.toContain("no_baseline");
  });

  it("every recommendation carries the scoring version and never an approved state", () => {
    for (const r of recommendations) {
      expect(r.scoringVersion).toBe("2026-12-demo-1");
      expect([...PATHWAYS, "further_review"]).toContain(r.outcome);
    }
  });
});
