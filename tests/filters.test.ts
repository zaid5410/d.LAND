import { describe, expect, it } from "vitest";
import {
  activeFilterCount,
  applyFilters,
  EMPTY_FILTERS,
  hasActiveFilters,
  parseFilters,
  SEARCH_MAX,
  serialiseFilters,
  type ParcelFilters,
} from "@/lib/filters";
import { makeParcel } from "./helpers/builders";

// Ticket 7: URL filters (ARCHITECTURE.md §10.1).

const parcels = [
  makeParcel({ id: "DL-SEL-001", state: "Selangor", district: "Petaling", ministry: "KPM", utilisation: "idle" }),
  makeParcel({ id: "DL-WPK-002", state: "W.P. Kuala Lumpur", district: "Kepong", ministry: "KPKT", utilisation: "underutilised" }),
  makeParcel({ id: "DL-KDH-003", state: "Kedah", district: "Kuala Muda", ministry: "KPM", utilisation: "idle" }),
  makeParcel({ id: "DL-SBH-010", state: "Sabah", district: "Kota Kinabalu", ministry: "KPM", utilisation: "unknown" }),
];

const ids = (filters: ParcelFilters) => applyFilters(parcels, filters).map((p) => p.id);

describe("parseFilters", () => {
  it("reads every filter from URLSearchParams", () => {
    const params = new URLSearchParams("state=Selangor&ministry=KPM&utilisation=idle&q=Petaling&review=missing_evidence");
    expect(parseFilters(params)).toEqual({
      state: "Selangor",
      ministry: "KPM",
      utilisation: "idle",
      q: "Petaling",
      review: "missing_evidence",
    });
  });

  it("ignores a review value that is not one of the review filters", () => {
    expect(parseFilters(new URLSearchParams("review=tie")).review).toBeNull();
    expect(parseFilters(new URLSearchParams("review=gate1")).review).toBeNull();
    expect(parseFilters(new URLSearchParams("review=No_Eligible_Options")).review).toBe("no_eligible_options");
  });

  it("reads a Next.js searchParams object, taking the first of repeated values", () => {
    expect(parseFilters({ state: ["Kedah", "Sabah"], q: "muda", other: "x" })).toEqual({
      ...EMPTY_FILTERS,
      state: "Kedah",
      q: "muda",
    });
  });

  it("ignores unknown parameters", () => {
    expect(parseFilters(new URLSearchParams("page=2&sort=area&utm_source=x"))).toEqual(EMPTY_FILTERS);
  });

  it("ignores an unknown utilisation and accepts any letter case for a known one", () => {
    expect(parseFilters(new URLSearchParams("utilisation=vacant")).utilisation).toBeNull();
    expect(parseFilters(new URLSearchParams("utilisation=Idle")).utilisation).toBe("idle");
  });

  it("treats blank values as no filter and trims the rest", () => {
    expect(parseFilters(new URLSearchParams("state=&ministry=%20%20&q=%20"))).toEqual(EMPTY_FILTERS);
    expect(parseFilters(new URLSearchParams("state=%20Kedah%20")).state).toBe("Kedah");
  });

  it("cuts a very long search short", () => {
    expect(parseFilters({ q: "x".repeat(1000) }).q).toHaveLength(SEARCH_MAX);
  });

  it("gives empty filters for no parameters", () => {
    expect(parseFilters(new URLSearchParams())).toEqual(EMPTY_FILTERS);
    expect(parseFilters({})).toEqual(EMPTY_FILTERS);
  });
});

describe("serialiseFilters", () => {
  it("writes parameters in a fixed order and leaves out empty filters", () => {
    expect(
      serialiseFilters({ review: "no_eligible_options", q: "Kepong", utilisation: "idle", ministry: null, state: "W.P. Kuala Lumpur" }),
    ).toBe("state=W.P.+Kuala+Lumpur&utilisation=idle&q=Kepong&review=no_eligible_options");
    expect(serialiseFilters(EMPTY_FILTERS)).toBe("");
  });

  it.each<ParcelFilters>([
    EMPTY_FILTERS,
    { state: "Selangor", ministry: "KPM", utilisation: "underutilised", q: "DL-SEL", review: null },
    { state: "W.P. Kuala Lumpur", ministry: null, utilisation: null, q: "a&b=c ?#%", review: "missing_evidence" },
    { state: null, ministry: "KPKT", utilisation: "unknown", q: "Seberang Perai Tengah", review: "no_eligible_options" },
  ])("round-trips parse → serialise: %j", (filters) => {
    const query = serialiseFilters(filters);
    expect(parseFilters(new URLSearchParams(query))).toEqual(filters);
    expect(serialiseFilters(parseFilters(new URLSearchParams(query)))).toBe(query);
  });

  it("round-trips a URL with unknown parameters to one without them", () => {
    const query = "q=Kepong&page=3&state=W.P.+Kuala+Lumpur";
    expect(serialiseFilters(parseFilters(new URLSearchParams(query)))).toBe("state=W.P.+Kuala+Lumpur&q=Kepong");
  });
});

describe("hasActiveFilters", () => {
  it("is false only when nothing is set", () => {
    expect(hasActiveFilters(EMPTY_FILTERS)).toBe(false);
    expect(hasActiveFilters({ ...EMPTY_FILTERS, q: "   " })).toBe(false);
    expect(hasActiveFilters({ ...EMPTY_FILTERS, ministry: "KPM" })).toBe(true);
    expect(hasActiveFilters({ ...EMPTY_FILTERS, review: "missing_evidence" })).toBe(true);
  });
});

describe("activeFilterCount", () => {
  it("counts the filters that are set, ignoring blank search text", () => {
    expect(activeFilterCount(EMPTY_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...EMPTY_FILTERS, q: "  " })).toBe(0);
    expect(activeFilterCount({ ...EMPTY_FILTERS, state: "Kedah", utilisation: "idle" })).toBe(2);
    expect(
      activeFilterCount({ state: "Kedah", ministry: "KPM", utilisation: "idle", q: "muda", review: "missing_evidence" }),
    ).toBe(5);
  });
});

describe("applyFilters", () => {
  it("returns every parcel, in order, with no filters", () => {
    expect(ids(EMPTY_FILTERS)).toEqual(["DL-SEL-001", "DL-WPK-002", "DL-KDH-003", "DL-SBH-010"]);
  });

  it("matches state, ministry and utilisation exactly", () => {
    expect(ids({ ...EMPTY_FILTERS, state: "Kedah" })).toEqual(["DL-KDH-003"]);
    expect(ids({ ...EMPTY_FILTERS, state: "kedah" })).toEqual([]);
    expect(ids({ ...EMPTY_FILTERS, ministry: "KPM" })).toEqual(["DL-SEL-001", "DL-KDH-003", "DL-SBH-010"]);
    expect(ids({ ...EMPTY_FILTERS, ministry: "KP" })).toEqual([]);
    expect(ids({ ...EMPTY_FILTERS, utilisation: "idle" })).toEqual(["DL-SEL-001", "DL-KDH-003"]);
  });

  it("searches ID, district and ministry, ignoring case", () => {
    expect(ids({ ...EMPTY_FILTERS, q: "dl-wpk" })).toEqual(["DL-WPK-002"]);
    expect(ids({ ...EMPTY_FILTERS, q: "KOTA kin" })).toEqual(["DL-SBH-010"]);
    expect(ids({ ...EMPTY_FILTERS, q: "kpkt" })).toEqual(["DL-WPK-002"]);
  });

  it("does not search the state", () => {
    expect(ids({ ...EMPTY_FILTERS, q: "Selangor" })).toEqual([]);
  });

  it("combines filters with AND", () => {
    expect(ids({ ...EMPTY_FILTERS, ministry: "KPM", utilisation: "idle", q: "muda" })).toEqual(["DL-KDH-003"]);
    expect(ids({ ...EMPTY_FILTERS, state: "Sabah", utilisation: "idle" })).toEqual([]);
  });

  it("matches the review filter against each parcel's flags", () => {
    const flagged = [
      { ...parcels[0]!, flags: ["no_eligible_options", "missing_evidence"] as const },
      { ...parcels[1]!, flags: ["missing_evidence"] as const },
      { ...parcels[2]!, flags: [] as const },
      parcels[3]!,
    ];
    const reviewIds = (review: ParcelFilters["review"], extra: Partial<ParcelFilters> = {}) =>
      applyFilters(flagged, { ...EMPTY_FILTERS, ...extra, review }).map((p) => p.id);
    expect(reviewIds(null)).toEqual(["DL-SEL-001", "DL-WPK-002", "DL-KDH-003", "DL-SBH-010"]);
    expect(reviewIds("no_eligible_options")).toEqual(["DL-SEL-001"]);
    expect(reviewIds("missing_evidence")).toEqual(["DL-SEL-001", "DL-WPK-002"]);
    expect(reviewIds("missing_evidence", { ministry: "KPKT" })).toEqual(["DL-WPK-002"]);
  });

  it("never matches a parcel without flags to a review filter", () => {
    expect(ids({ ...EMPTY_FILTERS, review: "missing_evidence" })).toEqual([]);
  });

  it("does not change its input", () => {
    const before = structuredClone(parcels);
    applyFilters(parcels, { ...EMPTY_FILTERS, ministry: "KPM" });
    expect(parcels).toEqual(before);
  });
});
