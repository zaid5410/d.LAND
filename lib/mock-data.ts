import type { Tone } from "@/components/ui";

/**
 * Static display data for the clickable mockup. Everything here is synthetic.
 * In the back-end phase these values will be derived from data/parcels.json by
 * the decision engine (see ARCHITECTURE.md) instead of being written by hand.
 */

export type Utilisation = "Idle" | "Underutilised" | "Utilised" | "Unknown";

export const UTILISATION_TONE: Record<Utilisation, Tone> = {
  Idle: "idle",
  Underutilised: "pass",
  Utilised: "navySoft",
  Unknown: "neutral",
};

export interface ParcelRow {
  id: string;
  n: number;
  state: string;
  district: string;
  ministry: string;
  areaHa: string;
  utilisation: Utilisation;
  pathway: string;
  flag: string;
  href?: string;
  map: { x: number; y: number };
}

export const PARCELS: ParcelRow[] = [
  { n: 1, id: "DL-SEL-001", state: "Selangor", district: "Petaling", ministry: "KPM", areaHa: "4.2", utilisation: "Idle", pathway: "Repurpose", flag: "", href: "/land", map: { x: 79, y: 194 } },
  { n: 2, id: "DL-WPK-002", state: "W.P. Kuala Lumpur", district: "Kepong", ministry: "KPKT", areaHa: "2.8", utilisation: "Underutilised", pathway: "Further review", flag: "Blocked at Gate 1", href: "/assessment/DL-WPK-002", map: { x: 92, y: 182 } },
  { n: 3, id: "DL-KDH-003", state: "Kedah", district: "Kuala Muda", ministry: "KPM", areaHa: "3.1", utilisation: "Idle", pathway: "Further review", flag: "Missing evidence", map: { x: 48, y: 85 } },
  { n: 4, id: "DL-JHR-004", state: "Johor", district: "Kluang", ministry: "MINDEF", areaHa: "12.6", utilisation: "Utilised", pathway: "Retain", flag: "Strategic retention", map: { x: 126, y: 239 } },
  { n: 5, id: "DL-PRK-005", state: "Perak", district: "Kinta", ministry: "KKM", areaHa: "1.9", utilisation: "Underutilised", pathway: "Lease / shared use", flag: "", map: { x: 65, y: 131 } },
  { n: 6, id: "DL-PNG-006", state: "Pulau Pinang", district: "Seberang Perai Tengah", ministry: "MOT", areaHa: "5.4", utilisation: "Idle", pathway: "Further review", flag: "Title not recorded", map: { x: 54, y: 104 } },
  { n: 7, id: "DL-PHG-007", state: "Pahang", district: "Kuantan", ministry: "KPKM", areaHa: "22.0", utilisation: "Underutilised", pathway: "Further review", flag: "Tied scores", map: { x: 126, y: 165 } },
  { n: 8, id: "DL-NSN-008", state: "Negeri Sembilan", district: "Seremban", ministry: "KDN", areaHa: "0.9", utilisation: "Idle", pathway: "Consider disposal", flag: "", map: { x: 86, y: 212 } },
  { n: 9, id: "DL-MLK-009", state: "Melaka", district: "Melaka Tengah", ministry: "MOF", areaHa: "1.4", utilisation: "Utilised", pathway: "Retain", flag: "", map: { x: 101, y: 236 } },
  { n: 10, id: "DL-SBH-010", state: "Sabah", district: "Kota Kinabalu", ministry: "KPM", areaHa: "6.3", utilisation: "Unknown", pathway: "Further review", flag: "Verification required", map: { x: 484, y: 74 } },
  { n: 11, id: "DL-SWK-011", state: "Sarawak", district: "Kuching", ministry: "KKM", areaHa: "3.7", utilisation: "Underutilised", pathway: "Repurpose", flag: "", map: { x: 330, y: 252 } },
  { n: 12, id: "DL-TRG-012", state: "Terengganu", district: "Kuala Terengganu", ministry: "KBS", areaHa: "2.2", utilisation: "Idle", pathway: "Further review", flag: "Low score", map: { x: 122, y: 101 } },
];

export const STATES = [...new Set(PARCELS.map((p) => p.state))].sort();
export const MINISTRIES = [...new Set(PARCELS.map((p) => p.ministry))].sort();

export const TILES = [
  { label: "Synthetic parcels", value: "12", note: "All filters cleared" },
  { label: "Total area", value: "66.5 ha", note: "Sum of 12 parcels" },
  { label: "Annual holding cost", value: "RM 705,000", note: "9 of 12 recorded · 3 not recorded" },
  { label: "Ready for review", value: "6", note: "Single eligible top option" },
  { label: "Further review", value: "6", note: "Blocked, missing, tied or low" },
  { label: "Gate 1 issues", value: "3", note: "1 restricted · 2 need verification" },
];

export const PATHWAY_BREAKDOWN = [
  { label: "Retain", count: 2, color: "bg-navy" },
  { label: "Repurpose", count: 2, color: "bg-teal" },
  { label: "Lease / shared use", count: 1, color: "bg-lease" },
  { label: "Consider disposal", count: 1, color: "bg-idle" },
  { label: "Further review", count: 6, color: "bg-unknown" },
];

export const RISK_FLAGS: { kind: string; tone: Tone; id: string; text: string; href: string; link: string }[] = [
  { kind: "Blocked at Gate 1", tone: "fail", id: "DL-WPK-002", text: "Kuala Lumpur · housing option fails the rights and encroachment check despite scoring 85.", href: "/assessment/DL-WPK-002", link: "View assessment" },
  { kind: "Verification required", tone: "warn", id: "DL-PNG-006", text: "Pulau Pinang · title status not recorded; ownership check unresolved.", href: "/land", link: "View register" },
  { kind: "Verification required", tone: "warn", id: "DL-SBH-010", text: "Sabah · observed utilisation unknown; site validation pending.", href: "/land", link: "View register" },
  { kind: "Missing evidence", tone: "info", id: "DL-KDH-003", text: "Kedah · flood resilience rating unknown for the green space option.", href: "/land", link: "View register" },
  { kind: "Tied scores", tone: "info", id: "DL-PHG-007", text: "Pahang · repurpose and lease/shared use both score 72; not auto-selected.", href: "/land", link: "View register" },
  { kind: "Low score", tone: "info", id: "DL-TRG-012", text: "Terengganu · best eligible option scores 46 (low band).", href: "/land", link: "View register" },
];

export const EVIDENCE_SEL_001 = [
  { id: "E1", title: "Title search extract", source: "JKPTG land record (simulated)", date: "12 Sep 2026" },
  { id: "E2", title: "Local plan zoning extract", source: "Local authority plan (simulated)", date: "1 Jul 2026" },
  { id: "E3", title: "Site inspection note", source: "KPM Development Division (simulated)", date: "18 Sep 2026" },
  { id: "E4", title: "Community facility demand study", source: "District office survey (simulated)", date: "3 Aug 2026" },
  { id: "E5", title: "Flood exposure screening", source: "Public flood map layer (simulated)", date: "20 Aug 2026" },
];

/* ---------- Assessments ---------- */

export type CheckStatus = "Pass" | "Fail" | "Unknown" | "Not applicable";
export const CHECK_TONE: Record<CheckStatus, Tone> = { Pass: "pass", Fail: "fail", Unknown: "warn", "Not applicable": "neutral" };

export interface OptionCard {
  name: string;
  detail: string;
  gate1: string;
  gate1Tone: Tone;
  gate2: string;
  gate2Tone: Tone;
  highlight?: "teal" | "red";
}

export interface Assessment {
  id: string;
  place: string;
  summary: string;
  blocked: boolean;
  options: OptionCard[];
  tabs: string[];
  activeTab: number;
  gate1: { status: string; tone: Tone; note: string };
  checks: { name: string; status: CheckStatus; reason: string; ev: string }[];
  ratings: { dim: string; weight: string; rating: number; points: number; reason: string; ev: string }[];
  score: number | null;
  comparison: string[];
  gate3: {
    title: string;
    note: string;
    lead: string;
    consulted: string;
    status: string;
    statusTone: Tone;
    approvalsLabel: string;
    approvals: string[];
    next: string;
    review: string;
  };
}

export const ASSESSMENTS: Record<string, Assessment> = {
  "DL-SEL-001": {
    id: "DL-SEL-001",
    place: "Petaling, Selangor",
    summary: "Petaling, Selangor · KPM · 4.2 ha · Idle · Holding cost RM 86,000 a year · Scoring config 2026-12-demo-1",
    blocked: false,
    options: [
      { name: "Retain (baseline)", detail: "Keep for future KPM use", gate1: "Eligible", gate1Tone: "pass", gate2: "49 · low", gate2Tone: "neutral" },
      { name: "Repurpose: community hub", detail: "Highest eligible score", gate1: "Eligible", gate1Tone: "pass", gate2: "79 · high", gate2Tone: "navy", highlight: "teal" },
      { name: "Lease / shared use", detail: "15-year lease to an education operator", gate1: "Eligible", gate1Tone: "pass", gate2: "61 · moderate", gate2Tone: "navySoft" },
      { name: "Consider disposal", detail: "Sale at indicative value", gate1: "Restricted", gate1Tone: "fail", gate2: "Not assessed", gate2Tone: "neutral" },
    ],
    tabs: ["Retain (baseline)", "Repurpose: community hub", "Lease / shared use", "Consider disposal"],
    activeTab: 1,
    gate1: { status: "Eligible for comparative appraisal · not legally approved", tone: "pass", note: "Any fail restricts the option. Any unresolved unknown requires verification. A score can never override this gate." },
    checks: [
      { name: "Ownership", status: "Pass", reason: "Registered to the Federal Lands Commissioner for KPM use.", ev: "E1" },
      { name: "Title conditions", status: "Pass", reason: "Condition allows educational and community purposes.", ev: "E1" },
      { name: "Statutory powers", status: "Pass", reason: "Community facility use assumed within KPM powers, subject to consent (demo assumption).", ev: "E1" },
      { name: "Planning restrictions", status: "Pass", reason: "Zoned institutional / community in the local plan.", ev: "E2" },
      { name: "Environmental constraints", status: "Not applicable", reason: "No sensitive environmental area within 500 m.", ev: "E5" },
      { name: "Rights and encroachment", status: "Pass", reason: "No occupation or third-party rights found at inspection.", ev: "E3" },
    ],
    ratings: [
      { dim: "Public service need and strategic alignment", weight: "25%", rating: 4, points: 20, reason: "District shortfall of community facilities.", ev: "E4" },
      { dim: "Fiscal value and affordability", weight: "20%", rating: 3, points: 12, reason: "Ends RM 86,000 holding cost; adds modelled running cost of RM 120,000 a year.", ev: "E1, E4" },
      { dim: "Feasibility and funding readiness", weight: "20%", rating: 4, points: 16, reason: "Access and utilities in place; concept design available.", ev: "E3" },
      { dim: "Sustainability and climate resilience", weight: "20%", rating: 4, points: 16, reason: "Low flood exposure; reuses the existing building footprint.", ev: "E5" },
      { dim: "Social benefit and inclusion", weight: "15%", rating: 5, points: 15, reason: "Serves an estimated 12,000 residents within 3 km.", ev: "E4" },
    ],
    score: 79,
    comparison: ["Retain (baseline): 49 · low", "Lease / shared use: 61 · moderate", "Consider disposal: not assessed, blocked at Gate 1"],
    gate3: {
      title: "Gate 3 · Who can authorise implementation?",
      note: "Responsibilities are indicative. All real authorisation happens outside this prototype.",
      lead: "KPM Development Division",
      consulted: "JKPTG · Local planning authority · MOF · JPPH",
      status: "Not started",
      statusTone: "neutral",
      approvalsLabel: "Required approvals",
      approvals: ["Federal Lands Commissioner consent to change of use", "Planning permission from the local authority", "Development funding allocation (MOF)"],
      next: "Prepare a joint site validation note with JKPTG",
      review: "31 Mar 2027",
    },
  },
  "DL-WPK-002": {
    id: "DL-WPK-002",
    place: "Kepong, W.P. Kuala Lumpur",
    summary: "Kepong, W.P. Kuala Lumpur · KPKT · 2.8 ha · Underutilised · Holding cost RM 142,000 a year · Scoring config 2026-12-demo-1",
    blocked: true,
    options: [
      { name: "Retain (baseline)", detail: "Continue current partial use", gate1: "Eligible", gate1Tone: "pass", gate2: "44 · low", gate2Tone: "neutral" },
      { name: "Repurpose: affordable housing", detail: "Highest ratings on file", gate1: "Restricted", gate1Tone: "fail", gate2: "Not assessed", gate2Tone: "neutral", highlight: "red" },
      { name: "Lease / shared use", detail: "Community garden on the vacant portion", gate1: "Verification required", gate1Tone: "warn", gate2: "Not assessed", gate2Tone: "neutral" },
    ],
    tabs: ["Retain (baseline)", "Repurpose: affordable housing", "Lease / shared use"],
    activeTab: 1,
    gate1: { status: "Restricted", tone: "fail", note: "1 fail and 1 unknown. The option is restricted and cannot be suggested." },
    checks: [
      { name: "Ownership", status: "Pass", reason: "Registered to the Federal Lands Commissioner for KPKT use.", ev: "E1" },
      { name: "Title conditions", status: "Pass", reason: "Condition permits residential use for public housing.", ev: "E1" },
      { name: "Statutory powers", status: "Pass", reason: "Public housing assumed within KPKT powers (demo assumption).", ev: "E1" },
      { name: "Planning restrictions", status: "Pass", reason: "Zoned residential in the local plan.", ev: "E2" },
      { name: "Environmental constraints", status: "Unknown", reason: "Slope stability survey not yet received.", ev: "E5" },
      { name: "Rights and encroachment", status: "Fail", reason: "Survey records 38 structures on 0.9 ha of the site; occupants’ rights and resettlement unresolved.", ev: "E4" },
    ],
    ratings: [
      { dim: "Public need", weight: "25%", rating: 5, points: 25, reason: "", ev: "" },
      { dim: "Fiscal value", weight: "20%", rating: 4, points: 16, reason: "", ev: "" },
      { dim: "Feasibility and funding", weight: "20%", rating: 4, points: 16, reason: "", ev: "" },
      { dim: "Sustainability", weight: "20%", rating: 4, points: 16, reason: "", ev: "" },
      { dim: "Social benefit", weight: "15%", rating: 4, points: 12, reason: "", ev: "" },
    ],
    score: null,
    comparison: [],
    gate3: {
      title: "Gate 3 · Who resolves the blocking issues?",
      note: "Responsibilities are indicative. No implementation can be authorised until Gate 1 is resolved.",
      lead: "KPKT Development Division",
      consulted: "JKPTG · DBKL (local planning authority) · Legal adviser",
      status: "On hold",
      statusTone: "warn",
      approvalsLabel: "To resolve first",
      approvals: ["Occupants’ rights and resettlement assessment", "Slope stability survey"],
      next: "Commission an occupancy and rights study with JKPTG",
      review: "30 Jun 2027",
    },
  },
};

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
