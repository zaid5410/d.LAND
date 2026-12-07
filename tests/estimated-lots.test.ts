import { describe, expect, it } from "vitest";
import { BANNER_LEARNING_NOTE } from "@/components/layout/synthetic-banner";
import parcelsJson from "@/data/parcels.json";
import { KL_IDLE_FIGURE } from "@/lib/config/kl-idle-figure";
import { PTP_IDLE_FIGURE } from "@/lib/config/ptp-idle-figure";
import { recommendParcel } from "@/lib/decision-engine";
import { countParcels, describeParcels, ESTIMATE_LABEL, estimateNote } from "@/lib/estimates";
import { applyFilters, EMPTY_FILTERS } from "@/lib/filters";
import { buildRegisterParcels } from "@/lib/register";
import { DIMENSIONS, ESTIMATED_DISTRICT, type Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";

// Ticket 36 (D25): the 69 idle lots behind the two learning figures, listed as
// estimated parcels built from the figures' totals only.

const validation = validateParcels(parcelsJson);
if (!validation.ok) throw new Error("data/parcels.json is invalid");
const parcels: Parcel[] = validation.data;
const estimated = parcels.filter((p) => p.estimateOf !== undefined);
const kl = estimated.filter((p) => p.estimateOf === "kl_idle_figure");
const ptp = estimated.filter((p) => p.estimateOf === "ptp_idle_figure");

const M2_PER_HECTARE = 10_000;
const HA_TOLERANCE = 1e-6;
const withoutDisclaimer = (t: string) => t.replace(/not for official use/g, "");

function group<K extends string>(lots: readonly Parcel[], keyOf: (p: Parcel) => K): Map<K, { lots: number; ha: number }> {
  const out = new Map<K, { lots: number; ha: number }>();
  for (const p of lots) {
    const g = out.get(keyOf(p)) ?? { lots: 0, ha: 0 };
    out.set(keyOf(p), { lots: g.lots + 1, ha: g.ha + p.areaHa });
  }
  return out;
}

describe("the parcel data (ticket 36)", () => {
  it("holds the 40 synthetic parcels first, then 69 estimated lots", () => {
    expect(parcels).toHaveLength(109);
    expect(parcels.slice(0, 40).every((p) => p.estimateOf === undefined)).toBe(true);
    expect(parcels.slice(40).every((p) => p.estimateOf !== undefined)).toBe(true);
    expect(kl).toHaveLength(11);
    expect(ptp).toHaveLength(58);
    expect(countParcels(parcels)).toEqual({ synthetic: 40, estimated: 69 });
  });

  it("numbers the estimated lots 041 to 109 after the synthetic parcels", () => {
    expect(estimated.map((p) => Number(p.id.slice(-3)))).toEqual(Array.from({ length: 69 }, (_, i) => 41 + i));
    for (const p of estimated) expect(p.id).toMatch(/^DL-[A-Z]{3}-\d{3}$/);
  });

  it("gives the Kuala Lumpur figure's lots and area for every ministry", () => {
    const byMinistry = group(kl, (p) => p.ministry);
    expect([...byMinistry.keys()].sort()).toEqual(KL_IDLE_FIGURE.rows.map((r) => r.ministry).sort());
    for (const row of KL_IDLE_FIGURE.rows) {
      const g = byMinistry.get(row.ministry)!;
      expect(g.lots).toBe(row.lots);
      expect(Math.abs(g.ha - row.areaM2 / M2_PER_HECTARE)).toBeLessThan(HA_TOLERANCE);
    }
    expect(kl.every((p) => p.state === KL_IDLE_FIGURE.state)).toBe(true);
  });

  it("gives the PTP figure's lots and area for every state, all under NRES", () => {
    const byState = group(ptp, (p) => p.state);
    expect([...byState.keys()].sort()).toEqual(PTP_IDLE_FIGURE.rows.map((r) => r.state).sort());
    for (const row of PTP_IDLE_FIGURE.rows) {
      const g = byState.get(row.state)!;
      expect(g.lots).toBe(row.lots);
      expect(Math.abs(g.ha - row.areaHa)).toBeLessThan(HA_TOLERANCE);
    }
    expect(ptp.every((p) => p.ministry === "NRES")).toBe(true);
  });

  it("shares each figure row's area equally, leaving only the rounding on its last lot", () => {
    const rows = new Map<string, number[]>();
    for (const p of estimated) {
      const k = `${p.estimateOf}|${p.estimateOf === "kl_idle_figure" ? p.ministry : p.state}`;
      rows.set(k, [...(rows.get(k) ?? []), p.areaHa]);
    }
    for (const areas of rows.values()) {
      const first = areas[0]!;
      for (const a of areas.slice(0, -1)) expect(a).toBe(first);
      expect(Math.abs(areas.at(-1)! - first)).toBeLessThan(HA_TOLERANCE * areas.length);
      for (const a of areas) expect(Number.isInteger(Math.round(a * 1e6))).toBe(true);
    }
  });

  it("holds nothing about a lot beyond its share of a figure total", () => {
    for (const p of estimated) {
      expect(p).toMatchObject({
        district: ESTIMATED_DISTRICT,
        utilisation: "idle",
        titleStatus: null,
        annualHoldingCostMyr: null,
        indicativeValueMyr: null,
        location: null,
      });
      expect(p.evidence).toHaveLength(1);
      expect(p.evidence[0]).toMatchObject({ id: "E1", asOf: null, synthetic: true });
      expect(p.evidence[0]!.description).toMatch(/^Estimated from the (Kuala Lumpur|PTP) idle-land figure, for learning only: an equal share of /);
      expect(p.options.map((o) => o.pathway)).toEqual(["retain", "repurpose"]);
      for (const o of p.options) {
        expect(o.checks.every((c) => c.status === "unknown")).toBe(true);
        expect(Object.keys(o.ratings)).toEqual([...DIMENSIONS]);
        expect(Object.values(o.ratings).every((r) => r.value === null)).toBe(true);
        expect(o).toMatchObject({
          capitalCostMyr: null,
          annualNetCostMyr: null,
          fundingStatus: "unconfirmed",
          risks: [],
          nonMonetisedImpacts: [],
          leadAgency: null,
          consultedAgencies: [],
          requiredApprovals: [],
          reviewDate: null,
        });
      }
    }
  });

  it("suggests further review for every estimated lot, and invents no pathway", () => {
    for (const p of estimated) expect(recommendParcel(p).outcome).toBe("further_review");
  });

  it("is named in the banner with the right count", () => {
    expect(BANNER_LEARNING_NOTE).toContain(`the ${estimated.length} estimated lots`);
  });
});

describe("the register (ticket 36)", () => {
  const rows = buildRegisterParcels(parcels);

  it("marks each estimated lot with its figure, and synthetic parcels with null", () => {
    expect(rows.filter((r) => r.estimateOf === "kl_idle_figure")).toHaveLength(11);
    expect(rows.filter((r) => r.estimateOf === "ptp_idle_figure")).toHaveLength(58);
    expect(rows.filter((r) => r.estimateOf === null)).toHaveLength(40);
  });

  it("lists 17 parcels in W.P. Kuala Lumpur, 15 of them estimated", () => {
    const shown = applyFilters(rows, { ...EMPTY_FILTERS, state: "W.P. Kuala Lumpur" });
    expect(shown).toHaveLength(17);
    expect(shown.filter((r) => r.estimateOf !== null)).toHaveLength(15);
  });
});

describe("estimate helpers", () => {
  it("describes the parcels in words", () => {
    expect(describeParcels(parcels)).toBe("40 synthetic parcels and 69 estimated lots");
    expect(describeParcels(parcels.slice(0, 40))).toBe("40 synthetic parcels");
    expect(describeParcels([parcels[0]!, estimated[0]!])).toBe("1 synthetic parcel and 1 estimated lot");
  });

  it("says what an estimated lot is, using 'official' only in the disclaimer", () => {
    for (const source of ["kl_idle_figure", "ptp_idle_figure"] as const) {
      const note = estimateNote(source);
      expect(note).toContain("equal share of the figure's total");
      expect(note).toContain("For learning purposes only, not for official use.");
      expect(withoutDisclaimer(note)).not.toMatch(/official/i);
    }
    expect(estimateNote("kl_idle_figure")).toContain("the Kuala Lumpur idle-land figure");
    expect(estimateNote("ptp_idle_figure")).toContain("the PTP idle-land figure");
    expect(ESTIMATE_LABEL).toBe("Estimated, for learning only");
  });
});
