import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import parcelsJson from "@/data/parcels.json";
import originalParcelsJson from "./data/original-parcels.json";
import {
  compareEmissions,
  formatDifference,
  formatTonnes,
  MEASURED_REDUCTIONS,
  possibleFutureReductions,
  reductionsNote,
  revertClearsCarbon,
} from "@/lib/carbon";
import { SCORING_CONFIG } from "@/lib/config/scoring";
import { bannedWordsIn } from "@/lib/config/wording";
import { recommendParcel } from "@/lib/decision-engine";
import { buildMethodView } from "@/lib/method";
import {
  compareOutcomes,
  describeParcelChanges,
  newOptionForm,
  optionsToForm,
  validateOptionsEdit,
  validateParcelEdit,
  type EmissionForm,
  type OptionsForm,
} from "@/lib/parcel-edit";
import { buildScenariosView } from "@/lib/scenarios";
import { EMISSION_SOURCES, type EmissionEstimate, type EmissionSource, type LandOption, type Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";
import { makeCheck, makeEvidence, makeOption, makeParcel } from "./helpers/builders";

const search = vi.hoisted(() => ({ value: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/scenarios/x",
  useRouter: () => ({ replace: () => {} }),
  useSearchParams: () => new URLSearchParams(search.value),
}));
vi.mock("@/app/admin/parcels/[id]/edit/actions", () => ({}));
const { ColumnChoiceProvider } = await import("@/components/scenarios/column-choice");
const { EmissionsTable } = await import("@/components/scenarios/emissions-table");
const { ReductionsAndBenefits } = await import("@/components/scenarios/reductions-and-benefits");
const { ScenarioTable } = await import("@/components/scenarios/scenario-table");
const { OptionsEditor } = await import("@/components/admin/options-editor");

// Ticket 46 (ARCHITECTURE.md §10.11, D32): likely emissions by option, against
// retain. Estimates, never a score or a total, and "Not assessed" when missing.

const checked = validateParcels(parcelsJson);
if (!checked.ok) throw new Error("data/parcels.json is invalid");
const parcels = checked.data;
const FULL = "DL-SWK-034";
const NO_BASELINE_FIGURES = "DL-KTN-013";
const GAP = "DL-SBH-021";
const byId = (id: string): Parcel => structuredClone(parcels.find((p) => p.id === id)!);

const estimate = (tonnesCo2e: number | null, reason = "Invented reason", evidenceIds = ["EV-TEST-1"]): EmissionEstimate => ({
  tonnesCo2e,
  reason,
  evidenceIds,
});
type Figures = Partial<Record<EmissionSource, number | null>>;
const emissions = (figures: Figures): LandOption["emissions"] =>
  Object.fromEntries(Object.entries(figures).map(([s, v]) => [s, estimate(v)]));
const retain = (figures: Figures, over: Partial<LandOption> = {}) => makeOption({ id: "A", emissions: emissions(figures), ...over });
const repurpose = (figures: Figures, over: Partial<LandOption> = {}) =>
  makeOption({ id: "B", pathway: "repurpose", emissions: emissions(figures), ...over });

/** The option without its emissions and benefits, as one with nothing recorded is stored. */
function bare(option: LandOption): LandOption {
  const copy = { ...option };
  delete copy.emissions;
  delete copy.resilienceBenefits;
  return copy;
}

describe("compareEmissions", () => {
  it("compares higher, lower and equal figures, and a recorded 0, one row per source in order", () => {
    const rows = compareEmissions(
      repurpose({ land_clearing: 30, construction: 5, infrastructure: 7, operations: 0 }),
      retain({ land_clearing: 0, construction: 8, infrastructure: 7, operations: 4.5 }),
    );
    expect(rows).toEqual([
      { source: "land_clearing", option: 30, baseline: 0, difference: 30, notCompared: null },
      { source: "construction", option: 5, baseline: 8, difference: -3, notCompared: null },
      { source: "infrastructure", option: 7, baseline: 7, difference: 0, notCompared: null },
      { source: "operations", option: 0, baseline: 4.5, difference: -4.5, notCompared: null },
    ]);
  });

  it("says which side is missing, and never treats a missing figure as 0", () => {
    const rows = compareEmissions(repurpose({ construction: 5, operations: null }), retain({ land_clearing: 0, operations: null }));
    expect(rows.map((r) => [r.option, r.baseline, r.difference, r.notCompared])).toEqual([
      [null, 0, null, "option"],
      [5, null, null, "baseline"],
      [null, null, null, "either"],
      [null, null, null, "either"],
    ]);
  });

  it("gives estimates without differences when there is no baseline", () => {
    const rows = compareEmissions(repurpose({ construction: 5 }), null);
    expect(rows.map((r) => r.notCompared)).toEqual(Array(4).fill("no_baseline"));
    expect(rows[1]).toEqual({ source: "construction", option: 5, baseline: null, difference: null, notCompared: "no_baseline" });
  });

  it("keeps two decimal places without binary noise", () => {
    expect(compareEmissions(repurpose({ operations: 0.3 }), retain({ operations: 0.1 }))[3]!.difference).toBe(0.2);
  });
});

describe("possibleFutureReductions and reductionsNote", () => {
  it("lists only sources where both figures exist and the option's is lower", () => {
    const rows = compareEmissions(
      repurpose({ land_clearing: 3, construction: 9, infrastructure: 1, operations: 2 }),
      retain({ land_clearing: 5, construction: 8, operations: 4.5 }),
    );
    const found = possibleFutureReductions(rows);
    expect(found).toEqual([
      { source: "land_clearing", tonnes: 2 },
      { source: "operations", tonnes: 2.5 },
    ]);
    expect(found.map((r) => formatDifference(-r.tonnes, r.source))).toEqual(["2 tCO₂e less than retain", "2.5 tCO₂e a year less than retain"]);
    expect(reductionsNote(rows)).toBe("Not compared: Infrastructure.");
  });

  it("says why a list is empty", () => {
    const same = { land_clearing: 1, construction: 1, infrastructure: 1, operations: 1 };
    expect(reductionsNote(compareEmissions(repurpose(same), retain(same)))).toBe("None: no estimate is lower than retain's.");
    expect(reductionsNote(compareEmissions(repurpose({ construction: 1 }), retain(same)))).toBe(
      "None: no compared estimate is lower than retain's. Not compared: Land clearing, Infrastructure, Operations.",
    );
    expect(reductionsNote(compareEmissions(repurpose({}), retain(same)))).toBe("Not assessed: no source has an estimate for both this option and retain.");
    expect(reductionsNote(compareEmissions(repurpose(same), null))).toBe("Not compared: this parcel has no retain option.");
    expect(reductionsNote(compareEmissions(repurpose({ ...same, operations: 0 }), retain(same)))).toBeNull();
  });
});

describe("formatTonnes and formatDifference", () => {
  it("gives each source its own unit, a recorded 0 as 0, and a missing figure as Not assessed", () => {
    expect(formatTonnes(120, "land_clearing")).toBe("120 tCO₂e");
    expect(formatTonnes(4.5, "operations")).toBe("4.5 tCO₂e a year");
    expect(formatTonnes(1234.56, "construction")).toBe("1,234.56 tCO₂e");
    expect(formatTonnes(0, "infrastructure")).toBe("0 tCO₂e");
    expect(formatTonnes(null, "operations")).toBe("Not assessed");
  });

  it("says more or less in words", () => {
    expect(formatDifference(30, "construction")).toBe("30 tCO₂e more than retain");
    expect(formatDifference(-1.5, "operations")).toBe("1.5 tCO₂e a year less than retain");
    expect(formatDifference(0, "operations")).toBe("Same as retain");
  });
});

describe("validateParcels", () => {
  const issuesOf = (extra: Record<string, unknown>) => {
    const result = validateParcels([makeParcel({ options: [{ ...makeOption(), ...extra } as LandOption] })]);
    return result.ok ? [] : result.issues.map((i) => `${i.path}: ${i.message}`);
  };

  it.each([0, 0.01, 0.07, 4.35, 1_000_000])("accepts %s with a reason and evidence", (tonnes) => {
    expect(issuesOf({ emissions: { construction: estimate(tonnes) } })).toEqual([]);
  });

  it("accepts a source that is not assessed with a reason, and 20 benefits of 500 characters", () => {
    expect(issuesOf({ emissions: { operations: estimate(null, "No record yet", []) }, resilienceBenefits: Array(20).fill("é".repeat(500)) })).toEqual([]);
  });

  const at = "parcels[0].options[0]";
  it.each<[string, Record<string, unknown>, string]>([
    ["an unknown source", { emissions: { transport: estimate(1) } }, `${at}.emissions.transport: is not a known field`],
    ["a negative figure", { emissions: { operations: estimate(-1) } }, `${at}.emissions.operations.tonnesCo2e: must not be negative`],
    ["a figure that is not finite", { emissions: { operations: estimate(Infinity) } }, "must be a finite number or null"],
    ["a figure as text", { emissions: { operations: { ...estimate(1), tonnesCo2e: "1" } } }, "must be a finite number or null"],
    ["a figure over 1,000,000", { emissions: { operations: estimate(1_000_000.01) } }, "must be at most 1000000"],
    ["three decimal places", { emissions: { operations: estimate(1.005) } }, "must have at most two decimal places"],
    ["a figure without a reason", { emissions: { operations: estimate(1, " ") } }, "operations.reason: must not be empty"],
    ["a figure without evidence", { emissions: { operations: estimate(1, "x", []) } }, "operations.evidenceIds: must cite at least one"],
    ["a 0 without evidence", { emissions: { operations: estimate(0, "x", []) } }, "operations.evidenceIds: must cite at least one"],
    ["evidence not on the parcel", { emissions: { operations: estimate(1, "x", ["E99"]) } }, "which is not on this parcel"],
    ["empty emissions", { emissions: {} }, `${at}.emissions: must be absent`],
    ["a stored total", { emissions: { operations: { ...estimate(1), total: 4 } } }, "operations.total: is not a known field"],
    ["21 benefits", { resilienceBenefits: Array(21).fill("Shade") }, "must list at most 20 benefits"],
    ["a blank benefit", { resilienceBenefits: ["Shade", " "] }, "resilienceBenefits[1]: must not be empty"],
    ["a benefit over 500 characters", { resilienceBenefits: ["a".repeat(501)] }, "must be 500 characters or fewer"],
    ["an empty list of benefits", { resilienceBenefits: [] }, "must be absent when no benefit is recorded"],
    ["benefits that are not a list", { resilienceBenefits: "Shade" }, "must be an array"],
    ["a measured amount", { measuredReductions: 5 }, `${at}.measuredReductions: is not a known field`],
  ])("refuses %s", (_name, extra, message) => {
    expect(issuesOf(extra).join("\n")).toContain(message);
  });
});

describe("validateOptionsEdit", () => {
  const parcel = makeParcel({ evidence: [makeEvidence({ id: "E1" }), makeEvidence({ id: "E2" })], options: [makeOption({ checks: [], ratings: noCitations() })] });
  function noCitations(): LandOption["ratings"] {
    return Object.fromEntries(Object.entries(makeOption().ratings).map(([d, r]) => [d, { ...r, evidenceIds: [] }])) as unknown as LandOption["ratings"];
  }
  const form = (source: EmissionSource, change: Partial<EmissionForm>, benefits = ""): OptionsForm => {
    const f = optionsToForm(parcel);
    Object.assign(f.options[0]!.emissions[source], change);
    f.options[0]!.resilienceBenefits = benefits;
    return f;
  };
  const run = (f: unknown) => validateOptionsEdit({ ...(f as OptionsForm), version: 0 }, parcel);
  const errorsOf = (f: unknown) => {
    const result = run(f);
    return result.ok ? {} : result.errors;
  };
  const p = "options.0.emissions.operations";

  it("reads blank fields as not assessed: neither field is stored", () => {
    const result = run(optionsToForm(parcel));
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(Object.hasOwn(result.data.options[0]!, "emissions")).toBe(false);
    expect(Object.hasOwn(result.data.options[0]!, "resilienceBenefits")).toBe(false);
    expect(newOptionForm("k", "retain").emissions).toEqual(optionsToForm(parcel).options[0]!.emissions);
  });

  it("accepts a figure, 0 included, with a reason and evidence, and benefits one per line", () => {
    for (const [tonnes, value] of [["0", 0], ["1,250.5", 1250.5]] as const) {
      const result = run(form("operations", { tonnes, reason: " Fuel ", evidence: ["E2"] }, "Shade\n\n Flood storage "));
      expect(result.ok && result.data.options[0]).toMatchObject({
        emissions: { operations: { tonnesCo2e: value, reason: "Fuel", evidenceIds: ["E2"] } },
        resilienceBenefits: ["Shade", "Flood storage"],
      });
    }
  });

  it("accepts a reason with no figure", () => {
    const result = run(form("operations", { reason: "No record yet" }));
    expect(result.ok && result.data.options[0]!.emissions).toEqual({ operations: { tonnesCo2e: null, reason: "No record yet", evidenceIds: [] } });
  });

  it.each<[string, OptionsForm, Record<string, unknown>]>([
    ["a negative figure", form("operations", { tonnes: "-3", reason: "x", evidence: ["E1"] }), { [`${p}.tonnes`]: expect.stringMatching(/^An estimate cannot be negative/) }],
    ["text", form("operations", { tonnes: "ten", reason: "x", evidence: ["E1"] }), { [`${p}.tonnes`]: expect.stringMatching(/^Enter a number of tonnes/) }],
    ["a figure over 1,000,000", form("operations", { tonnes: "1000001", reason: "x", evidence: ["E1"] }), { [`${p}.tonnes`]: "Must be at most 1,000,000." }],
    ["three decimal places", form("operations", { tonnes: "1.005", reason: "x", evidence: ["E1"] }), { [`${p}.tonnes`]: "Use at most 2 decimal places." }],
    ["a figure without evidence", form("operations", { tonnes: "0", reason: "x" }), { [`${p}.evidence`]: "Cite at least one evidence item for this estimate." }],
    ["a figure without a reason", form("operations", { tonnes: "0", evidence: ["E1"] }), { [`${p}.reason`]: "Give a reason for this estimate: how it was worked out." }],
    ["evidence with nothing else", form("operations", { evidence: ["E1"] }), { [`${p}.reason`]: "Give a reason, or cite no evidence." }],
    ["evidence that is not on the parcel", form("operations", { tonnes: "1", reason: "x", evidence: ["E9"] }), { [`${p}.evidence`]: expect.stringMatching(/not in the list/) }],
    ["21 benefits", form("operations", {}, Array(21).fill("Shade").join("\n")), { "options.0.resilienceBenefits": "List at most 20 items, one per line." }],
    ["a benefit over 500 characters", form("operations", {}, "a".repeat(501)), { "options.0.resilienceBenefits": "Keep each item to at most 500 characters." }],
  ])("refuses %s, beside its field", (_name, input, errors) => {
    expect(errorsOf(input)).toEqual(errors);
  });

  it("refuses an unknown or missing source as unreadable", () => {
    const unknown = optionsToForm(parcel) as unknown as { options: { emissions: Record<string, unknown> }[] };
    unknown.options[0]!.emissions.transport = { tonnes: "", reason: "", evidence: [] };
    const missing = optionsToForm(parcel) as unknown as { options: { emissions: Record<string, unknown> }[] };
    delete missing.options[0]!.emissions.operations;
    for (const f of [unknown, missing]) expect(errorsOf(f)).toEqual({ form: expect.stringMatching(/could not be read/) });
  });

  it("gives back every parcel's options unchanged", () => {
    for (const q of parcels) {
      const result = validateOptionsEdit({ ...optionsToForm(q), version: 0 }, q);
      expect(result.ok && result.data.options, q.id).toEqual(q.options);
    }
  });

  it("refuses removing evidence an estimate cites, in the form and in the whole parcel", () => {
    const q = byId(FULL);
    const f = optionsToForm(q);
    f.evidence = f.evidence.filter((e) => e.id !== "E7");
    const result = validateOptionsEdit({ ...f, version: 0 }, q);
    expect(result.ok ? {} : result.errors["options.0.emissions.operations.evidence"]).toMatch(/Cites evidence E7, which is being removed/);
    const whole = validateParcelEdit(q, { ...q, evidence: q.evidence.filter((e) => e.id !== "E7") });
    expect(whole.ok ? "" : whole.errors[0]).toMatch(/^Evidence E7 cannot be removed: option DL-SWK-034-retain's Land clearing emissions estimate/);
  });
});

describe("describeParcelChanges", () => {
  it("names each estimate that was set, changed or cleared, and changed benefits", () => {
    const of = (option: Partial<LandOption>) => makeParcel({ options: [{ ...makeOption({ id: "A" }), ...option }] });
    const none = of({});
    const some = of({ emissions: { operations: estimate(4.5) }, resilienceBenefits: ["Shade"] });
    expect(describeParcelChanges(none, some)).toEqual([
      "Option A: Operations emissions: Not assessed → 4.5 tCO₂e a year",
      "Option A: Climate resilience benefits changed",
    ]);
    expect(describeParcelChanges(some, none)[0]).toBe("Option A: Operations emissions: 4.5 tCO₂e a year → Not assessed");
    expect(describeParcelChanges(of({ emissions: { operations: estimate(0) } }), of({ emissions: { operations: estimate(null) } }))).toEqual([
      "Option A: Operations emissions: 0 tCO₂e a year → Not assessed",
    ]);
    expect(describeParcelChanges(of({ emissions: { operations: estimate(1) } }), of({ emissions: { operations: estimate(1, "Other", ["E2"]) } }))).toEqual([
      "Option A: Operations emissions: reason and evidence changed",
    ]);
  });
});

describe("revertClearsCarbon", () => {
  it("is true only when the parcel has estimates or benefits and its original has none", () => {
    const none = makeParcel({ options: [makeOption()] });
    const figures = makeParcel({ options: [retain({ operations: 1 })] });
    const benefits = makeParcel({ options: [makeOption({ resilienceBenefits: ["Shade"] })] });
    expect(revertClearsCarbon(none, figures)).toBe(true);
    expect(revertClearsCarbon(none, benefits)).toBe(true);
    expect(revertClearsCarbon(none, none)).toBe(false);
    expect(revertClearsCarbon(figures, benefits)).toBe(false);
    expect(revertClearsCarbon(null, figures)).toBe(false);
  });
});

describe("the decision engine", () => {
  it("gives every parcel the same result with and without emissions and benefits, and the preview shows no change", () => {
    for (const p of parcels) {
      const without = { ...p, options: p.options.map(bare) };
      const heavy = {
        ...p,
        options: p.options.map((o) => ({
          ...o,
          emissions: Object.fromEntries(EMISSION_SOURCES.map((s) => [s, estimate(1_000_000)])),
          resilienceBenefits: ["Shade"],
        })),
      };
      const result = recommendParcel(p);
      expect(recommendParcel(without), p.id).toEqual(result);
      expect(recommendParcel(heavy), p.id).toEqual(result);
      expect(compareOutcomes(result, recommendParcel(heavy)).changed, p.id).toBe(false);
    }
  });

  it("keeps its configuration", () => {
    expect(SCORING_CONFIG.version).toBe("2026-12-demo-1");
    expect(SCORING_CONFIG.weights).toEqual({ publicNeed: 25, fiscalValue: 20, readiness: 20, sustainability: 20, socialBenefit: 15 });
    expect(SCORING_CONFIG.bands).toEqual({ high: 75, moderate: 50 });
  });
});

describe("data/parcels.json", () => {
  const recorded = (p: Parcel) => p.options.some((o) => o.emissions !== undefined || o.resilienceBenefits !== undefined);
  const figures = (o: LandOption) => EMISSION_SOURCES.map((s) => o.emissions?.[s]?.tonnesCo2e ?? null);

  it("has estimates on at least three of parcels 13 to 40: one complete, one with no baseline figure, one with a gap", () => {
    const numbers = parcels.flatMap((p, i) => (recorded(p) ? [i + 1] : []));
    expect(numbers.length).toBeGreaterThanOrEqual(3);
    for (const n of numbers) expect(n >= 13 && n <= 40).toBe(true);
    for (const o of byId(FULL).options) expect(figures(o)).not.toContain(null);
    expect(figures(byId(NO_BASELINE_FIGURES).options[0]!)).toEqual([null, null, null, null]);
    expect(figures(byId(NO_BASELINE_FIGURES).options[1]!)).not.toContain(null);
    expect(figures(byId(GAP).options[0]!)).not.toContain(null);
    expect(figures(byId(GAP).options[1]!).filter((v) => v === null)).toHaveLength(1);
  });

  it("leaves the 12 original parcels unchanged and the 69 estimated lots with nothing recorded", () => {
    expect(parcelsJson.slice(0, 12)).toEqual(originalParcelsJson);
    const estimated = parcels.filter((p) => p.estimateOf !== undefined);
    expect(estimated).toHaveLength(69);
    for (const p of [...parcels.slice(0, 12), ...estimated]) expect(recorded(p), p.id).toBe(false);
  });
});

describe("on screen", () => {
  const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  function render(parcel: Parcel, hide = "") {
    search.value = hide === "" ? "" : `hide=${hide}`;
    const view = buildScenariosView(parcel);
    return renderToStaticMarkup(
      <ColumnChoiceProvider columns={view.columns} baselineId={view.baselineId}>
        <ScenarioTable />
        <EmissionsTable parcelId={parcel.id} />
        <ReductionsAndBenefits />
      </ColumnChoiceProvider>,
    );
  }
  const emissionsHtml = (html: string) => html.slice(html.indexOf('data-testid="emissions-table"'));
  const row = (html: string, source: EmissionSource) => text(new RegExp(`data-testid="emissions-${source}"(.*?)</tr>`).exec(html)![1]!.replace(/^[^>]*>/, "")).trim();

  it("shows every estimate beside retain's, with the difference in words", () => {
    const html = render(byId(FULL));
    expect(row(html, "land_clearing")).toBe("Land clearing 0 tCO₂e 4 tCO₂e 4 tCO₂e more than retain 0 tCO₂e Same as retain");
    expect(row(html, "operations")).toBe("Operations 3.5 tCO₂e a year 48 tCO₂e a year 44.5 tCO₂e a year more than retain 3.5 tCO₂e a year Same as retain");
    // The blocked option keeps its estimates and stays marked.
    expect(text(emissionsHtml(html))).toMatch(/Restricted Consider disposal/);
  });

  it("shows a gap as a gap", () => {
    expect(row(render(byId(NO_BASELINE_FIGURES)), "construction")).toBe("Construction Not assessed 1,450 tCO₂e Not compared: not assessed for the baseline");
    const gap = render(byId(GAP));
    expect(row(gap, "infrastructure")).toBe("Infrastructure 0 tCO₂e Not assessed Not compared: not assessed for this option");
    expect(text(gap)).toContain("Operations: 7.5 tCO₂e a year less than retain");
    expect(text(gap)).toContain("Not compared: Infrastructure.");
    expect(row(render(byId("DL-SEL-001")), "operations")).toContain("Not compared: not assessed for either");
  });

  it("marks a blocked option's lower estimate as blocked", () => {
    const parcel = makeParcel({ options: [retain({ operations: 4 }), repurpose({ operations: 1 }, { checks: [makeCheck({ status: "fail" })] })] });
    expect(text(render(parcel))).toMatch(/Possible future reductions \(modelled\) Repurpose \(Restricted at Gate 1\) Operations: 3 tCO₂e a year less than retain/);
  });

  it("shows estimates without differences when there is no retain option", () => {
    const html = render(makeParcel({ options: [repurpose({ operations: 4 })] }));
    expect(row(html, "operations")).toBe("Operations 4 tCO₂e a year");
    expect(text(html)).toContain("Not compared: this parcel has no retain option.");
  });

  it("hides an option everywhere when its column is hidden", () => {
    const shown = text(render(byId(FULL)));
    const html = text(render(byId(FULL), "DL-SWK-034-repurpose"));
    for (const words of ["620 tCO₂e", "One raised two-storey learning centre", "Rain gardens that hold back water"]) {
      expect(shown).toContain(words);
      expect(html).not.toContain(words);
    }
    expect(html).toContain("Assumes the land is mown as it is now");
  });

  it("says nothing has been measured for every parcel, and no banned word, total or average", () => {
    for (const p of parcels) {
      const html = text(render(p));
      expect(html, p.id).toContain(`Measured operational reductions ${MEASURED_REDUCTIONS}`);
      expect(bannedWordsIn(html), p.id).toEqual([]);
      expect(html, p.id).not.toMatch(/\b(total|average|overall|sum)\b/i);
    }
  });

  it("never shows a sum across sources, timings or options", () => {
    // Each figure is a different power of two, so every sum is a number of its own.
    const option = [1, 2, 4, 8];
    const baseline = [16, 32, 64, 128];
    const of = (values: number[]): Figures => Object.fromEntries(EMISSION_SOURCES.map((s, i) => [s, values[i]!]));
    const html = text(emissionsHtml(render(makeParcel({ options: [retain(of(baseline)), repurpose(of(option))] }))));
    const shown = new Set([...html.matchAll(/([\d,.]+) tCO₂e/g)].map((m) => Number(m[1]!.replaceAll(",", ""))));
    const differences = option.map((v, i) => baseline[i]! - v);
    expect([...shown].sort((a, b) => a - b)).toEqual([...new Set([...option, ...baseline, ...differences])].sort((a, b) => a - b));
  });

  it("the form has four sources and the benefits for each option, and says they change no score", () => {
    const parcel = byId(GAP);
    const html = renderToStaticMarkup(<OptionsEditor parcel={parcel} version={0} pending={false} onSave={() => {}} onInvalid={() => {}} />);
    expect(html.match(/data-testid="emission-row"/g)).toHaveLength(4 * parcel.options.length);
    expect(text(html)).toContain("They change no score or outcome.");
    expect(html).toContain('value="18.5"');
    expect(text(html)).toContain("Cover crops between the rows");
    expect(bannedWordsIn(text(html))).toEqual([]);
  });

  it("the Method section names the sources with their units, the missing totals and the three kinds", () => {
    const { emissions: method } = buildMethodView();
    expect(method.sources.map((s) => s.term)).toEqual(["Land clearing", "Construction", "Infrastructure", "Operations"]);
    expect(method.sources.map((s) => s.description.endsWith("in tCO₂e a year"))).toEqual([false, false, false, true]);
    expect(method.kinds.map((k) => k.term)).toEqual(["Measured operational reductions", "Possible future reductions", "Climate resilience benefits"]);
    expect(method.notes.join(" ")).toMatch(/No total is given.*never added together.*feed no score/);
    expect(bannedWordsIn(JSON.stringify(method))).toEqual([]);
  });
});
