import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import { recommendParcel } from "@/lib/decision-engine";
import {
  changeSummary,
  compareOutcomes,
  describeParcelChanges,
  GATE1_CRITERIA,
  newEvidenceForm,
  newOptionForm,
  newOptionId,
  nextEvidenceId,
  optionsToForm,
  sameParcel,
  SUMMARY_CHANGES_MAX,
  validateOptionsEdit,
  validateParcelEdit,
  type OptionsEditInput,
} from "@/lib/parcel-edit";
import type { Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";

// Ticket 38: editing a parcel's options, checks, ratings and evidence, with an
// outcome preview (ARCHITECTURE.md §9.4, §10.7, D27).

const validated = validateParcels(parcelsJson);
if (!validated.ok) throw new Error("data/parcels.json is invalid");
const PARCELS = validated.data;
const byId = (id: string): Parcel => structuredClone(PARCELS.find((p) => p.id === id)!);

const SELANGOR = byId("DL-SEL-001");
const ESTIMATED = byId("DL-WPK-041");

/** The Options and evidence form for `parcel`, as the page fills it, at version 0, with `change` applied. */
function form(parcel: Parcel = SELANGOR, change: (f: OptionsEditInput) => void = () => {}): OptionsEditInput {
  const input = { ...optionsToForm(parcel), version: 0 };
  change(input);
  return input;
}

function ok(input: unknown, parcel: Parcel = SELANGOR) {
  const result = validateOptionsEdit(input, parcel);
  if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result.errors)}`);
  return result.data;
}

function errorsOf(input: unknown, parcel: Parcel = SELANGOR) {
  const result = validateOptionsEdit(input, parcel);
  if (result.ok) throw new Error("expected errors");
  return result.errors;
}

describe("validateOptionsEdit", () => {
  it("accepts the parcel's own options and evidence unchanged, and gives them back exactly", () => {
    const data = ok(form());
    expect(data.version).toBe(0);
    expect(data.evidence).toEqual(SELANGOR.evidence);
    expect(data.options).toEqual(SELANGOR.options);
  });

  it("round-trips every parcel in the data, estimated lots included", () => {
    for (const parcel of PARCELS) {
      const data = ok(form(parcel), parcel);
      expect(sameParcel({ ...parcel, evidence: data.evidence, options: data.options }, parcel), parcel.id).toBe(true);
    }
  });

  it("reads blanks as unknown or not recorded: a blank rating is null, never 0", () => {
    const data = ok(
      form(SELANGOR, (f) => {
        f.options[0]!.ratings.readiness.value = "";
        f.options[0]!.ratings.publicNeed.value = "0";
        f.options[0]!.reviewDate = " ";
        f.options[0]!.leadAgency = "";
        f.options[0]!.capitalCostMyr = "";
        f.evidence[0]!.asOf = "";
      }),
    );
    expect(data.options[0]!.ratings.readiness.value).toBeNull();
    expect(data.options[0]!.ratings.publicNeed.value).toBe(0);
    expect(data.options[0]!.reviewDate).toBeNull();
    expect(data.options[0]!.leadAgency).toBeNull();
    expect(data.options[0]!.capitalCostMyr).toBeNull();
    expect(data.evidence[0]!.asOf).toBeNull();
  });

  it("allows a negative annual net cost (a net income), but not a negative capital cost", () => {
    const data = ok(form(SELANGOR, (f) => void (f.options[0]!.annualNetCostMyr = "-12,500.50")));
    expect(data.options[0]!.annualNetCostMyr).toBe(-12500.5);
    expect(errorsOf(form(SELANGOR, (f) => void (f.options[0]!.capitalCostMyr = "-1")))["options.0.capitalCostMyr"]).toBe(
      "A capital cost cannot be negative. Leave it blank if it is not recorded.",
    );
  });

  it("reads lists one item per line, dropping blank lines", () => {
    const data = ok(form(SELANGOR, (f) => void (f.options[1]!.risks = "  First risk \n\n Second risk\r\n")));
    expect(data.options[1]!.risks).toEqual(["First risk", "Second risk"]);
  });

  it("gives new evidence the next free ID, and lets a check cite it in the same save", () => {
    const data = ok(
      form(SELANGOR, (f) => {
        f.evidence.push({ ...newEvidenceForm("new-a"), description: "Site note (synthetic)", source: "Invented", asOf: "2026-12-01" });
        f.evidence.push({ ...newEvidenceForm("new-b"), description: "Second note (synthetic)", source: "Invented", asOf: "" });
        f.options[0]!.checks[0]!.evidence.push("new-b");
      }),
    );
    expect(data.evidence.slice(-2).map((e) => e.id)).toEqual(["E7", "E8"]);
    expect(data.evidence.every((e) => e.synthetic === true)).toBe(true);
    expect(data.options[0]!.checks[0]!.evidenceIds).toEqual([...SELANGOR.options[0]!.checks[0]!.evidenceIds, "E8"]);
  });

  it("never gives a new item the ID of one removed in the same save", () => {
    const data = ok(
      form(SELANGOR, (f) => {
        // Remove E6 (and its citations), and add one item.
        f.evidence = f.evidence.filter((e) => e.id !== "E6");
        for (const o of f.options) {
          for (const c of o.checks) c.evidence = c.evidence.filter((k) => k !== "E6");
          for (const r of Object.values(o.ratings)) r.evidence = r.evidence.filter((k) => k !== "E6");
        }
        f.evidence.push({ ...newEvidenceForm("new-a"), description: "d", source: "s", asOf: "" });
      }),
    );
    expect(data.evidence.map((e) => e.id)).toEqual(["E1", "E2", "E3", "E4", "E5", "E7"]);
  });

  it("adds a new option with the six checks unknown and every rating unknown, and a generated ID", () => {
    const parcel = byId("DL-JHR-035");
    const data = ok(form(parcel, (f) => void f.options.push(newOptionForm("new-1", "lease_shared"))), parcel);
    const added = data.options.at(-1)!;
    expect(added.id).toBe("DL-JHR-035-lease-shared");
    expect(added.checks.map((c) => c.criterion)).toEqual([...GATE1_CRITERIA]);
    expect(added.checks.every((c) => c.status === "unknown")).toBe(true);
    expect(Object.values(added.ratings).every((r) => r.value === null)).toBe(true);
    expect(added.fundingStatus).toBe("unconfirmed");
    expect(added.nextAction).toBe("Assess this option");
  });

  it("adds -2, -3 to a new option's ID when it is taken", () => {
    const data = ok(
      form(SELANGOR, (f) => {
        f.options.push(newOptionForm("new-1", "repurpose"));
        f.options.push(newOptionForm("new-2", "repurpose"));
      }),
    );
    expect(data.options.slice(-2).map((o) => o.id)).toEqual(["DL-SEL-001-repurpose-2", "DL-SEL-001-repurpose-3"]);
    expect(newOptionId("P", "consider_disposal", new Set())).toBe("P-consider-disposal");
  });

  it("finds the next evidence ID after every E<n>, ignoring other IDs", () => {
    expect(nextEvidenceId(["E1", "E9", "X", "E10"])).toBe("E11");
    expect(nextEvidenceId([])).toBe("E1");
  });

  it.each<[string, (f: OptionsEditInput) => void, string, RegExp]>([
    ["a rating above 5", (f) => void (f.options[0]!.ratings.readiness.value = "6"), "options.0.ratings.readiness.value", /0 to 5/],
    ["a rating that is not a whole number", (f) => void (f.options[0]!.ratings.readiness.value = "2.5"), "options.0.ratings.readiness.value", /whole number/],
    [
      "a fail check with no reason",
      (f) => {
        f.options[0]!.checks[1]!.status = "fail";
        f.options[0]!.checks[1]!.reason = " ";
      },
      "options.0.checks.1.reason",
      /Explain why this check is "Fail"/,
    ],
    [
      "a not applicable check with no reason",
      (f) => {
        f.options[0]!.checks[1]!.status = "not_applicable";
        f.options[0]!.checks[1]!.reason = "";
      },
      "options.0.checks.1.reason",
      /Not applicable/,
    ],
    ["a citation of evidence that is not on the parcel", (f) => void f.options[0]!.checks[0]!.evidence.push("E99"), "options.0.checks.0.evidence", /not in the list/],
    ["a citation listed twice", (f) => void f.options[0]!.checks[0]!.evidence.push(f.options[0]!.checks[0]!.evidence[0]!), "options.0.checks.0.evidence", /at most once/],
    ["a date that is not a calendar date", (f) => void (f.options[0]!.reviewDate = "2026-02-30"), "options.0.reviewDate", /real date/],
    ["an evidence date in another format", (f) => void (f.evidence[0]!.asOf = "12/09/2026"), "evidence.0.asOf", /YYYY-MM-DD/],
    ["a negative capital cost", (f) => void (f.options[0]!.capitalCostMyr = "-5"), "options.0.capitalCostMyr", /cannot be negative/],
    ["more than two decimal places", (f) => void (f.options[0]!.annualNetCostMyr = "1.234"), "options.0.annualNetCostMyr", /at most 2 decimal places/],
    ["an amount that is not a number", (f) => void (f.options[0]!.capitalCostMyr = "RM 5"), "options.0.capitalCostMyr", /digits/],
    ["text over 500 characters", (f) => void (f.options[0]!.nextAction = "x".repeat(501)), "options.0.nextAction", /500 characters/],
    ["a reason with a control character", (f) => void (f.options[0]!.checks[0]!.reason = "a\u0000b"), "options.0.checks.0.reason", /control characters/],
    ["a blank next action", (f) => void (f.options[0]!.nextAction = " "), "options.0.nextAction", /Enter a value/],
    ["a blank evidence description", (f) => void (f.evidence[0]!.description = ""), "evidence.0.description", /Enter a value/],
    ["a list item over 500 characters", (f) => void (f.options[0]!.risks = "y".repeat(501)), "options.0.risks", /500 characters/],
    ["too many list items", (f) => void (f.options[0]!.risks = Array.from({ length: 21 }, (_, i) => `Risk ${i}`).join("\n")), "options.0.risks", /at most 20/],
    ["an unknown pathway", (f) => void (f.options[0]!.pathway = "further_review"), "options.0.pathway", /pathway/],
    ["an unknown check status", (f) => void (f.options[0]!.checks[0]!.status = "maybe"), "options.0.checks.0.status", /status/],
    ["an unknown funding status", (f) => void (f.options[0]!.fundingStatus = "secured"), "options.0.fundingStatus", /funding/],
    ["no options", (f) => void (f.options = []), "options", /at least one option/],
    ["too many options", (f) => void f.options.push(...Array.from({ length: 3 }, (_, i) => newOptionForm(`n${i}`, "repurpose"))), "options", /at most 6/],
    [
      "too many evidence items",
      (f) => void f.evidence.push(...Array.from({ length: 25 }, (_, i) => ({ ...newEvidenceForm(`n${i}`), description: "d", source: "s" }))),
      "evidence",
      /at most 30/,
    ],
  ])("rejects %s, with its field's message", (_label, change, path, message) => {
    const errors = errorsOf(form(SELANGOR, change));
    expect(errors[path]).toMatch(message);
  });

  it("names the removed item when a check still cites it", () => {
    const errors = errorsOf(form(SELANGOR, (f) => void (f.evidence = f.evidence.filter((e) => e.id !== "E1"))));
    expect(errors["options.0.checks.0.evidence"]).toBe("Cites evidence E1, which is being removed. Remove the citation, or keep the evidence item.");
  });

  it("cannot change a criterion name: the form has no criterion, and a wrong number of checks is refused", () => {
    const renamed = form(SELANGOR, (f) => void ((f.options[0]!.checks[0] as unknown as Record<string, unknown>).criterion = "Something else"));
    expect(errorsOf(renamed)).toEqual({ form: expect.stringMatching(/Reload/) });
    const fewer = form(SELANGOR, (f) => void f.options[0]!.checks.pop());
    expect(errorsOf(fewer)).toEqual({ form: expect.stringMatching(/Reload/) });
    // A kept option keeps its own criteria, in order.
    expect(ok(form()).options[0]!.checks.map((c) => c.criterion)).toEqual([...GATE1_CRITERIA]);
  });

  it("refuses an option or evidence ID the parcel does not have, a field it does not know, and a bad version", () => {
    expect(errorsOf(form(SELANGOR, (f) => void (f.options[0]!.id = "DL-SEL-001-other"))).form).toMatch(/option this parcel does not have/);
    expect(errorsOf(form(SELANGOR, (f) => void (f.evidence[0]!.id = "E42"))).form).toMatch(/evidence this parcel does not have/);
    expect(errorsOf({ ...form(), extra: 1 }).form).toMatch(/Reload/);
    expect(errorsOf(form(SELANGOR, (f) => void ((f.options[0] as unknown as Record<string, unknown>).synthetic = false))).form).toMatch(/Reload/);
    expect(errorsOf({ ...form(), version: -1 }).version).toMatch(/out of date/);
    expect(errorsOf("nonsense").form).toMatch(/Reload/);
  });
});

describe("validateParcelEdit for options and evidence (ticket 38)", () => {
  const draftOf = (change: (p: Parcel) => void, parcel: Parcel = SELANGOR): Parcel => {
    const draft = structuredClone(parcel);
    change(draft);
    return draft;
  };

  it("accepts option and evidence changes", () => {
    expect(validateParcelEdit(SELANGOR, draftOf((p) => void (p.options[0]!.ratings.readiness.value = 1))).ok).toBe(true);
    expect(validateParcelEdit(SELANGOR, draftOf((p) => void p.options.pop())).ok).toBe(true);
    expect(validateParcelEdit(SELANGOR, draftOf((p) => void (p.evidence[0]!.description = "Changed (synthetic)"))).ok).toBe(true);
  });

  it("accepts option changes on an estimated lot, and still refuses a change to its facts", () => {
    expect(validateParcelEdit(ESTIMATED, draftOf((p) => void (p.options[0]!.ratings.publicNeed.value = 3), ESTIMATED)).ok).toBe(true);
    const facts = validateParcelEdit(ESTIMATED, draftOf((p) => void (p.areaHa = 1), ESTIMATED));
    expect(!facts.ok && facts.errors.join(" ")).toMatch(/estimated lot's facts cannot be changed/);
  });

  it("refuses removing evidence that is still cited, naming the option and the check or rating", () => {
    const result = validateParcelEdit(SELANGOR, draftOf((p) => void (p.evidence = p.evidence.filter((e) => e.id !== "E4"))));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors[0]).toMatch(/^Evidence E4 cannot be removed: option DL-SEL-001-retain's Public need rating/);
  });

  it("refuses a parcel with no options", () => {
    const result = validateParcelEdit(SELANGOR, draftOf((p) => void (p.options = [])));
    expect(!result.ok && result.errors).toContain("A parcel needs at least one option.");
  });

  it("refuses a changed option ID that is not made from the parcel ID", () => {
    const result = validateParcelEdit(SELANGOR, draftOf((p) => void (p.options[0]!.id = "OTHER-retain")));
    expect(!result.ok && result.errors.join(" ")).toMatch(/new option's ID is made from the parcel ID/);
  });

  it("refuses changed, added or removed criteria on a kept option, and other criteria on a new option", () => {
    const renamed = validateParcelEdit(SELANGOR, draftOf((p) => void (p.options[0]!.checks[0]!.criterion = "Ownership (renamed)")));
    expect(!renamed.ok && renamed.errors.join(" ")).toMatch(/criteria cannot be changed/);
    const removed = validateParcelEdit(SELANGOR, draftOf((p) => void p.options[0]!.checks.pop()));
    expect(removed.ok).toBe(false);
    const added = validateParcelEdit(
      SELANGOR,
      draftOf((p) => void p.options.push({ ...structuredClone(p.options[0]!), id: "DL-SEL-001-retain-2", checks: p.options[0]!.checks.slice(1) })),
    );
    expect(!added.ok && added.errors.join(" ")).toMatch(/six Gate 1 criteria/);
  });

  it("refuses a new evidence ID that is not E<n>, and evidence that is not synthetic", () => {
    const typed = validateParcelEdit(SELANGOR, draftOf((p) => void p.evidence.push({ ...p.evidence[0]!, id: "X1" })));
    expect(!typed.ok && typed.errors.join(" ")).toMatch(/E1, E2/);
    const real = validateParcelEdit(SELANGOR, draftOf((p) => void ((p.evidence[0] as unknown as Record<string, unknown>).synthetic = false)));
    expect(real.ok).toBe(false);
  });
});

describe("describeParcelChanges and changeSummary (ticket 38)", () => {
  it("names added, removed and changed options, checks, ratings and evidence", () => {
    const after = structuredClone(SELANGOR);
    after.options[1]!.checks[3]!.status = "unknown";
    after.options[1]!.ratings.readiness.value = null;
    after.options[1]!.ratings.publicNeed.reason = "New reason (synthetic)";
    after.options[1]!.risks = ["One"];
    after.options.pop();
    after.options.push({ ...structuredClone(SELANGOR.options[0]!), id: "DL-SEL-001-retain-2" });
    after.evidence.push({ id: "E7", description: "d", source: "s", asOf: null, synthetic: true });
    after.evidence[0]!.asOf = null;
    after.evidence[2]!.source = "Changed source (synthetic)";
    after.evidence[2]!.asOf = "2026-01-02";
    const lines = describeParcelChanges(SELANGOR, after);
    const repurpose = SELANGOR.options[1]!.id;
    expect(lines).toEqual(
      expect.arrayContaining([
        "Evidence E1: as of 12 Sep 2026 → Not recorded",
        "Evidence E3: source changed, as of 18 Sep 2026 → 2 Jan 2026",
        "Evidence E7 added",
        `Option ${SELANGOR.options.at(-1)!.id} removed`,
        "Option DL-SEL-001-retain-2 added (Retain)",
        `Option ${repurpose}: Planning restrictions: Pass → Unknown`,
        `Option ${repurpose}: Readiness rating: ${SELANGOR.options[1]!.ratings.readiness.value} → Unknown`,
        `Option ${repurpose}: Public need rating: reason changed`,
        `Option ${repurpose}: Risks changed`,
      ]),
    );
  });

  it("is empty when nothing changed, so the summary falls back", () => {
    expect(describeParcelChanges(SELANGOR, structuredClone(SELANGOR))).toEqual([]);
    expect(changeSummary(SELANGOR, structuredClone(SELANGOR), "nothing changed")).toBe("nothing changed");
  });

  it(`cuts a long summary after ${SUMMARY_CHANGES_MAX} changes, saying how many more`, () => {
    const after = structuredClone(SELANGOR);
    for (const check of after.options[0]!.checks) check.status = "unknown";
    for (const rating of Object.values(after.options[0]!.ratings)) rating.value = null;
    const lines = describeParcelChanges(SELANGOR, after);
    expect(lines.length).toBeGreaterThan(SUMMARY_CHANGES_MAX);
    const summary = changeSummary(SELANGOR, after, "x");
    expect(summary.split("; ")).toHaveLength(SUMMARY_CHANGES_MAX + 1);
    expect(summary).toMatch(new RegExp(`; and ${lines.length - SUMMARY_CHANGES_MAX} more$`));
  });
});

describe("compareOutcomes", () => {
  const parcel = byId("DL-JHR-035");
  const saved = recommendParcel(parcel);

  it("reports nothing when the outcome is the same", () => {
    const same = compareOutcomes(saved, recommendParcel(structuredClone(parcel)));
    expect(same.changed).toBe(false);
    expect(same.parcelChanges).toEqual([]);
    expect(same.options.every((o) => o.changes.length === 0)).toBe(true);
    expect(same.parcel.before).toBe(same.parcel.after);
  });

  it("reports a Gate 1 change, a new score and band, and a new suggested pathway, in words", () => {
    const draft = structuredClone(parcel);
    draft.options[1]!.checks.find((c) => c.status === "unknown")!.status = "pass";
    const result = compareOutcomes(saved, recommendParcel(draft));
    expect(result.changed).toBe(true);
    const repurpose = result.options.find((o) => o.optionId === "DL-JHR-035-repurpose")!;
    expect(repurpose.changes).toEqual([
      "Gate 1: Verification required → Eligible",
      expect.stringMatching(/^Gate 2: Not scored: blocked at Gate 1 → Score \d+ \((High|Moderate|Low)\)$/),
    ]);
    expect(result.parcelChanges).toEqual(["Outcome: Retain → Repurpose", "Suggested option: DL-JHR-035-retain → DL-JHR-035-repurpose"]);
  });

  it("reports an added and a removed option", () => {
    const draft = structuredClone(parcel);
    const removed = draft.options.pop()!;
    draft.options.push({ ...structuredClone(draft.options[0]!), id: "DL-JHR-035-retain-2" });
    const result = compareOutcomes(saved, recommendParcel(draft));
    expect(result.options.find((o) => o.optionId === "DL-JHR-035-retain-2")).toMatchObject({ before: null, changes: ["Added"] });
    expect(result.options.find((o) => o.optionId === removed.id)).toMatchObject({ after: null, changes: ["Removed"] });
  });

  it("names the review flags with the outcome, and an incomplete score by how many ratings are unknown", () => {
    const draft = structuredClone(parcel);
    draft.options[0]!.ratings.readiness.value = null;
    draft.options[0]!.ratings.fiscalValue.value = null;
    const result = compareOutcomes(saved, recommendParcel(draft));
    expect(result.parcel.after).toMatch(/^Further review \(.*Missing evidence.*\)$/);
    expect(result.options[0]!.after!.gate2).toBe("Incomplete: 2 ratings unknown");
  });
});
