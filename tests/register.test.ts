import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import { applyFilters, EMPTY_FILTERS, type ParcelFilters } from "@/lib/filters";
import { recommendParcel } from "@/lib/decision-engine";
import { buildOverviewParcels, countWithFlag, RISK_KIND_LABELS, riskItems } from "@/lib/overview";
import {
  activeFilterLabels,
  buildRegisterParcels,
  emptyStateText,
  registerHref,
  selectParcel,
  verificationText,
  type VerificationSummary,
} from "@/lib/register";
import type { Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";
import { makeCheck, makeEvidence, makeOption, makeParcel } from "./helpers/builders";

// Ticket 15: land register data (ARCHITECTURE.md §10.1, §10.2).

const validation = validateParcels(parcelsJson);
if (!validation.ok) throw new Error("data/parcels.json is invalid");
const parcels: Parcel[] = validation.data;
const register = buildRegisterParcels(parcels);
const byId = (id: string) => register.find((p) => p.id === id)!;

const BANNED = /\b(approved|recommended action|savings|live)\b/i;

describe("buildRegisterParcels", () => {
  it("has one row per parcel, in the data's order", () => {
    expect(register.map((p) => p.id)).toEqual(parcels.map((p) => p.id));
  });

  it("copies the parcel's facts and evidence unchanged", () => {
    for (const [i, row] of register.entries()) {
      const p = parcels[i]!;
      expect(row).toMatchObject({
        id: p.id,
        state: p.state,
        district: p.district,
        ministry: p.ministry,
        utilisation: p.utilisation,
        areaHa: p.areaHa,
        titleStatus: p.titleStatus,
        annualHoldingCostMyr: p.annualHoldingCostMyr,
        indicativeValueMyr: p.indicativeValueMyr,
        hasLocation: p.location !== null,
      });
      expect(row.evidence).toEqual(p.evidence);
    }
  });

  it("keeps missing values as null, never 0", () => {
    const png = byId("DL-PNG-006");
    expect(png.titleStatus).toBeNull();
    expect(png.indicativeValueMyr).toBeNull();
    expect(byId("DL-SBH-010").hasLocation).toBe(false);
  });

  it("takes outcome and first flag from the engine, as on the Overview", () => {
    const overview = buildOverviewParcels(parcels);
    for (const [i, row] of register.entries()) {
      expect(row.outcome).toBe(overview[i]!.outcome);
      // With a suggested pathway, Gate 1 flags on other options are left out.
      const first = riskItems(parcels[i]!, recommendParcel(parcels[i]!)).find(
        (r) => row.outcome === "further_review" || (r.kind !== "restricted" && r.kind !== "verification_required"),
      );
      expect(row.flag).toBe(first ? RISK_KIND_LABELS[first.kind] : null);
    }
    expect(byId("DL-SEL-001")).toMatchObject({ outcome: "repurpose", flag: null });
    expect(byId("DL-WPK-002")).toMatchObject({ outcome: "further_review", flag: "Blocked at Gate 1" });
    expect(byId("DL-PHG-007")).toMatchObject({ outcome: "further_review", flag: "Tied scores" });
  });

  it("counts Gate 1 results per option", () => {
    expect(byId("DL-SEL-001").verification).toEqual({
      optionCount: 4,
      eligibleCount: 3,
      restricted: ["consider_disposal"],
      verificationRequired: [],
      checksWithoutEvidence: 0,
    });
  });

  it("is serialisable and does not change its input", () => {
    const before = structuredClone(parcels);
    const rows = buildRegisterParcels(parcels);
    expect(parcels).toEqual(before);
    expect(JSON.parse(JSON.stringify(rows))).toEqual(rows);
  });

  it("handles a parcel with no options and a check without evidence", () => {
    const [empty, unevidenced] = buildRegisterParcels([
      makeParcel({ id: "DL-TST-001", options: [] }),
      makeParcel({
        id: "DL-TST-002",
        evidence: [makeEvidence({ id: "E1" })],
        options: [
          makeOption({ id: "O1", pathway: "retain", checks: [makeCheck({ status: "pass", evidenceIds: [] })] }),
          makeOption({
            id: "O2",
            pathway: "repurpose",
            checks: [makeCheck({ status: "not_applicable", evidenceIds: [] })],
          }),
        ],
      }),
    ]);
    if (!empty || !unevidenced) throw new Error("expected two rows");
    expect(empty.verification).toMatchObject({ optionCount: 0, eligibleCount: 0 });
    expect(empty.outcome).toBe("further_review");
    expect(unevidenced.verification.checksWithoutEvidence).toBe(1);
  });
});

describe("verificationText", () => {
  const base: VerificationSummary = {
    optionCount: 4,
    eligibleCount: 3,
    restricted: ["consider_disposal"],
    verificationRequired: [],
    checksWithoutEvidence: 0,
  };

  it("matches the Register artboard for DL-SEL-001", () => {
    expect(verificationText(byId("DL-SEL-001").verification)).toEqual({
      heading: "Verification status: evidence recorded for all Gate 1 checks",
      detail: "4 options assessed · 3 eligible · 1 restricted (consider disposal)",
    });
  });

  it("names options that need verification", () => {
    const text = verificationText({ ...base, eligibleCount: 2, verificationRequired: ["repurpose"] });
    expect(text.heading).toBe("Verification status: Gate 1 checks need verification for 1 option");
    expect(text.detail).toBe(
      "4 options assessed · 2 eligible · 1 restricted (consider disposal) · 1 need verification (repurpose)",
    );
  });

  it("reports checks without evidence, and no options", () => {
    expect(verificationText({ ...base, checksWithoutEvidence: 2 }).heading).toBe(
      "Verification status: 2 Gate 1 checks cite no evidence",
    );
    expect(
      verificationText({ ...base, optionCount: 0, eligibleCount: 0, restricted: [] }),
    ).toEqual({ heading: "Verification status: no options recorded", detail: "0 options assessed · 0 eligible" });
  });

  it("never claims more than the data shows for any parcel", () => {
    for (const row of register) {
      const { heading, detail } = verificationText(row.verification);
      expect(`${heading} ${detail}`).not.toMatch(BANNED);
      if (row.verification.verificationRequired.length > 0) expect(heading).toMatch(/need verification/);
    }
  });
});

describe("selectParcel", () => {
  const rows = [{ id: "A" }, { id: "B" }];

  it("selects the parcel named in the URL when it is shown", () => {
    expect(selectParcel(rows, "B")).toEqual({ id: "B" });
  });

  it("falls back to the first parcel shown when none is named or it is hidden", () => {
    expect(selectParcel(rows, null)).toEqual({ id: "A" });
    expect(selectParcel(rows, "Z")).toEqual({ id: "A" });
  });

  it("selects nothing when no parcels are shown", () => {
    expect(selectParcel([], "A")).toBeNull();
  });
});

describe("registerHref", () => {
  it("keeps the filters and adds the parcel", () => {
    const filters: ParcelFilters = { ...EMPTY_FILTERS, ministry: "KPM", q: "Kuala Muda" };
    expect(registerHref(filters, "DL-KDH-003")).toBe("/land?ministry=KPM&q=Kuala+Muda&parcel=DL-KDH-003");
    expect(registerHref(EMPTY_FILTERS, null)).toBe("/land");
  });
});

describe("the review filter (ticket 29)", () => {
  it("lists exactly the parcels the Overview's next steps count", () => {
    const overview = buildOverviewParcels(parcels);
    for (const review of ["no_eligible_options", "missing_evidence"] as const) {
      for (const extra of [{}, { ministry: "KPM" }, { state: "Johor" }] satisfies Partial<ParcelFilters>[]) {
        const filters = { ...EMPTY_FILTERS, ...extra };
        const listed = applyFilters(register, { ...filters, review });
        expect(listed).toHaveLength(countWithFlag(applyFilters(overview, filters), review));
        for (const p of listed) expect(p.flags).toContain(review);
      }
    }
    expect(applyFilters(register, { ...EMPTY_FILTERS, review: "no_eligible_options" }).length).toBeGreaterThan(0);
  });
});

describe("activeFilterLabels and emptyStateText", () => {
  it("labels each set filter, search first, as in the RegisterEmpty artboard", () => {
    const filters: ParcelFilters = { state: "Johor", ministry: "KKM", utilisation: "idle", q: "Kuching", review: null };
    expect(activeFilterLabels(filters)).toEqual([
      "Search: Kuching",
      "State: Johor",
      "Ministry: KKM",
      "Utilisation: Idle",
    ]);
    expect(activeFilterLabels({ ...filters, review: "no_eligible_options" })).toContain(
      "Review: No option eligible at Gate 1",
    );
    expect(activeFilterLabels({ ...EMPTY_FILTERS, review: "missing_evidence" })).toEqual(["Review: Missing evidence"]);
    expect(emptyStateText(40, 5)).toContain("match all five filters.");
    expect(applyFilters(register, filters)).toEqual([]);
    expect(emptyStateText(12, 4)).toBe(
      "None of the 12 synthetic parcels match all four filters. Remove a filter or clear them all to see the full register.",
    );
  });

  it("has no labels without filters, and words the count", () => {
    expect(activeFilterLabels(EMPTY_FILTERS)).toEqual([]);
    expect(emptyStateText(12, 1)).toContain("match this filter.");
    expect(emptyStateText(12, 2)).toContain("match both filters.");
    expect(emptyStateText(12, 3)).toContain("match all three filters.");
  });
});
