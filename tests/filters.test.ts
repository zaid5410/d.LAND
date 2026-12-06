import { describe, expect, it } from "vitest";
import {
  applyFilters,
  DEFAULT_SORT,
  defaultDirection,
  EMPTY_FILTERS,
  hasActiveFilters,
  nextSort,
  normaliseUtilisations,
  parseFilters,
  parseSort,
  PATHWAY_FILTERS,
  SEARCH_MAX,
  serialiseFilters,
  serialiseSort,
  SORT_KEYS,
  sortParcels,
  toggleUtilisation,
  type ParcelFilters,
  type ParcelSort,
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
    const params = new URLSearchParams(
      "state=Selangor&ministry=KPM&utilisation=idle&pathway=repurpose&review=missing_evidence&q=Petaling",
    );
    expect(parseFilters(params)).toEqual({
      state: "Selangor",
      ministry: "KPM",
      utilisation: ["idle"],
      pathway: "repurpose",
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
    expect(parseFilters(new URLSearchParams("utilisation=vacant")).utilisation).toEqual([]);
    expect(parseFilters(new URLSearchParams("utilisation=Idle")).utilisation).toEqual(["idle"]);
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
      serialiseFilters({
        q: "Kepong",
        review: "missing_evidence",
        pathway: "further_review",
        utilisation: ["idle"],
        ministry: null,
        state: "W.P. Kuala Lumpur",
      }),
    ).toBe("state=W.P.+Kuala+Lumpur&utilisation=idle&pathway=further_review&review=missing_evidence&q=Kepong");
    expect(serialiseFilters(EMPTY_FILTERS)).toBe("");
  });

  it.each<ParcelFilters>([
    EMPTY_FILTERS,
    { state: "Selangor", ministry: "KPM", utilisation: ["underutilised"], pathway: null, review: "no_eligible_options", q: "DL-SEL" },
    { state: "W.P. Kuala Lumpur", ministry: null, utilisation: [], pathway: "retain", review: null, q: "a&b=c ?#%" },
    { state: null, ministry: "KPKT", utilisation: ["idle", "unknown"], pathway: "consider_disposal", review: "missing_evidence", q: "Seberang Perai Tengah" },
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
    expect(ids({ ...EMPTY_FILTERS, utilisation: ["idle"] })).toEqual(["DL-SEL-001", "DL-KDH-003"]);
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
    expect(ids({ ...EMPTY_FILTERS, ministry: "KPM", utilisation: ["idle"], q: "muda" })).toEqual(["DL-KDH-003"]);
    expect(ids({ ...EMPTY_FILTERS, state: "Sabah", utilisation: ["idle"] })).toEqual([]);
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

// Ticket 30: several utilisations, the pathway filter and sorting (land register).
describe("utilisation chips", () => {
  it("reads a comma-separated list, in display order, without repeats or unknown values", () => {
    expect(parseFilters(new URLSearchParams("utilisation=unknown,IDLE,vacant,idle")).utilisation).toEqual([
      "idle",
      "unknown",
    ]);
    expect(parseFilters(new URLSearchParams("utilisation=,")).utilisation).toEqual([]);
  });

  it("writes the list comma-separated, in display order", () => {
    expect(serialiseFilters({ ...EMPTY_FILTERS, utilisation: ["unknown", "idle"] })).toBe("utilisation=idle%2Cunknown");
  });

  it("matches a parcel with any of the chosen utilisations", () => {
    expect(ids({ ...EMPTY_FILTERS, utilisation: ["idle", "unknown"] })).toEqual(["DL-SEL-001", "DL-KDH-003", "DL-SBH-010"]);
    expect(ids({ ...EMPTY_FILTERS, utilisation: ["utilised"] })).toEqual([]);
  });

  it("toggles one utilisation on and off, keeping display order", () => {
    expect(toggleUtilisation([], "unknown")).toEqual(["unknown"]);
    expect(toggleUtilisation(["unknown"], "idle")).toEqual(["idle", "unknown"]);
    expect(toggleUtilisation(["idle", "unknown"], "idle")).toEqual(["unknown"]);
    expect(normaliseUtilisations(["utilised", "idle", "utilised"])).toEqual(["idle", "utilised"]);
  });
});

describe("pathway filter", () => {
  const withOutcome = [
    { ...parcels[0]!, outcome: "repurpose" as const },
    { ...parcels[1]!, outcome: "further_review" as const },
    { ...parcels[2]!, outcome: "repurpose" as const },
    parcels[3]!,
  ];
  const pick = (filters: Partial<ParcelFilters>) =>
    applyFilters(withOutcome, { ...EMPTY_FILTERS, ...filters }).map((p) => p.id);

  it("reads each outcome, ignoring case, and ignores anything else", () => {
    for (const pathway of PATHWAY_FILTERS) {
      expect(parseFilters(new URLSearchParams(`pathway=${pathway.toUpperCase()}`)).pathway).toBe(pathway);
    }
    expect(parseFilters(new URLSearchParams("pathway=approve")).pathway).toBeNull();
  });

  it("keeps the parcels with that outcome, combined with the other filters", () => {
    expect(pick({ pathway: "repurpose" })).toEqual(["DL-SEL-001", "DL-KDH-003"]);
    expect(pick({ pathway: "repurpose", state: "Kedah" })).toEqual(["DL-KDH-003"]);
    expect(pick({ pathway: "further_review", utilisation: ["underutilised"] })).toEqual(["DL-WPK-002"]);
    expect(pick({ pathway: "retain" })).toEqual([]);
  });

  it("matches no parcel without an outcome", () => {
    expect(ids({ ...EMPTY_FILTERS, pathway: "repurpose" })).toEqual([]);
  });

  it("counts as an active filter", () => {
    expect(hasActiveFilters({ ...EMPTY_FILTERS, pathway: "retain" })).toBe(true);
  });
});

describe("sorting", () => {
  const rows = [
    { ...parcels[0]!, areaHa: 4.2, outcome: "repurpose" as const }, // DL-SEL-001 Petaling, idle
    { ...parcels[1]!, areaHa: 2.8, outcome: "further_review" as const }, // DL-WPK-002 Kepong, underutilised
    { ...parcels[2]!, areaHa: 4.2, outcome: "retain" as const }, // DL-KDH-003 Kuala Muda, idle
    { ...parcels[3]!, areaHa: 6.3, outcome: "further_review" as const }, // DL-SBH-010 Kota Kinabalu, unknown
  ];
  const order = (sort: ParcelSort) => sortParcels(rows, sort).map((p) => p.id);

  it("reads the sort from the URL, with each column's own default direction", () => {
    expect(parseSort(new URLSearchParams())).toEqual(DEFAULT_SORT);
    expect(parseSort(new URLSearchParams("sort=area&dir=desc"))).toEqual({ key: "area", dir: "desc" });
    expect(parseSort(new URLSearchParams("sort=area"))).toEqual({ key: "area", dir: "desc" });
    expect(parseSort(new URLSearchParams("sort=Ministry&dir=DESC"))).toEqual({ key: "ministry", dir: "desc" });
    expect(parseSort(new URLSearchParams("sort=district&dir=sideways"))).toEqual({ key: "district", dir: "asc" });
    expect(parseSort(new URLSearchParams("sort=price&dir=desc"))).toEqual({ key: "parcel", dir: "desc" });
    expect(parseSort({ sort: ["pathway", "area"] })).toEqual({ key: "pathway", dir: "asc" });
  });

  it("writes the sort, leaving out the default", () => {
    expect(serialiseSort(DEFAULT_SORT)).toBe("");
    expect(serialiseSort({ key: "area", dir: "desc" })).toBe("sort=area&dir=desc");
    expect(serialiseSort({ key: "parcel", dir: "desc" })).toBe("sort=parcel&dir=desc");
  });

  it.each(SORT_KEYS.flatMap((key) => [{ key, dir: "asc" as const }, { key, dir: "desc" as const }]))(
    "round-trips %j",
    (sort) => {
      expect(parseSort(new URLSearchParams(serialiseSort(sort)))).toEqual(sort);
    },
  );

  it("turns the same column round, and starts another in its own default direction", () => {
    expect(nextSort(DEFAULT_SORT, "parcel")).toEqual({ key: "parcel", dir: "desc" });
    expect(nextSort(DEFAULT_SORT, "area")).toEqual({ key: "area", dir: "desc" });
    expect(nextSort({ key: "area", dir: "desc" }, "area")).toEqual({ key: "area", dir: "asc" });
    expect(nextSort({ key: "area", dir: "desc" }, "district")).toEqual({ key: "district", dir: "asc" });
    expect(defaultDirection("ministry")).toBe("asc");
  });

  it("sorts by each column, breaking ties by parcel ID", () => {
    expect(order({ key: "parcel", dir: "asc" })).toEqual(["DL-KDH-003", "DL-SBH-010", "DL-SEL-001", "DL-WPK-002"]);
    expect(order({ key: "parcel", dir: "desc" })).toEqual(["DL-WPK-002", "DL-SEL-001", "DL-SBH-010", "DL-KDH-003"]);
    expect(order({ key: "district", dir: "asc" })).toEqual(["DL-WPK-002", "DL-SBH-010", "DL-KDH-003", "DL-SEL-001"]);
    expect(order({ key: "ministry", dir: "asc" })).toEqual(["DL-WPK-002", "DL-KDH-003", "DL-SBH-010", "DL-SEL-001"]);
    // Equal areas (4.2 ha) keep to parcel ID order in both directions.
    expect(order({ key: "area", dir: "desc" })).toEqual(["DL-SBH-010", "DL-KDH-003", "DL-SEL-001", "DL-WPK-002"]);
    expect(order({ key: "area", dir: "asc" })).toEqual(["DL-WPK-002", "DL-KDH-003", "DL-SEL-001", "DL-SBH-010"]);
    // Utilisation and pathway sort in display order, not A to Z.
    expect(order({ key: "utilisation", dir: "asc" })).toEqual(["DL-KDH-003", "DL-SEL-001", "DL-WPK-002", "DL-SBH-010"]);
    expect(order({ key: "pathway", dir: "asc" })).toEqual(["DL-KDH-003", "DL-SEL-001", "DL-SBH-010", "DL-WPK-002"]);
    expect(order({ key: "pathway", dir: "desc" })).toEqual(["DL-SBH-010", "DL-WPK-002", "DL-SEL-001", "DL-KDH-003"]);
  });

  it("combines with filters, whichever runs first, and does not change its input", () => {
    const before = structuredClone(rows);
    const filters = { ...EMPTY_FILTERS, ministry: "KPM", utilisation: ["idle", "unknown"] as const };
    const sort: ParcelSort = { key: "area", dir: "desc" };
    const a = sortParcels(applyFilters(rows, filters), sort).map((p) => p.id);
    const b = applyFilters(sortParcels(rows, sort), filters).map((p) => p.id);
    expect(a).toEqual(["DL-SBH-010", "DL-KDH-003", "DL-SEL-001"]);
    expect(b).toEqual(a);
    expect(rows).toEqual(before);
  });
});
