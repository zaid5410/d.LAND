import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import originalParcelsJson from "./data/original-parcels.json";
import { buildDefaultActions, mergeActions } from "@/lib/actions";
import { SCORING_CONFIG } from "@/lib/config/scoring";
import { recommendParcel } from "@/lib/decision-engine";
import { applyFilters, EMPTY_FILTERS, parseFilters, type ParcelFilters } from "@/lib/filters";
import { formatHectares } from "@/lib/format";
import {
  buildOverviewParcels,
  distinctValues,
  isOpenNextStep,
  keyFigures,
  nextSteps,
  overviewIntro,
  pathwayBars,
  riskItems,
  topIdleStates,
  utilisationRows,
  type RiskItem,
} from "@/lib/overview";
import { summarisePortfolio, summariseRows } from "@/lib/portfolio";
import { summariseIdleByState } from "@/lib/states";
import type { ActionRow, Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";
import { makeCheck, makeOption, makeParcel, makeRating, makeRatings } from "./helpers/builders";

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
    ["no option eligible at Gate 1", { ...EMPTY_FILTERS, review: "no_eligible_options" }],
    ["KPM, missing evidence", { ...EMPTY_FILTERS, ministry: "KPM", review: "missing_evidence" }],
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
    for (const item of parcels.flatMap(risksOf)) expect(item.text).not.toMatch(BANNED);
  });
});

// Ticket 29: the redesigned Overview.

/** The filters every figure is checked under. */
const FILTER_CASES: [string, ParcelFilters][] = [
  ["no filters", EMPTY_FILTERS],
  ...distinctValues(parcels, "state").map((state): [string, ParcelFilters] => [state, { ...EMPTY_FILTERS, state }]),
  ...distinctValues(parcels, "ministry").map((ministry): [string, ParcelFilters] => [ministry, { ...EMPTY_FILTERS, ministry }]),
  ...(["idle", "underutilised", "utilised", "unknown"] as const).map((utilisation): [string, ParcelFilters] => [
    utilisation,
    { ...EMPTY_FILTERS, utilisation },
  ]),
  ["KPM and idle", { ...EMPTY_FILTERS, ministry: "KPM", utilisation: "idle" }],
  ["search", { ...EMPTY_FILTERS, q: "dl-s" }],
  ["nothing matches", { ...EMPTY_FILTERS, state: "Nowhere" }],
];

const shownFor = (filters: ParcelFilters) => applyFilters(overview, filters);
const ha = (value: number) => Math.round(value * 100) / 100;

describe("keyFigures", () => {
  it("matches the figures on the approved Overview artboards (data/parcels.json)", () => {
    const figures = keyFigures(summarisePortfolio(parcels, EMPTY_FILTERS));
    expect(figures.map((f) => [f.label, f.value, f.valueSuffix ?? null, f.note])).toEqual([
      ["Federal parcels", "40", null, "256.8 ha in 16 states and territories"],
      ["Idle or underutilised", "131.2 ha", null, "22 parcels · idle 30.9 · underutilised 100.3"],
      ["Option suggested for review", "22", "of 40", "18 parcels need further review"],
      ["Annual holding cost", "RM 2,046,000", null, "Indicative · across 37 of 40 parcels; 3 not recorded"],
    ]);
    expect(figures[1]!.bar!.idlePct).toBeCloseTo((30.9 / 256.8) * 100, 5);
    expect(figures[1]!.bar!.underutilisedPct).toBeCloseTo((100.3 / 256.8) * 100, 5);
  });

  it.each(FILTER_CASES)("reconciles with summarisePortfolio and the summary by state (%s)", (_, filters) => {
    const summary = summarisePortfolio(parcels, filters);
    const figures = keyFigures(summariseRows(shownFor(filters)));
    // The page summarises its own rows; the figures are the same as from summarisePortfolio.
    expect(figures).toEqual(keyFigures(summary));

    const selected = applyFilters(parcels, filters);
    const idle = summariseIdleByState(selected).total;
    expect(figures[0]!.value).toBe(String(selected.length));
    expect(figures[0]!.note).toBe(
      `${formatHectares(summary.totalAreaHa)} in ${new Set(selected.map((p) => p.state)).size === 1 ? "1 state or territory" : `${new Set(selected.map((p) => p.state)).size} states and territories`}`,
    );
    expect(figures[1]!.value).toBe(formatHectares(idle.combined.ha));
    expect(figures[1]!.note).toMatch(new RegExp(`^${idle.combined.parcels} parcels? · `));
    expect(figures[2]!.value).toBe(String(summary.readinessCount));
    expect(figures[2]!.valueSuffix).toBe(`of ${summary.parcelCount}`);
    expect(figures[2]!.note).toMatch(new RegExp(`^${summary.pathwayBreakdown.further_review} parcels? needs? further review$`));
    expect(figures[3]!.note).toContain(`across ${summary.annualHoldingCost.knownCount} of ${summary.parcelCount}`);
    expect(figures[3]!.note).toContain(`; ${summary.annualHoldingCost.missingCount} not recorded`);
  });

  it("uses the singular for one parcel, and shows Not recorded, never RM 0, with no holding cost", () => {
    const parcel = makeParcel({ annualHoldingCostMyr: null, utilisation: "idle", areaHa: 4 });
    const figures = keyFigures(summarisePortfolio([parcel], EMPTY_FILTERS));
    expect(figures.map((f) => [f.value, f.note])).toEqual([
      ["1", "4.0 ha in 1 state or territory"],
      ["4.0 ha", "1 parcel · idle 4.0 · underutilised 0.0"],
      [figures[2]!.value, figures[2]!.note],
      ["Not recorded", "Indicative · across 0 of 1 parcel; 1 not recorded"],
    ]);
    expect(figures[2]!.note).toMatch(/^[01] parcels? needs? further review$/);
  });

  it("gives empty bars, not NaN, when no parcels are shown", () => {
    const figures = keyFigures(summarisePortfolio(parcels, { ...EMPTY_FILTERS, state: "Nowhere" }));
    expect(figures[0]).toMatchObject({ value: "0", note: "0.0 ha in 0 states and territories" });
    expect(figures[1]!.bar).toEqual({ idlePct: 0, underutilisedPct: 0 });
  });
});

describe("nextSteps", () => {
  it("matches the four prompts on the approved Overview artboard (data/parcels.json)", () => {
    expect(nextSteps(overview, EMPTY_FILTERS).map((s) => [s.value, s.text, s.linkText, s.href])).toEqual([
      ["7", "parcels have no option eligible at Gate 1 yet", "Check their Gate 1 issues", "/land?review=no_eligible_options"],
      ["4", "parcels are missing evidence", "See what is missing", "/land?review=missing_evidence"],
      ["48.6 ha", "idle or underutilised in Johor and Pahang, the two largest", "Compare states", "/states"],
      ["40", "parcels each have a next step to review in the action tracker", "Open the action tracker", "/actions"],
    ]);
  });

  it.each(FILTER_CASES)("counts what each link lists (%s)", (_, filters) => {
    const shown = shownFor(filters);
    const selected = applyFilters(parcels, filters);
    const [noEligible, missing, top, open] = nextSteps(shown, filters);
    const flagged = (flag: string) => selected.filter((p) => recommendParcel(p).flags.includes(flag as never));

    // 1 and 2: the register link keeps the page's filters and adds the review filter.
    expect(noEligible!.value).toBe(String(flagged("no_eligible_options").length));
    expect(parseFilters(new URLSearchParams(noEligible!.href.split("?")[1]))).toEqual({ ...filters, review: "no_eligible_options" });
    expect(missing!.value).toBe(String(flagged("missing_evidence").length));
    expect(parseFilters(new URLSearchParams(missing!.href.split("?")[1]))).toEqual({ ...filters, review: "missing_evidence" });

    // 3: the two largest rows of the summary by state, which the link opens (keeping the ministry).
    const rows = summariseIdleByState(selected)
      .rows.filter((r) => r.combined.ha > 0)
      .sort((a, b) => b.combined.ha - a.combined.ha)
      .slice(0, 2);
    expect(top!.value).toBe(formatHectares(ha(rows.reduce((sum, r) => sum + r.combined.ha, 0))));
    for (const r of rows) expect(top!.text).toContain(r.state);
    expect(top!.href).toBe(filters.ministry ? `/states?ministry=${encodeURIComponent(filters.ministry)}` : "/states");

    // 4: every shown parcel's row in the tracker, as the tracker merges them.
    const tracker = mergeActions(buildDefaultActions(parcels), []);
    const ids = new Set(selected.map((p) => p.id));
    expect(open!.value).toBe(String(tracker.filter((r) => ids.has(r.parcelId) && isOpenNextStep(r)).length));
    expect(open!.href).toBe("/actions");
  });

  it("names one state, or none, when fewer than two hold idle or underutilised land", () => {
    const steps = nextSteps(shownFor({ ...EMPTY_FILTERS, state: "Johor" }), { ...EMPTY_FILTERS, state: "Johor" });
    expect(steps[2]!.text).toBe("idle or underutilised, all in Johor");
    const none = nextSteps([], EMPTY_FILTERS);
    expect(none.map((s) => s.value)).toEqual(["0", "0", "0.0 ha", "0"]);
    expect(none[2]!.text).toBe("idle or underutilised in the parcels shown");
  });

  it("uses the singular for one parcel", () => {
    const one = overview.filter((p) => p.flags.includes("no_eligible_options") && p.flags.includes("missing_evidence"));
    const single = one.length > 0 ? one.slice(0, 1) : [{ ...overview[0]!, flags: ["no_eligible_options", "missing_evidence"] as const }];
    const steps = nextSteps(single, EMPTY_FILTERS);
    expect(steps[0]!.text).toBe("parcel has no option eligible at Gate 1 yet");
    expect(steps[1]!.text).toBe("parcel is missing evidence");
    expect(steps[3]!.text).toBe("parcel has a next step to review in the action tracker");
  });
});

describe("topIdleStates", () => {
  it("breaks a tie in the fixed order of the states and territories", () => {
    const rows = [
      { state: "Selangor", areaHa: 5, utilisation: "idle" as const },
      { state: "Kedah", areaHa: 5, utilisation: "underutilised" as const },
      { state: "Johor", areaHa: 5, utilisation: "idle" as const },
      { state: "Sabah", areaHa: 50, utilisation: "utilised" as const },
    ];
    expect(topIdleStates(rows)).toEqual({ states: ["Johor", "Kedah"], ha: 10 });
  });
});

describe("open next steps", () => {
  it("follows the tracker's saved rows: a saved row replaces the default", () => {
    const [first, second] = parcels;
    const defaults = buildDefaultActions([first!, second!]);
    const blank: ActionRow = { ...defaults[1]!, nextAction: "   ", version: 1, updatedAt: "2026-12-01T00:00:00Z" };
    const built = buildOverviewParcels([first!, second!], SCORING_CONFIG, [blank]);
    expect(built.map((p) => p.hasOpenNextStep)).toEqual([true, false]);
    expect(nextSteps(built, EMPTY_FILTERS)[3]!.value).toBe("1");
  });

  it("counts every status as open: there is no approved or done status", () => {
    const defaults = buildDefaultActions(parcels.slice(0, 4));
    const statuses = ["not_started", "in_consultation", "pending_approval", "on_hold"] as const;
    const saved = defaults.map((row, i) => ({ ...row, approvalStatus: statuses[i]!, version: 1 }));
    expect(buildOverviewParcels(parcels.slice(0, 4), SCORING_CONFIG, saved).every((p) => p.hasOpenNextStep)).toBe(true);
  });
});

describe("pathwayBars", () => {
  it.each(FILTER_CASES)("counts every parcel shown once, scaled to the largest (%s)", (_, filters) => {
    const summary = summarisePortfolio(parcels, filters);
    const bars = pathwayBars(summary);
    expect(bars.reduce((sum, b) => sum + b.count, 0)).toBe(summary.parcelCount);
    for (const bar of bars) expect(bar.count).toBe(summary.pathwayBreakdown[bar.outcome]);
    const max = Math.max(...bars.map((b) => b.pct));
    expect(max).toBe(summary.parcelCount === 0 ? 0 : 100);
  });

  it("matches the approved artboard (data/parcels.json)", () => {
    expect(pathwayBars(summarisePortfolio(parcels, EMPTY_FILTERS)).map((b) => [b.label, b.count])).toEqual([
      ["Retain", 10],
      ["Repurpose", 6],
      ["Lease / shared use", 4],
      ["Consider disposal", 2],
      ["Further review", 18],
    ]);
  });
});

describe("utilisationRows", () => {
  it("matches the approved artboard (data/parcels.json)", () => {
    expect(utilisationRows(summarisePortfolio(parcels, EMPTY_FILTERS)).map((r) => [r.label, r.parcels, r.ha, r.share])).toEqual([
      ["Idle", 11, 30.9, "12%"],
      ["Underutilised", 11, 100.3, "39%"],
      ["Utilised", 9, 48.3, "19%"],
      ["Unknown", 9, 77.3, "30%"],
    ]);
  });

  it.each(FILTER_CASES)("adds up to the parcels and area shown (%s)", (_, filters) => {
    const summary = summarisePortfolio(parcels, filters);
    const rows = utilisationRows(summary);
    expect(rows.reduce((sum, r) => sum + r.parcels, 0)).toBe(summary.parcelCount);
    expect(ha(rows.reduce((sum, r) => sum + r.ha, 0))).toBe(summary.totalAreaHa);
    const selected = applyFilters(parcels, filters);
    for (const r of rows) {
      const own = selected.filter((p) => p.utilisation === r.utilisation);
      expect(r.parcels).toBe(own.length);
      expect(r.ha).toBe(ha(own.reduce((sum, p) => sum + p.areaHa, 0)));
    }
    if (summary.totalAreaHa === 0) expect(rows.every((r) => r.pct === 0)).toBe(true);
  });
});

describe("overviewIntro", () => {
  it("names all 13 states and 3 federal territories when every one has a parcel", () => {
    expect(overviewIntro(parcels)).toBe("40 synthetic federal parcels across all 13 states and 3 federal territories.");
  });

  it("counts the states and territories otherwise", () => {
    expect(overviewIntro(originals)).toBe(
      `12 synthetic federal parcels across ${new Set(originals.map((p) => p.state)).size} states and territories.`,
    );
    expect(overviewIntro([makeParcel()])).toBe("1 synthetic federal parcel across 1 state or territory.");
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
