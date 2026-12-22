import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import parcelsJson from "@/data/parcels.json";
import originalParcelsJson from "./data/original-parcels.json";
import { SCORING_CONFIG } from "@/lib/config/scoring";
import { bannedWordsIn } from "@/lib/config/wording";
import { recommendParcel } from "@/lib/decision-engine";
import { buildMethodView } from "@/lib/method";
import { changeSummary, describeParcelChanges, optionsToForm, sameParcel, validateOptionsEdit, validateParcelEdit } from "@/lib/parcel-edit";
import {
  screeningCoverage,
  SCREENING_GUIDANCE,
  SCREENING_LABELS,
  SCREENING_LEVEL_LABELS,
  SCREENING_REASON_MAX,
  screeningOf,
  screeningToForm,
  validateScreeningEdit,
  type ScreeningForm,
} from "@/lib/screening";
import { SCREENING_FACTORS, SCREENING_LEVELS, type Parcel, type ScreeningFactor, type ScreeningFinding } from "@/lib/types";
import { validateParcels } from "@/lib/validation";
import { makeEvidence, makeParcel } from "./helpers/builders";

// The edit form imports the Server Actions, which import the session and database.
vi.mock("@/app/admin/parcels/[id]/edit/actions", () => ({}));
const { ScreeningPanel } = await import("@/components/assessment/screening-panel");
const { ScreeningEditor } = await import("@/components/admin/screening-editor");
const { OptionsEditor } = await import("@/components/admin/options-editor");

// Ticket 45 (ARCHITECTURE.md §10.11, D31): the carbon and climate screening.
// Evidence for people to read, never a score, and "Not assessed" when missing.

const checked = validateParcels(parcelsJson);
if (!checked.ok) throw new Error("data/parcels.json is invalid");
const parcels = checked.data;
const FULL = "DL-SBH-021";
const PARTIAL = "DL-PHG-022";
const byId = (id: string): Parcel => structuredClone(parcels.find((p) => p.id === id)!);

const finding = (level: ScreeningFinding["level"], reason = "Invented reason", evidenceIds = ["EV-TEST-1"]): ScreeningFinding => ({
  level,
  reason,
  evidenceIds,
});
const screened = (screening: Parcel["screening"]): Parcel => makeParcel({ screening });
/** Without the key at all, as a parcel with nothing recorded is stored. */
function without(parcel: Parcel): Parcel {
  const copy = { ...parcel };
  delete copy.screening;
  return copy;
}
const allHigh = (parcel: Parcel): Parcel => ({
  ...parcel,
  screening: Object.fromEntries(SCREENING_FACTORS.map((f) => [f, finding("high", "x", parcel.evidence.slice(0, 1).map((e) => e.id))])),
});

describe("screeningOf and screeningCoverage", () => {
  it("lists the seven conditions in order, and a missing one is Not assessed, never Low concern", () => {
    const rows = screeningOf(makeParcel());
    expect(rows.map((r) => r.label)).toEqual([
      "Vegetation",
      "Soil",
      "Drainage",
      "Flood exposure",
      "Heat",
      "Ecological value",
      "Surrounding land use",
    ]);
    for (const row of rows) expect(row).toMatchObject({ level: null, levelLabel: "Not assessed", reason: "", evidenceIds: [] });
  });

  it("keeps the order whatever order the findings were recorded in", () => {
    const rows = screeningOf(screened({ heat: finding("low"), soil: finding("high") }));
    expect(rows.map((r) => r.factor)).toEqual(SCREENING_FACTORS);
    expect(rows.filter((r) => r.level !== null).map((r) => [r.factor, r.levelLabel])).toEqual([
      ["soil", "High concern"],
      ["heat", "Low concern"],
    ]);
  });

  it("counts a condition with only a reason as not assessed", () => {
    expect(screeningCoverage(makeParcel()).text).toBe("0 of 7 conditions assessed; 7 not assessed");
    expect(screeningCoverage(screened({ heat: finding("low"), soil: finding(null, "No study yet", []) }))).toEqual({
      assessed: 1,
      notAssessed: 6,
      text: "1 of 7 conditions assessed; 6 not assessed",
    });
    expect(screeningCoverage(byId(FULL)).text).toBe("7 of 7 conditions assessed");
  });
});

describe("data/parcels.json", () => {
  it("has at least five screenings on parcels 13 to 40: one full, one partial, one with high flood exposure", () => {
    const withScreening = parcels.flatMap((p, i) => (p.screening ? [{ p, number: i + 1 }] : []));
    expect(withScreening.length).toBeGreaterThanOrEqual(5);
    for (const { p, number } of withScreening) {
      expect(number, p.id).toBeGreaterThanOrEqual(13);
      expect(number, p.id).toBeLessThanOrEqual(40);
    }
    const assessed = withScreening.map(({ p }) => screeningCoverage(p).assessed);
    expect(assessed).toContain(7);
    expect(assessed.some((n) => n > 0 && n < 7)).toBe(true);
    expect(withScreening.some(({ p }) => p.screening?.flood_exposure?.level === "high")).toBe(true);
  });

  it("starts the 12 original parcels, unchanged, and all 69 estimated lots as not assessed", () => {
    expect(parcelsJson.slice(0, 12)).toEqual(originalParcelsJson);
    const estimated = parcels.filter((p) => p.estimateOf !== undefined);
    expect(estimated).toHaveLength(69);
    for (const p of [...parcels.slice(0, 12), ...estimated]) expect(Object.hasOwn(p, "screening"), p.id).toBe(false);
  });
});

describe("the decision engine", () => {
  it("gives every parcel the same result with its screening, without one, and with all seven at high concern", () => {
    for (const p of parcels) {
      const result = recommendParcel(p);
      expect(recommendParcel(without(p)), p.id).toEqual(result);
      expect(recommendParcel(allHigh(p)), p.id).toEqual(result);
    }
  });

  it("keeps its version, weights and bands from before this ticket", () => {
    expect(SCORING_CONFIG.version).toBe("2026-12-demo-1");
    expect(SCORING_CONFIG.weights).toEqual({ publicNeed: 25, fiscalValue: 20, readiness: 20, sustainability: 20, socialBenefit: 15 });
    expect(SCORING_CONFIG.bands).toEqual({ high: 75, moderate: 50 });
  });
});

describe("validateParcels", () => {
  const issuesOf = (screening: unknown) => {
    const result = validateParcels([{ ...makeParcel(), screening }]);
    return result.ok ? [] : result.issues.map((i) => `${i.path}: ${i.message}`);
  };

  it.each(SCREENING_LEVELS)("accepts %s with a reason and evidence", (level) => {
    expect(issuesOf({ soil: finding(level) })).toEqual([]);
  });

  it("accepts a condition that is not assessed with a reason, with or without evidence", () => {
    expect(issuesOf({ soil: finding(null, "No study yet", []), heat: finding(null) })).toEqual([]);
  });

  it.each<[string, unknown, string]>([
    ["an unknown condition", { noise: finding("low") }, "parcels[0].screening.noise: is not a known field"],
    ["an unknown level", { soil: { ...finding("low"), level: "severe" } }, "parcels[0].screening.soil.level: must be one of"],
    ["a level without a reason", { soil: finding("high", " ") }, "parcels[0].screening.soil.reason: must not be empty"],
    ["low concern without evidence", { soil: finding("low", "Fine", []) }, "parcels[0].screening.soil.evidenceIds: must cite at least one"],
    ["high concern without evidence", { soil: finding("high", "Bad", []) }, "parcels[0].screening.soil.evidenceIds: must cite at least one"],
    ["not assessed with a blank reason", { soil: finding(null, "", []) }, "parcels[0].screening.soil.reason: must not be empty"],
    ["a repeated citation", { soil: finding("low", "x", ["EV-TEST-1", "EV-TEST-1"]) }, "evidenceIds[1]: lists evidence"],
    ["evidence not on the parcel", { soil: finding("low", "x", ["E99"]) }, "which is not on this parcel"],
    ["an empty screening", {}, "parcels[0].screening: must be absent"],
    ["a screening that is not an object", [], "parcels[0].screening: must be an object"],
    ["a null condition", { soil: null }, "parcels[0].screening.soil: must be an object"],
    ["a missing field", { soil: { level: "low", reason: "x" } }, "parcels[0].screening.soil.evidenceIds: is required"],
    ["an added score", { soil: { ...finding("low"), score: 3 } }, "parcels[0].screening.soil.score: is not a known field"],
  ])("refuses %s", (_name, screening, message) => {
    expect(issuesOf(screening).join("\n")).toContain(message);
  });
});

describe("validateScreeningEdit", () => {
  const parcel = makeParcel({ evidence: [makeEvidence({ id: "E1" }), makeEvidence({ id: "E2" })] });
  const form = (factor: ScreeningFactor, change: Partial<ScreeningForm[ScreeningFactor]>): ScreeningForm => {
    const blank = screeningToForm(parcel);
    return { ...blank, [factor]: { ...blank[factor], ...change } };
  };
  const errorsOf = (input: unknown) => {
    const result = validateScreeningEdit(input, parcel);
    return result.ok ? {} : result.errors;
  };

  it("reads a blank form as no screening at all", () => {
    expect(validateScreeningEdit(screeningToForm(parcel), parcel)).toEqual({ ok: true, data: {} });
  });

  it.each(SCREENING_LEVELS)("accepts %s with a reason and evidence, trimming the reason", (level) => {
    expect(validateScreeningEdit(form("heat", { level, reason: "  Little shade ", evidence: ["E2", "E1"] }), parcel)).toEqual({
      ok: true,
      data: { screening: { heat: { level, reason: "Little shade", evidenceIds: ["E2", "E1"] } } },
    });
  });

  it("accepts not assessed with a reason, with or without evidence", () => {
    for (const evidence of [[], ["E1"]]) {
      expect(validateScreeningEdit(form("drainage", { reason: "The study has not been received", evidence }), parcel)).toEqual({
        ok: true,
        data: { screening: { drainage: { level: null, reason: "The study has not been received", evidenceIds: evidence } } },
      });
    }
  });

  it("gives back every seeded screening unchanged", () => {
    for (const p of parcels) {
      const result = validateScreeningEdit(screeningToForm(p), p);
      expect(result.ok && result.data, p.id).toEqual(p.screening ? { screening: p.screening } : {});
    }
  });

  it.each<[string, ScreeningForm, Record<string, string>]>([
    ["low concern with no evidence", form("flood_exposure", { level: "low", reason: "Dry" }), { "flood_exposure.evidence": "Cite at least one evidence item for this level." }],
    [
      "high concern with nothing else",
      form("flood_exposure", { level: "high" }),
      { "flood_exposure.evidence": "Cite at least one evidence item for this level.", "flood_exposure.reason": "Give a reason for this level." },
    ],
    ["evidence with no level or reason", form("soil", { evidence: ["E1"] }), { "soil.reason": "Give a reason, or cite no evidence." }],
    ["an unknown level", form("soil", { level: "severe", reason: "x", evidence: ["E1"] }), { "soil.level": "Choose a level from the list, or Not assessed." }],
    ["a repeated citation", form("soil", { level: "low", reason: "x", evidence: ["E1", "E1"] }), { "soil.evidence": "Cite each evidence item at most once." }],
    ["a control character", form("soil", { level: "low", reason: "a\nb", evidence: ["E1"] }), { "soil.reason": "Remove line breaks, tabs and other control characters." }],
    ["a reason over the limit", form("soil", { level: "low", reason: "é".repeat(SCREENING_REASON_MAX + 1), evidence: ["E1"] }), { "soil.reason": "Use at most 500 characters." }],
  ])("refuses %s, beside its field", (_name, input, errors) => {
    expect(errorsOf(input)).toEqual(errors);
  });

  it("accepts a reason of exactly 500 characters", () => {
    expect(errorsOf(form("soil", { level: "low", reason: "é".repeat(SCREENING_REASON_MAX), evidence: ["E1"] }))).toEqual({});
  });

  it("refuses evidence that is not on the parcel", () => {
    expect(errorsOf(form("soil", { level: "low", reason: "x", evidence: ["E9"] }))["soil.evidence"]).toMatch(/does not have/);
  });

  it.each<[string, unknown]>([
    ["null", null],
    ["a list", []],
    ["a missing condition", { vegetation: { level: "", reason: "", evidence: [] } }],
    ["an unknown condition", { ...screeningToForm(parcel), noise: { level: "", reason: "", evidence: [] } }],
    ["an unknown field", form("soil", { score: "5" } as object)],
    ["a reason that is not text", form("soil", { reason: 5 } as object)],
  ])("refuses %s as unreadable", (_name, input) => {
    expect(errorsOf(input)).toEqual({ form: "The form could not be read. Reload the page and try again." });
  });
});

describe("editing the rest of the parcel", () => {
  it("validateParcelEdit refuses removing evidence the screening cites, naming the condition", () => {
    const parcel = byId(FULL);
    // E7 is cited by the screening only.
    const result = validateParcelEdit(parcel, { ...parcel, evidence: parcel.evidence.filter((e) => e.id !== "E7") });
    expect(result).toEqual({
      ok: false,
      errors: [
        "Evidence E7 cannot be removed: the Vegetation screening, the Soil screening, the Drainage screening, the Heat screening and the Surrounding land use screening still cite it.",
      ],
    });
  });

  it("the Options and evidence form refuses it too, and accepts the parcel's own form", () => {
    const parcel = byId(FULL);
    const form = optionsToForm(parcel);
    expect(validateOptionsEdit({ ...form, version: 0 }, parcel).ok).toBe(true);
    const removed = validateOptionsEdit({ ...form, evidence: form.evidence.filter((e) => e.id !== "E7"), version: 0 }, parcel);
    expect(removed.ok ? {} : removed.errors).toEqual({
      evidence: expect.stringMatching(/^Evidence E7 cannot be removed: the climate screening still cites it \(Vegetation, Soil,/),
    });
  });

  it("describeParcelChanges names a level that was set, changed or cleared, and a changed reason or evidence", () => {
    const none = makeParcel();
    const high = screened({ flood_exposure: finding("high") });
    const low = screened({ flood_exposure: finding("low") });
    expect(describeParcelChanges(none, high)).toEqual(["Screening, Flood exposure: Not assessed → High concern"]);
    expect(describeParcelChanges(high, low)).toEqual(["Screening, Flood exposure: High concern → Low concern"]);
    expect(describeParcelChanges(low, none)).toEqual(["Screening, Flood exposure: Low concern → Not assessed"]);
    expect(describeParcelChanges(low, screened({ flood_exposure: finding("low", "Other", []) }))).toEqual([
      "Screening, Flood exposure: reason and evidence changed",
    ]);
    expect(changeSummary(none, screened({ soil: finding(null, "No study yet", []) }), "nothing")).toBe("Screening, Soil: reason changed");
    expect(sameParcel(none, high)).toBe(false);
  });
});

describe("on screen", () => {
  const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const panel = (parcel: Parcel, isAdmin = false) => renderToStaticMarkup(<ScreeningPanel parcel={parcel} isAdmin={isAdmin} />);
  const row = (html: string, factor: ScreeningFactor) => text(new RegExp(`data-testid="screening-${factor}".*?</tr>`).exec(html)![0].replace(/^[^>]*>/, ""));
  const tone = (html: string, label: string) => new RegExp(`<span class="([^"]*)">${label}</span>`).exec(html)![1];

  it("the panel lists seven conditions as Not assessed when nothing is recorded", () => {
    const html = panel(makeParcel());
    expect(text(html)).toContain("0 of 7 conditions assessed; 7 not assessed");
    expect(html.match(/>Not assessed<\/span>/g)).toHaveLength(7);
    expect(html).not.toMatch(/>Low concern</);
    expect(text(html)).toContain("This screening supports the sustainability rating. It is not a score and does not change the result.");
  });

  it("the panel shows each level, reason and evidence, with a download link for a linked document", () => {
    const parcel = byId(PARTIAL);
    const e5 = parcel.evidence.find((e) => e.id === "E5")!;
    Object.assign(e5, { documentId: "00000000-0000-4000-8000-000000000001", documentVersion: 2 });
    const html = panel(parcel);
    expect(row(html, "flood_exposure")).toMatch(/Flood exposure High concern Riverside site floods in heavy rain\. E5.*download/);
    expect(row(html, "ecological_value")).toContain("Not assessed The river bank has not been surveyed for habitat.");
    expect(row(html, "soil")).toContain("Not assessed Nothing recorded");
    expect(html).toContain("/documents/00000000-0000-4000-8000-000000000001/2");
  });

  it("styles Not assessed differently from every level", () => {
    const html = panel(byId(FULL)) + panel(makeParcel());
    const styles = [SCREENING_LEVEL_LABELS.low, SCREENING_LEVEL_LABELS.moderate, SCREENING_LEVEL_LABELS.high, "Not assessed"].map((l) => tone(html, l));
    expect(new Set(styles).size).toBe(4);
  });

  it("shows the edit link to administrators only", () => {
    expect(panel(makeParcel(), true)).toContain('href="/admin/parcels/DL-TST-001/edit?tab=screening"');
    expect(panel(makeParcel())).not.toContain("Edit screening");
  });

  it("the tab has one group per condition with its guidance, and says it changes no outcome", () => {
    const html = renderToStaticMarkup(<ScreeningEditor parcel={byId(PARTIAL)} pending={false} onSave={() => {}} onInvalid={() => {}} />);
    for (const f of SCREENING_FACTORS) {
      expect(html).toContain(`data-testid="screening-field-${f}"`);
      expect(text(html)).toContain(SCREENING_GUIDANCE[f].toLowerCase());
    }
    expect(text(html)).toContain("The screening does not change the outcome");
    expect(html).toContain('href="/admin/parcels/DL-PHG-022/edit?tab=options"');
  });

  it("the Options and evidence tab shows the coverage beside sustainability, and blocks removing evidence the screening cites", () => {
    const html = renderToStaticMarkup(<OptionsEditor parcel={byId(FULL)} version={0} pending={false} onSave={() => {}} onInvalid={() => {}} />);
    expect(html.match(/data-testid="screening-reference"/g)).toHaveLength(byId(FULL).options.length);
    expect(text(html)).toContain("7 of 7 conditions assessed. Nothing is filled in from it.");
    const remove = (id: string) => new RegExp(`<button[^>]*aria-label="Remove evidence ${id}"[^>]*>`).exec(html)![0];
    expect(remove("E7")).toContain("disabled");
    expect(remove("E1")).not.toMatch(/disabled=""/);
  });

  it("the Method section names every condition and level, and says they are illustrative and feed no score", () => {
    const { screening } = buildMethodView();
    expect(screening.conditions.map((c) => c.term)).toEqual(Object.values(SCREENING_LABELS));
    expect(screening.levels.map((l) => l.term)).toEqual(["Not assessed", "Low concern", "Moderate concern", "High concern"]);
    expect(screening.notes.join(" ")).toMatch(/illustrative and not validated.*feed no score/);
  });

  it("the panel, the tab and the Method section have no banned word and no total, average or overall level", () => {
    const { screening } = buildMethodView();
    const tab = renderToStaticMarkup(<ScreeningEditor parcel={byId(FULL)} pending={false} onSave={() => {}} onInvalid={() => {}} />);
    for (const content of [text(panel(byId(FULL), true)), text(panel(makeParcel())), text(tab), JSON.stringify(screening)]) {
      expect(bannedWordsIn(content)).toEqual([]);
      expect(content).not.toMatch(/\b(total|average|overall)\b/i);
    }
  });
});
