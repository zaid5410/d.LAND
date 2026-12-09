import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import {
  assessmentQuery,
  buildAssessmentView,
  parseHidden,
  selectOption,
  type AssessmentView,
  type OptionView,
} from "@/lib/assessment";
import { SCORING_CONFIG, type ScoringConfig } from "@/lib/config/scoring";
import { ADVISORY_NOTICE, recommendParcel } from "@/lib/decision-engine";
import type { Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";
import { makeCheck, makeEvidence, makeOption, makeParcel, makeRating, makeRatings } from "./helpers/builders";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Ticket 16: assessment screen data (ARCHITECTURE.md §8, §10.2, D8).

const validation = validateParcels(parcelsJson);
if (!validation.ok) throw new Error("data/parcels.json is invalid");
const parcels: Parcel[] = validation.data;
const parcel = (id: string) => parcels.find((p) => p.id === id)!;
const view = (id: string) => buildAssessmentView(parcel(id));
const option = (v: AssessmentView, id: string): OptionView => v.options.find((o) => o.id === id)!;


describe("buildAssessmentView: DL-SEL-001 (Assessment artboard)", () => {
  const v = view("DL-SEL-001");

  it("shows the parcel's facts and the scoring version", () => {
    expect(v.facts).toBe("Petaling, Selangor · KPM · 4.2 ha · Idle · Holding cost RM 86,000 a year");
    expect(v.scoringVersion).toBe(SCORING_CONFIG.version);
  });

  it("lists every option, with retain as the baseline and repurpose suggested", () => {
    expect(v.options.map((o) => [o.label, o.gate1.status, o.gate2Summary, o.isSuggested])).toEqual([
      ["Retain (baseline)", "eligible", "49 · low", false],
      ["Repurpose", "eligible", "79 · high", true],
      ["Lease / shared use", "eligible", "61 · moderate", false],
      ["Consider disposal", "restricted", "Not assessed", false],
    ]);
    expect(v.defaultOptionId).toBe("DL-SEL-001-repurpose");
    expect(v.blockedAlert).toBeNull();
  });

  it("shows the suggested option's scorecard with the engine's points and its evidence", () => {
    const g = option(v, "DL-SEL-001-repurpose").gate2;
    if (g.status !== "complete") throw new Error("expected a complete score");
    expect(g.score).toBe(79);
    expect(g.band).toBe("high");
    expect(g.contributions.map((c) => c.points)).toEqual([20, 12, 16, 16, 15]);
    expect(g.contributions.reduce((sum, c) => sum + (c.points ?? 0), 0)).toBe(79);
    expect(g.contributions[0]!.evidence[0]).toMatchObject({ id: "E4" });
    expect(g.contributions[0]!.evidence[0]!.description).not.toBeNull();
  });

  it("shows every Gate 1 check with its evidence", () => {
    const g1 = option(v, "DL-SEL-001-repurpose").gate1;
    expect(g1.label).toBe("Eligible for comparative appraisal · not a legal approval");
    expect(g1.checks.length).toBe(parcel("DL-SEL-001").options[1]!.checks.length);
    expect(g1.checks.every((c) => c.evidence.every((e) => e.description !== null))).toBe(true);
  });

  it("gives the suggested summary with rationale, uncertainties and review triggers", () => {
    const s = v.summary;
    if (s.kind !== "suggested") throw new Error("expected a suggestion");
    expect(s.heading).toBe("Suggested for review: Repurpose");
    expect(s.lead).toBe(recommendParcel(parcel("DL-SEL-001")).rationale[0]);
    expect(s.lead).toContain("Not an approval.");
    expect(s.rationale).toEqual(recommendParcel(parcel("DL-SEL-001")).rationale.slice(1));
    const repurpose = parcel("DL-SEL-001").options[1]!;
    for (const risk of repurpose.risks) expect(s.uncertainties).toContain(risk);
    expect(s.uncertainties.some((u) => u.includes("indicative / modelled"))).toBe(true);
    expect(s.uncertainties).toContain("Funding is unconfirmed.");
    expect(s.reviewTriggers).toContain("Review date 31 Mar 2027.");
    expect(s.reviewTriggers).toContain("Funding not confirmed by 31 Mar 2027.");
  });

  it("puts the advisory notice on every option's Gate 3", () => {
    expect(v.options.every((o) => o.gate3.advisoryNotice === ADVISORY_NOTICE)).toBe(true);
    expect(option(v, "DL-SEL-001-repurpose").gate3.toResolve).toEqual([]);
  });
});

describe("buildAssessmentView: DL-WPK-002 (AssessmentBlocked artboard)", () => {
  const v = view("DL-WPK-002");

  it("goes to further review with Gate 1 and low-score flags", () => {
    expect(v.outcome).toBe("further_review");
    const s = v.summary;
    if (s.kind !== "further_review") throw new Error("expected further review");
    expect(s.heading).toBe("Further review: no option can be suggested yet.");
    expect(s.flags.map((f) => f.label)).toEqual(["Blocked at Gate 1", "Verification required", "Low score"]);
    expect(s.reviewTriggers.some((t) => t.startsWith("Repurpose: Rights and encroachment"))).toBe(true);
    // The earliest review date across the options.
    expect(s.reviewTriggers).toContain("Review date 31 Mar 2027.");
  });

  it("shows the blocked option in detail by default, with its failed check", () => {
    expect(v.defaultOptionId).toBe("DL-WPK-002-repurpose");
    const repurpose = option(v, "DL-WPK-002-repurpose");
    expect(repurpose.gate1.status).toBe("restricted");
    expect(repurpose.gate1.label).toBe("Restricted");
    expect(repurpose.gate1.note).toBe("1 fail and 1 unknown. The option is restricted and cannot be suggested.");
    expect(repurpose.gate1.checks.find((c) => c.status === "fail")!.criterion).toBe("Rights and encroachment");
    expect(repurpose.gate3.heading).toBe("Gate 3 · Who resolves the blocking issues?");
    expect(repurpose.gate3.toResolve).toEqual([expect.stringMatching(/^Rights and encroachment: /)]);
  });

  it("never shows a score for a blocked option (D8)", () => {
    for (const id of ["DL-WPK-002-repurpose", "DL-WPK-002-lease"]) {
      const o = option(v, id);
      expect(o.gate2Summary).toBe("Not assessed");
      expect(o.gate2.status).toBe("not_assessed");
      expect(o.gate2).not.toHaveProperty("score");
      if (o.gate2.status !== "not_assessed") throw new Error("expected not assessed");
      expect(o.gate2.ratingsOnFile.every((r) => r.points === null)).toBe(true);
    }
    // The ratings on file would total 85; that figure appears nowhere.
    expect(JSON.stringify(v)).not.toMatch(/\b85\b/);
  });

  it("lists the blocking checks above the options", () => {
    expect(v.blockedAlert?.heading).toBe("2 options blocked at Gate 1. A score cannot override Gate 1.");
    expect(v.blockedAlert?.items[0]).toMatch(/^Repurpose: Rights and encroachment fail — /);
    expect(v.blockedAlert?.items.some((i) => i.startsWith("Lease / shared use:"))).toBe(true);
  });
});

describe("buildAssessmentView: other outcomes", () => {
  it("missing evidence: shows the flag, the missing dimensions and the incomplete option", () => {
    const v = view("DL-KDH-003");
    const s = v.summary;
    if (s.kind !== "further_review") throw new Error("expected further review");
    expect(s.flags.map((f) => f.kind)).toEqual(["missing_evidence"]);
    expect(s.rationale.some((l) => l.includes("cannot be scored"))).toBe(true);
    const incomplete = v.options.find((o) => o.gate2.status === "incomplete")!;
    expect(v.defaultOptionId).toBe(incomplete.id);
    if (incomplete.gate2.status !== "incomplete") throw new Error("expected incomplete");
    expect(incomplete.gate2.missing.length).toBeGreaterThan(0);
    expect(incomplete.gate2).not.toHaveProperty("score");
    expect(incomplete.gate2Summary).toBe("Incomplete");
    expect(s.reviewTriggers.some((t) => t.endsWith("rating recorded."))).toBe(true);
  });

  it("tie: flags it, suggests both for review and shows the first", () => {
    const v = view("DL-PHG-007");
    const s = v.summary;
    if (s.kind !== "further_review") throw new Error("expected further review");
    expect(s.flags.map((f) => f.kind)).toEqual(["tie"]);
    expect(s.rationale.some((l) => l.includes("the engine does not choose between tied options"))).toBe(true);
    expect(v.options.filter((o) => o.isSuggested).map((o) => o.id)).toEqual([
      "DL-PHG-007-repurpose",
      "DL-PHG-007-lease",
    ]);
    expect(v.defaultOptionId).toBe("DL-PHG-007-repurpose");
  });

  it("retain: keeps strategic retention as the suggestion", () => {
    const v = view("DL-JHR-004");
    expect(v.outcome).toBe("retain");
    const s = v.summary;
    if (s.kind !== "suggested") throw new Error("expected a suggestion");
    expect(s.heading).toBe("Suggested for review: Retain (strategic retention)");
    expect(s.lead).toContain("strategic retention is kept");
    expect(v.defaultOptionId).toBe("DL-JHR-004-retain");
  });

  it("no eligible options: every option is blocked and the alert says so", () => {
    const v = view("DL-PNG-006");
    expect(v.blockedAlert?.heading).toBe("Every option is blocked at Gate 1. A score cannot override Gate 1.");
    const s = v.summary;
    if (s.kind !== "further_review") throw new Error("expected further review");
    // The Gate 1 flags already explain why; "no eligible options" is not repeated.
    expect(s.flags.map((f) => f.kind)).toEqual(["verification_required"]);
    expect(v.options.every((o) => o.gate2.status === "not_assessed")).toBe(true);
  });
});

describe("buildAssessmentView: every parcel", () => {
  it.each(parcels.map((p) => p.id))("%s: matches the engine and uses no banned wording", (id) => {
    const v = view(id);
    const r = recommendParcel(parcel(id));
    expect(v.outcome).toBe(r.outcome);
    expect(v.scoringVersion).toBe(r.scoringVersion);
    expect(v.options.map((o) => o.id)).toEqual(parcel(id).options.map((o) => o.id));
    expect(v.defaultOptionId).not.toBeNull();
    for (const o of v.options) {
      const a = r.assessments.find((x) => x.optionId === o.id)!;
      expect(o.gate1.status).toBe(a.gate1.status);
      expect(o.gate2.status).toBe(a.gate2.status);
      if (a.gate1.status !== "eligible") expect(o.gate2.status).toBe("not_assessed");
    }
    expect(JSON.stringify(v)).not.toMatch(BANNED);
  });
});

describe("buildAssessmentView: edge cases", () => {
  it("handles an option with no checks, unknown evidence IDs, null values and repeated pathways", () => {
    const p = makeParcel({
      annualHoldingCostMyr: null,
      evidence: [makeEvidence()],
      options: [
        makeOption({ id: "A-RETAIN" }),
        makeOption({
          id: "A-LEASE-1",
          pathway: "lease_shared",
          checks: [makeCheck({ evidenceIds: ["EV-MISSING"] })],
          ratings: makeRatings(4, { sustainability: makeRating(null) }),
        }),
        makeOption({ id: "A-LEASE-2", pathway: "lease_shared", checks: [], reviewDate: null, capitalCostMyr: null }),
      ],
    });
    const v = buildAssessmentView(p);
    expect(v.facts).toContain("Holding cost not recorded");
    expect(v.options.map((o) => o.label)).toEqual([
      "Retain (baseline)",
      "Lease / shared use (A-LEASE-1)",
      "Lease / shared use (A-LEASE-2)",
    ]);
    const lease1 = option(v, "A-LEASE-1");
    expect(lease1.gate1.checks[0]!.evidence).toEqual([{ id: "EV-MISSING", description: null, source: null, asOf: null, document: null }]);
    expect(lease1.gate2.status).toBe("incomplete");
    const lease2 = option(v, "A-LEASE-2");
    expect(lease2.gate1.status).toBe("verification_required");
    expect(lease2.gate1.note).toBe("No Gate 1 checks recorded. An option cannot pass a gate that has not been checked.");
    if (lease2.gate2.status !== "not_assessed") throw new Error("expected not assessed");
    expect(lease2.gate2.ratingsOnFile).toHaveLength(5);
    // Blocked options are shown first by default, before incomplete ones.
    expect(v.defaultOptionId).toBe("A-LEASE-2");
    const s = v.summary;
    if (s.kind !== "further_review") throw new Error("expected further review");
    expect(s.reviewTriggers).toContain("Lease / shared use (A-LEASE-2): Gate 1 checks recorded.");
  });

  it("a parcel with no options shows nothing in detail", () => {
    const v = buildAssessmentView(makeParcel({ options: [] }));
    expect(v.options).toEqual([]);
    expect(v.defaultOptionId).toBeNull();
    expect(v.summary.kind).toBe("further_review");
  });

  it("builds the band text from the configuration", () => {
    expect(view("DL-SEL-001").bandsText).toBe("75–100 high · 50–74 moderate · under 50 low");
    const config: ScoringConfig = { ...SCORING_CONFIG, version: "test", bands: { high: 80, moderate: 40 } };
    expect(buildAssessmentView(parcel("DL-SEL-001"), config).bandsText).toBe("80–100 high · 40–79 moderate · under 40 low");
  });

  it("does not mutate the parcel", () => {
    const p = parcel("DL-WPK-002");
    const before = JSON.stringify(p);
    buildAssessmentView(p);
    expect(JSON.stringify(p)).toBe(before);
  });
});

describe("option picker state", () => {
  const ids = ["A", "B", "C"];

  it("selectOption prefers the requested, then the default, then the first visible option", () => {
    expect(selectOption(ids, new Set(), "B", "C")).toBe("B");
    expect(selectOption(ids, new Set(), "X", "C")).toBe("C");
    expect(selectOption(ids, new Set(), null, "C")).toBe("C");
    expect(selectOption(ids, new Set(["B"]), "B", "C")).toBe("C");
    expect(selectOption(ids, new Set(["C"]), null, "C")).toBe("A");
    expect(selectOption([], new Set(), null, null)).toBeNull();
  });

  it("parseHidden drops unknown IDs and never hides every option", () => {
    expect([...parseHidden(null, ids)]).toEqual([]);
    expect([...parseHidden("B,X", ids)]).toEqual(["B"]);
    expect([...parseHidden("A,B,C", ids)]).toEqual([]);
  });

  it("assessmentQuery writes the shown option and hidden IDs in option order", () => {
    expect(assessmentQuery("B", new Set(["C", "A"]), ids)).toBe("option=B&hide=A%2CC");
    expect(assessmentQuery(null, new Set(), ids)).toBe("");
  });
});
