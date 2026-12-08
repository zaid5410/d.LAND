import { describe, expect, it } from "vitest";
import { SCORING_CONFIG, type ScoringConfig } from "@/lib/config/scoring";
import { buildMethodView, DIMENSION_LONG_LABELS } from "@/lib/method";
import { OUTCOME_LABELS, UTILISATION_LABELS } from "@/lib/overview";
import { DIMENSIONS } from "@/lib/types";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Ticket 19: Method & limits screen content (ARCHITECTURE.md §8.1, §10.1, §16).

const allText = (v: ReturnType<typeof buildMethodView>) => JSON.stringify(v);

describe("buildMethodView with SCORING_CONFIG (Method artboard)", () => {
  const v = buildMethodView();

  it("states no fixed number of parcels, so the page stays right as the data grows (ticket 23)", () => {
    expect(v.dataSources[0]).toBe(
      "The demonstration parcels, their valuations and coordinates are synthetic, and are held in a demonstration database.",
    );
    for (const line of [...v.dataSources, ...v.limitations]) expect(line).not.toMatch(/\b\d+ (synthetic )?parcels\b/);
  });

  it("shows the version and status from the config", () => {
    expect(v.version).toBe(SCORING_CONFIG.version);
    expect(v.status).toBe("illustrative, unvalidated");
  });

  it("lists every dimension's weight, in order, as a share of 100", () => {
    expect(v.weights).toEqual([
      { dimension: "publicNeed", label: "Public service need and strategic alignment", weight: "25%" },
      { dimension: "fiscalValue", label: "Fiscal value and affordability (incl. holding cost)", weight: "20%" },
      { dimension: "readiness", label: "Development feasibility and funding readiness", weight: "20%" },
      { dimension: "sustainability", label: "Environmental sustainability and climate resilience", weight: "20%" },
      { dimension: "socialBenefit", label: "Social benefit and inclusion", weight: "15%" },
    ]);
    expect(Object.keys(DIMENSION_LONG_LABELS).sort()).toEqual([...DIMENSIONS].sort());
  });

  it("shows the bands, formula and trade-off rule from the config", () => {
    expect(v.bands.map((b) => [b.label, b.range])).toEqual([
      ["High", "75 to 100"],
      ["Moderate", "50 to under 75"],
      ["Low", "under 50"],
    ]);
    expect(v.formula).toContain("÷ 5");
    expect(v.rules).toContain("Ties and top scores under 50 go to further review.");
    expect(v.rules.join(" ")).toContain("rates 1 or less on a dimension where retain rates 3 or more");
    expect(v.gates[1]!.description).toContain("rated 0–5");
  });

  it("describes every utilisation and every outcome, keeping fact apart from advice", () => {
    expect(v.utilisation.map((t) => t.term)).toEqual(Object.values(UTILISATION_LABELS));
    expect(v.pathways.map((t) => t.term)).toEqual(Object.values(OUTCOME_LABELS));
    expect(v.pathways.at(-1)).toEqual({ term: "Further review", description: "blocked, unresolved, tied or low-scoring" });
  });

  it("lists three gates, and Gate 1 cannot be overridden by a score", () => {
    expect(v.gates.map((g) => g.name)).toEqual(["Gate 1", "Gate 2", "Gate 3"]);
    expect(v.gates[0]!.description).toContain("No score can override Gate 1.");
  });

  it("states the limits the ticket requires", () => {
    const text = allText(v);
    expect(text).toContain("Coded rules represent a proposed process; they are not legal authority.");
    expect(text).toContain("synthetic, and are held in a demonstration database");
    expect(v.limitations.join(" ")).toMatch(/Action tracker edits are shared .* not audited/);
    expect(text).not.toMatch(/local to one device|browser-saved/i);
  });

  it("contains none of the banned words", () => {
    expect(allText(v)).not.toMatch(BANNED);
  });
});

describe("buildMethodView follows a changed config with no other edit", () => {
  const changed: ScoringConfig = {
    version: "test-2",
    status: "test status",
    weights: { publicNeed: 30, fiscalValue: 10, readiness: 20, sustainability: 25, socialBenefit: 15 },
    bands: { high: 80, moderate: 40 },
    ratingMax: 4,
    materialTradeOff: { topMax: 0, baselineMin: 4 },
  };
  const v = buildMethodView(changed);

  it("changes weights, version and status", () => {
    expect(v.weights.map((w) => w.weight)).toEqual(["30%", "10%", "20%", "25%", "15%"]);
    expect(v.version).toBe("test-2");
    expect(v.status).toBe("test status");
  });

  it("changes bands, formula, rating scale and rules", () => {
    expect(v.bands.map((b) => b.range)).toEqual(["80 to 100", "40 to under 80", "under 40"]);
    expect(v.formula).toContain("÷ 4");
    expect(v.gates[1]!.description).toContain("rated 0–4");
    expect(v.rules).toContain("Ties and top scores under 40 go to further review.");
    expect(v.rules.join(" ")).toContain("rates 0 or less on a dimension where retain rates 4 or more");
  });
});
