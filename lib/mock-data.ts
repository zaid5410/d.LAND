import type { Tone } from "@/components/ui";

/**
 * Static display data for the clickable mockup. Everything here is synthetic.
 * In the back-end phase these values will be derived from data/parcels.json by
 * the decision engine (see ARCHITECTURE.md) instead of being written by hand.
 */

/* ---------- Scenarios ---------- */

export const SCENARIO_ROWS = [
  { m: "Gate 1", a: "Eligible", b: "Eligible", c: "Eligible", d: "Restricted: title condition" },
  { m: "Gate 2 score", a: "49 · low", b: "79 · high", c: "61 · moderate", d: "Not assessed" },
  { m: "Change vs baseline", a: "—", b: "+30 points", c: "+12 points", d: "—" },
  { m: "One-off cost (indicative)", a: "RM 0", b: "RM 3.8 million", c: "RM 0.4 million", d: "Not assessed" },
  { m: "Annual net cost (modelled)", a: "RM 86,000 holding cost", b: "RM 120,000 running cost", c: "−RM 95,000 (net lease income)", d: "Not assessed" },
  { m: "Funding status", a: "Not required", b: "Unconfirmed", c: "Identified (lessee fit-out)", d: "—" },
  { m: "Opportunity cost", a: "Idle land with no public service", b: "Capital not available for other KPM projects", c: "Site committed for 15 years", d: "—" },
  { m: "Key risks", a: "Building decay; trespass", b: "Funding gap; operating cost overrun", c: "Operator default; limited public access", d: "Breach of title condition" },
  { m: "Non-monetised impacts", a: "None added", b: "Community cohesion; youth programmes; inclusion", c: "Education access; shared evening use", d: "Permanent loss of public land" },
  { m: "Future flexibility", a: "High", b: "Medium: fit-out is reversible", c: "Low: 15-year lease", d: "None: irreversible" },
];

/* ---------- Actions ---------- */

export type ApprovalStatus = "Not started" | "In consultation" | "Pending approval" | "On hold";
export const STATUS_TONE: Record<ApprovalStatus, Tone> = {
  "Not started": "neutral",
  "In consultation": "info",
  "Pending approval": "pass",
  "On hold": "warn",
};

export const ACTIONS: { id: string; path: string; agency: string; next: string; status: ApprovalStatus; due: string; trigger: string }[] = [
  { id: "DL-SEL-001", path: "Repurpose", agency: "KPM Development Division", next: "Prepare joint site validation note with JKPTG", status: "In consultation", due: "15 Jan 2027", trigger: "Funding not confirmed by 31 Mar 2027" },
  { id: "DL-WPK-002", path: "Further review", agency: "KPKT Development Division", next: "Commission occupancy and rights study", status: "On hold", due: "28 Feb 2027", trigger: "Rights study completed" },
  { id: "DL-KDH-003", path: "Further review", agency: "KPM Development Division", next: "Obtain flood resilience assessment", status: "Not started", due: "31 Jan 2027", trigger: "Flood assessment received" },
  { id: "DL-JHR-004", path: "Retain", agency: "MINDEF Development Division", next: "Record strategic retention justification", status: "Not started", due: "31 Mar 2027", trigger: "Change in defence requirement" },
  { id: "DL-PRK-005", path: "Lease / shared use", agency: "KKM Development Division", next: "Draft shared-use terms with JKPTG", status: "In consultation", due: "28 Feb 2027", trigger: "Operator interest confirmed" },
  { id: "DL-PNG-006", path: "Further review", agency: "MOT Development Division", next: "Request title search from JKPTG", status: "Not started", due: "15 Jan 2027", trigger: "Title status confirmed" },
  { id: "DL-PHG-007", path: "Further review", agency: "KPKM Development Division", next: "Convene review panel on tied options", status: "Not started", due: "31 Jan 2027", trigger: "Panel view recorded" },
  { id: "DL-NSN-008", path: "Consider disposal", agency: "KDN Development Division", next: "Request JPPH valuation advice", status: "Pending approval", due: "31 Mar 2027", trigger: "Valuation advice received" },
  { id: "DL-MLK-009", path: "Retain", agency: "MOF", next: "Confirm continued operational use", status: "Not started", due: "30 Jun 2027", trigger: "Change in office demand" },
  { id: "DL-SBH-010", path: "Further review", agency: "KPM Development Division", next: "Arrange site validation visit", status: "Not started", due: "15 Feb 2027", trigger: "Utilisation confirmed" },
  { id: "DL-SWK-011", path: "Repurpose", agency: "KKM Development Division", next: "Prepare clinic concept and cost note", status: "In consultation", due: "31 Mar 2027", trigger: "Funding decision made" },
  { id: "DL-TRG-012", path: "Further review", agency: "KBS Development Division", next: "Gather missing demand evidence", status: "Not started", due: "28 Feb 2027", trigger: "New evidence changes score" },
];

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
