import { describe, expect, it } from "vitest";
import {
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
    const params = new URLSearchParams("state=Selangor&ministry=KPM&utilisation=idle&review=missing_evidence&q=Petaling");
    expect(parseFilters(params)).toEqual({
      state: "Selangor",
      ministry: "KPM",
      utilisation: "idle",
      review: "missing_evidence",
      q: "Petaling",
    });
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
      serialiseFilters({ q: "Kepong", review: "missing_evidence", utilisation: "idle", ministry: null, state: "W.P. Kuala Lumpur" }),
    ).toBe(
      "state=W.P.+Kuala+Lumpur&utilisation=idle&review=missing_evidence&q=Kepong",
    );
    expect(serialiseFilters(EMPTY_FILTERS)).toBe("");
  });

  it.each<ParcelFilters>([
    EMPTY_FILTERS,
    { state: "Selangor", ministry: "KPM", utilisation: "underutilised", review: "no_eligible_options", q: "DL-SEL" },
    { state: "W.P. Kuala Lumpur", ministry: null, utilisation: null, review: null, q: "a&b=c ?#%" },
    { state: null, ministry: "KPKT", utilisation: "unknown", review: "missing_evidence", q: "Seberang Perai Tengah" },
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

  it("does not change its input", () => {
    const before = structuredClone(parcels);
    applyFilters(parcels, { ...EMPTY_FILTERS, ministry: "KPM" });
    expect(parcels).toEqual(before);
  });
});

// Ticket 29: the review filter, used by the Overview's "Next steps to review".
describe("review filter", () => {
  const flagged = [
    { ...parcels[0]!, flags: ["no_eligible_options" as const] },
    { ...parcels[1]!, flags: ["missing_evidence" as const, "low_score" as const] },
    { ...parcels[2]!, flags: [] },
  ];

  it("reads only the two known review flags, ignoring case", () => {
    expect(parseFilters(new URLSearchParams("review=no_eligible_options")).review).toBe("no_eligible_options");
    expect(parseFilters(new URLSearchParams("review=Missing_Evidence")).review).toBe("missing_evidence");
    expect(parseFilters(new URLSearchParams("review=tie")).review).toBeNull();
    expect(parseFilters(new URLSearchParams("review=")).review).toBeNull();
  });

  it("keeps the parcels whose flags include it, combined with the other filters", () => {
    const pick = (filters: Partial<ParcelFilters>) =>
      applyFilters(flagged, { ...EMPTY_FILTERS, ...filters }).map((p) => p.id);
    expect(pick({ review: "no_eligible_options" })).toEqual(["DL-SEL-001"]);
    expect(pick({ review: "missing_evidence" })).toEqual(["DL-WPK-002"]);
    expect(pick({ review: "missing_evidence", ministry: "KPM" })).toEqual([]);
    expect(pick({})).toEqual(["DL-SEL-001", "DL-WPK-002", "DL-KDH-003"]);
  });

  it("matches no parcel that carries no flags", () => {
    expect(ids({ ...EMPTY_FILTERS, review: "missing_evidence" })).toEqual([]);
  });

  it("counts as an active filter", () => {
    expect(hasActiveFilters({ ...EMPTY_FILTERS, review: "missing_evidence" })).toBe(true);
  });
});
