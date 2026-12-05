import { describe, expect, it } from "vitest";
import parcelsJson from "@/data/parcels.json";
import { applyFilters, EMPTY_FILTERS, parseFilters, SEARCH_MAX } from "@/lib/filters";
import { findParcelHref, findParcels, normaliseFindText } from "@/lib/find-parcel";
import { validateParcels } from "@/lib/validation";
import { makeParcel } from "./helpers/builders";

// Ticket 27: "Find a parcel" in the top bar (D23).

const parcels = [
  makeParcel({ id: "DL-SEL-001", state: "Selangor", district: "Petaling", ministry: "KPM" }),
  makeParcel({ id: "DL-SEL-010", state: "Selangor", district: "Klang", ministry: "KKM" }),
  makeParcel({ id: "DL-WPK-002", state: "W.P. Kuala Lumpur", district: "Kepong", ministry: "KPKT" }),
  makeParcel({ id: "DL-KDH-003", state: "Kedah", district: "Kuala Muda", ministry: "KPM" }),
  makeParcel({ id: "DL-PLS-020", state: "Perlis", district: "Kangar", ministry: "MOF" }),
];

const ids = (text: string) => findParcels(parcels, text).map((p) => p.id);

describe("normaliseFindText", () => {
  it("trims the text and cuts it to the register's search length", () => {
    expect(normaliseFindText("  Klang  ")).toBe("Klang");
    expect(normaliseFindText("x".repeat(SEARCH_MAX + 20))).toHaveLength(SEARCH_MAX);
  });

  it("treats anything that is not a string as empty", () => {
    expect(normaliseFindText(undefined)).toBe("");
    expect(normaliseFindText(["Klang"])).toBe("");
    expect(normaliseFindText(42)).toBe("");
  });
});

describe("findParcels", () => {
  it("matches part of the parcel ID, district or ministry code, ignoring case", () => {
    expect(ids("sel-01")).toEqual(["DL-SEL-010"]);
    expect(ids("dl-sel")).toEqual(["DL-SEL-001", "DL-SEL-010"]);
    expect(ids("kuala")).toEqual(["DL-KDH-003"]);
    expect(ids("kpm")).toEqual(["DL-SEL-001", "DL-KDH-003"]);
  });

  it("matches a state by its full name, ignoring case", () => {
    expect(ids("selangor")).toEqual(["DL-SEL-001", "DL-SEL-010"]);
    expect(ids("W.P. Kuala Lumpur")).toEqual(["DL-WPK-002"]);
  });

  it("does not match part of a state name, as the register's search would not", () => {
    expect(ids("Selang")).toEqual([]);
  });

  it("finds nothing for empty text", () => {
    expect(ids("")).toEqual([]);
    expect(ids("   ")).toEqual([]);
  });
});

describe("findParcelHref", () => {
  it("goes to the parcel's assessment when one parcel matches", () => {
    expect(findParcelHref(parcels, "Petaling")).toBe("/assessment/DL-SEL-001");
    expect(findParcelHref(parcels, "kangar")).toBe("/assessment/DL-PLS-020");
    expect(findParcelHref(parcels, "MOF")).toBe("/assessment/DL-PLS-020");
  });

  it("goes to an exact parcel ID even when it is part of other IDs", () => {
    expect(findParcelHref(parcels, "dl-sel-010")).toBe("/assessment/DL-SEL-010");
    expect(findParcelHref(parcels, " dl-sel-001 ")).toBe("/assessment/DL-SEL-001");
    expect(findParcelHref([...parcels, makeParcel({ id: "DL-SEL-0010", state: "Selangor" })], "DL-SEL-001")).toBe(
      "/assessment/DL-SEL-001",
    );
  });

  it("goes to a single parcel in a state with one parcel, not the register", () => {
    expect(findParcelHref(parcels, "Perlis")).toBe("/assessment/DL-PLS-020");
  });

  it("goes to the register filtered to the state when the text is a state with several parcels", () => {
    expect(findParcelHref(parcels, "selangor")).toBe("/land?state=Selangor");
  });

  it("goes to the register filtered by the text when several parcels match", () => {
    expect(findParcelHref(parcels, "KPM")).toBe("/land?q=KPM");
    expect(findParcelHref(parcels, "DL-SEL")).toBe("/land?q=DL-SEL");
  });

  it("goes to the register filtered by the text when nothing matches, so it shows its empty state", () => {
    expect(findParcelHref(parcels, "Atlantis")).toBe("/land?q=Atlantis");
    expect(findParcelHref(parcels, "Selang")).toBe("/land?q=Selang");
  });

  it("goes to the unfiltered register for empty text", () => {
    expect(findParcelHref(parcels, "")).toBe("/land");
    expect(findParcelHref(parcels, "  ")).toBe("/land");
    expect(findParcelHref(parcels, undefined)).toBe("/land");
  });

  it("encodes the text, so it can never leave the site or add parameters", () => {
    expect(findParcelHref(parcels, "a&state=Kedah")).toBe("/land?q=a%26state%3DKedah");
    expect(findParcelHref(parcels, "//evil.example")).toBe("/land?q=%2F%2Fevil.example");
    for (const text of ["//evil.example", "https://evil.example", "\\\\evil", "a b?c#d"]) {
      const href = findParcelHref(parcels, text);
      expect(href.startsWith("/") && !href.startsWith("//")).toBe(true);
    }
  });
});

describe("with the synthetic data", () => {
  const result = validateParcels(parcelsJson);
  if (!result.ok) throw new Error("data/parcels.json is invalid");
  const all = result.data;

  it("finds every parcel by its own ID", () => {
    for (const p of all) expect(findParcelHref(all, p.id)).toBe(`/assessment/${p.id}`);
  });

  it("lands on a register showing exactly the parcels it found, whenever several match", () => {
    const texts = [...new Set(all.flatMap((p) => [p.state, p.district, p.ministry, p.id.slice(0, 6)]))];
    for (const text of texts) {
      const found = findParcels(all, text).map((p) => p.id);
      const href = findParcelHref(all, text);
      if (found.length === 1) {
        expect(href).toBe(`/assessment/${found[0]}`);
        continue;
      }
      expect(href.startsWith("/land")).toBe(true);
      const shown = applyFilters(all, { ...EMPTY_FILTERS, ...parseFilters(new URLSearchParams(href.split("?")[1] ?? "")) });
      expect(shown.map((p) => p.id), text).toEqual(found);
    }
  });
});
