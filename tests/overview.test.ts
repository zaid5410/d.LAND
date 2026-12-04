import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import originalParcelsJson from "./data/original-parcels.json";
import { SCORING_CONFIG } from "@/lib/config/scoring";
import { evaluateGate1, recommendParcel } from "@/lib/decision-engine";
import { applyFilters, EMPTY_FILTERS, type ParcelFilters } from "@/lib/filters";
import {
  buildOverviewParcels,
  distinctValues,
  metricTiles,
  RISK_KINDS,
  riskItems,
  sortRisks,
  type RiskItem,
} from "@/lib/overview";
import { summarisePortfolio, summariseRows } from "@/lib/portfolio";
import type { Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";
import { makeCheck, makeOption, makeParcel, makeRating, makeRatings } from "./helpers/builders";

// Ticket 14: Overview data (ARCHITECTURE.md §10.2, §10.3).

const validation = validateParcels(parcelsJson);
if (!validation.ok) throw new Error("data/parcels.json is invalid");
const parcels: Parcel[] = validation.data;
const overview = buildOverviewParcels(parcels);

// The 12 parcels from before ticket 23, for checks with exact figures. Checks
// on the whole fixture compute their expected values from the data instead.
const originalValidation = validateParcels(originalParcelsJson);
if (!originalValidation.ok) throw new Error("tests/data/original-parcels.json is invalid");
const originals: Parcel[] = originalValidation.data;

const BANNED = /\b(approved|recommended action|savings|live)\b/i;

function risksOf(parcel: Parcel): RiskItem[] {
  return riskItems(parcel, recommendParcel(parcel));
}

describe("buildOverviewParcels", () => {
  it("numbers parcels from 1 in the order given and keeps their filter fields", () => {
    expect(overview.map((p) => p.number)).toEqual(parcels.map((_, i) => i + 1));
    expect(overview.map((p) => p.id)).toEqual(parcels.map((p) => p.id));
    for (const [i, p] of overview.entries()) {
      const source = parcels[i]!;
      expect(p).toMatchObject({
        state: source.state,
        district: source.district,
        ministry: source.ministry,
        utilisation: source.utilisation,
        areaHa: source.areaHa,
        annualHoldingCostMyr: source.annualHoldingCostMyr,
        location: source.location,
        outcome: recommendParcel(source).outcome,
      });
    }
  });

  it("is plain serialisable data, so it can be passed to a client component", () => {
    expect(JSON.parse(JSON.stringify(overview))).toEqual(overview);
  });

  it("does not change its input", () => {
    const before = structuredClone(parcels);
    buildOverviewParcels(parcels);
    expect(parcels).toEqual(before);
  });
});

describe("summariseRows over overview parcels", () => {
  const cases: [string, ParcelFilters][] = [
    ["no filters", EMPTY_FILTERS],
    ...distinctValues(parcels, "state").map((state): [string, ParcelFilters] => [state, { ...EMPTY_FILTERS, state }]),
    ...distinctValues(parcels, "ministry").map((ministry): [string, ParcelFilters] => [ministry, { ...EMPTY_FILTERS, ministry }]),
    ...(["idle", "underutilised", "utilised", "unknown"] as const).map((utilisation): [string, ParcelFilters] => [
      utilisation,
      { ...EMPTY_FILTERS, utilisation },
    ]),
    ["search", { ...EMPTY_FILTERS, q: "dl-s" }],
    ["nothing matches", { ...EMPTY_FILTERS, state: "Nowhere" }],
  ];

  it.each(cases)("gives the same summary as summarisePortfolio (%s)", (_, filters) => {
    expect(summariseRows(applyFilters(overview, filters))).toEqual(summarisePortfolio(parcels, filters));
  });
});

describe("riskItems", () => {
  it("explains a restricted option with its check and the data's reason", () => {
    const parcel = makeParcel({
      options: [
        makeOption({ id: "R" }),
        makeOption({
          id: "D",
          pathway: "consider_disposal",
          checks: [makeCheck({ criterion: "Title conditions", status: "fail", reason: "Reserved for schools." })],
        }),
      ],
    });
    expect(risksOf(parcel)).toEqual([
      { parcelId: parcel.id, kind: "restricted", text: "Consider disposal option: Title conditions fail — Reserved for schools." },
    ]);
  });

  it("groups options blocked by the same check, and leaves out a redundant no-eligible-options row", () => {
    const unknown = makeCheck({ criterion: "Ownership", status: "unknown", reason: "No title record." });
    const parcel = makeParcel({
      options: [
        makeOption({ id: "R", checks: [unknown] }),
        makeOption({ id: "L", pathway: "lease_shared", checks: [unknown] }),
      ],
    });
    expect(recommendParcel(parcel).flags).toContain("no_eligible_options");
    expect(risksOf(parcel)).toEqual([
      {
        parcelId: parcel.id,
        kind: "verification_required",
        text: "Retain and Lease / shared use options: Ownership unknown — No title record.",
      },
    ]);
  });

  it("names the option ID when two options share a pathway", () => {
    const fail = makeCheck({ criterion: "Statutory powers", status: "fail", reason: "In defence use." });
    const parcel = makeParcel({
      options: [
        makeOption({ id: "R" }),
        makeOption({ id: "D1", pathway: "consider_disposal", checks: [fail] }),
        makeOption({ id: "D2", pathway: "consider_disposal", checks: [fail] }),
      ],
    });
    expect(risksOf(parcel)[0]!.text).toBe(
      "Consider disposal (D1) and Consider disposal (D2) options: Statutory powers fail — In defence use.",
    );
  });

  it("shows a no-eligible-options row when a parcel has no options at all", () => {
    const parcel = makeParcel({ options: [] });
    expect(risksOf(parcel).map((r) => [r.kind, r.text])).toEqual([
      ["no_eligible_options", "No options recorded."],
      ["no_baseline", "No retain option to compare against."],
    ]);
  });

  it("lists missing ratings by option", () => {
    const parcel = makeParcel({
      options: [
        makeOption({ id: "R" }),
        makeOption({ id: "P", pathway: "repurpose", ratings: makeRatings(3, { sustainability: makeRating(null) }) }),
      ],
    });
    expect(risksOf(parcel)).toEqual([
      {
        parcelId: parcel.id,
        kind: "missing_evidence",
        text: "Repurpose option has no rating for sustainability. Eligible options cannot be compared until missing ratings are recorded.",
      },
    ]);
  });

  it("describes a tie with the tied options and their score", () => {
    const parcel = parcels.find((p) => p.id === "DL-PHG-007")!;
    expect(risksOf(parcel)).toEqual([
      {
        parcelId: "DL-PHG-007",
        kind: "tie",
        text: "Repurpose and Lease / shared use both score 72; the engine does not choose between tied options.",
      },
    ]);
  });

  it("gives a low top score with its band from the configuration", () => {
    const parcel = parcels.find((p) => p.id === "DL-TRG-012")!;
    expect(risksOf(parcel)).toEqual([
      { parcelId: "DL-TRG-012", kind: "low_score", text: "Best eligible option scores 46, in the low band." },
    ]);
  });

  it("describes a material trade-off against the baseline", () => {
    const parcel = makeParcel({
      options: [
        makeOption({ id: "R", ratings: makeRatings(2, { socialBenefit: makeRating(4) }) }),
        makeOption({ id: "P", pathway: "repurpose", ratings: makeRatings(5, { socialBenefit: makeRating(1) }) }),
      ],
    });
    expect(risksOf(parcel)).toEqual([
      {
        parcelId: parcel.id,
        kind: "material_trade_off",
        text: "Option Repurpose rates 1 on Social benefit, where retain (baseline) rates 4.",
      },
    ]);
  });

  it("has no risk for a parcel with a single clear suggestion", () => {
    const parcel = parcels.find((p) => p.id === "DL-PRK-005")!;
    expect(risksOf(parcel)).toEqual([]);
  });

  it("never uses approval wording in the fixture's risk text", () => {
    for (const item of overview.flatMap((p) => p.risks)) expect(item.text).not.toMatch(BANNED);
  });
});

describe("sortRisks", () => {
  it("orders by kind, then by parcel order", () => {
    const sorted = sortRisks(overview);
    const kindIndex = sorted.map((r) => RISK_KINDS.indexOf(r.kind));
    expect(kindIndex).toEqual([...kindIndex].sort((a, b) => a - b));
    // Within a kind, parcels keep their order in the data.
    const restrictedIds = parcels
      .filter((p) => p.options.some((o) => evaluateGate1(o).status === "restricted"))
      .map((p) => p.id);
    expect(restrictedIds.length).toBeGreaterThan(0);
    expect(sorted.filter((r) => r.kind === "restricted").map((r) => r.parcelId)).toEqual(restrictedIds);
    expect(sorted).toHaveLength(overview.flatMap((p) => p.risks).length);
  });

  it("orders the restricted risks of the 12 original parcels as expected", () => {
    const sorted = sortRisks(buildOverviewParcels(originals));
    expect(sorted.filter((r) => r.kind === "restricted").map((r) => r.parcelId)).toEqual([
      "DL-SEL-001",
      "DL-WPK-002",
      "DL-JHR-004",
    ]);
  });
});

describe("metricTiles", () => {
  it("counts every parcel in the fixture", () => {
    const tiles = metricTiles(summarisePortfolio(parcels, EMPTY_FILTERS), parcels.length);
    const n = parcels.length;
    const missing = parcels.filter((p) => p.annualHoldingCostMyr === null).length;
    expect(tiles[0]).toEqual({ label: "Synthetic parcels", value: String(n), note: `All ${n} in the data` });
    expect(tiles[1]!.note).toBe(`Sum of ${n} parcels`);
    expect(tiles[2]!.note).toBe(`Across ${n - missing} of ${n} parcels; ${missing} not recorded`);
  });

  it("shows the holding cost with its denominator (12 original parcels)", () => {
    const tiles = metricTiles(summarisePortfolio(originals, EMPTY_FILTERS), originals.length);
    expect(tiles.map((t) => [t.label, t.value, t.note])).toEqual([
      ["Synthetic parcels", "12", "All 12 in the data"],
      ["Total area", "66.5 ha", "Sum of 12 parcels"],
      ["Annual holding cost", "RM 856,000", "Across 11 of 12 parcels; 1 not recorded"],
      ["Ready for review", "6", "Single eligible top option"],
      ["Further review", "6", "Blocked, missing, tied or low"],
      ["Gate 1 issues", "5", "3 restricted · 3 need verification"],
    ]);
  });

  it("follows the filters", () => {
    const filters = { ...EMPTY_FILTERS, ministry: "KPM" };
    const tiles = metricTiles(summarisePortfolio(parcels, filters), parcels.length);
    const kpm = parcels.filter((p) => p.ministry === "KPM").length;
    expect(tiles[0]).toEqual({ label: "Synthetic parcels", value: String(kpm), note: `Filtered from ${parcels.length}` });
    const originalTiles = metricTiles(summarisePortfolio(originals, filters), originals.length);
    expect(originalTiles[0]).toEqual({ label: "Synthetic parcels", value: "3", note: "Filtered from 12" });
  });

  it("shows Not recorded, never RM 0, when no parcel records a holding cost", () => {
    const parcel = makeParcel({ annualHoldingCostMyr: null });
    const tiles = metricTiles(summarisePortfolio([parcel], EMPTY_FILTERS), 1);
    expect(tiles[2]).toEqual({ label: "Annual holding cost", value: "Not recorded", note: "Across 0 of 1 parcel; 1 not recorded" });
  });
});

describe("distinctValues", () => {
  it("lists each state once, sorted", () => {
    const states = distinctValues(parcels, "state");
    expect(states).toEqual([...new Set(parcels.map((p) => p.state))].sort((a, b) => a.localeCompare(b, "en-GB")));
    expect(new Set(states).size).toBe(states.length);
  });
});

it("uses the shared scoring configuration by default", () => {
  expect(buildOverviewParcels(parcels, SCORING_CONFIG)).toEqual(overview);
});
