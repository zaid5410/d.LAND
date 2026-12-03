/**
 * Static display data for the clickable mockup. Everything here is synthetic.
 * In the back-end phase these values will be derived from data/parcels.json by
 * the decision engine (see ARCHITECTURE.md) instead of being written by hand.
 */

/* ---------- Method ---------- */

export const WEIGHTS = [
  { d: "Public service need and strategic alignment", v: "25%" },
  { d: "Fiscal value and affordability (incl. holding cost)", v: "20%" },
  { d: "Development feasibility and funding readiness", v: "20%" },
  { d: "Environmental sustainability and climate resilience", v: "20%" },
  { d: "Social benefit and inclusion", v: "15%" },
];

export const LESSONS = [
  { a: "Common objectives and coordinated mandates (Mumford)", b: "Shared gates and named agency responsibilities" },
  { a: "Public value and opportunity cost (Leung)", b: "Retain baseline; fiscal and non-financial trade-offs" },
  { a: "Adaptive pathways under uncertainty (Lawrence)", b: "Risk flags, review triggers, flexibility before irreversible steps" },
  { a: "Accountable digital delivery (John, O’Doherty)", b: "Bounded suggestions, human review, no automatic approvals" },
  { a: "Foresight and scenarios (Jackson)", b: "Scenario comparison and future uncertainties" },
  { a: "Traceability (Barraclough, Syncopate)", b: "Evidence on every check; coded rules kept apart from legal authority" },
];
