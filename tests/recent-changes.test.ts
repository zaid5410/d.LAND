import { describe, expect, it } from "vitest";
import {
  CHANGE_KIND_LABELS,
  CHANGE_KIND_TAGS,
  ACTION_RESET_SUMMARY,
  BY_NONE,
  changeEventLabel,
  changesFilterHref,
  changeTarget,
  describeActionChange,
  foldFigureLots,
  NO_CHANGE_RECORDED,
  NO_FILTERS,
  pageCount,
  parseChangesFilters,
  showingLabel,
  type RecentChange,
} from "@/lib/recent-changes";

// Ticket 41: the Recent changes page's pure parts (ARCHITECTURE.md §10.7).

const USER = "3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b";

describe("parseChangesFilters", () => {
  it("reads no filters from an empty URL", () => {
    expect(parseChangesFilters({})).toEqual({ filters: NO_FILTERS, ignored: [] });
  });

  it("treats empty parameters, as the GET form sends them, as no filter", () => {
    expect(parseChangesFilters({ kind: "", by: "", from: "", to: "", page: "" })).toEqual({ filters: NO_FILTERS, ignored: [] });
  });

  it("accepts each valid filter", () => {
    for (const kind of ["parcel", "report", "figure", "site_text", "document", "action"] as const) {
      expect(parseChangesFilters({ kind }).filters.kind).toBe(kind);
      expect(CHANGE_KIND_LABELS[kind]).toBeTruthy();
    }
    expect(parseChangesFilters({ by: USER }).filters.by).toBe(USER);
    expect(parseChangesFilters({ by: USER.toUpperCase() }).filters.by).toBe(USER);
    expect(parseChangesFilters({ by: BY_NONE }).filters.by).toBe(BY_NONE);
    expect(parseChangesFilters({ from: "2026-12-01", to: "2026-12-08", page: "3" })).toEqual({
      filters: { kind: null, by: null, from: "2026-12-01", to: "2026-12-08", page: 3 },
      ignored: [],
    });
    expect(parseChangesFilters({ from: "2026-12-08", to: "2026-12-08" }).ignored).toEqual([]);
  });

  it("drops and reports a bad kind and a bad person", () => {
    expect(parseChangesFilters({ kind: "account" })).toEqual({ filters: NO_FILTERS, ignored: ["kind"] });
    expect(parseChangesFilters({ kind: "Parcel" }).ignored).toEqual(["kind"]);
    expect(parseChangesFilters({ by: "Aisha" })).toEqual({ filters: NO_FILTERS, ignored: ["by"] });
    expect(parseChangesFilters({ by: "' OR 1=1 --" }).ignored).toEqual(["by"]);
  });

  it("drops and reports a non-date and an impossible date", () => {
    expect(parseChangesFilters({ from: "yesterday" }).ignored).toEqual(["from"]);
    expect(parseChangesFilters({ to: "2026-02-30" }).ignored).toEqual(["to"]);
    expect(parseChangesFilters({ from: "8/12/2026", to: "2026-12-08" })).toEqual({
      filters: { ...NO_FILTERS, to: "2026-12-08" },
      ignored: ["from"],
    });
  });

  it("drops both dates when From is after To", () => {
    expect(parseChangesFilters({ from: "2026-12-09", to: "2026-12-08" })).toEqual({ filters: NO_FILTERS, ignored: ["dates"] });
  });

  it("drops and reports a page that is not a whole number from 1", () => {
    for (const page of ["0", "-1", "1.5", "two", "01", "1e3", "100001"]) {
      expect(parseChangesFilters({ page }).ignored, page).toEqual(["page"]);
      expect(parseChangesFilters({ page }).filters.page).toBe(1);
    }
  });

  it("does not understand a repeated parameter", () => {
    expect(parseChangesFilters({ kind: ["parcel", "figure"], page: ["2", "3"] })).toEqual({
      filters: NO_FILTERS,
      ignored: ["kind", "page"],
    });
  });
});

describe("changesFilterHref", () => {
  const filters = { kind: "parcel" as const, by: USER, from: "2026-12-01", to: "2026-12-08", page: 3 };

  it("leaves out unset filters and page 1", () => {
    expect(changesFilterHref(NO_FILTERS)).toBe("/admin/changes");
    expect(changesFilterHref(NO_FILTERS, { page: 1 })).toBe("/admin/changes");
  });

  it("keeps every filter on a page change", () => {
    expect(changesFilterHref(filters, { page: 4 })).toBe(`/admin/changes?kind=parcel&by=${USER}&from=2026-12-01&to=2026-12-08&page=4`);
  });

  it("keeps the other filters and goes back to page 1 when a filter changes", () => {
    expect(changesFilterHref(filters, { kind: "action" })).toBe(`/admin/changes?kind=action&by=${USER}&from=2026-12-01&to=2026-12-08`);
    expect(changesFilterHref(filters, { by: null })).toBe("/admin/changes?kind=parcel&from=2026-12-01&to=2026-12-08");
  });

  it("round-trips through parseChangesFilters", () => {
    const href = changesFilterHref(filters, { page: 2 });
    const params = Object.fromEntries(new URL(href, "http://x").searchParams);
    expect(parseChangesFilters(params)).toEqual({ filters: { ...filters, page: 2 }, ignored: [] });
  });
});

describe("paging labels", () => {
  it("says which entries are shown", () => {
    expect(showingLabel(1, 50, 132)).toBe("Showing 1–50 of 132");
    expect(showingLabel(2, 50, 132)).toBe("Showing 51–100 of 132");
    expect(showingLabel(3, 32, 132)).toBe("Showing 101–132 of 132");
    expect(showingLabel(1, 1, 1)).toBe("Showing 1 of 1");
    expect(showingLabel(4, 0, 132)).toBeNull();
  });

  it("counts pages, at least one", () => {
    expect([pageCount(0), pageCount(1), pageCount(50), pageCount(51), pageCount(132)]).toEqual([1, 1, 1, 2, 3]);
  });
});

describe("describeActionChange", () => {
  const row = {
    parcelId: "DL-SEL-001",
    responsibleAgency: "JKPTG",
    nextAction: "Confirm the title",
    approvalStatus: "not_started",
    dueDate: null,
    reviewTrigger: "On a new survey",
    version: 1,
    updatedAt: "2026-12-08T02:00:00.000Z",
  };

  it("names each changed field, with labels for the status and due date", () => {
    expect(describeActionChange("update", row, { ...row, approvalStatus: "in_consultation", dueDate: "2027-01-15", version: 2 })).toBe(
      "Status: Not started → In consultation; Due date: Not recorded → 15 Jan 2027",
    );
    expect(describeActionChange("update", { ...row, dueDate: "2027-01-15" }, row)).toBe("Due date: 15 Jan 2027 → Not recorded");
  });

  it("names free-text fields without quoting them", () => {
    const summary = describeActionChange("update", row, {
      ...row,
      nextAction: "Ask the ministry for its savings plan",
      responsibleAgency: "JPPH",
      reviewTrigger: "Each quarter",
    });
    expect(summary).toBe("Next action changed; Responsible agency changed; Review trigger changed");
    expect(summary).not.toMatch(/savings|JPPH|quarter/);
  });

  it("describes a first save by what it saved", () => {
    expect(describeActionChange("update", null, { ...row, approvalStatus: "on_hold", dueDate: "2027-03-01" })).toBe(
      "First edit saved: Status: On hold; Due date: 1 Mar 2027",
    );
  });

  it("describes a reset", () => {
    expect(describeActionChange("reset", null, null)).toBe(ACTION_RESET_SUMMARY);
  });

  it("says no change was recorded when nothing differs, or the entry has no after", () => {
    expect(describeActionChange("update", row, { ...row, version: 2, updatedAt: "2026-12-09T00:00:00.000Z" })).toBe(NO_CHANGE_RECORDED);
    expect(describeActionChange("update", row, null)).toBe(NO_CHANGE_RECORDED);
  });

  it("shows an unknown stored status or date as not recorded, without throwing", () => {
    expect(describeActionChange("update", { ...row, approvalStatus: "odd", dueDate: "soon" }, row)).toBe("Status: Not recorded → Not started");
  });
});

describe("changeTarget", () => {
  it("links an active parcel to its edit page", () => {
    expect(changeTarget({ kind: "parcel", entityId: "DL-SEL-001", parcelStatus: "active" })).toEqual({
      label: "DL-SEL-001",
      href: "/admin/parcels/DL-SEL-001/edit",
    });
  });

  it("links an archived parcel to the Archived view", () => {
    expect(changeTarget({ kind: "parcel", entityId: "DL-SEL-001", parcelStatus: "archived" })).toEqual({
      label: "DL-SEL-001 (archived)",
      href: "/admin/parcels?show=archived",
    });
  });

  it("gives no link for a parcel that no longer exists", () => {
    expect(changeTarget({ kind: "parcel", entityId: "DL-SEL-099", parcelStatus: "missing" })).toEqual({
      label: "DL-SEL-099 (no longer exists)",
      href: null,
    });
  });

  it("links each figure and text key to its content form", () => {
    expect(changeTarget({ kind: "figure", entityId: "kl_idle_figure", parcelStatus: null })).toEqual({
      label: "Kuala Lumpur idle-land figure",
      href: "/admin/content/kl_idle_figure",
    });
    expect(changeTarget({ kind: "figure", entityId: "ptp_idle_figure", parcelStatus: null }).href).toBe("/admin/content/ptp_idle_figure");
    for (const key of ["banner.learning", "figure.kl.note", "figure.ptp.note", "method.sources", "method.limits"]) {
      expect(changeTarget({ kind: "site_text", entityId: key, parcelStatus: null }).href).toBe(`/admin/content/${key}`);
    }
    expect(changeTarget({ kind: "site_text", entityId: "banner.learning", parcelStatus: null }).label).toBe("Banner: second sentence");
  });

  it("gives no link for an unknown figure or key", () => {
    expect(changeTarget({ kind: "figure", entityId: "other", parcelStatus: null }).href).toBeNull();
    expect(changeTarget({ kind: "site_text", entityId: "other", parcelStatus: null }).href).toBeNull();
  });

  it("labels the documents kind (ticket 42)", () => {
    expect(CHANGE_KIND_LABELS.document).toBe("Documents");
  });

  it("links a document to its parcel's Documents section, the Archived view or nowhere (ticket 42)", () => {
    const document = { parcelId: "DL-SEL-001", title: "Title search" };
    const id = "0b8f0a8e-3a8e-4d5c-9c48-2f8f0e6b1d11";
    expect(changeTarget({ kind: "document", entityId: id, parcelStatus: "active", document })).toEqual({
      label: "“Title search” on DL-SEL-001",
      href: "/assessment/DL-SEL-001#documents",
    });
    expect(changeTarget({ kind: "document", entityId: id, parcelStatus: "archived", document })).toEqual({
      label: "“Title search” on DL-SEL-001 (archived)",
      href: "/admin/parcels?show=archived",
    });
    expect(changeTarget({ kind: "document", entityId: id, parcelStatus: "missing", document })).toEqual({
      label: "“Title search” on DL-SEL-001 (no longer exists)",
      href: null,
    });
    expect(changeTarget({ kind: "document", entityId: id, parcelStatus: null, document: null })).toEqual({ label: "Document", href: null });
  });

  it("labels the land reports kind and its entries, and links one to the parcel's report page, the Archived view or nowhere (ticket 43)", () => {
    expect(CHANGE_KIND_LABELS.report).toBe("Land reports");
    expect(CHANGE_KIND_TAGS.report).toBe("Land report");
    expect(changeEventLabel("report", "report")).toBe("Submitted");
    expect(changeEventLabel("parcel", "report")).toBe("Land report");
    expect(changeTarget({ kind: "report", entityId: "DL-SEL-001", parcelStatus: "active" })).toEqual({
      label: "DL-SEL-001",
      href: "/admin/parcels/DL-SEL-001/report",
    });
    expect(changeTarget({ kind: "report", entityId: "DL-SEL-001", parcelStatus: "archived" })).toEqual({
      label: "DL-SEL-001 (archived)",
      href: "/admin/parcels?show=archived",
    });
    expect(changeTarget({ kind: "report", entityId: "DL-SEL-001", parcelStatus: "missing" })).toEqual({
      label: "DL-SEL-001 (no longer exists)",
      href: null,
    });
  });

  it("links a tracker save and a reset to the action tracker", () => {
    expect(changeTarget({ kind: "action", entityId: "DL-SEL-001", parcelStatus: null })).toEqual({
      label: "DL-SEL-001, action tracker row",
      href: "/actions",
    });
    expect(changeTarget({ kind: "action", entityId: null, parcelStatus: null })).toEqual({ label: "Every saved row", href: "/actions" });
  });
});

describe("changeEventLabel", () => {
  it("names change_log events and tracker events", () => {
    expect(["update", "undo", "revert", "create", "archive", "restore"].map((e) => changeEventLabel("parcel", e))).toEqual([
      "Edit",
      "Undo",
      "Revert to original",
      "Added",
      "Archived",
      "Restored",
    ]);
    expect([changeEventLabel("action", "update"), changeEventLabel("action", "reset")]).toEqual(["Saved", "Reset"]);
    expect(["upload", "archive", "restore"].map((e) => changeEventLabel("document", e))).toEqual(["Uploaded", "Archived", "Restored"]);
  });
});

describe("foldFigureLots", () => {
  let next = 1;
  function entry(over: Partial<RecentChange>): RecentChange {
    const id = next++;
    return {
      key: `c${id}`,
      kind: "parcel",
      event: "update",
      entityId: `DL-X-${id}`,
      summary: `change ${id}`,
      changedById: USER,
      changedBy: "Aisha",
      changedAt: "2026-12-08T02:00:00.000Z",
      changedAtExact: "1796695200000000",
      parcelStatus: "active",
      document: null,
      estimatedLot: false,
      lots: [],
      ...over,
    };
  }

  it("folds estimated-lot entries with the same time and editor under the figure entry", () => {
    const figure = entry({ kind: "figure", entityId: "kl_idle_figure", parcelStatus: null });
    const lotA = entry({ estimatedLot: true });
    const lotB = entry({ estimatedLot: true });
    const folded = foldFigureLots([figure, lotA, lotB]);
    expect(folded.map((e) => e.key)).toEqual([figure.key]);
    expect(folded[0]?.lots.map((e) => e.key)).toEqual([lotA.key, lotB.key]);
  });

  it("keeps every other entry, in order", () => {
    const before = entry({ changedAtExact: "1796695300000000" });
    const figure = entry({ kind: "figure", entityId: "ptp_idle_figure", parcelStatus: null });
    const lot = entry({ estimatedLot: true });
    const sameTimeNotLot = entry({}); // a seeded parcel at the same moment: not written by the figure save
    const otherEditor = entry({ estimatedLot: true, changedById: null, changedBy: null });
    const otherTime = entry({ estimatedLot: true, changedAtExact: "1796695200000001" });
    const tracker = entry({ kind: "action", parcelStatus: null });
    const after = entry({ changedAtExact: "1796695100000000" });
    const folded = foldFigureLots([before, figure, lot, sameTimeNotLot, otherEditor, otherTime, tracker, after]);
    expect(folded.map((e) => e.key)).toEqual([before, figure, sameTimeNotLot, otherEditor, otherTime, tracker, after].map((e) => e.key));
    expect(folded[1]?.lots.map((e) => e.key)).toEqual([lot.key]);
  });

  it("does not change the entries it was given", () => {
    const figure = entry({ kind: "figure", entityId: "kl_idle_figure", parcelStatus: null });
    const lot = entry({ estimatedLot: true });
    foldFigureLots([figure, lot]);
    expect(figure.lots).toEqual([]);
  });

  it("matches lots on the exact time, not the millisecond", () => {
    const figure = entry({ kind: "figure", entityId: "kl_idle_figure", parcelStatus: null, changedAtExact: "1796695200000500" });
    const lot = entry({ estimatedLot: true, changedAtExact: "1796695200000900" });
    expect(foldFigureLots([figure, lot]).map((e) => e.key)).toEqual([figure.key, lot.key]);
  });
});
