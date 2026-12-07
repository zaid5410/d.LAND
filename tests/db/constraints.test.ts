import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createMigratedDatabase, type TestDatabase } from "./helpers";

// §12.2 "Constraints": the database itself rejects data that breaks the §9.2
// rules, even when it is inserted directly, bypassing validation.

let db: TestDatabase;
let client: Client;

beforeAll(async () => {
  db = await createMigratedDatabase();
  client = await db.connect();
});

afterAll(async () => {
  await client?.end();
  await db?.drop();
});

// Two small synthetic parcels: P1 with one option, and P2 whose evidence P1
// must not be able to cite.
beforeEach(async () => {
  await client.query("TRUNCATE parcels, action_history RESTART IDENTITY CASCADE");
  await client.query(`
    INSERT INTO parcels (id, state, district, ministry, area_ha, utilisation, lat, lng)
    VALUES ('P1', 'Selangor', 'Petaling', 'KPM', 4.2, 'idle', 3.1, 101.6),
           ('P2', 'Johor', 'Kluang', 'KKM', 1.5, 'utilised', NULL, NULL);
    INSERT INTO evidence (parcel_id, id, sort_order, description, source)
    VALUES ('P1', 'E1', 0, 'Title search', 'Land record (simulated)'),
           ('P2', 'E9', 0, 'Site note', 'Inspection (simulated)');
    INSERT INTO options (parcel_id, id, sort_order, pathway, funding_status, next_action)
    VALUES ('P1', 'O1', 0, 'retain', 'not_required', 'Confirm current use');
    INSERT INTO option_checks (parcel_id, option_id, position, criterion, status, reason)
    VALUES ('P1', 'O1', 0, 'Ownership', 'pass', '');
    INSERT INTO option_ratings (parcel_id, option_id, dimension, value, reason)
    VALUES ('P1', 'O1', 'publicNeed', 3, 'Some need');
  `);
});

/** Runs `sql` and expects Postgres to reject it, naming `constraint` when given. */
async function expectRejected(sql: string, params: unknown[], constraint: string): Promise<void> {
  const error = await client.query(sql, params).then(
    () => null,
    (e: unknown) => e as { constraint?: string; message: string },
  );
  expect(error, `expected the database to reject: ${sql}`).not.toBeNull();
  expect(error?.constraint).toBe(constraint);
}

const insertRating = "INSERT INTO option_ratings (parcel_id, option_id, dimension, value, reason) VALUES ('P1', 'O1', $1, $2, 'r')";
const insertAction = `
  INSERT INTO action_rows (parcel_id, responsible_agency, next_action, approval_status, due_date, review_trigger, version)
  VALUES ('P1', $1, $2, $3, NULL, $4, $5)`;
const action = (overrides: Partial<Record<"agency" | "next" | "status" | "trigger", string>> & { version?: number } = {}) => [
  overrides.agency ?? "KPM",
  overrides.next ?? "Confirm current use",
  overrides.status ?? "not_started",
  overrides.trigger ?? "New evidence recorded",
  overrides.version ?? 1,
];

describe("acceptance criteria", () => {
  it("rejects a rating of 6", async () => {
    await expectRejected(insertRating, ["fiscalValue", 6], "option_ratings_value_range");
    await expectRejected(insertRating, ["fiscalValue", -1], "option_ratings_value_range");
  });

  it("accepts ratings 0 to 5, and null for unknown", async () => {
    await client.query(insertRating, ["fiscalValue", 0]);
    await client.query(insertRating, ["readiness", 5]);
    await client.query(insertRating, ["sustainability", null]);
  });

  it("rejects an `approved` status", async () => {
    await expectRejected(insertAction, action({ status: "approved" }), "action_rows_approval_status_known");
  });

  it("accepts every allowed approval status", async () => {
    for (const status of ["not_started", "in_consultation", "pending_approval", "on_hold"]) {
      await client.query("DELETE FROM action_rows");
      await client.query(insertAction, action({ status }));
    }
  });

  it("rejects a check citing evidence from another parcel", async () => {
    await expectRejected(
      "INSERT INTO check_evidence (parcel_id, option_id, check_position, position, evidence_id) VALUES ('P1', 'O1', 0, 0, 'E9')",
      [],
      "check_evidence_same_parcel",
    );
  });

  it("rejects a rating citing evidence from another parcel", async () => {
    await expectRejected(
      "INSERT INTO rating_evidence (parcel_id, option_id, dimension, position, evidence_id) VALUES ('P1', 'O1', 'publicNeed', 0, 'E9')",
      [],
      "rating_evidence_same_parcel",
    );
  });

  it("accepts evidence from the same parcel, once per check or rating", async () => {
    await client.query(
      "INSERT INTO check_evidence (parcel_id, option_id, check_position, position, evidence_id) VALUES ('P1', 'O1', 0, 0, 'E1')",
    );
    await client.query(
      "INSERT INTO rating_evidence (parcel_id, option_id, dimension, position, evidence_id) VALUES ('P1', 'O1', 'publicNeed', 0, 'E1')",
    );
    await expectRejected(
      "INSERT INTO check_evidence (parcel_id, option_id, check_position, position, evidence_id) VALUES ('P1', 'O1', 0, 1, 'E1')",
      [],
      "check_evidence_cited_once",
    );
  });
});

describe("parcels", () => {
  const insertParcel = `
    INSERT INTO parcels (id, state, district, ministry, area_ha, utilisation, title_status,
                         annual_holding_cost_myr, indicative_value_myr, lat, lng, synthetic)
    VALUES ('P3', 'Perak', 'Kinta', 'KKR', $1, $2, $3, $4, $5, $6, $7, $8)`;
  const parcel = (o: Partial<{ area: unknown; util: string; title: string | null; holding: unknown; value: unknown; lat: unknown; lng: unknown; synthetic: boolean }> = {}) => [
    o.area ?? 2,
    o.util ?? "idle",
    o.title === undefined ? null : o.title,
    o.holding === undefined ? null : o.holding,
    o.value === undefined ? null : o.value,
    o.lat === undefined ? 4.6 : o.lat,
    o.lng === undefined ? 101.1 : o.lng,
    o.synthetic ?? true,
  ];

  it("accepts a valid parcel with unknown (null) facts", async () => {
    await client.query(insertParcel, parcel({ lat: null, lng: null }));
  });

  it.each([
    ["synthetic = false", parcel({ synthetic: false }), "parcels_synthetic_only"],
    ["a lat without a lng", parcel({ lng: null }), "parcels_location_both_or_neither"],
    ["a lng without a lat", parcel({ lat: null }), "parcels_location_both_or_neither"],
    ["a lat outside Malaysia", parcel({ lat: 10 }), "parcels_lat_in_malaysia"],
    ["a lng outside Malaysia", parcel({ lng: 98 }), "parcels_lng_in_malaysia"],
    ["an area of 0", parcel({ area: 0 }), "parcels_area_ha_positive"],
    ["an area of NaN", parcel({ area: "NaN" }), "parcels_area_ha_positive"],
    ["an infinite area", parcel({ area: "Infinity" }), "parcels_area_ha_positive"],
    ["an unknown utilisation", parcel({ util: "vacant" }), "parcels_utilisation_known"],
    ["a blank title status (use null)", parcel({ title: "  " }), "parcels_title_status_not_blank"],
    ["a negative holding cost", parcel({ holding: -1 }), "parcels_annual_holding_cost_myr_range"],
    ["a NaN indicative value", parcel({ value: "NaN" }), "parcels_indicative_value_myr_range"],
  ])("rejects %s", async (_label, params, constraint) => {
    await expectRejected(insertParcel, params, constraint);
  });

  // Ticket 36 (D25): an estimated lot names its figure and has no location.
  describe("estimate_of", () => {
    const insertEstimate = `
      INSERT INTO parcels (id, state, district, ministry, area_ha, utilisation, lat, lng, estimate_of)
      VALUES ('P4', 'W.P. Kuala Lumpur', 'Not recorded', 'KPM', 2.25, 'idle', $1, $2, $3)`;

    it("accepts an estimated lot from either figure with no location", async () => {
      await client.query(insertEstimate, [null, null, "kl_idle_figure"]);
      await client.query("DELETE FROM parcels WHERE id = 'P4'");
      await client.query(insertEstimate, [null, null, "ptp_idle_figure"]);
    });

    it("rejects an unknown estimate source", async () => {
      await expectRejected(insertEstimate, [null, null, "myland_list"], "parcels_estimate_of_known");
    });

    it("rejects an estimated lot with a location", async () => {
      await expectRejected(insertEstimate, [3.1, 101.7, "kl_idle_figure"], "parcels_estimate_no_location");
    });
  });

  it("rejects synthetic = false on evidence", async () => {
    await expectRejected(
      "INSERT INTO evidence (parcel_id, id, sort_order, description, source, synthetic) VALUES ('P1', 'E2', 1, 'd', 's', false)",
      [],
      "evidence_synthetic_only",
    );
  });

  it("deletes every child row when a parcel is deleted", async () => {
    await client.query(`
      INSERT INTO check_evidence (parcel_id, option_id, check_position, position, evidence_id) VALUES ('P1', 'O1', 0, 0, 'E1');
      INSERT INTO rating_evidence (parcel_id, option_id, dimension, position, evidence_id) VALUES ('P1', 'O1', 'publicNeed', 0, 'E1');
      INSERT INTO action_rows (parcel_id, responsible_agency, next_action, approval_status, review_trigger, version)
      VALUES ('P1', 'KPM', 'Confirm', 'not_started', 'New evidence', 1);
      INSERT INTO action_history (parcel_id, event, after) VALUES ('P1', 'update', '{}');
    `);

    await client.query("DELETE FROM parcels WHERE id = 'P1'");

    const counts = await client.query(`
      SELECT (SELECT count(*) FROM evidence WHERE parcel_id = 'P1')::int AS evidence,
             (SELECT count(*) FROM options WHERE parcel_id = 'P1')::int AS options,
             (SELECT count(*) FROM option_checks WHERE parcel_id = 'P1')::int AS checks,
             (SELECT count(*) FROM option_ratings WHERE parcel_id = 'P1')::int AS ratings,
             (SELECT count(*) FROM check_evidence WHERE parcel_id = 'P1')::int AS check_evidence,
             (SELECT count(*) FROM rating_evidence WHERE parcel_id = 'P1')::int AS rating_evidence,
             (SELECT count(*) FROM action_rows WHERE parcel_id = 'P1')::int AS action_rows,
             (SELECT count(*) FROM action_history WHERE parcel_id = 'P1')::int AS action_history`);
    expect(Object.values(counts.rows[0])).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    // The other parcel is untouched.
    expect((await client.query("SELECT count(*)::int AS n FROM evidence WHERE parcel_id = 'P2'")).rows[0].n).toBe(1);
  });
});

describe("options, checks and ratings", () => {
  const insertOption = `
    INSERT INTO options (parcel_id, id, sort_order, pathway, capital_cost_myr, annual_net_cost_myr,
                         funding_status, risks, lead_agency, next_action)
    VALUES ('P1', 'O2', 1, $1, $2, $3, $4, $5, $6, $7)`;
  const option = (o: Partial<{ pathway: string; capital: unknown; net: unknown; funding: string; risks: unknown; lead: string | null; next: string }> = {}) => [
    o.pathway ?? "repurpose",
    o.capital === undefined ? null : o.capital,
    o.net === undefined ? null : o.net,
    o.funding ?? "unconfirmed",
    o.risks ?? ["Cost overrun"],
    o.lead === undefined ? null : o.lead,
    o.next ?? "Prepare a proposal",
  ];

  it("accepts a negative annual net cost (a net income)", async () => {
    await client.query(insertOption, option({ net: -120000 }));
  });

  it.each([
    ["the further_review outcome as a pathway", option({ pathway: "further_review" }), "options_pathway_known"],
    ["a negative capital cost", option({ capital: -1 }), "options_capital_cost_myr_range"],
    ["an infinite annual net cost", option({ net: "-Infinity" }), "options_annual_net_cost_myr_finite"],
    ["an unknown funding status", option({ funding: "approved" }), "options_funding_status_known"],
    ["a blank risk", option({ risks: ["Cost overrun", " "] }), "options_risks_text_list"],
    ["a null risk", option({ risks: [null] }), "options_risks_text_list"],
    ["a two-dimensional risk list", option({ risks: [["a"], ["b"]] }), "options_risks_text_list"],
    ["a blank lead agency (use null)", option({ lead: "" }), "options_lead_agency_not_blank"],
    ["a blank next action", option({ next: "\t" }), "options_next_action_not_blank"],
  ])("rejects %s", async (_label, params, constraint) => {
    await expectRejected(insertOption, params, constraint);
  });

  it("rejects a second option in the same position", async () => {
    await expectRejected(
      "INSERT INTO options (parcel_id, id, sort_order, pathway, funding_status, next_action) VALUES ('P1', 'O3', 0, 'retain', 'identified', 'x')",
      [],
      "options_sort_order_unique",
    );
  });

  it.each(["fail", "not_applicable"])("requires a reason when a check is %s", async (status) => {
    const insertCheck =
      "INSERT INTO option_checks (parcel_id, option_id, position, criterion, status, reason) VALUES ('P1', 'O1', 1, 'Planning', $1, $2)";
    await expectRejected(insertCheck, [status, " "], "option_checks_reason_required");
    await client.query(insertCheck, [status, "Zoned for agriculture."]);
  });

  it("rejects an unknown check status and an unknown rating dimension", async () => {
    await expectRejected(
      "INSERT INTO option_checks (parcel_id, option_id, position, criterion, status, reason) VALUES ('P1', 'O1', 1, 'c', 'passed', 'r')",
      [],
      "option_checks_status_known",
    );
    await expectRejected(insertRating, ["public_need", 3], "option_ratings_dimension_known");
  });
});

describe("action tracker", () => {
  it("rejects text longer than 500 characters, and blank text", async () => {
    await expectRejected(insertAction, action({ next: "x".repeat(501) }), "action_rows_next_action_length");
    await expectRejected(insertAction, action({ agency: " " }), "action_rows_responsible_agency_length");
    await expectRejected(insertAction, action({ trigger: "" }), "action_rows_review_trigger_length");
    await client.query(insertAction, action({ next: "x".repeat(500) }));
  });

  it("rejects version 0, which only a never-saved default row has", async () => {
    await expectRejected(insertAction, action({ version: 0 }), "action_rows_version_saved");
  });

  it("rejects history entries of the wrong shape", async () => {
    const insertHistory = "INSERT INTO action_history (parcel_id, event, after) VALUES ($1, $2, $3)";
    await expectRejected(insertHistory, ["P1", "approve", "{}"], "action_history_event_known");
    await expectRejected(insertHistory, [null, "update", "{}"], "action_history_update_shape");
    await expectRejected(insertHistory, ["P1", "update", null], "action_history_update_shape");
    await expectRejected(insertHistory, ["P1", "reset", null], "action_history_reset_shape");
    await client.query(insertHistory, [null, "reset", null]);
    await client.query(insertHistory, ["P1", "update", '{"version":1}']);
  });
});
