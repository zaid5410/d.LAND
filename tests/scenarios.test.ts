import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import { assessmentViewFrom, buildAssessmentView } from "@/lib/assessment";
import { SCORING_CONFIG } from "@/lib/config/scoring";
import { recommendParcel } from "@/lib/decision-engine";
import {
  buildScenariosView,
  formatAnnualNetCost,
  formatPoints,
  parseHiddenColumns,
  type ScenarioColumn,
  type ScenariosView,
} from "@/lib/scenarios";
import type { Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";
import { makeCheck, makeOption, makeParcel, makeRating, makeRatings } from "./helpers/builders";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Ticket 17: scenarios screen data (ARCHITECTURE.md §8.4, §10.2).

const validation = validateParcels(parcelsJson);
if (!validation.ok) throw new Error("data/parcels.json is invalid");
const parcels: Parcel[] = validation.data;
const parcel = (id: string) => parcels.find((p) => p.id === id)!;
const view = (id: string) => buildScenariosView(parcel(id));
const column = (v: ScenariosView, id: string): ScenarioColumn => v.columns.find((c) => c.id === id)!;


describe("buildScenariosView: DL-SEL-001 (Scenarios artboard)", () => {
  const v = view("DL-SEL-001");

  it("shows the four options with retain first as the baseline", () => {
    expect(v.baselineId).toBe("DL-SEL-001-retain");
    expect(v.columns.map((c) => [c.kicker, c.name, c.tone])).toEqual([
      ["Baseline", "Retain", "baseline"],
      ["Suggested for review", "Repurpose", "suggested"],
      ["Alternative", "Lease / shared use", "other"],
      ["Restricted", "Consider disposal", "blocked"],
    ]);
    expect(v.scoringVersion).toBe(SCORING_CONFIG.version);
  });

  it("matches the artboard's gates, scores and differences against retain", () => {
    expect(v.columns.map((c) => [c.gate1, c.gate2, c.delta])).toEqual([
      ["Eligible", "49 · low", { kind: "baseline" }],
      ["Eligible", "79 · high", { kind: "difference", points: 30 }],
      ["Eligible", "61 · moderate", { kind: "difference", points: 12 }],
      ["Restricted: Title conditions", "Not assessed: blocked at Gate 1", { kind: "not_compared", reason: "Not compared: blocked at Gate 1" }],
    ]);
  });

  it("shows costs, funding, risks and impacts for every option, including the blocked one", () => {
    expect(v.columns.map((c) => [c.capitalCost, c.annualNetCost, c.funding])).toEqual([
      ["RM 0", "RM 86,000 a year", "Not required"],
      ["RM 3,800,000", "RM 120,000 a year", "Unconfirmed"],
      ["RM 400,000", "-RM 95,000 a year (net income)", "Identified (simulated)"],
      ["RM 0", "Not recorded", "Not required"],
    ]);
    const disposal = column(v, "DL-SEL-001-disposal");
    expect(disposal.risks).toEqual(["Breach of title condition"]);
    expect(disposal.nonMonetisedImpacts).toEqual(["Permanent loss of public land"]);
    expect(column(v, "DL-SEL-001-repurpose").nonMonetisedImpacts).toEqual(["Community cohesion", "Youth programmes", "Inclusion"]);
  });

  it("builds the highlight tiles from the engine", () => {
    expect(v.highlights).toEqual([
      { label: "Highest eligible score", value: "Repurpose · 79", note: "+30 points against retain." },
      { label: "Main trade-off", value: "RM 3,800,000 capital", note: "Funding unconfirmed for Repurpose." },
      { label: "Cost of keeping (retain)", value: "RM 86,000 a year", note: "Retain score: 49 · low." },
    ]);
  });

  it("explains why the blocked option has no score", () => {
    expect(v.blockedNotes).toHaveLength(1);
    expect(v.blockedNotes[0]).toMatch(/^Consider disposal is restricted at Gate 1 \(Title conditions: /);
    expect(v.blockedNotes[0]).toContain("so it has no score and no score difference");
  });

  it("takes uncertainties and review triggers from the decision summary", () => {
    const summary = buildAssessmentView(parcel("DL-SEL-001")).summary;
    if (summary.kind !== "suggested") throw new Error("expected a suggested summary");
    expect(v.watch).toEqual([
      { title: "Uncertainties", items: summary.uncertainties },
      { title: "Review triggers", items: summary.reviewTriggers },
    ]);
  });
});

describe("buildScenariosView: every parcel", () => {
  it.each(parcels.map((p) => p.id))("%s: compares every option with retain, using the engine's vsBaseline", (id) => {
    const p = parcel(id);
    const v = view(id);
    const r = recommendParcel(p);
    expect(v.columns).toHaveLength(p.options.length);
    expect(v.columns[0]!.isBaseline).toBe(true);
    for (const c of v.columns) {
      const a = r.assessments.find((x) => x.optionId === c.id)!;
      if (c.isBaseline) {
        expect(c.delta).toEqual({ kind: "baseline" });
        continue;
      }
      // A score difference only when both scores are complete.
      const diff = a.vsBaseline!.scoreDifference;
      if (diff === null) expect(c.delta.kind).toBe("not_compared");
      else expect(c.delta).toEqual({ kind: "difference", points: diff });
      // A blocked option never shows a score.
      if (a.gate1.status !== "eligible") {
        expect(c.gate2).toBe("Not assessed: blocked at Gate 1");
        expect(c.tone).toBe("blocked");
      }
    }
    expect(JSON.stringify(v)).not.toMatch(BANNED);
  });

  it("is serialisable and deterministic", () => {
    for (const p of parcels) {
      const v = buildScenariosView(p);
      expect(JSON.parse(JSON.stringify(v))).toEqual(v);
      expect(buildScenariosView(p)).toEqual(v);
    }
  });

  it("does not mutate the parcel", () => {
    const p = structuredClone(parcel("DL-SEL-001"));
    buildScenariosView(p);
    expect(p).toEqual(parcel("DL-SEL-001"));
  });
});

describe("buildScenariosView: outcomes", () => {
  it("DL-WPK-002: the restricted and unverified options have no score; retain is top so there is no trade-off", () => {
    const v = view("DL-WPK-002");
    expect(v.columns.map((c) => c.kicker)).toEqual(["Baseline", "Restricted", "Verification required"]);
    expect(v.columns.slice(1).every((c) => c.gate2 === "Not assessed: blocked at Gate 1")).toBe(true);
    expect(v.highlights[1]).toEqual({
      label: "Main trade-off",
      value: "None against retain",
      note: "No other eligible option scores higher than retain.",
    });
    expect(v.blockedNotes).toHaveLength(2);
    expect(v.watch.map((w) => w.title)).toEqual(["Review triggers"]);
  });

  it("DL-KDH-003: an incomplete score is not compared with retain", () => {
    const c = column(view("DL-KDH-003"), "DL-KDH-003-repurpose");
    expect(c.gate2).toBe("Incomplete: Sustainability not rated");
    expect(c.delta).toEqual({ kind: "not_compared", reason: "Not compared: score incomplete" });
  });

  it("DL-JHR-004: retain suggested (strategic retention) shows a negative difference for the alternative", () => {
    const v = view("DL-JHR-004");
    expect(column(v, "DL-JHR-004-retain").kicker).toBe("Baseline · suggested for review");
    expect(column(v, "DL-JHR-004-lease").delta).toEqual({ kind: "difference", points: -25 });
    expect(v.highlights[0]).toMatchObject({ value: "Retain · 81", note: "Retain (the baseline) scores highest." });
  });

  it("DL-PHG-007: a tie names both options and never picks one", () => {
    const v = view("DL-PHG-007");
    expect(v.highlights[0]).toEqual({
      label: "Highest eligible score",
      value: "Repurpose and Lease / shared use · 72",
      note: "Tied: the engine does not choose between them.",
    });
    expect(v.columns.filter((c) => c.kicker === "Top score · further review")).toHaveLength(2);
    expect(v.columns.some((c) => c.kicker === "Suggested for review")).toBe(false);
  });

  it("DL-PNG-006: a blocked baseline is still shown, and nothing is compared with it", () => {
    const v = view("DL-PNG-006");
    expect(column(v, "DL-PNG-006-retain").gate2).toBe("Not assessed: blocked at Gate 1");
    expect(column(v, "DL-PNG-006-retain").annualNetCost).toBe("Not recorded");
    expect(v.highlights[0]).toMatchObject({ value: "None" });
    expect(v.highlights[2]).toMatchObject({ value: "Not recorded", note: "Retain score: Not assessed: blocked at Gate 1." });
  });

  it("a baseline with an incomplete score: no difference for a complete option", () => {
    const p = makeParcel({
      options: [
        makeOption({ id: "R", pathway: "retain", ratings: makeRatings(3, { sustainability: makeRating(null) }) }),
        makeOption({ id: "U", pathway: "repurpose", ratings: makeRatings(4) }),
      ],
    });
    const v = buildScenariosView(p);
    expect(column(v, "U").delta).toEqual({ kind: "not_compared", reason: "Not compared: baseline score incomplete" });
    expect(v.highlights[0]!.note).toBe("Retain has no complete score to compare against.");
  });

  it("no retain option: no baseline, the no_baseline notice and no differences", () => {
    const p = makeParcel({
      options: [
        makeOption({ id: "U", pathway: "repurpose", ratings: makeRatings(4) }),
        makeOption({ id: "L", pathway: "lease_shared", ratings: makeRatings(3) }),
      ],
    });
    const v = buildScenariosView(p);
    expect(v.baselineId).toBeNull();
    expect(v.columns.map((c) => c.id)).toEqual(["U", "L"]);
    expect(v.columns.every((c) => !c.isBaseline && c.delta.kind === "no_baseline")).toBe(true);
    expect(v.highlights[0]!.note).toBe("No retain option to compare against.");
    expect(v.highlights[2]).toEqual({
      label: "Cost of keeping (retain)",
      value: "No baseline",
      note: "No retain option is recorded for this parcel.",
    });
  });

  it("an option with no Gate 1 checks says so", () => {
    const p = makeParcel({ options: [makeOption(), makeOption({ id: "U", pathway: "repurpose", checks: [] })] });
    const v = buildScenariosView(p);
    expect(column(v, "U").gate1).toBe("Verification required: no Gate 1 checks recorded");
    expect(v.blockedNotes[0]).toContain("(no Gate 1 checks recorded)");
  });

  it("repeated pathways are told apart by option ID", () => {
    const p = makeParcel({
      options: [
        makeOption(),
        makeOption({ id: "U1", pathway: "repurpose", ratings: makeRatings(4) }),
        makeOption({ id: "U2", pathway: "repurpose", checks: [makeCheck({ status: "fail" })] }),
      ],
    });
    expect(buildScenariosView(p).columns.map((c) => c.name)).toEqual(["Retain", "Repurpose (U1)", "Repurpose (U2)"]);
  });

  it("a parcel with no options has no columns", () => {
    const v = buildScenariosView(makeParcel({ options: [] }));
    expect(v.columns).toEqual([]);
    expect(v.baselineId).toBeNull();
  });
});

describe("assessmentViewFrom", () => {
  it("gives the same view as buildAssessmentView", () => {
    for (const p of parcels) expect(assessmentViewFrom(p, recommendParcel(p))).toEqual(buildAssessmentView(p));
  });
});

describe("formatting helpers", () => {
  it("formatPoints signs the difference", () => {
    expect(formatPoints(30)).toBe("+30 points");
    expect(formatPoints(-25)).toBe("-25 points");
    expect(formatPoints(1)).toBe("+1 point");
    expect(formatPoints(0)).toBe("0 points");
  });

  it("formatAnnualNetCost marks net income and never shows a gap as zero", () => {
    expect(formatAnnualNetCost(86_000)).toBe("RM 86,000 a year");
    expect(formatAnnualNetCost(-95_000)).toBe("-RM 95,000 a year (net income)");
    expect(formatAnnualNetCost(0)).toBe("RM 0 a year");
    expect(formatAnnualNetCost(null)).toBe("Not recorded");
  });
});

describe("parseHiddenColumns", () => {
  const ids = ["R", "U", "L"];

  it("reads known IDs and never hides the baseline", () => {
    expect(parseHiddenColumns("U,R,X", ids, "R")).toEqual(new Set(["U"]));
    expect(parseHiddenColumns(null, ids, "R")).toEqual(new Set());
    expect(parseHiddenColumns("", ids, "R")).toEqual(new Set());
  });

  it("may hide every non-baseline column, since the baseline stays", () => {
    expect(parseHiddenColumns("U,L", ids, "R")).toEqual(new Set(["U", "L"]));
  });

  it("without a baseline, ignores a list that would hide every column", () => {
    expect(parseHiddenColumns("R,U,L", ids, null)).toEqual(new Set());
    expect(parseHiddenColumns("R,U", ids, null)).toEqual(new Set(["R", "U"]));
  });
});
