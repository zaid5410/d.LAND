import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import parcelsJson from "@/data/parcels.json";
import mockRecords from "@/data/mock-land-records.json";
import { LandRecordPanel } from "@/components/assessment/land-record-panel";
import { register } from "@/instrumentation";
import { bannedWordsIn } from "@/lib/config/wording";
import { buildLandRecordView, type LandRecordView } from "@/lib/land-records/compare";
import { MockLandRecordSource } from "@/lib/land-records/mock-source";
import { validateLandRecords } from "@/lib/land-records/records";
import { landRecordSource, lookUpLandRecord } from "@/lib/land-records/server";
import { landRecordSourceSetting, type LandRecord, type LandRecordSource } from "@/lib/land-records/source";
import type { Parcel } from "@/lib/types";
import { validateParcels } from "@/lib/validation";
import { makeParcel } from "./helpers/builders";

// Ticket 44 (ARCHITECTURE.md §10.10, D30): the mock MyLAND source, the start-up
// check of LAND_RECORD_SOURCE, and the panel that shows a record beside the
// parcel's facts without copying it.

const checked = validateLandRecords(mockRecords);
if (!checked.ok) throw new Error(`data/mock-land-records.json is invalid: ${checked.errors.join("; ")}`);
const RECORDS = checked.records;
const record = (ref: string): LandRecord => structuredClone(RECORDS.find((r) => r.reference === ref)!);

const parcels = validateParcels(parcelsJson);
if (!parcels.ok) throw new Error("data/parcels.json is invalid");
const byId = (id: string): Parcel => structuredClone(parcels.data.find((p) => p.id === id)!);

describe("validateLandRecords", () => {
  it("accepts data/mock-land-records.json: every record invented and in its reference's state", () => {
    expect(RECORDS.length).toBeGreaterThanOrEqual(5);
    expect(RECORDS.every((r) => r.synthetic === true && r.reference.startsWith("MOCK-"))).toBe(true);
  });

  const broken = (change: (r: Record<string, unknown>) => void) => {
    const data = structuredClone(mockRecords) as { note: string; records: Record<string, unknown>[] };
    change(data.records[0]!);
    const result = validateLandRecords(data);
    return result.ok ? [] : result.errors;
  };

  it.each([
    ["a bad reference", (r: Record<string, unknown>) => (r.reference = "SEL-40217"), "records[0].reference: must have the form"],
    ["a state that does not match the code", (r: Record<string, unknown>) => (r.state = "Perak"), "records[0].state: Perak does not match the state code in MOCK-SEL-40217"],
    ["an unknown state", (r: Record<string, unknown>) => (r.state = "Atlantis"), "records[0].state: must be one of the 16"],
    ["a blank district", (r: Record<string, unknown>) => (r.district = " "), "records[0].district: must be text that is not blank"],
    ["an area of 0", (r: Record<string, unknown>) => (r.areaHa = 0), "records[0].areaHa: must be a number above 0"],
    ["an area as text", (r: Record<string, unknown>) => (r.areaHa = "1.2"), "records[0].areaHa: must be a number above 0"],
    ["a title with a line break", (r: Record<string, unknown>) => (r.titleStatus = "a\nb"), "records[0].titleStatus: must not hold control characters"],
    ["no land use", (r: Record<string, unknown>) => delete r.landUse, "records[0].landUse: is required"],
    ["encumbrances that are not a list", (r: Record<string, unknown>) => (r.encumbrances = "none"), "records[0].encumbrances: must be an array"],
    ["a blank encumbrance", (r: Record<string, unknown>) => (r.encumbrances = [""]), "records[0].encumbrances[0]: must be text"],
    ["a date that is not real", (r: Record<string, unknown>) => (r.recordDate = "2026-02-30"), "records[0].recordDate: must be a real date"],
    ["synthetic not true", (r: Record<string, unknown>) => (r.synthetic = false), "records[0].synthetic: must be true"],
    ["an unknown field", (r: Record<string, unknown>) => (r.owner = "someone"), "records[0].owner: is not a known field"],
  ])("refuses %s", (_name, change, message) => {
    expect(broken(change).join("\n")).toContain(message);
  });

  it("refuses a reference that appears twice, and a file that is not an object with records", () => {
    const data = structuredClone(mockRecords) as { note: string; records: unknown[] };
    data.records.push(structuredClone(data.records[0]));
    const result = validateLandRecords(data);
    expect(!result.ok && result.errors).toEqual([`records[${data.records.length - 1}].reference: MOCK-SEL-40217 appears more than once`]);
    expect(validateLandRecords([]).ok).toBe(false);
    expect(validateLandRecords({ note: "x", records: {} }).ok).toBe(false);
  });
});

describe("MockLandRecordSource", () => {
  const source = new MockLandRecordSource(RECORDS);

  it("finds a record by its reference", async () => {
    expect(await source.getByReference("MOCK-SEL-40217")).toEqual({ status: "found", record: record("MOCK-SEL-40217") });
  });

  it("answers not_found for an unknown or badly formed reference", async () => {
    expect(await source.getByReference("MOCK-TRG-00099")).toEqual({ status: "not_found" });
    expect(await source.getByReference("mock-sel-40217")).toEqual({ status: "not_found" });
    expect(await source.getByReference("")).toEqual({ status: "not_found" });
  });
});

describe("LAND_RECORD_SOURCE", () => {
  it("accepts unset, blank and mock", () => {
    expect(landRecordSourceSetting({})).toBe("mock");
    expect(landRecordSourceSetting({ LAND_RECORD_SOURCE: "" })).toBe("mock");
    expect(landRecordSourceSetting({ LAND_RECORD_SOURCE: " mock " })).toBe("mock");
  });

  it.each(["myland", "MOCK", "real", "https://example.invalid"])("throws for %j, naming D26", (value) => {
    expect(() => landRecordSourceSetting({ LAND_RECORD_SOURCE: value })).toThrow(/"mock" is the only accepted value.*D26/);
  });

  describe("at start-up", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("register() throws with a wrong setting, so the server stops before handling a request", async () => {
      vi.stubEnv("LAND_RECORD_SOURCE", "myland");
      await expect(register()).rejects.toThrow(/D26/);
    });

    it("on the Node.js server, register() exits with the message instead of serving errors", async () => {
      vi.stubEnv("LAND_RECORD_SOURCE", "myland");
      vi.stubEnv("NEXT_RUNTIME", "nodejs");
      const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      await register().catch(() => {});
      expect(exit).toHaveBeenCalledWith(1);
      expect(log).toHaveBeenCalledWith(expect.stringMatching(/^d\.LAND cannot start: LAND_RECORD_SOURCE is "myland".*D26/));
      exit.mockRestore();
      log.mockRestore();
    });

    it("register() passes with the mock, and the source finds a seeded parcel's record", async () => {
      vi.stubEnv("LAND_RECORD_SOURCE", "mock");
      await expect(register()).resolves.toBeUndefined();
      expect((await landRecordSource().getByReference("MOCK-KDH-12023")).status).toBe("found");
    });
  });
});

describe("lookUpLandRecord", () => {
  it("turns a thrown error into unavailable, and logs without the reference", async () => {
    const failing: LandRecordSource = { getByReference: () => Promise.reject(new TypeError("socket closed for MOCK-SEL-40217")) };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await lookUpLandRecord("MOCK-SEL-40217", failing)).toEqual({ status: "unavailable" });
    expect(log).toHaveBeenCalledWith("Land record lookup failed: TypeError");
    log.mockRestore();
  });

  it("gives unavailable, not an error, when the source cannot be built", async () => {
    vi.stubEnv("LAND_RECORD_SOURCE", "myland");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await lookUpLandRecord("MOCK-SEL-40217")).toEqual({ status: "unavailable" });
    expect(log).toHaveBeenCalledWith("Land record lookup failed: Error");
    log.mockRestore();
    vi.unstubAllEnvs();
  });

  it("passes a record through", async () => {
    expect((await lookUpLandRecord("MOCK-SEL-40217")).status).toBe("found");
  });
});

describe("buildLandRecordView", () => {
  const found = (parcel: Parcel, rec: LandRecord) => {
    const view = buildLandRecordView(parcel, { status: "found", record: rec });
    if (view.kind !== "found") throw new Error(`expected found, got ${view.kind}`);
    return view;
  };

  it("reports no differences when the district, area and title agree", () => {
    const view = found(byId("DL-SEL-017"), record("MOCK-SEL-40217"));
    expect(view.differences).toEqual([]);
    expect(view.rows.map((r) => [r.label, r.parcel, r.record, r.differs])).toEqual([
      ["State", "Selangor", "Selangor", false],
      ["District", "Hulu Langat", "Hulu Langat", false],
      ["Area", "1.20 ha", "1.20 ha", false],
      ["Title status", "Federal land, works depot (synthetic)", "Federal land, works depot (synthetic)", false],
    ]);
    expect(view.details).toEqual([
      { label: "Land use", value: "Building (synthetic)" },
      { label: "Encumbrances", value: "None recorded" },
      { label: "Record date", value: "30 Jun 2026" },
    ]);
  });

  it("names an area difference at two decimal places, and ignores one below that", () => {
    expect(found(byId("DL-PRK-018"), record("MOCK-PRK-31018")).differences).toEqual([
      "Area differs: 9.50 ha here, 9.38 ha in the land record.",
    ]);
    expect(found(makeParcel({ areaHa: 9.381, landRecordRef: "MOCK-SEL-00001" }), { ...record("MOCK-PRK-31018"), state: "Selangor", district: "Synthetic District", titleStatus: "Synthetic title" }).differences).toEqual([]);
  });

  it("names a district and a title difference, ignoring letter case and spaces at either end", () => {
    const view = found(byId("DL-KDH-023"), record("MOCK-KDH-12023"));
    expect(view.differences).toEqual([
      "District differs: “Kubang Pasu” here, “Kota Setar” in the land record.",
      "Title status differs: “Federal land, government offices (synthetic)” here, “Federal land, reserved for government offices (synthetic)” in the land record.",
    ]);
    expect(view.details[1]).toEqual({
      label: "Encumbrances",
      value: "Caveat lodged by a state agency (synthetic); Lease of part to a utility company (synthetic)",
    });
    const sameButCase = { ...record("MOCK-SEL-40217"), district: " hulu langat ", titleStatus: "FEDERAL LAND, WORKS DEPOT (SYNTHETIC)" };
    expect(found(byId("DL-SEL-017"), sameButCase).differences).toEqual([]);
  });

  it("treats a title not recorded on the parcel as a difference", () => {
    const parcel = { ...byId("DL-SEL-017"), titleStatus: null };
    expect(found(parcel, record("MOCK-SEL-40217")).differences).toEqual([
      "Title status is not recorded here, and is “Federal land, works depot (synthetic)” in the land record.",
    ]);
  });

  it("never changes the parcel", () => {
    const parcel = byId("DL-KDH-023");
    const before = structuredClone(parcel);
    found(parcel, record("MOCK-KDH-12023"));
    expect(parcel).toEqual(before);
  });

  it("handles no reference, an estimated lot, not found and unavailable", () => {
    expect(buildLandRecordView(byId("DL-SEL-001"), null)).toEqual({ kind: "none" });
    expect(buildLandRecordView(byId("DL-WPK-041"), null)).toEqual({ kind: "estimated" });
    expect(buildLandRecordView(byId("DL-TRG-024"), { status: "not_found" })).toEqual({ kind: "not_found", reference: "MOCK-TRG-00099" });
    expect(buildLandRecordView(byId("DL-TRG-024"), { status: "unavailable" })).toEqual({ kind: "unavailable", reference: "MOCK-TRG-00099" });
  });
});

describe("LandRecordPanel", () => {
  const text = (view: LandRecordView, isAdmin: boolean) =>
    renderToStaticMarkup(<LandRecordPanel parcelId="DL-KDH-023" view={view} isAdmin={isAdmin} />)
      .replace(/<[^>]+>/g, " ")
      .replace(/&#x27;/g, "'");
  const differing = buildLandRecordView(byId("DL-KDH-023"), { status: "found", record: record("MOCK-KDH-12023") });
  const views: LandRecordView[] = [
    differing,
    buildLandRecordView(byId("DL-SEL-017"), { status: "found", record: record("MOCK-SEL-40217") }),
    { kind: "none" },
    { kind: "estimated" },
    { kind: "not_found", reference: "MOCK-TRG-00099" },
    { kind: "unavailable", reference: "MOCK-TRG-00099" },
  ];

  it("shows no banned word in any state, for users and administrators", () => {
    for (const view of views) for (const isAdmin of [false, true]) expect(bannedWordsIn(text(view, isAdmin))).toEqual([]);
  });

  it("names the mock source, marks each difference in words, and offers the edit link to administrators only", () => {
    const admin = text(differing, true);
    expect(admin).toContain("Land record (mock MyLAND)");
    expect(admin).toContain("not connected to the MyLAND system");
    expect(admin).toContain("2 differences");
    expect(admin.match(/Differs/g)).toHaveLength(2);
    expect(admin).toContain("Edit parcel facts");
    expect(text(differing, false)).not.toContain("Edit parcel facts");
  });
});
