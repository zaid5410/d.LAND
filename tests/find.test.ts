import { describe, expect, it } from "vitest";
import { applyFilters, EMPTY_FILTERS, parseFilters, SEARCH_MAX } from "@/lib/filters";
import { findDestination } from "@/lib/find";
import { makeParcel } from "./helpers/builders";

// "Find a parcel" in the top bar (ticket 27, D23).

const PARCELS = [
  makeParcel({ id: "DL-SEL-001", state: "Selangor", district: "Petaling", ministry: "KPM" }),
  makeParcel({ id: "DL-SEL-011", state: "Selangor", district: "Klang", ministry: "KKM" }),
  makeParcel({ id: "DL-WPK-002", state: "W.P. Kuala Lumpur", district: "Kepong", ministry: "KPKT" }),
  makeParcel({ id: "DL-KDH-003", state: "Kedah", district: "Kota Setar", ministry: "KPM" }),
  makeParcel({ id: "DL-SBH-010", state: "Sabah", district: "Kota Kinabalu", ministry: "KKM" }),
];

describe("findDestination", () => {
  it("goes to the parcel's assessment when one parcel matches", () => {
    expect(findDestination(PARCELS, "kepong")).toBe("/assessment/DL-WPK-002"); // district
    expect(findDestination(PARCELS, "KEDAH")).toBe("/assessment/DL-KDH-003"); // state
    expect(findDestination(PARCELS, "kpkt")).toBe("/assessment/DL-WPK-002"); // ministry
    expect(findDestination(PARCELS, "  dl-sbh  ")).toBe("/assessment/DL-SBH-010"); // part of an ID
  });

  it("goes straight to a parcel whose full ID is typed, even if it is part of another ID", () => {
    const parcels = [...PARCELS, makeParcel({ id: "DL-SEL-0011", state: "Selangor" })];
    expect(findDestination(parcels, "dl-sel-001")).toBe("/assessment/DL-SEL-001");
  });

  it("goes to the land register filtered by the text when several parcels match", () => {
    expect(findDestination(PARCELS, "Selangor")).toBe("/land?q=Selangor");
    expect(findDestination(PARCELS, " Kota ")).toBe("/land?q=Kota");
    expect(findDestination(PARCELS, "kpm")).toBe("/land?q=kpm");
  });

  it("lists exactly the parcels it found in the register", () => {
    for (const text of ["Selangor", "Kota", "kpm", "KKM", "DL-"]) {
      const url = new URL(findDestination(PARCELS, text), "http://x");
      expect(url.pathname).toBe("/land");
      const shown = applyFilters(PARCELS, parseFilters(url.searchParams));
      expect(shown.length).toBeGreaterThan(1);
      expect(shown.every((p) => JSON.stringify([p.id, p.district, p.state, p.ministry]).toLowerCase().includes(text.toLowerCase()))).toBe(true);
    }
  });

  it("goes to the register's empty state when nothing matches", () => {
    expect(findDestination(PARCELS, "zzzz")).toBe("/land?q=zzzz");
    expect(applyFilters(PARCELS, { ...EMPTY_FILTERS, q: "zzzz" })).toEqual([]);
  });

  it("goes to the whole register for blank text", () => {
    expect(findDestination(PARCELS, "")).toBe("/land");
    expect(findDestination(PARCELS, "   ")).toBe("/land");
  });

  it("encodes the text in the URL and keeps it to the register's search length", () => {
    expect(findDestination(PARCELS, "a&b=c ?#%")).toBe("/land?q=a%26b%3Dc+%3F%23%25");
    const long = findDestination(PARCELS, "y".repeat(500));
    expect(new URL(long, "http://x").searchParams.get("q")).toHaveLength(SEARCH_MAX);
  });

  it("encodes a parcel ID in the assessment path", () => {
    const odd = [makeParcel({ id: "DL X/1", state: "Perlis" })];
    expect(findDestination(odd, "perlis")).toBe("/assessment/DL%20X%2F1");
  });
});
