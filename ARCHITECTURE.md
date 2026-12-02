# d.LAND — Architecture

**Digital Land Architecture Platform** — *Right Land. Right Use. Right Public Value.*

| | |
|---|---|
| Status | Proposed architecture for the MVP, December 2026 |
| Source | [`BRIEF.md`](./BRIEF.md) (MVP Development Brief, 30 November 2026) |
| Scope | Synthetic-data demonstration only. Not an official land register, valuation or approval system. |

This document describes how the d.LAND MVP is put together: its layers, modules, data flow, decision engine, state handling, testing and deployment. Where the brief sets a requirement, this document follows it. Where the brief leaves a choice open, the choice is recorded here as a decision (see §14) and can be revisited.

---

## 1. Goals and non-goals

### Goals
1. Show a coordinated, evidence-based process for identifying, comparing and activating federal land: **Identify → Validate → Assess → Recommend → Authorise → Monitor**.
2. Assess **each land-use option** of a parcel through three gates (permissibility, worth and deliverability, authorisation) with traceable evidence.
3. Make every number reproducible and explainable: deterministic pure functions, a single versioned scoring configuration, and unit tests.
4. Deploy as a working demonstration on Vercel from GitHub, with every screen, filter and button working.

### Non-goals (from brief §11)
No backend database, authentication, live government APIs, production GIS or authoritative boundaries, AI/LLM features, real approvals, inter-agency messaging or enterprise audit logs. Browser `localStorage` is local to the device and is **not** an audit trail.

---

## 2. Architectural principles

| Principle | What it means in practice |
|---|---|
| **Logic before UI** | Types, validation, decision engine and tests are built and passing before any screen. |
| **One source of truth** | Every screen reads the same validated fixtures and calls the same engine functions. Dashboard figures are never hard-coded. |
| **Pure, deterministic core** | `lib/` domain modules have no React, no I/O, no `Date.now()` and no randomness. The same input always gives the same output. |
| **Gate 1 is absolute** | A score is never computed or shown as a recommendation for an option that failed or has unresolved checks. No code path lets a score override Gate 1. |
| **Null means unknown** | Missing facts are `null`, never `0`. Totals disclose how many records were missing (the denominator). |
| **Advisory, not authoritative** | Outputs are labelled "suggested for review". The UI never says or implies "approved". |
| **Honest by design** | A synthetic-data banner on every page. No fake buttons, no simulated "live" indicators, no modelled savings presented as realised. |

---

## 3. System context

```text
┌──────────────────────────────────────────────────────────────────┐
│ User's browser                                                   │
│  ┌───────────────────────────────┐   ┌────────────────────────┐  │
│  │ Static pages (HTML + RSC)     │   │ localStorage           │  │
│  │ + client components (filters, │◄─►│ dland:actions:v1       │  │
│  │   action tracker, map)        │   │ (demo edits only)      │  │
│  └───────────────▲───────────────┘   └────────────────────────┘  │
└──────────────────┼───────────────────────────────────────────────┘
                   │ HTTPS (static assets only)
┌──────────────────┴───────────────────────────────────────────────┐
│ Vercel (CDN) — prerendered Next.js output, no runtime data calls │
└──────────────────▲───────────────────────────────────────────────┘
                   │ build on push / PR
┌──────────────────┴───────────────────────────────────────────────┐
│ GitHub repository — source, synthetic fixtures, tests, docs      │
└──────────────────────────────────────────────────────────────────┘
```

There are no external systems at runtime. All data is bundled at build time from `data/parcels.json`. No environment variables or secrets are needed.

---

## 4. Technology stack

| Concern | Choice | Notes |
|---|---|---|
| Language | TypeScript, `strict: true` | Also `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` recommended |
| Framework | Next.js (App Router) | Scaffolded with `create-next-app --typescript --tailwind --eslint --app --use-npm` |
| UI | React Server Components by default; client components only where interaction is needed | |
| Styling | Tailwind CSS | Design tokens in the Tailwind theme (§9) |
| Data | Typed JSON fixture (`data/parcels.json`), synthetic only | Validated at build time and in tests |
| Client state | React state + `localStorage` | Action tracker only |
| Unit tests | Vitest | Fast, TypeScript-native, no Babel setup |
| Package manager | npm, lockfile committed | `npm ci` in CI and on Vercel |
| Runtime | Node.js current Active LTS | Pinned in `.nvmrc` and `package.json#engines` |
| Hosting | Vercel, `main` = production, PRs = preview deployments | |

`package.json` scripts: `dev`, `build`, `start`, `lint`, `typecheck` (`tsc --noEmit`), `test` (`vitest run`).

---

## 5. Layered architecture

```text
 ┌──────────────────────────────────────────────────────────────┐
 │ 5. Routes            app/**/page.tsx                         │  Next.js pages, server components
 ├──────────────────────────────────────────────────────────────┤
 │ 4. Components        components/**                           │  Presentational + a few client islands
 ├──────────────────────────────────────────────────────────────┤
 │ 3. View-model        lib/portfolio.ts, lib/filters.ts,       │  Aggregation, filtering, formatting
 │                      lib/format.ts                           │
 ├──────────────────────────────────────────────────────────────┤
 │ 2. Domain engine     lib/decision-engine.ts                  │  Gates 1–3, scoring, recommendation
 │                      lib/config/scoring.ts                   │  Versioned weights and bands
 ├──────────────────────────────────────────────────────────────┤
 │ 1. Data              lib/types.ts, lib/validation.ts,        │  Types, validation, fixture loading
 │                      lib/data.ts, data/parcels.json          │
 └──────────────────────────────────────────────────────────────┘
```

**Dependency rule:** a layer may import only from layers below it. Layers 1–3 must not import React or Next.js, which keeps them pure and unit-testable. ESLint `no-restricted-imports` enforces this for `lib/**`. The one module in `lib/` that touches browser APIs is `actions-store.ts`, which reads and writes `localStorage` and is imported only by client components.

---

## 6. Repository structure

The repository root is the Next.js application (the brief's `dland/` folder), so Vercel uses the root directory with standard settings.

```text
/
├─ app/
│  ├─ layout.tsx                 # Shell: header, nav, synthetic-data banner, footer
│  ├─ page.tsx                   # /                 Overview
│  ├─ land/page.tsx              # /land             Land register
│  ├─ assessment/[id]/page.tsx   # /assessment/:id   Decision matrix (Gates 1–3)
│  ├─ scenarios/[id]/page.tsx    # /scenarios/:id    Scenario comparison
│  ├─ actions/page.tsx           # /actions          Action tracker
│  ├─ method/page.tsx            # /method           Method and limitations
│  └─ not-found.tsx              # Unknown parcel IDs
├─ components/
│  ├─ layout/                    # SyntheticBanner, SiteNav, PageHeader
│  ├─ portfolio/                 # MetricTiles, PathwayBreakdown, RiskFlags, SchematicMap*
│  ├─ register/                  # FilterBar*, ParcelTable, ParcelDetail, EvidenceList
│  ├─ assessment/                # OptionPicker*, Gate1Table, Gate2Scorecard, Gate3Panel, DecisionSummary
│  ├─ scenarios/                 # ScenarioTable, BaselineDelta, NonMonetisedImpacts
│  ├─ actions/                   # ActionTable*, ActionEditor*, ResetButton*
│  └─ ui/                        # Badge, StatusPill, Card, Table, EmptyState, Disclosure
├─ data/
│  └─ parcels.json               # 12 synthetic parcels
├─ lib/
│  ├─ types.ts                   # Domain types from brief §6 + derived result types
│  ├─ validation.ts              # validateParcels(): ValidationIssue[]
│  ├─ data.ts                    # loadParcels(): validated, typed, frozen
│  ├─ config/scoring.ts          # SCORING_CONFIG (versioned weights, bands)
│  ├─ decision-engine.ts         # evaluateGate1/2/3, assessOption, recommendParcel
│  ├─ portfolio.ts               # summarisePortfolio(parcels, filters)
│  ├─ filters.ts                 # Filter types, parse/serialise URL params, applyFilters
│  ├─ actions-store.ts           # localStorage overlay for the action tracker (client only)
│  └─ format.ts                  # RM, hectares, dates (en-GB), percentages
├─ tests/
│  ├─ decision-engine.test.ts
│  ├─ portfolio.test.ts
│  ├─ validation.test.ts
│  ├─ fixtures.test.ts           # The real parcels.json passes validation and covers required cases
│  └─ helpers/builders.ts        # makeParcel(), makeOption() test builders
├─ .github/workflows/ci.yml
├─ .nvmrc
├─ ARCHITECTURE.md
├─ BRIEF.md
├─ README.md                     # Setup, scripts, real repo and deployment URLs (once created)
├─ package.json / package-lock.json
├─ tsconfig.json / eslint.config.mjs / vitest.config.ts / tailwind config
└─ .gitignore                    # .next, node_modules, .env*, coverage
```

`*` = client component (`'use client'`).

---

## 7. Domain model

### 7.1 Source types
The input types are exactly those in brief §6 (`Utilisation`, `Pathway`, `CheckStatus`, `Evidence`, `Check`, `Rating`, `Dimension`, `Parcel`, `LandOption`) and live in `lib/types.ts`. Two separate ideas are kept apart:

- **Observed utilisation** (`Parcel.utilisation`): `idle | underutilised | utilised | unknown`.
- **Recommended pathway** (engine output): `retain | repurpose | lease_shared | consider_disposal | further_review`.

`further_review` is **only ever an output**. It is never an option a user can choose.

### 7.2 Derived (output) types

```ts
type Gate1Status = 'eligible' | 'restricted' | 'verification_required';

interface Gate1Result {
  status: Gate1Status;
  blocking: Check[];            // fails (restricted) or unknowns (verification_required)
  checks: Check[];              // all checks, for display with evidence
}

interface DimensionContribution {
  dimension: Dimension;
  weight: number;               // e.g. 25
  rating: Rating['value'];
  points: number | null;        // weight × rating / 5, or null if the rating is unknown
  reason: string;
  evidenceIds: string[];
}

type ScoreBand = 'high' | 'moderate' | 'low';

type Gate2Result =
  | { status: 'not_assessed'; reason: 'gate1_not_eligible' }
  | { status: 'incomplete'; contributions: DimensionContribution[]; missing: Dimension[] }
  | { status: 'complete'; contributions: DimensionContribution[]; score: number; band: ScoreBand };

interface Gate3Result {
  leadAgency: string | null;
  consultedAgencies: string[];
  requiredApprovals: string[];
  nextAction: string;
  reviewDate: string | null;
  advisoryNotice: string;       // always present; states that authorisation is outside the MVP
}

interface OptionAssessment {
  optionId: string;
  pathway: Pathway;
  gate1: Gate1Result;
  gate2: Gate2Result;
  gate3: Gate3Result;
  vsBaseline: BaselineComparison | null;   // null for the retain option itself
}

type ReviewFlag =
  | 'no_eligible_options'
  | 'missing_evidence'
  | 'tie'
  | 'low_score'
  | 'material_trade_off'
  | 'no_baseline';

interface ParcelRecommendation {
  parcelId: string;
  outcome: Pathway | 'further_review';
  suggestedOptionIds: string[];   // empty or one ID; two or more IDs mean a tie
  flags: ReviewFlag[];
  rationale: string[];            // human-readable reasons, in order
  blockingChecks: { optionId: string; check: Check }[];
  missingEvidence: { optionId: string; dimension: Dimension }[];
  assessments: OptionAssessment[];
  scoringVersion: string;
}
```

---

## 8. Decision engine (`lib/decision-engine.ts`)

All functions are pure and take the scoring config as an argument, with `SCORING_CONFIG` as the default, so tests can inject alternative configs.

### 8.1 Scoring configuration (`lib/config/scoring.ts`)

```ts
export const SCORING_CONFIG = {
  version: '2026-12-demo-1',
  status: 'illustrative, unvalidated',
  weights: { publicNeed: 25, fiscalValue: 20, readiness: 20, sustainability: 20, socialBenefit: 15 },
  bands: { high: 75, moderate: 50 },  // ≥75 high, 50–<75 moderate, <50 low
  ratingMax: 5,
} as const;
```

- A test asserts that the weights sum to 100 and that every `Dimension` has a weight.
- The `/method` page renders this object directly, so the documentation cannot drift from the code.
- Any change to weights or bands requires a new `version` string. The version is shown on every assessment.

### 8.2 Gate 1: permissibility

```text
evaluateGate1(option):
  fails    = checks where status = 'fail'
  unknowns = checks where status = 'unknown'
  if fails non-empty    → 'restricted'             (blocking = fails)
  elif unknowns non-empty → 'verification_required' (blocking = unknowns)
  else                  → 'eligible'               ("eligible for comparative appraisal, not legally approved")
```

- `not_applicable` counts as non-blocking, but validation requires it to have a non-empty `reason`.
- An option with **zero checks** is treated as `verification_required`. You cannot pass a gate you have not checked.
- Gate 1 output always carries every check with its evidence, so the UI can show the full record.

### 8.3 Gate 2: worth and deliverability

```text
evaluateGate2(option, gate1):
  if gate1.status ≠ 'eligible' → { status: 'not_assessed' }   ← structurally cannot score
  contributions = for each dimension: points = rating == null ? null : weight × rating / 5
  if any rating is null → { status: 'incomplete', missing: [...] }   (no partial total shown)
  score = Σ points; band = score ≥ 75 ? high : score ≥ 50 ? moderate : low
```

**Exact arithmetic.** With weights 25/20/20/20/15 and integer ratings 0–5, every contribution (5r, 4r, 4r, 4r, 3r) is an integer. Scores are therefore exact integers from 0 to 100, and tie detection uses plain `===` with no floating-point tolerance. The engine still asserts `Number.isInteger(score)`, so a future weight change that breaks this will be caught.

### 8.4 Baseline comparison
For each non-retain option, `vsBaseline` gives the difference against the parcel's `retain` option (the status quo): score difference (only when both scores are complete), capital cost, annual net cost, funding status, and both options' risks and non-monetised impacts side by side. Non-monetised impacts are listed separately and are never converted into money. Cost figures are labelled **indicative / modelled**, never "savings".

If a parcel has no `retain` option, the recommendation gets the `no_baseline` flag and validation emits a warning. The fixtures are expected to include one for every parcel.

### 8.5 Recommendation (`recommendParcel`)

```text
eligible  = options with gate1 = eligible
if eligible is empty:
    outcome = further_review; flags += no_eligible_options; list blocking checks
elif any eligible option has gate2 = incomplete:
    outcome = further_review; flags += missing_evidence; list missing dimensions
else:
    top = eligible options with the maximum score
    if |top| > 1           → flags += tie
    if top score < 50      → flags += low_score
    if material trade-off  → flags += material_trade_off
    outcome = (no flags) ? top[0].pathway : further_review
    suggestedOptionIds = top IDs (shown "for review" even when the outcome is further_review)
```

- **Material trade-off** (proposed rule, set in config): the top option rates ≤ 1 on any dimension where the baseline rates ≥ 3. The weighted total can hide a serious weakness, so it is surfaced instead of averaged away.
- **Strategic retention** is preserved: if `retain` is the top eligible option, the outcome is `retain` with its rationale. It is not treated as a failure to activate.
- The engine never auto-selects through a tie, never turns a score into an action, and never produces an "approved" state.
- `rationale[]` is assembled from fixed templates and fixture reason strings (for example "Option *Lease/shared use* restricted: *Encroachment* = fail — …"). It is deterministic text, not generated prose.

### 8.6 Gate 3: authorisation
Gate 3 maps the option's responsibility fields into `Gate3Result` and always attaches the advisory notice. Approval status and edits to the next action live in the action tracker (§10), not in the engine.

### 8.7 Engine API summary

| Function | Input → Output |
|---|---|
| `evaluateGate1(option)` | `LandOption → Gate1Result` |
| `evaluateGate2(option, gate1, config?)` | `→ Gate2Result` |
| `evaluateGate3(option)` | `→ Gate3Result` |
| `assessOption(option, baseline, config?)` | `→ OptionAssessment` |
| `recommendParcel(parcel, config?)` | `Parcel → ParcelRecommendation` |
| `scoreBand(score, config?)` | `number → ScoreBand` |

---

## 9. Data, validation and loading

### 9.1 Fixtures
`data/parcels.json` contains 12 synthetic parcels, and every record carries `synthetic: true` evidence. The fixture set must include these cases (checked by `tests/fixtures.test.ts`):

| Required case | How it is represented |
|---|---|
| Community space | A `repurpose` option with a strong social benefit rating |
| Green space (inspired by former SK Danau Perdana) | A `repurpose` option with a high sustainability rating; flood or climate uncertainty |
| Housing / encroachment (inspired by KL case) | An option with `fail` or `unknown` on rights/encroachment |
| Legal fail | At least one option with a Gate 1 `fail` |
| Unknown title | A parcel with `titleStatus: null` and an `unknown` ownership/title check |
| Flood-risk uncertainty | A `null` sustainability rating or an `unknown` environmental check |
| Strategic retention | A parcel whose recommended outcome is `retain` |
| Complete competing options | A parcel with two or more eligible, fully scored options |
| Tie | A parcel with two top options on equal scores |
| Favourable score blocked by law | A parcel whose highest-rated option is restricted (demo parcel 2) |

Identifiers are synthetic (for example `DL-SEL-001`). Coordinates are illustrative, roughly placed within the stated state, and labelled as such. No real lot numbers, titles or valuations are used.

### 9.2 Validation (`lib/validation.ts`)
`validateParcels(input: unknown): { ok: true; data: Parcel[] } | { ok: false; issues: ValidationIssue[] }`, hand-written with no runtime dependency. Rules:

- Unique IDs: parcel IDs are globally unique; option and evidence IDs are unique within their parcel.
- Enumerations are valid (`utilisation`, `pathway`, `status`, `fundingStatus`).
- `areaHa > 0` and finite. Costs and values are `null` or finite and ≥ 0, **except** `annualNetCostMyr`, which may be negative (a net income).
- Ratings are an integer 0–5 or `null`. All five dimensions are present.
- `evidenceIds` on checks and ratings refer to evidence on the same parcel.
- Dates (`asOf`, `reviewDate`) are `null` or valid ISO `YYYY-MM-DD` calendar dates.
- `not_applicable` and `fail` checks have a non-empty `reason`.
- `location` is `null` or has lat/lng within Malaysia's bounding box.
- Every `Evidence.synthetic === true`.
- Warning (not an error): no `retain` option on a parcel.

### 9.3 Loading (`lib/data.ts`)
`loadParcels()` imports the JSON, validates it, and **throws** with all issues listed if it is invalid. Because pages are prerendered, invalid fixtures **fail `npm run build`**, so a broken dataset can never be deployed. The result is deep-frozen and memoised.

---

## 10. Application layer

### 10.1 Rendering strategy
- All routes are **statically prerendered**. `assessment/[id]` and `scenarios/[id]` use `generateStaticParams()` over the parcel IDs and set `dynamicParams = false`, so unknown IDs go to `not-found.tsx`.
- Engine calls run in server components at build time. Results are passed to client components as plain serialisable props.
- Filters on `/` and `/land` are held in **URL search parameters** (`?state=Selangor&ministry=…&utilisation=idle&q=…`), read on the client with `useSearchParams` inside a `<Suspense>` boundary. Filtered views can be linked to and survive a reload. The full (small) dataset is passed to the client and filtered there with `lib/filters.ts`, the same pure function used in tests.

### 10.2 Screens

| Route | Server responsibilities | Client islands | Engine / view-model calls |
|---|---|---|---|
| `/` Overview | Load parcels, compute all recommendations | `FilterBar`, `SchematicMap`, metric tiles that respond to filters | `summarisePortfolio(parcels, filters)` |
| `/land` Register | Load parcels | `FilterBar`, search, row selection → detail panel | `applyFilters`, evidence lookup |
| `/assessment/[id]` | Assess all options | `OptionPicker` (choose which options to show) | `recommendParcel` |
| `/scenarios/[id]` | Baseline comparisons | Column toggle (optional) | `assessOption` → `vsBaseline` |
| `/actions` | Default action rows from Gate 3 data | `ActionTable`, `ActionEditor`, `ResetButton` | `actions-store` |
| `/method` | Render `SCORING_CONFIG`, taxonomy, gate rules, sources, limitations | None | Config only |

### 10.3 Portfolio aggregation (`lib/portfolio.ts`)
`summarisePortfolio(parcels, filters)` returns:

- `parcelCount`, `totalAreaHa`
- `annualHoldingCost: { totalMyr, knownCount, missingCount }`. The missing count is always shown ("RM x across 9 of 11 parcels; 2 not recorded").
- `readinessCount`: parcels whose outcome is not `further_review`
- `pathwayBreakdown: Record<Pathway | 'further_review', number>`, which always sums to `parcelCount` (tested)
- `riskFlags`: counts by `ReviewFlag`, plus parcels with `restricted` or `verification_required` options

All figures come from the filtered fixtures. None are copied from slides or national statistics.

### 10.4 Action tracker state (`lib/actions-store.ts`)
- **Defaults** are built from fixtures: one row per parcel for the suggested option (or the `further_review` next step), holding the simulated `responsibleAgency`, `nextAction`, `approvalStatus` (`not_started | in_consultation | pending_approval | on_hold`; there is deliberately **no** "approved"), `dueDate` and `reviewTrigger`.
- **Overlay**: user edits are stored as a patch map under the `localStorage` key `dland:actions:v1`, with a `schemaVersion` field. The displayed rows are defaults merged with the patch.
- **Reset** deletes the key and restores the defaults.
- **Robustness**: corrupt or outdated stored data is discarded with a visible notice. Reading happens after mount (`useEffect` or `useSyncExternalStore`) to avoid hydration mismatches. If storage is unavailable (private mode), the tracker falls back to in-memory state and shows a notice.
- The page states that edits are stored only in this browser and are not shared or audited.

### 10.5 Schematic map
A dependency-free SVG component (`SchematicMap`) draws a simplified outline of Peninsular Malaysia and Borneo, with parcel markers placed by a linear projection of the illustrative lat/lng. Markers are coloured by utilisation (and have a text label for each, so colour is not the only cue). It has no tiles, no external requests and no boundaries. It always carries the caption "Schematic, illustrative locations — not parcel boundaries." Parcels with `location: null` are listed beside the map as "location not recorded".

---

## 11. UI, accessibility and content

- **Theme tokens** (Tailwind): `navy` (primary, headers), `teal` (accents, actions), white and slate neutrals. Status colours (pass, fail, unknown, not applicable; high, moderate, low) are always paired with a text label or icon.
- **Synthetic banner**: rendered in `app/layout.tsx`, so it appears on every page and cannot be dismissed: "**Synthetic demonstration data — not for official decisions.**"
- **Accessibility**: semantic landmarks, one `<h1>` per page, labelled form controls, keyboard-operable filters and editors, visible focus, WCAG 2.2 AA contrast, `<table>` with `<caption>` and `scope` headers. On small screens, tables scroll horizontally inside a labelled region or collapse into cards.
- **Locale**: UK English. `format.ts` uses `Intl` with `en-GB` / `en-MY` for dates (`2 Dec 2026`), `RM 1,234,567`, and `12.5 ha`. Missing values show "Not recorded", never `0` or a dash alone.
- **Wording**: "suggested for review", "eligible for comparative appraisal", "indicative", "modelled". Avoid "approved", "recommended action", "savings" and "live".
- **Empty states**: every filtered list and table has an explicit empty state ("No parcels match these filters — clear filters").

---

## 12. Testing and quality gates

### 12.1 Unit tests (Vitest)
`decision-engine.test.ts` covers the acceptance criteria directly:

| Case | Expected |
|---|---|
| All five ratings = 5 | score = 100, band `high` |
| All five ratings = 0 | score = 0, band `low` |
| Any rating `null` | Gate 2 `incomplete`, no score, missing dimension listed; parcel → `further_review` + `missing_evidence` |
| Gate 1 fail with ratings all 5 | `restricted`; Gate 2 `not_assessed`; never suggested |
| Gate 1 unknown | `verification_required`; blocked |
| `not_applicable` with reason | Non-blocking |
| Zero checks | `verification_required` |
| Two top options with equal scores | `tie` flag, both IDs suggested, outcome `further_review` |
| Top score 49 / 50 / 74 / 75 | Band boundaries `low` / `moderate` / `moderate` / `high` |
| Retain is top | Outcome `retain` |
| No eligible options | `further_review` + `no_eligible_options` + blocking checks listed |
| Material trade-off rule | Flag raised |
| Weights | Sum to 100; every dimension weighted |
| Determinism | Same input → deep-equal output; input not mutated |

Other test files: `validation.test.ts` (each rule rejects a crafted bad input: duplicate IDs, an invalid date, negative area, rating 6, a dangling evidence ID, a non-synthetic record), `portfolio.test.ts` (totals reconcile with filters, pathway breakdown sums to the count, missing denominators), and `fixtures.test.ts` (the real `parcels.json` is valid, has 12 parcels, and covers every case in §9.1).

### 12.2 Pipeline
`.github/workflows/ci.yml` runs on pull requests and pushes to `main`, using the Node version from `.nvmrc`:

```bash
npm ci && npm run lint && npm run typecheck && npm test && npm run build
```

Branch protection on `main` requires CI to pass. Changes go through feature branches and pull requests.

### 12.3 Manual demonstration check (on the preview or production URL)
Every route loads, filters work and appear in the URL, all `[id]` pages exist, the action tracker can be edited, survives a reload and resets, the banner is visible everywhere, and the layout works at 360 px and 1280 px.

---

## 13. Deployment

- Vercel project imported from GitHub using the Next.js preset, the repository root, and the default build (`npm run build`) and install (`npm ci`).
- `main` → production. Every PR gets a preview deployment, which is used for review before merging.
- No environment variables. No serverless functions are needed (all pages are static).
- Real repository and deployment URLs are recorded in `README.md` once they exist.
- Even if the deployment is access-restricted, it holds synthetic data only.

---

## 14. Key decisions

| # | Decision | Rationale | Alternatives considered |
|---|---|---|---|
| D1 | The app lives at the repository root (not in a `dland/` subfolder) | Simplest Vercel and CI setup; matches "use the repository root" in brief §3 | Monorepo subfolder |
| D2 | All routes statically prerendered; fixture validation runs at build time | Invalid data cannot ship; no runtime failure modes; fast and free hosting | Server-side rendering per request |
| D3 | Filters held in URL search parameters | Shareable, reload-safe and testable; no global store needed | React context, `localStorage` |
| D4 | Hand-written validator, no schema library | Few rules, no runtime dependency, fully testable | Zod (a reasonable swap if rules grow) |
| D5 | Vitest for unit tests | TypeScript-native, fast, minimal configuration | Jest, `node:test` |
| D6 | Integer-exact scoring with a `===` tie check | Weights × ratings / 5 are integers for the current config; the engine asserts this | Rounding with a tolerance |
| D7 | `further_review` is an output only; tracker has no "approved" status | Enforces the advisory nature of the tool in the type system | Free-text status |
| D8 | Gate 2 typed as a discriminated union with `not_assessed` | Makes "score overrides Gate 1" impossible to write, not just untested | Nullable score field |
| D9 | Dependency-free SVG schematic map | No tiles, keys or authoritative-looking boundaries | Leaflet or Mapbox with base tiles |
| D10 | Material trade-off rule (≤ 1 vs baseline ≥ 3) kept in config | Brief requires flagging trade-offs; the rule is explicit and adjustable | Not flagging; free-form judgement |

---

## 15. Traceability to acceptance criteria (brief §9)

| Acceptance criterion | Where it is met |
|---|---|
| Builds and deploys to Vercel from GitHub | §12.2, §13 |
| 12 labelled synthetic parcels can be browsed, searched and filtered | §9.1, `/land`, `lib/filters.ts` |
| Dashboard metrics reconcile with the selection | `summarisePortfolio`, `portfolio.test.ts` |
| Six-stage journey for a parcel | `/` → `/land` → `/assessment/[id]` → `/scenarios/[id]` → `/actions`, with `/method` |
| Gate 1 checks and evidence; failed/unknown checks block | §8.2, D8, `Gate1Table` |
| Gate 2 reproducible, explainable, handles missing values and ties | §8.3, §8.5, D6, tests |
| Scenario view with retain baseline; blocked options marked | §8.4, `/scenarios/[id]` |
| Gate 3 responsibilities without implying approval | §8.6, D7 |
| Action tracker edits and reset; limitations visible | §10.4 |
| Edge-case tests | §12.1 |
| No confidential data, live integrations, AI output or approval claims | §1, §9, §11 |
| Method page shows weights, sources and oversight | `/method` renders `SCORING_CONFIG` directly |

---

## 16. Security and data governance

- Synthetic data only. No real identifiers, coordinates, valuations or official records in the repository or the deployment.
- No secrets, no environment variables, no third-party runtime requests. A strict Content Security Policy (`default-src 'self'`) can be set in `next.config` headers.
- `localStorage` holds demo edits only. Nothing is transmitted.
- Coded rules are a **representation** of a proposed process, not legal authority. `/method` says so explicitly.

---

## 17. Extension points (future phases, not built)

The design leaves clean seams for a later, separately approved phase:

| Future capability | Seam |
|---|---|
| Official land records (JKPTG/JUPEM), JPPH valuation benchmarks | Replace `lib/data.ts` with a `ParcelSource` adapter; validation and engine are unchanged |
| Shared persistence and audit trail | Replace `actions-store.ts` with an API-backed store behind the same interface |
| GIS layers and authoritative boundaries | Swap `SchematicMap` for a map component; parcel data gains geometry |
| Revised weights after pilot feedback | New `SCORING_CONFIG.version`; old versions kept for reproducibility |
| Authentication and roles | Next.js middleware; roles map to the stakeholders in brief §2 |

---

## 18. Open questions

1. Confirm the proposed **material trade-off** rule (D10) and whether "conflicting evidence" needs an explicit field on `Evidence` or `Check` (the brief's type model has no field for it yet).
2. Confirm the action tracker's simulated `approvalStatus` values.
3. Confirm the pinned Node.js LTS version when scaffolding, and record it in `.nvmrc`.
4. Rename `BRIEF MD FILE.md` to `BRIEF.md` at the repository root, as the brief requires.
