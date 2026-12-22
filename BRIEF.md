# d.LAND — MVP Development Brief

**Digital Land Architecture Platform**  
*Right Land. Right Use. Right Public Value.*

- **Capstone:** Reforming Decision-Making for Idle and Underutilised Federal Land
- **Subtitle:** An Integrated Sustainability, Investment Readiness and Cross-Ministry Governance Framework for Malaysia
- **Prepared for:** Mohd Zaid bin Mohd Idrus, Ministry of Finance Malaysia
- **Programme:** LEADERISE-PRESTIJ CPS-SC 2026
- **Status:** Proposed MVP specification, 30 November 2026
- **Delivery:** December 2026 development; January 2027 demonstration and evaluation

## Amendments approved by the product owner

*Added 4 December 2026.* The text from §1 onwards is the original brief of 30 November 2026 and is kept word for word, except that the lecturers' names were removed from the §7 lessons table at the product owner's request (22 December 2026). The product owner has since approved the changes below. Where a change conflicts with the original text, **the change applies**. Each one is recorded in full as a decision in [`ARCHITECTURE.md`](./ARCHITECTURE.md) §14, which is the current description of the system.

| Date | Change | Original brief section it amends | Decision |
|---|---|---|---|
| 2 Dec 2026 | Synthetic parcel data and action tracker edits are stored in a Postgres database (Neon), not JSON fixtures and browser `localStorage`. The data stays synthetic. | §3 (data, session state), §11 (no central database) | D11 |
| 4 Dec 2026 | Sign-up and sign-in are required on every page. An administrator activates each account, and there are two roles, `user` and `admin`. Password reset by email, single sign-on and finer roles stay out of scope. | §3 (no authentication), §11 (no government SSO) | D18 |
| 4 Dec 2026 | About 40 synthetic parcels covering all 13 states and 3 federal territories, not 12. The original 12 parcels are kept unchanged. | §6 (demonstration data) | D19 |
| 4 Dec 2026 | Two more screens: idle and underutilised land by state, for every signed-in user, and land by ministry, for administrators only. Administrators also manage accounts. | §4 (core screens) | D20 |
| 4 Dec 2026 | An interactive state map built from bundled, simplified Natural Earth outlines (public domain) replaces the schematic map. It is still illustrative, not an authoritative boundary or cadastral map, and loads nothing from another site. | §4 (schematic map), §11 (no authoritative boundary maps) | D21 |
| 4 Dec 2026 | A "Modern government" design system: the navy and teal palette is kept and extended with a data-visualisation palette, self-hosted Inter, and shared components. Every colour pair meets WCAG 2.2 AA. | §4 (interface) | D22 |
| 4 Dec 2026 | A sidebar in four groups (Portfolio, Follow-up, Reference, Administration) replaces the top tabs, with a menu drawer on phones and a "Find a parcel" search. Filters stay in the URL. | §4 (navigation) | D23 |
| 6 Dec 2026 | One aggregate figure is shown **for learning purposes only, not for official use**: the number and area of idle federal lots in W.P. Kuala Lumpur, by ministry, compiled from JKPTG WPKL's list. Totals only: no lot or title numbers, coordinates, place names or the source document. It is kept apart from the synthetic data and never added to its totals. | §6 (demonstration data), §11 (synthetic data only) | D24 |
| 6 Dec 2026 | A second aggregate figure, also **for learning purposes only, not for official use**: the number and area of idle federal lots held by Pesuruhjaya Tanah Persekutuan (PTP), by state, from the owner's MyLand extract (58 of 60 lots; the 2 rented lots are left out). State totals only: no lot, title or file numbers, mukim, districts, dates, land uses or the source document. It is kept apart from the synthetic data and from the Kuala Lumpur figure. | §6 (demonstration data), §11 (synthetic data only) | D24 |
| 6 Dec 2026 | The 69 idle lots behind the two figures (11 in W.P. Kuala Lumpur, 58 held by PTP) are listed in the land register as **estimated lots, for learning only, not for official use**, and counted in every total. Each holds only an equal share of its ministry's or state's area from the figure; district, title, costs and location are not recorded, and each is suggested for further review. No lot-level fact from the source lists is stored. The two lists share no lot. | §6 (demonstration data), §11 (synthetic data only) | D25 |
| 7 Dec 2026 | Administrators can change the data in the app: edit a parcel's facts, its options, Gate 1 checks, ratings and evidence, and add or archive parcels. Before an edit to options, checks or ratings is saved, the administrator sees how it changes the outcome. Every edit is kept with who made it and when, can be undone, and a parcel can be reverted to its original version; a "Recent changes" page lists every edit. The data stays synthetic or estimated. The scoring weights, gates and bands stay in the versioned configuration and are not edited in the app. An archived parcel is hidden, not deleted. The change history is a change log for the demonstration, not an audit trail. | §4 (core screens), §6 (demonstration data), §8 (data from fixtures), §11 (no enterprise audit logs) | D27 |
| 7 Dec 2026 | Administrators can edit the two learning figures, the banner and the Method page wording in the app. Wording checks refuse a save that removes **Synthetic demonstration data — not for official decisions** or "for learning purposes only, not for official use", uses wording that implies approval (such as "approved", "recommended action", "savings" or "live"), or gives a figure anything beyond its allowed totals (D24). The weights, gates and bands on the Method page are still generated from the scoring configuration. | §4 (banner and interface), §6 (demonstration data) | D28 |
| 7 Dec 2026 | Administrators can upload documents and reports to a parcel. They are kept in private storage, not in the repository, and every version is kept. A land report form lets an administrator update a parcel's Gate 1 checks, citing those documents as evidence. **Only invented sample documents are uploaded** until decision D26 is approved: no real title, plan, valuation or report. | §3 (no official records), §5 (Gate 1 evidence), §6 (evidence) | D29 |
| 7 Dec 2026 | A MyLAND connection, built against a **mock data source only**. It is read-only: d.LAND stores only a reference for each parcel and shows the details the mock source returns for it, without copying them into its own records. No connection to the real MyLAND system is made until decision D26 is approved and access is granted. | §3 (no live government APIs), §11 (no live cadastral system) | D30 |
| 22 Dec 2026 | Each parcel records seven land and climate conditions (vegetation, soil, drainage, flood exposure, heat, ecological value, surrounding land use), each with a level of concern in words, a reason and evidence. This is evidence for the existing 20% sustainability rating: there is no carbon score, and the weights, gates and bands do not change. A condition nobody has looked at is shown as "Not assessed", never as low. | §4 (core screens), §5 (evidence), §6 (demonstration data) | D31 |
| 22 Dec 2026 | The Scenarios page compares each option's likely emissions with the retain baseline, source by source, as typed estimates with a reason and evidence. There are no totals. Measured operational reductions, possible future reductions and climate resilience benefits are shown apart and never added together; nothing measured is entered until decision D26 is approved. *Not built yet (ticket 46).* | §4 (core screens), §6 (demonstration data) | D32 |
| 22 Dec 2026 | An option can carry one label for a green or interim use: green space, flood retention, green corridor, habitat or temporary community use. It is a label, not a new pathway, and changes no score or check. A disposal option cannot carry one, and a temporary use needs a review date. *Not built yet (ticket 47).* | §4 (core screens), §5 (options) | D33 |

Unchanged by these amendments: synthetic parcel data only (D24 adds two aggregate figures for learning only, never parcel-level data; D25 lists their lots as estimated parcels holding only shares of those totals); no live government APIs, real approvals, AI or LLM features, inter-agency messaging or enterprise audit logs; advisory wording only; the synthetic-data banner on every page (D24 adds one sentence to it, naming both figures; D25 adds the estimated lots to that sentence); the scoring weights, gates and bands, and the four pathways (D31–D33 change none of them).

*Added 7 Dec 2026.* **Decision D26, on real data, hosting and access, is still to be made.** The product owner must approve it before any real document, record, connection, survey, flood map, inventory, emission factor or measured reduction is used. Until then, everything added by D27–D33 holds synthetic, estimated or sample content only, and the banner stays on every page.

## 1. Purpose and problem

Build a small, functional web application demonstrating a coordinated, sustainable and evidence-based process for identifying, comparing and activating suitable federal land. The problem is insufficiently integrated cross-ministry assessment and activation: information, development needs, valuation and approvals are dispersed, creating repetitive assessment, delays and potential opportunity costs. The capstone cites 3,483.05 hectares in a 2025 parliamentary reply; this is supplied context, not independently verified or a live dashboard statistic.

**Vision:** Every federal land asset should have a defensible public purpose or an evidence-based activation pathway.

**How might we:** Enable Development Divisions across federal ministries to identify, compare and activate suitable federal land through a coordinated, sustainable and evidence-based decision-making process?

The MVP tests a governance and decision-making concept, not a replacement for official land registers or statutory approval processes.

## 2. Users and institutional roles

| Stakeholder | Proposed role in demonstration |
|---|---|
| Federal ministry Development Divisions | Primary user; identify needs, compare sites and prepare recommendations |
| JKPTG / Federal Lands Commissioner | Authoritative land status and land-administration requirements |
| Relevant federal ministries | Development needs, stewardship and implementation |
| MOF | Fiscal, public asset and financing considerations |
| JPPH | Valuation expertise where required |
| Planning, environmental and state authorities | Applicable technical and legal requirements |

Roles are indicative, not a delegation of legal powers. Confirm jurisdiction and approval requirements for each real case before implementation.

## 3. Technology and constraints

| Component | Choice |
|---|---|
| Language | TypeScript (strict mode) |
| Repository | GitHub |
| Deployment | Vercel |
| Framework | Next.js App Router (proposed) |
| Styling | Tailwind CSS (proposed) |
| Data | Local typed JSON fixtures, synthetic only |
| Session state | React state; optional browser localStorage for demo edits and reset |
| Decision logic | Pure deterministic TypeScript functions |
| Testing | Unit tests for decision logic; build, typecheck and lint |

No backend database, live government APIs, authentication, paid AI services or production GIS are required. No secrets or official records in GitHub or Vercel. Browser persistence is local to the device, not a shared audit trail. Use UK English, hectares, MYR (RM) and Malaysian state/district labels.

### Development and deployment setup

Use a single Next.js application with strict TypeScript and npm. Choose mutually compatible supported Node.js and dependency versions when scaffolding; record the Node version and commit the lockfile. No environment variables should be necessary for the synthetic-data MVP.

For a new, empty repository only, initialise the application:

```bash
npx create-next-app@latest dland --typescript --tailwind --eslint --app --use-npm
cd dland
npm run dev
```

Keep this brief at the repository root as `BRIEF.md`. Configure scripts for `dev`, `build`, `start`, `lint`, `typecheck` (`tsc --noEmit`) and `test` (a lightweight TypeScript-compatible unit-test runner). Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` before merging. Commit source, fixtures, tests and documentation; ignore `.next`, `node_modules` and local environment files. Create a GitHub repository, push the initial commit to `main`, and use feature branches and pull requests for changes. Do not initialise over an existing application.

In Vercel, import the GitHub repository, select the Next.js framework preset, use the repository root and standard build settings, and designate `main` as the production branch. Use preview deployments to check changes before merging. Verify all routes, filters, assessment outputs and reset behaviour on the deployed URL. The deployment is a demonstration only; use synthetic data even if the repository or site is access-restricted. Record the real repository and deployment URLs in `README.md` once created; do not invent them.

## 4. Core MVP screens

| Screen | Required functionality |
|---|---|
| Overview `/` | Sample parcel count, area, annual holding cost, readiness count, pathway breakdown, risk flags; filters and schematic location preview |
| Land register `/land` | Search/filter by state, ministry and utilisation; select parcel; show evidence, source and verification status |
| Decision matrix `/assessment/[id]` | Select candidate options; gate 1 screening; gate 2 scoring with reasons; gate 3 responsibility and approval requirements |
| Scenario comparison `/scenarios/[id]` | Compare retain, repurpose, lease/shared use and disposal against baseline; costs, benefits, risks, funding and future flexibility |
| Action tracker `/actions` | Simulated responsible agency, next action, approval status, due date and review trigger; local edits/reset |
| Method & limits `/method` | Taxonomy, weights, gates, source provenance, limitations and prototype disclaimer |

Use a coherent navy/teal/white public-sector interface, accessible labels, responsive tables and visible **Synthetic demonstration data — not for official decisions** banner. Use a schematic map or illustrative points, not authoritative parcel boundaries. All navigation and filters must work; no fake buttons or fabricated live indicators.

## 5. Decision process

Identify → Validate → Assess → Recommend → Authorise → Monitor.

Evaluate **each land-use option**, not only the parcel. A parcel may support multiple pathways. Distinguish observed utilisation status (idle, underutilised, utilised, unknown) from recommended pathway (retain, repurpose, lease/shared use, consider disposal, further review). These are proposed demonstration categories, not an approved official taxonomy.

### Gate 1 — Is the option permissible?

Check ownership, title conditions, statutory powers, planning restrictions, environmental constraints and relevant rights/encroachment issues. Record evidence and status for each check: pass, fail, unknown or not applicable (with reason).

- Any fail: mark option restricted; do not recommend it as eligible.
- Any unresolved unknown: mark verification required; do not recommend it as eligible.
- Otherwise: eligible for comparative appraisal, not legally approved.
- Preserve reasons and evidence; a numerical score cannot override Gate 1.

### Gate 2 — Is the option worthwhile and deliverable?

For eligible options, use the following **illustrative, unvalidated** weights. Assess each dimension on an integer scale 0–5 (0 = evidenced very poor, 5 = evidenced very strong; unknown = null). Higher scores are always better; for climate risk, score resilience and manageable residual risk, not hazard severity.

| Dimension | Weight |
|---|---:|
| Public service need and strategic alignment | 25% |
| Fiscal value and affordability (including holding cost) | 20% |
| Development feasibility and investment/funding readiness | 20% |
| Environmental sustainability and climate resilience | 20% |
| Social benefit and inclusion | 15% |

Score = sum(weight × rating / 5). Do not calculate a complete score when any dimension is unknown; show missing evidence instead. Suggested demo bands: 75–100 high, 50–<75 moderate, <50 low. Show individual contributions and rationale. These bands are not official thresholds or a legal determination. Compare options to retain/status quo; report non-monetised impacts separately. Show indicative one-off and annual costs, funding status, and opportunity costs; never present modelled savings as realised savings. If all eligible options have complete scores, show the highest-scoring option(s) for review; otherwise show further review and identify missing evidence. If no options are eligible, show further review with the blocking checks. For a provisional portfolio classification, use further review for unresolved, tied or low-scoring recommendations; flag ties, low scores, material trade-offs and conflicting evidence rather than auto-selecting. Preserve strategic retention where justified. No irreversible action based solely on scores.

### Gate 3 — Who can authorise implementation?

Record lead and consulted agencies, required approvals, approval status, next action and review date. A suggested option remains advisory; all actual authorisation is outside the MVP. Display a human-readable decision summary with evidence, rationale, uncertainties and review triggers (e.g. changed flood exposure, funding or service demand).

## 6. Demonstration data and domain model

Use 12 synthetic parcels as a proposed manageable dataset (the earlier capstone mock-up depicts 12 sample lots). Include cases for community space, green space inspired by former SK Danau Perdana, and housing/encroachment assessment inspired by the Kuala Lumpur case. Do not claim actual site eligibility or publish real identifiers/coordinates. Include at least one legal fail, unknown title, flood-risk uncertainty, strategic retention and complete competing options.

```ts
type Utilisation = 'idle' | 'underutilised' | 'utilised' | 'unknown';
type Pathway = 'retain' | 'repurpose' | 'lease_shared' | 'consider_disposal';
type CheckStatus = 'pass' | 'fail' | 'unknown' | 'not_applicable';
type Evidence = { id: string; description: string; source: string; asOf: string | null; synthetic: true };
type Check = { criterion: string; status: CheckStatus; reason: string; evidenceIds: string[] };
type Rating = { value: 0 | 1 | 2 | 3 | 4 | 5 | null; reason: string; evidenceIds: string[] };
type Dimension = 'publicNeed' | 'fiscalValue' | 'readiness' | 'sustainability' | 'socialBenefit';
interface Parcel {
  id: string; state: string; district: string; ministry: string;
  areaHa: number; utilisation: Utilisation; titleStatus: string | null;
  annualHoldingCostMyr: number | null; indicativeValueMyr: number | null;
  location: { lat: number; lng: number } | null; evidence: Evidence[];
  options: LandOption[];
}
interface LandOption {
  id: string; pathway: Pathway; checks: Check[];
  ratings: Record<Dimension, Rating>;
  capitalCostMyr: number | null; annualNetCostMyr: number | null;
  fundingStatus: 'identified' | 'unconfirmed' | 'not_required';
  risks: string[]; nonMonetisedImpacts: string[];
  leadAgency: string | null; consultedAgencies: string[];
  requiredApprovals: string[]; nextAction: string; reviewDate: string | null;
}
```

Use null for missing facts, not zero. Validate unique IDs, valid dates, finite non-negative area/cost (except signed net cost), rating ranges and evidence references. Clearly identify synthetic valuations and map coordinates. Official future data candidates: JKPTG/JUPEM land records, satellite land-use layers, JPPH valuation benchmarks; access is not assumed.

## 7. Learning and sustainability alignment

| CPS-SC lesson | MVP application |
|---|---|
| Common objectives, coordinated mandates and policy experimentation | Shared gates, agency responsibilities, pilot and feedback |
| Public value, opportunity cost and long-term commitments | Baseline comparison, fiscal and non-financial trade-offs |
| Adaptive pathways under uncertainty | Risk flags, review triggers, flexibility before irreversible decisions |
| Accountable digital delivery | Bounded recommendations, human review, no autonomous approvals |
| Foresight and scenarios | Compare alternatives and future uncertainties |
| Traceability | Link each assessment to evidence; distinguish coded rules from legal authority |

Target SDGs from the capstone: 11 (sustainable cities), 12 (responsible consumption and production), 13 (climate action), 16 (strong institutions), 17 (partnerships). These are intended contributions, not demonstrated impact.

## 8. Repository structure (proposed)

```text
dland/
  app/
    page.tsx
    land/page.tsx
    assessment/[id]/page.tsx
    scenarios/[id]/page.tsx
    actions/page.tsx
    method/page.tsx
  components/
  data/parcels.json
  lib/types.ts
  lib/decision-engine.ts
  lib/portfolio.ts
  lib/validation.ts
  tests/decision-engine.test.ts
  BRIEF.md
  README.md
  package.json
  tsconfig.json
```

Implement data validation, decision engine and tests before UI. Keep scoring weights in a single versioned configuration. Derive dashboard totals from fixtures and active filters; disclose missing values and denominators. Do not hard-code the illustrative dashboard totals from the slides as national figures.

### Implementation sequence and demonstration

1. Scaffold the application and establish fixtures, types and validation.
2. Implement gate evaluation, scoring and portfolio aggregation with unit tests.
3. Build the overview, register, assessment and scenario screens using the same shared data and logic.
4. Add the simulated action tracker and methodology page; test empty states, missing evidence and responsive layouts.
5. Deploy from GitHub to Vercel and rehearse a complete demonstration.

Demo flow: filter the portfolio, select a synthetic parcel, review its evidence, screen alternative uses, compare eligible options, show the recommended pathway and its rationale, then record a simulated next action and review trigger. Demonstrate a second parcel where an unresolved legal constraint blocks a favourable numerical result. No real government transaction is performed.

## 9. Acceptance criteria

- [ ] Next.js TypeScript project builds successfully and is deployable to Vercel from GitHub.
- [ ] Twelve clearly labelled synthetic parcels can be browsed, searched and filtered.
- [ ] Dashboard metrics and pathway counts reconcile to selected data.
- [ ] A user completes the six-stage demonstration journey for a parcel.
- [ ] Every option shows Gate 1 checks and evidence; failed/unknown checks block eligible recommendations.
- [ ] Gate 2 scores are reproducible, explainable, and handle missing values and ties correctly.
- [ ] Scenario view compares at least two credible options, including retain/status quo; blocked options are clearly marked.
- [ ] Gate 3 displays responsibilities, approval requirements and next steps without implying real approval.
- [ ] Action tracker supports local demonstration edits and reset; limitations are visible.
- [ ] Test edge cases: all 5 ratings = 100, all 0 = 0, unknown rating = incomplete, failed gate cannot be overridden, tied scores flagged, invalid data rejected.
- [ ] No confidential data, live integrations, fabricated AI output or official approval claims.
- [ ] Method and limitations page documents proposed weights, evidence sources and human oversight.

## 10. Delivery and evaluation

- November 2026: proposed pilot scope, taxonomy and decision criteria; confirm participants/data permissions separately (completion not assumed).
- December 2026: implement and test fixtures, decision engine, six screens and Vercel demo.
- January 2027: demonstrate pilot cases, gather feedback, evaluate and propose potential scale-up.

Suggested evaluation: task completion rate, time to prepare a recommendation versus a manual baseline, proportion of recommendations with traceable evidence, clarity of responsibilities, user feedback and identification of constraints. Establish baseline and targets with pilot users; do not claim measured benefits before testing.

## 11. Explicit exclusions and future work

No live cadastral system, authoritative boundary maps, government SSO, real approvals, central database, inter-agency messaging, automated legal advice, AI/LLM integration, real-time valuation or enterprise audit logs. The earlier capstone envisages an AI-enabled GIS dashboard; for this MVP, deterministic scoring and schematic mapping demonstrate the underlying concept. Any subsequent AI or GIS integration, official data access, production security, legal validation and policy adoption require a separate approved phase.

## 12. Source notes and assumptions

1. `CAPSTONE PROJECT - MOHD ZAID BIN MOHD IDRUS(1).pdf`, pp. 1–3: title, policy problem, six-stage process, three gates, institutional roles, roadmap and SDGs. Used as the primary specification.
2. `CAPSTONE PROJECT IDLE LAND_v1.pdf`, 23 October 2026, pp. 2–3: original AI/GIS concept, four pathways, sustainability use cases and dashboard mock-up. The stated December demonstration is interpreted alongside the newer presentation's December build / January demonstration timeline.
3. CPS-SC references: `CBA for sustainable governance FINAL_19 Oct 2026.pdf` (pp. 3–8); `[Participant] Leading the Design of the Right Policy Response As An Internal Consultant in the Public Sector.pdf` (pp. 2–5); `Climate Change Risk, Adaptation and Planning for Change and Uncertainty.pdf` (pp. 3–6); `AI Change Public Sector.pdf` (pp. 7–11); `[Participants] Foresight and Long term public governance - Malaysia.pdf` (pp. 6–7); `[Participants] Documents as infrastructure GÇö Syncopate.pdf` (pp. 6, 11–12).

No application, repository or deployment has been created by this brief. The TypeScript/GitHub/Vercel stack and MVP-only scope are user requirements. Next.js, Tailwind, JSON, 12 fixtures, screen routes, example weights, thresholds and test criteria are proposed engineering decisions, not official policies. Conflicting or unverified national figures beyond the cited 3,483.05 ha are deliberately excluded. No original parliamentary source or official data access was verified. This brief is a specification, not implemented software.
