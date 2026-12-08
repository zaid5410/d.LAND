import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import originalParcelsJson from "./data/original-parcels.json";
import { SCORING_CONFIG } from "@/lib/config/scoring";
import { recommendParcel } from "@/lib/decision-engine";
import { applyFilters, EMPTY_FILTERS, parseFilters, REVIEW_FILTERS, type ParcelFilters } from "@/lib/filters";
import {
  buildOverviewParcels,
  countMissingEvidence,
  countNoEligibleOption,
  countOpenNextSteps,
  distinctValues,
  keyFigures,
  nextSteps,
  overviewFigures,
  riskItems,
  topIdleStates,
  utilisationByArea,
  type RiskItem,
} from "@/lib/overview";
import { summarisePortfolio, summariseRows } from "@/lib/portfolio";
import { summariseIdleByState } from "@/lib/states";
import type { ActionRow, Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";
import { makeCheck, makeOption, makeParcel, makeRating, makeRatings } from "./helpers/builders";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Tickets 14 and 29: Overview data (ARCHITECTURE.md §10.2, §10.3).

const validation = validateParcels(parcelsJson);
if (!validation.ok) throw new Error("data/parcels.json is invalid");
const parcels: Parcel[] = validation.data;
const overview = buildOverviewParcels(parcels);

// The 12 parcels from before ticket 23, for checks with exact figures. Checks
// on the whole fixture compute their expected values from the data instead.
const originalValidation = validateParcels(originalParcelsJson);
if (!originalValidation.ok) throw new Error("tests/data/original-parcels.json is invalid");
const originals: Parcel[] = originalValidation.data;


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

const cases: [string, ParcelFilters][] = [
    ["no filters", EMPTY_FILTERS],
    ...distinctValues(parcels, "state").map((state): [string, ParcelFilters] => [state, { ...EMPTY_FILTERS, state }]),
    ...distinctValues(parcels, "ministry").map((ministry): [string, ParcelFilters] => [ministry, { ...EMPTY_FILTERS, ministry }]),
    ...(["idle", "underutilised", "utilised", "unknown"] as const).map((utilisation): [string, ParcelFilters] => [
      utilisation,
      { ...EMPTY_FILTERS, utilisation: [utilisation] },
    ]),
    ["search", { ...EMPTY_FILTERS, q: "dl-s" }],
    ["idle or underutilised (ticket 30)", { ...EMPTY_FILTERS, utilisation: ["idle", "underutilised"] }],
    ["pathway repurpose (ticket 30)", { ...EMPTY_FILTERS, pathway: "repurpose" }],
    ["pathway further review (ticket 30)", { ...EMPTY_FILTERS, pathway: "further_review" }],
    ...REVIEW_FILTERS.map((review): [string, ParcelFilters] => [review, { ...EMPTY_FILTERS, review }]),
    ["review and ministry", { ...EMPTY_FILTERS, review: "no_eligible_options", ministry: "KPM" }],
    ["nothing matches", { ...EMPTY_FILTERS, state: "Nowhere" }],
  ];

describe("summariseRows over overview parcels", () => {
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
    for (const item of parcels.flatMap(risksOf)) expect(item.text).not.toMatch(BANNED);
  });
});

// Ticket 29: the redesigned Overview's figures, next steps and utilisation.

describe("buildOverviewParcels: action tracker next steps", () => {
  const saved = (parcelId: string, nextAction: string): ActionRow => ({
    parcelId,
    responsibleAgency: "Synthetic agency",
    nextAction,
    approvalStatus: "in_consultation",
    dueDate: null,
    reviewTrigger: "New evidence recorded",
    version: 1,
    updatedAt: "2026-12-05T10:00:00.000Z",
  });

  it("gives every parcel a next step from its default tracker row", () => {
    expect(overview.every((p) => p.hasNextStep)).toBe(true);
    expect(countOpenNextSteps(overview)).toBe(parcels.length);
  });

  it("uses a saved row in place of the default, as the tracker does", () => {
    const first = parcels[0]!.id;
    const withSaved = buildOverviewParcels(parcels, SCORING_CONFIG, [saved(first, "   "), saved("DL-XXX-999", "Ignored")]);
    expect(withSaved[0]!.hasNextStep).toBe(false);
    expect(countOpenNextSteps(withSaved)).toBe(parcels.length - 1);
    const edited = buildOverviewParcels(parcels, SCORING_CONFIG, [saved(first, "Consult the district office")]);
    expect(edited[0]!.hasNextStep).toBe(true);
  });
});

describe("overviewFigures and keyFigures", () => {
  it.each(cases)("reconcile with summarisePortfolio and summariseIdleByState (%s)", (_, filters) => {
    const shown = applyFilters(overview, filters);
    const figures = overviewFigures(shown);
    expect(figures.summary).toEqual(summarisePortfolio(parcels, filters));
    const shownParcels = parcels.filter((p) => shown.some((s) => s.id === p.id));
    expect(figures.idle).toEqual(summariseIdleByState(shownParcels).total);
    expect(figures.stateCount).toBe(new Set(shownParcels.map((p) => p.state)).size);
    // Suggested plus further review is every parcel shown.
    expect(figures.summary.readinessCount + figures.summary.pathwayBreakdown.further_review).toBe(shown.length);
  });

  it("words the four figures for the 12 original parcels", () => {
    const tiles = keyFigures(overviewFigures(buildOverviewParcels(originals)));
    expect(tiles.map((t) => [t.label, t.value, t.valueSuffix ?? null, t.note])).toEqual([
      ["Federal parcels", "12", null, "66.5 ha in 12 states and territories"],
      ["Idle or underutilised", "46.2 ha", null, "9 parcels · idle 15.8 ha · underutilised 30.4 ha"],
      ["Option suggested for review", "6", "of 12", "6 parcels need further review"],
      ["Annual holding cost", "RM 856,000", null, "Indicative · across 11 of 12 parcels; 1 not recorded"],
    ]);
    expect(tiles.map((t) => t.shortNote)).toEqual(["66.5 ha", "9 parcels", "6 need further review", "11 of 12; 1 not recorded"]);
  });

  it("computes every figure from the data, following the filters", () => {
    const kpm = applyFilters(overview, { ...EMPTY_FILTERS, ministry: "KPM" });
    const summary = summarisePortfolio(parcels, { ...EMPTY_FILTERS, ministry: "KPM" });
    const tiles = keyFigures(overviewFigures(kpm));
    expect(tiles[0]!.value).toBe(String(kpm.length));
    expect(tiles[2]).toMatchObject({ value: String(summary.readinessCount), valueSuffix: `of ${kpm.length}` });
  });

  it("uses the singular for one parcel and shows Not recorded, never RM 0, without a holding cost", () => {
    const one = buildOverviewParcels([makeParcel({ annualHoldingCostMyr: null })]);
    const tiles = keyFigures(overviewFigures(one));
    expect(tiles[0]!.note).toBe("1.5 ha in 1 state or territory");
    expect(tiles[1]!.note).toBe("1 parcel · idle 1.5 ha · underutilised 0.0 ha");
    expect(tiles[3]).toMatchObject({ value: "Not recorded", note: "Indicative · across 0 of 1 parcel; 1 not recorded" });
  });

  it("never uses approval wording", () => {
    for (const t of keyFigures(overviewFigures(overview))) {
      expect(`${t.label} ${t.shortLabel} ${t.value} ${t.note} ${t.shortNote}`).not.toMatch(BANNED);
    }
  });
});

describe("next steps to review", () => {
  it.each(cases)("count the same parcels as the engine's flags and the review filter (%s)", (_, filters) => {
    const shown = applyFilters(overview, filters);
    const { byFlag } = summarisePortfolio(parcels, filters).riskFlags;
    expect(countNoEligibleOption(shown)).toBe(byFlag.no_eligible_options);
    expect(countMissingEvidence(shown)).toBe(byFlag.missing_evidence);
    // Each register link lists exactly the parcels counted.
    for (const step of nextSteps(shown, filters)) {
      if (step.id !== "no_eligible_options" && step.id !== "missing_evidence") continue;
      if (step.href === null) {
        expect(step.value === "0" || (filters.review !== null && filters.review !== step.id)).toBe(true);
        continue;
      }
      const linked = parseFilters(new URL(step.href, "https://example.test").searchParams);
      expect(String(applyFilters(overview, linked).length)).toBe(step.value);
    }
  });

  it("counts each parcel's flags directly", () => {
    const expected = parcels.map((p) => recommendParcel(p).flags);
    expect(countNoEligibleOption(overview)).toBe(expected.filter((f) => f.includes("no_eligible_options")).length);
    expect(countMissingEvidence(overview)).toBe(expected.filter((f) => f.includes("missing_evidence")).length);
    expect(countNoEligibleOption(overview)).toBeGreaterThan(0);
    expect(countMissingEvidence(overview)).toBeGreaterThan(0);
  });

  it("words the four prompts and links each to a filtered view (12 original parcels)", () => {
    const steps = nextSteps(buildOverviewParcels(originals), EMPTY_FILTERS);
    expect(steps.map((s) => [s.id, s.value, s.text, s.href])).toEqual([
      ["no_eligible_options", "2", "parcels have no option eligible at Gate 1 yet", "/land?review=no_eligible_options"],
      ["missing_evidence", "1", "parcel is missing evidence", "/land?review=missing_evidence"],
      ["top_states", "27.4 ha", "idle or underutilised in Pahang and Pulau Pinang, the two largest", "/states"],
      ["action_tracker", "12", "parcels each have a next step to review in the action tracker", "/actions"],
    ]);
  });

  it("keeps the page's filters in the register links, and the ministry in the states link", () => {
    const filters: ParcelFilters = { ...EMPTY_FILTERS, ministry: "KPM", utilisation: ["idle"] };
    const steps = nextSteps(applyFilters(overview, filters), filters);
    const href = (id: string) => steps.find((s) => s.id === id)?.href;
    if (countNoEligibleOption(applyFilters(overview, filters)) > 0) {
      expect(href("no_eligible_options")).toBe("/land?ministry=KPM&utilisation=idle&review=no_eligible_options");
    }
    expect(href("top_states")).toBe("/states?ministry=KPM");
  });

  it("has no link where there is nothing to show", () => {
    const steps = nextSteps([], EMPTY_FILTERS);
    expect(steps.map((s) => [s.value, s.href])).toEqual([
      ["0", null],
      ["0", null],
      ["0.0 ha", null],
      ["0", null],
    ]);
    expect(steps[2]!.text).toBe("No idle or underutilised land among the parcels shown");
  });

  it("never uses approval wording", () => {
    for (const s of nextSteps(overview, EMPTY_FILTERS)) {
      expect(`${s.text} ${s.shortText} ${s.linkText}`).not.toMatch(BANNED);
    }
  });
});

describe("topIdleStates", () => {
  const land = (state: string, utilisation: Parcel["utilisation"], areaHa: number) => ({ state, utilisation, areaHa });

  it("takes the two states with the most idle plus underutilised hectares, largest first", () => {
    const rows = [
      land("Kedah", "idle", 4),
      land("Johor", "underutilised", 9),
      land("Johor", "utilised", 50),
      land("Pahang", "idle", 3),
      land("Pahang", "underutilised", 3.1),
      land("Sabah", "unknown", 80),
    ];
    expect(topIdleStates(rows)).toEqual({ states: ["Johor", "Pahang"], ha: 15.1 });
  });

  it("breaks a tie in the fixed order of the states", () => {
    const rows = [land("Pahang", "idle", 2), land("Johor", "idle", 2), land("Kedah", "idle", 2)];
    expect(topIdleStates(rows).states).toEqual(["Johor", "Kedah"]);
  });

  it("gives fewer states when fewer have any, and none for none", () => {
    expect(topIdleStates([land("Perlis", "idle", 1), land("Johor", "utilised", 5)])).toEqual({ states: ["Perlis"], ha: 1 });
    expect(topIdleStates([land("Johor", "utilised", 5)])).toEqual({ states: [], ha: 0 });
    const one = nextSteps(buildOverviewParcels([makeParcel({ state: "Perlis" })]), EMPTY_FILTERS)[2]!;
    expect(one.text).toBe("idle or underutilised in Perlis, the only state with any");
  });

  it("matches summariseIdleByState for the fixture", () => {
    const rows = summariseIdleByState(parcels).rows;
    const top = topIdleStates(parcels);
    const largest = Math.max(...rows.map((r) => r.combined.ha));
    expect(rows.find((r) => r.state === top.states[0])!.combined.ha).toBe(largest);
    expect(top.ha).toBeCloseTo(
      top.states.reduce((sum, s) => sum + rows.find((r) => r.state === s)!.combined.ha, 0),
      6,
    );
  });
});

describe("utilisationByArea", () => {
  it.each(cases)("adds up to the parcels and hectares shown (%s)", (_, filters) => {
    const shown = applyFilters(overview, filters);
    const { rows, totalHa } = utilisationByArea(shown);
    expect(rows.map((r) => r.utilisation)).toEqual(["idle", "underutilised", "utilised", "unknown"]);
    expect(rows.reduce((sum, r) => sum + r.parcels, 0)).toBe(shown.length);
    expect(totalHa).toBe(summarisePortfolio(parcels, filters).totalAreaHa);
    expect(rows.reduce((sum, r) => sum + r.ha, 0)).toBeCloseTo(totalHa, 6);
    if (totalHa > 0) expect(rows.reduce((sum, r) => sum + r.share, 0)).toBeCloseTo(100, 6);
  });

  it("gives the 12 original parcels' figures", () => {
    const { rows, totalHa } = utilisationByArea(originals);
    expect(totalHa).toBe(66.5);
    expect(rows.map((r) => [r.utilisation, r.parcels, r.ha])).toEqual([
      ["idle", 5, 15.8],
      ["underutilised", 4, 30.4],
      ["utilised", 2, 14],
      ["unknown", 1, 6.3],
    ]);
  });

  it("shows no shares, rather than dividing by zero, for no parcels", () => {
    expect(utilisationByArea([]).rows.every((r) => r.share === 0 && r.ha === 0)).toBe(true);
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
