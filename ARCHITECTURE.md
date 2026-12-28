# d.LAND — Architecture

**Digital Land Architecture Platform** — *Right Land. Right Use. Right Public Value.*

| | |
|---|---|
| Status | Proposed architecture for the MVP, December 2026. Revised 2 December 2026 to add a Postgres database (Neon), and 4 December 2026 for accounts (Phase 2) and the interactive map, design system and navigation (Phase 3). Revised 7 December 2026 for Phase 6: admin editing, documents and a mock MyLAND connection (D27–D30), with real data waiting on D26. Revised 22 December 2026 for Phase 7: carbon and climate screening (D31–D33, approved that day; built in tickets 45, 46 and 47). |
| Source | [`BRIEF.md`](./BRIEF.md) (MVP Development Brief, 30 November 2026, with its list of approved amendments) |
| Scope | Synthetic-data demonstration only. Not an official land register, valuation or approval system. |

This document describes how the d.LAND MVP is put together: its layers, modules, data flow, decision engine, database, state handling, testing and deployment. Where the brief sets a requirement, this document follows it. Where the brief leaves a choice open, the choice is recorded here as a decision (see §14) and can be revisited.

> **Deviation from the brief.** Brief §11 excludes a central database. At the product owner's request, this revision stores the synthetic parcel data and the action tracker in a Postgres database hosted on Neon (decision D11). Everything else in brief §11 still applies: no live government data, no real approvals, no AI, no enterprise audit logs. The data stays synthetic. **Approved by the product owner on 2 December 2026** (§18, item 5). This approval amends brief §11 for this MVP. *Changed 4 Dec 2026:* sign-in is now required (D18), and the map, design system and navigation change for Phase 3 (D21–D23). `BRIEF.md` keeps its original text word for word, and a dated **"Amendments approved by the product owner"** list at its top records every deviation (D11, D18–D23), with this document holding the detail. *Changed 7 Dec 2026:* Phase 6 lets administrators edit the data and wording in the app, attach sample documents and read a mock MyLAND source (D27–D30). Nothing real goes in until the owner approves D26 (§18, item 9).

---

## 1. Goals and non-goals

### Goals
1. Show a coordinated, evidence-based process for identifying, comparing and activating federal land: **Identify → Validate → Assess → Recommend → Authorise → Monitor**.
2. Assess **each land-use option** of a parcel through three gates (permissibility, worth and deliverability, authorisation) with traceable evidence.
3. Make every number reproducible and explainable: deterministic pure functions, a single versioned scoring configuration, and unit tests.
4. Deploy as a working demonstration on Vercel from GitHub, with every screen, filter and button working.
5. Keep the synthetic data in a Postgres database (Neon), so action tracker edits are saved centrally and shared by everyone viewing the demo.
6. *Added 7 Dec 2026 (Phase 6, D27–D30):* let administrators keep the data current in the app, with every change kept, undoable and visible, and show how a parcel's documents, land reports and land record feed its Gate 1 evidence, without anything real entering before D26.
7. *Added 22 Dec 2026 (Phase 7, D31–D33):* show what has been looked at behind a sustainability rating, and what has not, as evidence for people to read and never as a second score.

### Non-goals (from brief §11, as revised by D11)
No live government APIs, production GIS or authoritative boundaries (the Phase 3 state map, D21, is illustrative), AI/LLM features, real approvals, inter-agency messaging or enterprise audit logs. The database holds **synthetic data only** and is not an official record. *Changed 6 Dec 2026 (D24):* one aggregate figure, idle federal lots in W.P. Kuala Lumpur by ministry, is shown beside the synthetic data **for learning purposes only, not for official use**; a second (ticket 34) gives the idle federal lots held by Pesuruhjaya Tanah Persekutuan (PTP), by state. Each is totals only and lives in code, not the database. *Changed 6 Dec 2026 (D25, ticket 36):* the 69 lots behind the two figures are also listed as **estimated parcels** in the database and counted in every total. Each holds only its share of a figure total, so no lot-level fact from the source lists is stored. The action history table (§9.2) is a simple change log for the demo, **not** an audit trail.

*Changed 4 Dec 2026 (D18):* sign-up, login and admin-activated accounts are now in scope (§10.6). Self-service password reset by email, single sign-on and fine-grained roles beyond `user` and `admin` remain non-goals.

*Changed 7 Dec 2026 (Phase 6, D27–D30):* administrators can now edit parcel data, figures and wording in the app (§10.7, §10.8), upload documents (§10.9) and read a **mock** MyLAND source (§10.10). Still non-goals: a connection to the real MyLAND system or any other live government source, real documents or records (both wait for D26), editing the scoring weights, gates or bands in the app, and an enterprise audit trail: the change log (§9.2, `change_log`) is append-only for the app but is still a demonstration log, not an official record.

---

## 2. Architectural principles

| Principle | What it means in practice |
|---|---|
| **Logic before UI** | Types, validation, decision engine and tests are built and passing before any screen. |
| **One source of truth** | Every screen reads the same validated parcel data from the database and calls the same engine functions. Dashboard figures are never hard-coded. |
| **Pure, deterministic core** | `lib/` domain modules have no React, no I/O, no `Date.now()` and no randomness. The same input always gives the same output. Database access lives in a separate server-only layer (`lib/db/`), and the engine never queries the database itself. |
| **Store facts, compute decisions** | The database stores source facts (parcels, options, checks, ratings, evidence) and user edits. Gate results, scores and recommendations are **never stored**: they are recomputed by the engine on every request, so they always match the current scoring configuration. |
| **Gate 1 is absolute** | A score is never computed or shown as a recommendation for an option that failed or has unresolved checks. No code path lets a score override Gate 1. |
| **Null means unknown** | Missing facts are `null`, never `0`. Totals disclose how many records were missing (the denominator). |
| **Advisory, not authoritative** | Outputs are labelled "suggested for review". The UI never says or implies "approved". |
| **Honest by design** | A synthetic-data banner on every page. No fake buttons, no simulated "live" indicators, no modelled savings presented as realised. |

---

## 3. System context

```text
┌──────────────────────────────────────────────────────────────────┐
│ User's browser                                                   │
│  Server-rendered pages + client components                       │
│  (filters, action tracker editor, map)                           │
└──────────────────▲───────────────────────────────────────────────┘
                   │ HTTPS: pages, and form posts (Server Actions)
┌──────────────────┴───────────────────────────────────────────────┐
│ Vercel — Next.js server functions                                │
│  pages read parcels → validate → decision engine → HTML          │
│  action tracker writes → validate → save                         │
└──────────────────▲───────────────────────────────────────────────┘
                   │ SQL over TLS (DATABASE_URL, server-side only)
┌──────────────────┴───────────────────────────────────────────────┐
│ Neon Postgres — project "d.LAND", AWS ap-southeast-1 (Singapore) │
│  branch main      → production                                   │
│  branch dev       → local development                            │
│  preview branches → one per pull request (Vercel integration)    │
└──────────────────────────────────────────────────────────────────┘
┌──────────────────────────────────────────────────────────────────┐
│ GitHub repository — source, migrations, seed fixtures, tests     │
│  push / PR → CI checks → Vercel build and deploy                 │
└──────────────────────────────────────────────────────────────────┘
```

The browser never talks to the database. All queries run on the server, and the connection string exists only in server environment variables. There are still no external systems apart from Vercel and Neon: no government APIs, map tiles or analytics.

---

## 4. Technology stack

| Concern | Choice | Notes |
|---|---|---|
| Language | TypeScript, `strict: true` | Also `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` recommended |
| Framework | Next.js (App Router) | Scaffolded with `create-next-app --typescript --tailwind --eslint --app --use-npm` |
| UI | React Server Components by default; client components only where interaction is needed | |
| Styling | Tailwind CSS | Design tokens in the Tailwind theme (§11) |
| Database | PostgreSQL 18 on Neon (serverless), project `d.LAND`, region `ap-southeast-1` | Branches per environment (§13) |
| Database driver | `pg` (node-postgres), standard Postgres protocol over TLS | One driver for the app, scripts and tests, so integration tests in CI run the same driver as production against a plain Postgres container (D17); parameterised queries only |
| Migrations | Plain, numbered SQL files in `db/migrations/`, applied by `scripts/migrate.ts` | Applied migrations tracked in a `schema_migrations` table (D12) |
| Seed data | Typed JSON fixture (`data/parcels.json`), synthetic only | Validated, then loaded into the database by `scripts/seed.ts` |
| Writes | Next.js Server Actions | Action tracker only; validated on the server before saving |
| Client state | React state (optimistic updates in the action tracker) | The database is the source of truth |
| Integration tests | Vitest against a real Postgres (service container in CI) | Covers `lib/db/` queries and Server Actions |
| Unit tests | Vitest | Fast, TypeScript-native, no Babel setup |
| Browser tests | Playwright (Chromium) | One journey test per screen, run in CI against a production build and a seeded test database (§12.3) |
| Package manager | npm, lockfile committed | `npm ci` in CI and on Vercel |
| Runtime | Node.js 22 LTS | Pinned in `.nvmrc` (`22`), `package.json#engines` (`22.x`) and the Vercel project's Node.js version setting (`22.x`), so local, CI and Vercel all use the same major version |
| Hosting | Vercel, `main` = production, PRs = preview deployments | |

`package.json` scripts: `dev`, `build`, `start`, `lint`, `typecheck` (`tsc --noEmit`), `test` (`vitest run`, unit tests), `test:db` (integration tests; needs `DATABASE_URL_UNPOOLED` or `DATABASE_URL` pointing at a disposable Postgres server where it may create databases, and refuses Neon hosts), `test:e2e` (Playwright browser tests, needs a seeded database), `db:migrate`, `db:seed` and `db:reset` (drop, migrate and seed; refuses to run against the production branch), `db:check` (connects exactly as the app does and fails unless the role has the `dland_app` rights only; read-only) and `check:bundle` (after `next build`: fails if a database connection string or password is in any file sent to browsers).

---

## 5. Layered architecture

```text
 ┌──────────────────────────────────────────────────────────────┐
 │ 5. Routes            app/**/page.tsx, app/**/actions.ts      │  Pages (server components), Server Actions
 ├──────────────────────────────────────────────────────────────┤
 │ 4. Components        components/**                           │  Presentational + a few client islands
 ├──────────────────────────────────────────────────────────────┤
 │ 3. View-model        lib/portfolio.ts, lib/filters.ts,       │  Aggregation, filtering, formatting
 │                      lib/format.ts, lib/actions.ts,          │  Default actions, map projection
 │                      lib/map.ts                              │
 ├──────────────────────────────────────────────────────────────┤
 │ 2. Domain engine     lib/decision-engine.ts                  │  Gates 1–3, scoring, recommendation
 │                      lib/config/scoring.ts                   │  Versioned weights and bands
 ├──────────────────────────────────────────────────────────────┤
 │ 1. Data              lib/types.ts, lib/validation.ts         │  Types and validation (pure)
 ├──────────────────────────────────────────────────────────────┤
 │ 0. Persistence       lib/db/** (server-only)                 │  Connection, queries, row ↔ type mapping
 │                      db/migrations/*.sql                     │
 └──────────────────────────────────────────────────────────────┘
```

**Dependency rules:**
- Layers 1–3 are pure. They must not import React, Next.js or `lib/db/`, which keeps them deterministic and unit-testable. ESLint `no-restricted-imports` enforces this.
- Layer 0 (`lib/db/`) may import types and validation from layer 1, but never the engine or view-model. It returns plain, validated domain objects (`Parcel`, `ActionRow`), so nothing above it sees SQL rows.
- Every module in `lib/db/` starts with `import 'server-only'`, so it can never be bundled into client code.
- Only routes (layer 5) call `lib/db/`. Components receive data as props and call Server Actions; they never query the database.

---

## 6. Repository structure

The repository root is the Next.js application (the brief's `dland/` folder), so Vercel uses the root directory with standard settings.

```text
/
├─ proxy.ts                     # Optimistic sign-in check: no session cookie → /login (§10.6)
├─ app/
│  ├─ layout.tsx                 # Shell: banner, top bar, sidebar (by role), footer (ticket 27, D23)
│  ├─ page.tsx                   # /                 Overview
│  ├─ land/page.tsx              # /land             Land register
│  ├─ assessment/[id]/page.tsx   # /assessment/:id   Decision matrix (Gates 1–3)
│  ├─ scenarios/[id]/page.tsx    # /scenarios/:id    Scenario comparison
│  ├─ actions/page.tsx           # /actions          Action tracker
│  ├─ actions/actions.ts         # Server Actions: updateAction, resetActions
│  ├─ method/page.tsx            # /method           Method and limitations
│  ├─ find/page.tsx              # /find?q=          "Find a parcel": redirects to a parcel or the filtered register (ticket 27)
│  ├─ error.tsx                  # Data failed its checks, or the database is unreachable
│  └─ not-found.tsx              # Unknown parcel IDs
├─ components/
│  ├─ layout/                    # SyntheticBanner, SiteHeader* (top bar, menu drawer), SideNav*, FindParcelForm, PageHeader, Breadcrumb
│  ├─ portfolio/                 # OverviewDashboard*, OverviewFilters*, KeyFigures, NextSteps, PathwayBreakdown, UtilisationByArea (ticket 29)
│  ├─ map/                       # StateMap* (interactive state map; ticket 28, D21), its panel, parcel card and table view
│  ├─ register/                  # FilterBar*, ParcelTable, ParcelDetail, EvidenceList, EstimatePill (ticket 36)
│  ├─ assessment/                # OptionPicker*, Gate1Table, Gate2Scorecard, Gate3Panel, DecisionSummary
│  ├─ scenarios/                 # ScenarioTable, BaselineDelta, NonMonetisedImpacts; ColumnChoiceProvider, EmissionsTable, ReductionsAndBenefits (ticket 46)
│  ├─ green-use-pill.tsx         # An option's green or interim use, beside its pathway name (ticket 47)
│  ├─ actions/                   # ActionTable*, ActionEditor*, ResetButton*
│  ├─ states/                    # IdleByState* (tiles, bar chart, table; ticket 25)
│  ├─ admin/                     # AccountTable* (ticket 22), LandByMinistry* (tiles, table; ticket 24), ParcelEditor* (Facts form, Revert, History with Undo; ticket 37), OptionsEditor* and OutcomePreview* (the Options and evidence tab; ticket 38), ParcelList* and NewParcelForm* (the parcel list and the Add form; Archive on ParcelEditor; ticket 39)
│  ├─ kl-figure/                 # KlIdleFigureCard, KlIdleFigureSummary: the Kuala Lumpur idle-land figure, for learning only (ticket 33, D24)
│  ├─ ptp-figure/                # PtpIdleFigureCard, PtpIdleFigureSummary: the PTP idle-land figure by state, for learning only (ticket 34, D24)
│  └─ ui/                        # Design system (ticket 26, D22): Button/ButtonLink, Pill, FilterChip, SearchField, Select, MetricTile, Callout, Card, SortableHeader, EmptyState, SegmentedToggle, TableScroll
├─ data/
│  └─ parcels.json               # Synthetic parcels (seed source for the database): 12 in the MVP, about 40 from ticket 23 (D19)
├─ db/
│  └─ migrations/                # 0001_init.sql, 0002_….sql (forward-only, numbered)
├─ scripts/
│  ├─ migrate.ts                 # Applies pending migrations (npm run db:migrate)
│  ├─ seed.ts                    # Validates parcels.json, then loads it (npm run db:seed)
│  ├─ reset.ts                   # Drop, migrate, seed (npm run db:reset)
│  ├─ build-geo.ts               # Rebuilds lib/geo/malaysia-states.json from Natural Earth (npm run geo:build; ticket 28)
│  ├─ check-files.ts             # Fails if a tracked file is a source list or of a type off the allowed list (npm run check:files; ticket 35, D24)
│  └─ lib/                       # env, migrations, seed, reset, guard (production check), geo (outline conversion), tracked-files (source-file guard)
├─ lib/
│  ├─ auth/                      # password.ts (scrypt), session.ts (server-only: getCurrentUser, requireUser, requireAdmin)
│  ├─ types.ts                   # Domain types from brief §6 + derived result types
│  ├─ validation.ts              # validateParcels(): ValidationIssue[]
│  ├─ db/                        # server-only persistence layer
│  │  ├─ client.ts               # pg connection pool from DATABASE_URL
│  │  ├─ parcels.ts              # getParcels(), getParcel(id): rows → validated Parcel objects
│  │  ├─ parcel-edits.ts         # saveParcelEdit(), saveParcelFacts(), saveParcelOptions(), undoLatestChange(), revertToOriginal(), getParcelForEdit() (tickets 37–38); createParcel(), archiveParcel(), restoreParcel(), getParcelList() (ticket 39; D27)
│  │  ├─ documents.ts            # uploadDocument(), uploadDocumentVersion(), archiveDocument(), restoreDocument(), getParcelDocuments(), getDocumentDownload() (ticket 42; D29)
│  │  ├─ nav-counts.ts           # getNavCounts(): parcels, and pending accounts for admins (ticket 27)
│  │  └─ actions.ts              # getActionRows(), updateActionRow(), resetActionRows()
│  ├─ config/scoring.ts          # SCORING_CONFIG (versioned weights, bands)
│  ├─ config/geography.ts        # The 16 states and federal territories, in a fixed order (ticket 23)
│  ├─ config/ministries.ts       # Ministry codes with their Malay and English names (ticket 23)
│  ├─ config/palette.ts          # Design-system colours as data, contrast pairs and contrastRatio() (ticket 26, D22)
│  ├─ config/map.ts              # The state map's shading class limits, by hectares and by parcels (ticket 28)
│  ├─ config/kl-idle-figure.ts   # KL_IDLE_FIGURE: idle-lot totals for W.P. Kuala Lumpur by ministry, for learning only, and its helpers (ticket 33, D24)
│  ├─ config/ptp-idle-figure.ts  # PTP_IDLE_FIGURE: idle-lot totals held by PTP by state, for learning only, and its helpers (ticket 34, D24)
│  ├─ config/deep-freeze.ts      # deepFreeze(), shared by the two learning-only figures (tickets 33, 34)
│  ├─ parcel-edit.ts             # validateFactsEdit(), validateOptionsEdit(), validateParcelEdit(), describeParcelChanges(), compareOutcomes(): the rules for editing a parcel (tickets 37–38); validateNewParcelForm(), nextParcelId(), newParcel(), canUndo(): adding one (ticket 39; D27)
│  ├─ screening.ts               # The climate screening: labels, guidance, coverage, validateScreeningEdit() (ticket 45; D31)
│  ├─ carbon.ts                  # Likely emissions by option: labels, units, compareEmissions(), possibleFutureReductions(), formatTonnes() (ticket 46; D32). Never called by the engine
│  ├─ green-use.ts               # Green and interim use labels, their rules and history line (ticket 47; D33). Never called by the engine
│  ├─ parcel-rows.ts             # toRows(), insertTable(): parcel objects to table rows, shared by the seed and the edit write path (ticket 38)
│  ├─ documents.ts               # sniffMediaType(), validateDocumentUpload(), cleanFilename(), contentDisposition(), documentSummary(), toDocumentView(): the rules for documents (ticket 42; D29)
│  ├─ geo/outline.ts             # isInsideState(state, lng, lat): a point against the bundled state outlines (ticket 37)
│  ├─ estimates.ts               # ESTIMATE_LABEL, estimateNote(), countParcels(), describeParcels(): the estimated lots (ticket 36, D25)
│  ├─ decision-engine.ts         # evaluateGate1/2/3, assessOption, recommendParcel
│  ├─ portfolio.ts               # summarisePortfolio(parcels, filters), summariseRows(rows)
│  ├─ overview.ts                # Overview data: per-parcel rows, key figures, "Next steps to review", utilisation by area (ticket 29), risk-flag text
│  ├─ states.ts                  # summariseIdleByState(parcels): idle and underutilised land by state (ticket 25)
│  ├─ ministries.ts              # summariseByMinistry(parcels): parcels and hectares by ministry and utilisation (ticket 24)
│  ├─ filters.ts                 # Filter types, parse/serialise URL params, applyFilters
│  ├─ navigation.ts              # buildNavGroups(isAdmin, counts), isCurrentItem: the sidebar's groups (ticket 27, D23)
│  ├─ find-parcel.ts             # findParcels, findParcelHref: where "Find a parcel" goes (ticket 27, D23)
│  ├─ actions.ts                 # Pure: default action rows from Gate 3, merge with saved edits
│  ├─ format.ts                  # RM, hectares, dates (en-GB), percentages
│  ├─ geo/                       # malaysia-states.json: simplified Natural Earth state outlines, and SOURCE.md (ticket 28, D21)
│  └─ map.ts                     # State map helpers: projection, views, shading classes, figures by state, marker spreading (§10.5)
├─ tests/
│  ├─ decision-engine.test.ts
│  ├─ portfolio.test.ts
│  ├─ validation.test.ts
│  ├─ estimated-lots.test.ts     # The 69 estimated lots: counts and areas match the figures, nothing else held, all further review (ticket 36)
│  ├─ fixtures.test.ts           # The real parcels.json passes validation and covers required cases
│  ├─ palette.test.ts            # Every colour pair meets WCAG 2.2 AA; theme matches palette.ts; no hex colours elsewhere (ticket 26)
│  ├─ ui-components.test.tsx     # Design-system components rendered to HTML: roles, aria-sort, aria-pressed, labels (ticket 26)
│  ├─ map.test.ts                # State map helpers; figures by state match summariseIdleByState (ticket 28)
│  ├─ geo.test.ts                # The bundled outlines hold exactly the 16 states and territories (ticket 28)
│  ├─ kl-idle-figure.test.ts     # The Kuala Lumpur figure's totals, ministries, allowed fields, sorting and shares (ticket 33)
│  ├─ kl-idle-figure-components.test.tsx # Its card and summary, the banner's second sentence and the Method line, rendered to HTML (ticket 33)
│  ├─ ptp-idle-figure.test.ts    # The PTP figure's totals, states, allowed fields, sorting and shares (ticket 34)
│  ├─ ptp-idle-figure-components.test.tsx # Its card and summary, the banner and the Method line, rendered to HTML (ticket 34)
│  ├─ db/                        # Integration tests (npm run test:db), real Postgres
│  │  ├─ parcels.test.ts         # Seed → read back → deep-equals parcels.json
│  │  └─ actions.test.ts         # Update, reject invalid input, reset
│  ├─ e2e/                       # Playwright browser tests (npm run test:e2e)
│  │  ├─ overview.spec.ts, register.spec.ts, assessment.spec.ts,
│  │  ├─ scenarios.spec.ts, actions.spec.ts, method.spec.ts
│  │  ├─ navigation.spec.ts      # Sidebar, icon-only sidebar, menu drawer, page header, "Find a parcel" (ticket 27)
│  │  ├─ map.spec.ts             # The interactive state map at 1280 px and 360 px (ticket 28)
│  │  ├─ kl-idle-figure.spec.ts  # The Kuala Lumpur figure on By state, the Overview, Method and the banner (ticket 33)
│  │  ├─ ptp-idle-figure.spec.ts # The PTP figure on By state, the Overview, Method and the banner (ticket 34)
│  │  ├─ climate-screening.spec.ts # The climate screening: refuse, save, undo, estimated lot, access (ticket 45)
│  │  ├─ option-emissions.spec.ts # Likely emissions: refuse, save, compare, revert, hidden columns, access (ticket 46)
│  │  ├─ green-use.spec.ts       # Labels: refuse, set, same result, undo, access (ticket 47)
│  │  └─ estimated-lots.spec.ts  # The estimated lots in the register, on their own pages and in the banner (ticket 36)
│  └─ helpers/builders.ts        # makeParcel(), makeOption() test builders
├─ .github/workflows/ci.yml
├─ playwright.config.ts
├─ .nvmrc
├─ ARCHITECTURE.md
├─ BRIEF.md
├─ README.md                     # Setup, scripts, real repo and deployment URLs (once created)
├─ package.json / package-lock.json
├─ tsconfig.json / eslint.config.mjs / vitest.config.ts / tailwind config
├─ .env.example                  # DATABASE_URL=, DATABASE_URL_UNPOOLED= (names only, no values)
└─ .gitignore                    # .next, node_modules, .env*, coverage (keeps .env.example)
```

`*` = client component (`'use client'`).

---

## 7. Domain model

### 7.1 Source types
The input types are exactly those in brief §6 (`Utilisation`, `Pathway`, `CheckStatus`, `Evidence`, `Check`, `Rating`, `Dimension`, `Parcel`, `LandOption`) and live in `lib/types.ts`. Two separate ideas are kept apart:

- **Observed utilisation** (`Parcel.utilisation`): `idle | underutilised | utilised | unknown`.
- **Recommended pathway** (engine output): `retain | repurpose | lease_shared | consider_disposal | further_review`.

`further_review` is **only ever an output**. It is never an option a user can choose.

*Added 22 Dec 2026 (ticket 45).* `Parcel` gains an optional `screening`: for each of the seven `SCREENING_FACTORS` with something recorded, a `ScreeningFinding` (`level: ScreeningLevel | null`, `reason`, `evidenceIds`). It is absent when nothing is recorded, as `estimateOf` is, and a missing condition reads as "Not assessed" (§10.11). No engine function reads it.

*Added 28 Dec 2026 (ticket 46).* `LandOption` gains two optional fields, both absent when nothing is recorded. `emissions` holds, for each of the four `EMISSION_SOURCES` with something recorded, an `EmissionEstimate` (`tonnesCo2e: number | null`, `reason`, `evidenceIds`); a missing source or a null figure reads as "Not assessed", never 0. `resilienceBenefits` is a short list in words. No type holds a total, a difference or a measured amount, and no engine function reads either field.

*Added 28 Dec 2026 (ticket 47).* `LandOption` gains an optional `greenUse: GreenUse`, one of the five `GREEN_USES` (`green_space`, `flood_retention`, `green_corridor`, `habitat`, `temporary_community`), absent when nobody has labelled the option. It is a label, not a pathway: `Pathway`, `PATHWAYS` and `PATHWAY_LABELS` keep their four values, and no engine function reads it. The words (`GREEN_USE_LABELS`) are in `lib/green-use.ts`.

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

interface BaselineSide {         // one option's side of the §8.4 comparison
  optionId: string;
  pathway: Pathway;
  score: number | null;         // null unless Gate 2 is complete
  capitalCostMyr: number | null;     // indicative / modelled
  annualNetCostMyr: number | null;   // indicative / modelled; may be negative
  fundingStatus: LandOption['fundingStatus'];
  risks: string[];
  nonMonetisedImpacts: string[];     // never converted into money
}

interface BaselineComparison {
  baselineOptionId: string;     // the parcel's retain option
  scoreDifference: number | null;   // option − baseline, only when both scores are complete
  option: BaselineSide;
  baseline: BaselineSide;
}

interface OptionAssessment {
  optionId: string;
  pathway: Pathway;
  gate1: Gate1Result;
  gate2: Gate2Result;
  gate3: Gate3Result;
  vsBaseline: BaselineComparison | null;   // null for the retain option itself, or with no retain option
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
  materialTradeOff: { topMax: 1, baselineMin: 3 },  // top ≤ 1 where baseline ≥ 3 (D10)
} as const satisfies ScoringConfig;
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
- The return type is a union on `status` (`EligibleGate1Result | BlockedGate1Result`), so checking the status narrows the result.

### 8.3 Gate 2: worth and deliverability

```text
evaluateGate2(option, gate1):
  if gate1.status ≠ 'eligible'
     or evaluateGate1(option).status ≠ 'eligible' → { status: 'not_assessed' }   ← structurally cannot score
  contributions = for each dimension: points = rating == null ? null : weight × rating / 5
  if any rating is null → { status: 'incomplete', missing: [...] }   (no partial total shown)
  score = Σ points; band = score ≥ 75 ? high : score ≥ 50 ? moderate : low
```

- **Gate 1 is checked twice.** Gate 2 re-evaluates Gate 1 from the option itself, so a Gate 1 result that belongs to another option, or was built by hand, cannot produce a score. Callers should still compute Gate 1 once and pass that result.
- **Typed block (D8).** `evaluateGate2` is overloaded: given a `BlockedGate1Result`, its return type is `not_assessed` only, so code that reads a score from a blocked option does not compile.

**Exact arithmetic.** With weights 25/20/20/20/15 and integer ratings 0–5, every contribution (5r, 4r, 4r, 4r, 3r) is an integer. Scores are therefore exact integers from 0 to 100, and tie detection uses plain `===` with no floating-point tolerance. The engine still asserts `Number.isInteger(score)`, so a future weight change that breaks this will be caught: a non-integer score **throws an error** naming the config version and option. It is never rounded.

### 8.4 Baseline comparison
For each non-retain option, `vsBaseline` gives the difference against the parcel's `retain` option (the status quo): score difference (only when both scores are complete), capital cost, annual net cost, funding status, and both options' risks and non-monetised impacts side by side. Non-monetised impacts are listed separately and are never converted into money. Cost figures are labelled **indicative / modelled**, never "savings"; the label is the exported constant `COST_BASIS_LABEL`. A blocked or incomplete option (or baseline) still shows its costs, funding, risks and impacts, with a `null` score and no score difference.

The baseline is the parcel's first `retain` option in source order. `vsBaseline` is `null` for that option itself.

*Added 28 Dec 2026 (ticket 46).* Likely emissions are also compared with this baseline, but outside the engine (`lib/carbon.ts`, §10.11): `BaselineComparison` and `vsBaseline` do not hold them, and they change no result.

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
if no retain option: flags += no_baseline (so the outcome is further_review)
```

- `suggestedOptionIds` is empty under `no_eligible_options` and `missing_evidence`: nothing is suggested until every eligible option can be compared.
- **Low score** uses the configured moderate band (`top score < bands.moderate`, 50 today).
- `blockingChecks` lists the blocking checks of **every** option blocked at Gate 1, even when another option is eligible. `missingEvidence` lists the missing dimensions of eligible options.
- Flags appear in the order of the `ReviewFlag` type.

- **Material trade-off** (proposed rule, set in config): the top option rates ≤ 1 on any dimension where the baseline rates ≥ 3. The weighted total can hide a serious weakness, so it is surfaced instead of averaged away. Every top option is checked, including each side of a tie. Raw ratings are compared even when the baseline is blocked at Gate 1; a `null` rating on either side never triggers the flag; there is no check without a baseline, and retain is never compared with itself.
- **Strategic retention** is preserved: if `retain` is the top eligible option, the outcome is `retain` with its rationale. It is not treated as a failure to activate.
- The engine never auto-selects through a tie, never turns a score into an action, and never produces an "approved" state.
- `rationale[]` is assembled from fixed templates and fixture reason strings. It is deterministic text, not generated prose. Order: one outcome line, then one line per option in source order, then one line per flag. Pathways and dimensions use `PATHWAY_LABELS` and `DIMENSION_LABELS`; when two options share a pathway, the option ID is added. The templates:

| Line | Template |
|---|---|
| Outcome: suggested | Option *Repurpose* suggested for review: highest complete score among eligible options (*79*, *high*). Not an approval. |
| Outcome: retain | Retain (status quo) has the highest complete score among eligible options (*81*, *high*); strategic retention is kept. |
| Outcome: further review | Further review: no option can be suggested yet. |
| Scored option | Option *Repurpose*: eligible for comparative appraisal; scores *79* (*high*)[, *30 points* above / below retain (baseline) \| , level with retain (baseline)]. |
| Restricted | Option *Consider disposal* restricted: *criterion* = fail — *reason* (one line per blocking check) |
| Needs verification | Option *Lease / shared use* needs verification: *criterion* = unknown — *reason*; or …: no Gate 1 checks recorded. |
| Incomplete | Option *Repurpose* cannot be scored: no rating for *Sustainability*. |
| `no_eligible_options` | No option passed Gate 1. |
| `missing_evidence` | Eligible options cannot be compared until missing ratings are recorded. |
| `tie` | Options *Repurpose* and *Lease / shared use* tie on *72*; the engine does not choose between tied options. |
| `low_score` | Top score *46* is below *50* (*low*). |
| `material_trade_off` | Material trade-off: Option *Repurpose* rates *1* on *Readiness*, where retain (baseline) rates *4*. (one line per dimension) |
| `no_baseline` | No retain option to compare against. |

### 8.6 Gate 3: authorisation
Gate 3 maps the option's responsibility fields into `Gate3Result` and always attaches the advisory notice. The wording is the exported constant `ADVISORY_NOTICE` in `lib/decision-engine.ts`; screens and `/method` render that constant rather than repeating the text. Approval status and edits to the next action live in the action tracker (§10), not in the engine.

### 8.7 Engine API summary

| Function | Input → Output |
|---|---|
| `evaluateGate1(option)` | `LandOption → Gate1Result` |
| `evaluateGate2(option, gate1, config?)` | `→ Gate2Result` |
| `evaluateGate3(option)` | `→ Gate3Result` |
| `assessOption(option, baseline, config?)` | `→ OptionAssessment` |
| `recommendParcel(parcel, config?)` | `Parcel → ParcelRecommendation` |
| `scoreBand(score, config?)` | `number → ScoreBand` |
| `ADVISORY_NOTICE` | Constant: the Gate 3 advisory wording |
| `COST_BASIS_LABEL` | Constant: "Indicative / modelled", the label for every cost figure |
| `PATHWAY_LABELS`, `DIMENSION_LABELS` | Constants: display names used in rationale text |

---

## 9. Data, database and validation

### 9.1 Seed fixtures
`data/parcels.json` is the **seed source** for the database. It is the only way parcel data enters the database: there are no screens for adding or editing parcels. It contains 40 synthetic parcels covering all 16 states and federal territories (D19): the 12 MVP parcels, first in the file and unchanged apart from one coordinate (below), then 28 added in ticket 23. Every record carries `synthetic: true` evidence. `tests/data/original-parcels.json` keeps a copy of the 12 MVP parcels, and `tests/fixtures.test.ts` checks the file still starts with them byte for byte. The fixture set must include these cases (checked by `tests/fixtures.test.ts`): *Changed 6 Dec 2026 (ticket 36, D25):* the file now holds **109 parcels**: the 40 synthetic parcels, unchanged and still first, then 69 estimated lots built from the two learning figures (§10.2). They carry `synthetic: true` evidence like every record, since nothing in them is a lot-level fact. *Changed 7 Dec 2026 (D27, tickets 37–39):* the file is no longer the only way parcel data changes. It is still the only seed source and the **original version** of each parcel it holds (kept in `parcel_originals` at seed time, §9.3), but after seeding, administrators edit, add and archive parcels in the app (§10.7). The fixture tests in this section check the file, not the database.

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

Identifiers are synthetic (for example `DL-SEL-001`). Coordinates are illustrative, rounded to one decimal place (about 11 km), and labelled as such. Each falls inside its own state's outline on the state map (§10.5); `tests/fixtures.test.ts` checks this against `lib/geo/malaysia-states.json`. On 6 Dec 2026 the owner had four parcels moved 0.1° east or west to meet this, because the real outlines put them in the sea or in a neighbouring state: DL-WPK-002 (one of the 12 MVP parcels, so its stored copy changed too), DL-SBH-021, DL-NSN-026 and DL-LBN-031. No real lot numbers, titles or valuations are used.

*Added 22 Dec 2026 (ticket 45).* Six of synthetic parcels 13–40 carry an invented climate screening: DL-KTN-013, DL-SBH-021 (all seven conditions), DL-PHG-022 (two of seven), DL-SWK-034, DL-PHG-037 and DL-TRG-040. DL-KTN-013 and DL-PHG-022 have a high-concern flood exposure. The 12 original parcels are unchanged, so they and the 69 estimated lots start as not assessed. DL-KTN-013, DL-SBH-021, DL-PHG-037 and DL-TRG-040 each gain one evidence item, an invented site walkover note, so that every finding cites something that shows it; no check, rating or outcome in the file changes.

*Added 28 Dec 2026 (ticket 46).* Three of synthetic parcels 13–40 carry invented emissions estimates and climate resilience benefits: DL-SWK-034 (every source on all three options, one of them blocked at Gate 1), DL-KTN-013 (the baseline is not assessed) and DL-SBH-021 (infrastructure is not assessed for the lease, and its operations are lower than retain's). Each gains one evidence item, an invented desk note, which the estimates cite; no check, rating or outcome in the file changes. The 12 original parcels are unchanged, and the 69 estimated lots hold none.

*Added 28 Dec 2026 (ticket 47).* Three options of synthetic parcels 13–40 carry a label that their existing text already describes: `DL-SWK-020-repurpose` and `DL-JHR-035-retain` (Habitat) and `DL-WPK-029-lease-shared` (Temporary community use). No option describes green space, flood retention or a green corridor as its main use, so those labels are not used. Nothing else in the file changes.

### 9.2 Database schema
The schema mirrors the domain model in brief §6. Tables are normalised, so the database itself enforces most of the validation rules in §9.4. Column names are `snake_case`; `lib/db/` maps them to the `camelCase` domain types.

| Table | Key | Columns and constraints |
|---|---|---|
| `parcels` | `id` | `state`, `district`, `ministry`, `area_ha numeric > 0`, `utilisation` (enum check), `title_status` (nullable), `annual_holding_cost_myr` (nullable, ≥ 0), `indicative_value_myr` (nullable, ≥ 0), `lat` and `lng` (both null or both set, inside Malaysia's bounding box), `synthetic boolean` (must be `true`), `estimate_of` (ticket 36, `0006_parcel_estimate.sql`: null, `kl_idle_figure` or `ptp_idle_figure`; an estimated lot has no `lat`/`lng`) |
| `evidence` | `(parcel_id, id)` | `description`, `source`, `as_of date` (nullable), `synthetic` (must be `true`); from ticket 43, `document_id` and `document_version` (both null, or both set and referencing `document_versions` of a document on the same parcel). *As built in ticket 43* (`0013_land_reports.sql`): `evidence_document_both_or_neither`, a foreign key `(document_id, document_version)` → `document_versions`, and `(document_id, parcel_id)` → `documents (id, parcel_id)` (a new unique key on `documents`), so an item cannot cite another parcel's document; both cascade, which only a re-seed reaches |
| `options` | `(parcel_id, id)` | `pathway` (enum check: `retain`, `repurpose`, `lease_shared`, `consider_disposal`), `capital_cost_myr` (nullable, ≥ 0), `annual_net_cost_myr` (nullable, may be negative), `funding_status` (enum check), `risks text[]`, `non_monetised_impacts text[]`, `lead_agency` (nullable), `consulted_agencies text[]`, `required_approvals text[]`, `next_action`, `review_date date` (nullable), `sort_order` |
| `option_checks` | `(parcel_id, option_id, position)` | `criterion`, `status` (enum check), `reason` (non-empty when `fail` or `not_applicable`) |
| `option_ratings` | `(parcel_id, option_id, dimension)` | `dimension` (enum check), `value smallint` (nullable, 0–5), `reason` |
| `check_evidence`, `rating_evidence` | link tables | Foreign keys to `evidence (parcel_id, id)`. Because the key includes `parcel_id`, a check or rating **cannot** cite evidence from another parcel. |
| `action_rows` | `parcel_id` | Saved action tracker edits (§10.4): `responsible_agency`, `next_action`, `approval_status` (enum check: `not_started`, `in_consultation`, `pending_approval`, `on_hold`; deliberately no `approved`), `due_date` (nullable), `review_trigger`, `version integer`, `updated_at timestamptz` |
| `action_history` | `id` (identity) | One row per saved edit or reset: `parcel_id` (nullable for a reset), `event` (`update` or `reset`), `before jsonb`, `after jsonb`, `changed_at`, and from ticket 22 `changed_by` (user ID, nullable, `ON DELETE SET NULL`). A demo change log, **not** an audit trail. |
| `users` | `id` (uuid) | Added in ticket 21: `email` (unique, stored trimmed and lower-cased), `name`, `password_hash` (scrypt, with its parameters), `role` (enum check: `user`, `admin`), `status` (enum check: `pending`, `active`, `disabled`), `must_change_password boolean`, `failed_logins integer`, `locked_until timestamptz` (nullable), `created_at`, `activated_at`, `activated_by` (user ID, nullable), `last_sign_in_at` (nullable). Not touched by `db:seed`. |
| `sessions` | `token_hash` | Added in ticket 21: SHA-256 of the session token (the token itself is never stored), `user_id` (`ON DELETE CASCADE`), `created_at`, `expires_at`. |
| `parcels` (Phase 6 columns) | | *Added 7 Dec 2026.* Ticket 37: `version integer` (0 at seed, +1 per saved edit; the edit conflict check, as for `action_rows`), `updated_at`, `updated_by` (nullable). Ticket 39 (`0009_parcel_add_archive.sql`): `archived_at timestamptz` and `archived_by` (both null unless archived; `archived_by` may be null on an archived parcel once that account is deleted), `created_by` (null for seeded parcels). The app role inserts only `id`, `state`, the fact columns, `created_by`, `updated_at` and `updated_by`, so `synthetic`, `estimate_of` and `version` keep their defaults on an added parcel. Ticket 44: `land_record_ref text` (nullable; must match the mock reference format, §10.10). *As built in ticket 44* (`0014_land_record_ref.sql`): `parcels_land_record_ref_form` checks `^MOCK-[A-Z]{3}-[0-9]{5}$`, and `parcels_land_record_ref_not_estimated` keeps it null on an estimated lot; that the code is the parcel's own state is checked by `validateParcels()`. The app role may update and insert this one column |
| `parcel_originals` | `parcel_id` | Ticket 37. The parcel as `data/parcels.json` held it at the last seed, as `jsonb` (the domain `Parcel`). Written only by `db:seed`; read by "Revert to original". Parcels added in the app have no row |
| `change_log` | `id` (identity) | Ticket 37, extended by tickets 39–43. One row per saved change to anything but the action tracker: `entity` (`parcel`, `figure`, `site_text`, `document`, `land_report`), `entity_id`, `event` (`update`, `create`, `archive`, `restore`, `revert`, `undo`, `upload`, `submit`), `before jsonb` and `after jsonb` (whole snapshots, null where there is none), `summary` (a short generated description, such as "Gate 1: title check unknown → pass"), `undoes` (the entry an `undo` reverses, nullable), `changed_by` (user ID, `ON DELETE SET NULL`), `changed_at`. *As built in ticket 39:* the events so far are `update`, `undo`, `revert`, `create`, `archive` and `restore`; a parcel entry always has `after`, and has `before` unless it is a `create` (`change_log_parcel_shape`); an `archive` or `restore` entry has the whole parcel as both, since only the archive mark changes. *As built in ticket 40* (`0010_content_edits.sql`): the entities `figure` and `site_text` are allowed; a figure or text entry is an `update` or an `undo` and always has both sides (`change_log_content_shape`): a figure's whole rows (`[{ key, lots, area }]`), or a text's `{ value }` (the default, for a key's first change). A figure edit also adds a parcel `update` entry for each estimated lot whose area it re-shares. **Not** cascaded from `parcels`: archiving never deletes, and only `db:seed --discard-edits` clears it (§9.3). The app role may insert and read, never update or delete (§16) |
| `learning_figure_rows` | `(figure, key)` | Ticket 40. The two learning figures (D24) moved from code constants into the database, seeded from `lib/config/kl-idle-figure.ts` and `ptp-idle-figure.ts`: `figure` (`kl_idle_figure` or `ptp_idle_figure`), `key` (a ministry code for KL, a state name for PTP), `lots integer > 0`, `area` (`numeric > 0`, m² for KL, ha for PTP), `version`. **No other columns**, so the table cannot hold a lot-level fact. *As built in ticket 40:* a figure's version (what a form sends back) is the sum of its rows' versions, which every save and undo raises. The app role may update only `area` and `version`: never a row's lots, figure or key, and never insert or delete a row (§16) |
| `site_text` | `key` | Ticket 40. Editable wording: `key` (a fixed list in `lib/config/site-text.ts`: the banner's second sentence, each figure card's note, the Method page's prose blocks), `value text`, `version`, `updated_by`, `updated_at`. A key with no row shows its default from the same file. *As built in ticket 40:* five keys, `banner.learning`, `figure.kl.note`, `figure.ptp.note`, `method.sources` and `method.limits`; the database refuses any other (`site_text_key_known`) and a blank value. The app role may read, insert and update, never delete |
| `documents`, `document_versions` | `id` (uuid); `(document_id, version)` | Ticket 42. `documents`: `parcel_id`, `title`, `kind` (enum check: `title_search`, `site_report`, `valuation`, `plan`, `photo`, `other`), `archived_at`. `document_versions`: `filename`, `media_type` (`application/pdf`, `image/png` or `image/jpeg`), `size_bytes` (≤ 4 MB), `sha256`, `content bytea`, `sample boolean` (must be `true` until D26), `uploaded_by`, `uploaded_at`. Versions are never updated or deleted by the app. *As built in ticket 42* (`0011_documents.sql`; the C1 checks in `0012_documents_c1.sql`): the limit is 4 MB (4,194,304 bytes) rather than the 5 MB first planned, by the owner's decision of 9 Dec 2026, because uploads go through a Server Action and Vercel refuses a request body over 4.5 MB. `documents` also has `created_by`, `created_at` and `archived_by`; its `id` is generated by the database; `title` is 1–120 characters with no control characters; `parcel_id` cascades from `parcels`. `document_versions.version` is 1–10; `filename` is 1–120 characters with no control characters (C0, DEL or C1), `/`, `\`, `"` or `;`; `size_bytes` must equal the content's length; `sha256` is 64 lower-case hex digits. `change_log` gains the entity `document` and the event `upload`; a document entry is an `upload`, `archive` or `restore` with the document (its details and its current version's, never the file) as `after`, and as `before` unless it is the first upload (`change_log_document_shape`) |
| `land_reports` | `id` (uuid) | Ticket 43. One submitted land report: `parcel_id`, `report jsonb` (the validated form: date of inspection, findings per Gate 1 criterion, options it applies to, cited document versions), `submitted_by`, `submitted_at`. The checks and evidence it changed are written to the parcel tables in the same transaction, and a `change_log` entry links the two. *As built in ticket 43* (`0013_land_reports.sql`): the link is `change_log_id bigint` (unique, referencing the parcel's `report` entry); `id` is generated by the database; `report` must be a JSON object; `parcel_id` and `change_log_id` cascade, so a re-seed with `--discard-edits` clears reports; `submitted_by` is `ON DELETE SET NULL`. A report is never updated or deleted by the app: Undo is the parcel's own, and the report reads as undone from the `undo` entry naming its entry. `change_log` gains the event `report`, only on a `parcel` entry (`change_log_report_shape`), with the whole parcel before and after. The entity stays `parcel` and the event `report`, not a `land_report` entity and `submit` event as first planned, so a report is undone like any parcel edit |
| `screening_findings` | `(parcel_id, factor)` | Ticket 45 (`0015_climate_screening.sql`). One condition of a parcel's climate screening (§10.11): `factor` (one of the seven), `level` (`low`, `moderate`, `high`, or null for not assessed), `reason` (not blank). No row means not assessed; a row with a null level only keeps its reason and citations. No score, total or overall column. The migration adds no rows |
| `screening_evidence` | `(parcel_id, factor, position)` | Ticket 45. The evidence each finding cites, like `check_evidence`: foreign keys to `screening_findings` and to `evidence (parcel_id, id)`, so a finding cannot cite another parcel's evidence, and each item at most once per finding |
| `option_emissions` | `(parcel_id, option_id, source)` | Ticket 46 (`0016_option_emissions.sql`). One source of an option's likely emissions (§10.11): `source` (`land_clearing`, `construction`, `infrastructure` or `operations`), `tonnes_co2e numeric` (0 to 1,000,000, or null for not assessed), `reason` (not blank). References `options` (`ON DELETE CASCADE`). No row means not assessed. The unit follows from the source, so it is not stored; no column holds a total, a difference or a measured amount. The migration adds no rows |
| `emission_evidence` | `(parcel_id, option_id, source, position)` | Ticket 46. The evidence each estimate cites, like `rating_evidence`: foreign keys to `option_emissions` and to `evidence` on the same parcel, each item cited once |
| `options` (ticket 46 column) | | `resilience_benefits text[] NOT NULL DEFAULT '{}'`: climate resilience benefits, in words |
| `options` (ticket 47 column) | | `green_use text NULL` (`0017_option_green_use.sql`): the option's green or interim use, one of the five labels. Null means nobody has labelled it. Checks keep it null on `consider_disposal` and require `review_date` with `temporary_community` |
| `schema_migrations` | `version` | Which migrations have been applied, and when |

Design rules:
- **Null means unknown** carries through to the database: missing facts are `NULL`, never `0` or an empty string.
- All child tables use `ON DELETE CASCADE` from `parcels`, so re-seeding cannot leave orphaned rows. This includes `action_history`: a re-seed deletes the `update` entries of every parcel it replaces, together with their saved `action_rows` (§9.3). The change log is a demo aid, not a record to keep (§16); `reset` entries have no parcel and are kept.
- **No derived data is stored.** There are no score, band, gate or recommendation columns (principle "Store facts, compute decisions").
- Whether all five rating dimensions are present is checked by validation on load (§9.4), because a row-count rule is awkward to express as a constraint.
- *Added 7 Dec 2026 (Phase 6).* **Archived, not deleted.** No Phase 6 feature deletes a parcel, document version, land report or `change_log` row. An archived parcel stays in every table with `archived_at` set.

### 9.3 Migrations and seeding
- **Migrations** are forward-only, numbered SQL files (`db/migrations/0001_init.sql`, …). `npm run db:migrate` applies any not yet listed in `schema_migrations`, each in its own transaction, over the direct connection `DATABASE_URL_UNPOOLED`. A merged migration is never edited; a change needs a new file. `schema_migrations` stores a checksum of each file, and the runner stops before applying anything if an applied file has changed. A Postgres advisory lock makes two runs at once (for example two builds) apply each migration exactly once.
- **Array order** in `parcels.json` (evidence, options, checks and the evidence IDs each check or rating cites) is kept in `sort_order` / `position` columns, so data reads back in the order it was seeded.
- **Roles:** migration `0002_app_role.sql` creates `dland_app`, a role that cannot log in, with read access to parcel data and write access to the action tracker only (§16). Each new migration grants `dland_app` exactly what it needs on the tables it adds.
- **Seeding** (`npm run db:seed`) reads `data/parcels.json`, runs `validateParcels()`, and stops with every issue listed if the data is invalid. If it is valid, it replaces all parcel data in **one transaction**, so a failed seed leaves the previous data untouched. Seeding also clears `action_rows`, because saved edits may refer to parcels that changed. *Changed 7 Dec 2026 (D27):* seeding also writes `parcel_originals` and the two learning figures' rows (`learning_figure_rows`). Because a seed replaces every parcel, it would silently discard administrators' edits, added parcels, documents and land reports. So `db:seed` now **refuses** when `change_log` holds any entry, listing how many, unless `--discard-edits` is also passed; with it, the seed clears `change_log`, `documents` (with their versions), `land_reports` and `site_text` in the same transaction. On production both `--allow-production` and `--discard-edits` are needed, with the owner's go-ahead. Day to day, an administrator uses **Revert to original** on a parcel (§10.7) instead of a re-seed.
- *As built in ticket 43:* land reports cascade from `parcels` and from `change_log`, so a seed with `--discard-edits` (which clears `change_log` first) clears them; a report adds a parcel `change_log` entry, so the seed refuses after one without it. Tests that truncate `change_log` truncate `land_reports` with it.
- *As built in ticket 42:* documents and their versions cascade from `parcels`, so a seed's `DELETE FROM parcels` clears them; every upload adds a `change_log` entry, so a seed refuses after one unless `--discard-edits` is passed.
- *As built in ticket 40:* `0010_content_edits.sql` inserts the two figures' rows as the code constants hold them, so a database that is migrated but not re-seeded (production) has them at once (a unit test checks the two match). The seed writes `learning_figure_rows` again from the code constants (`seedFigureRows`) and deletes every `site_text` row, in the same transaction, so after a seed every text shows its default. Because a content edit adds a `change_log` entry, a seed refuses after one unless `--discard-edits` is passed, as for parcel edits.
- **Seeding mechanics:** rows are written with one parameterised statement per table (`jsonb_to_recordset`), so a seed over the network to Neon takes a few round trips, not hundreds. The seed takes the same advisory lock as migrations, so a seed never runs at the same time as a migration or another seed on the same database.
- **Reset** (`npm run db:reset`) validates the fixture first, then drops every table, view, sequence and function in `public` that the owner role owns (including `schema_migrations`), migrates and seeds. It never drops the schema itself or any role: `dland_app` is shared across the cluster, and re-running `0002_app_role.sql` grants it access to the new tables.
- **Safety:** `db:seed` and `db:reset` refuse to run against the production branch unless `--allow-production` is passed. A Neon connection string names the branch's compute endpoint (`ep-…`), not the branch, so the guard recognises production by its endpoint ID, recorded in `PRODUCTION_NEON_ENDPOINT` (`scripts/lib/guard.ts`; not a secret; `ep-raspy-thunder-biixn2ri` since ticket 11). Neon also serves an endpoint under per-compute host names (`<endpoint>-dl1…`), so any first label that starts with the production ID and a hyphen also counts as production. It fails closed: if that ID is ever unset, every Neon host (any host name with a `neon` label, trailing dot ignored) counts as production. Query parameters that could redirect the connection (`host`, `hostaddr`, `service`, `options=endpoint=…`) are refused. A host that is not on Neon (local or CI Postgres) is never production. Production is seeded once at launch, and again only deliberately.

### 9.4 Validation (`lib/validation.ts`)
`validateParcels(input: unknown): { ok: true; data: Parcel[]; warnings: ValidationIssue[] } | { ok: false; issues: ValidationIssue[] }`, hand-written with no runtime dependency. Each `ValidationIssue` has a `path` (for example `parcels[3].options[1].checks[0].reason`), a `message` and a `severity` (`error` or `warning`); warnings do not make the data invalid. Fields that are not part of the types are rejected, so a typo cannot pass unnoticed. Rules:

- Unique IDs: parcel IDs are globally unique; option and evidence IDs are unique within their parcel.
- Enumerations are valid (`utilisation`, `pathway`, `status`, `fundingStatus`).
- `areaHa > 0` and finite. Costs and values are `null` or finite and ≥ 0, **except** `annualNetCostMyr`, which may be negative (a net income).
- Ratings are an integer 0–5 or `null`. All five dimensions are present.
- `evidenceIds` on checks and ratings refer to evidence on the same parcel.
- Dates (`asOf`, `reviewDate`) are `null` or valid ISO `YYYY-MM-DD` calendar dates.
- `not_applicable` and `fail` checks have a non-empty `reason`.
- `location` is `null` or has lat/lng within Malaysia's bounding box.
- Every `Evidence.synthetic === true`.
- Text contains no NUL character (U+0000), which Postgres cannot store. The same rule applies to action tracker text.
- `state` is one of the 16 names in `lib/config/geography.ts`, and `ministry` is one of the codes in `lib/config/ministries.ts`, spelt exactly (ticket 23).
- `estimateOf` is optional (absent on the synthetic parcels) and, when present, `kl_idle_figure` or `ptp_idle_figure`; an estimated lot must be `idle`, have `location: null` and district `"Not recorded"` (ticket 36).
- Warning (not an error): no `retain` option on a parcel.
- *Added 7 Dec 2026 (Phase 6).* Evidence `documentId` and `documentVersion` are both absent or both present (ticket 43); `landRecordRef` is absent or matches the mock reference format (ticket 44). *As built in ticket 44:* `landRecordRef` is `MOCK-<state code>-<five digits>` with the parcel's own state code, and absent on an estimated lot; the rules are in `lib/land-records/reference.ts`, shared with the Facts form. *As built in ticket 43:* `documentId` is a lower-case UUID and `documentVersion` a whole number from 1 to 10; one without the other is refused. The Options and evidence form keeps a kept item's link and can never add or change one (`validateOptionsEdit`). The parcel's own `archived`, `version` and audit fields are database columns, not part of `Parcel`, so `parcels.json` and the round-trip test are unchanged.
- *Added 22 Dec 2026 (ticket 45).* `screening` is absent or holds at least one of the seven known conditions, and nothing else. A level is `low`, `moderate`, `high` or null; every recorded condition has a reason; a level also cites at least one evidence item; citations are on the same parcel and not repeated.
- *Added 28 Dec 2026 (ticket 46).* An option's `emissions` is absent or holds at least one of the four known sources, and nothing else. A figure is null, or from 0 to 1,000,000 with at most two decimal places; every recorded source has a reason; a figure, 0 included, also cites at least one evidence item; citations are on the same parcel and not repeated. `resilienceBenefits` is absent or lists 1 to 20 benefits, none blank or over 500 characters. `validateOptionsEdit` applies the same rules to the form, beside each field, with a reason of at most 500 characters.
- *Added 28 Dec 2026 (ticket 47).* An option's `greenUse` is absent or one of the five labels, never on `consider_disposal`, and `temporary_community` needs a `reviewDate`. `validateOptionsEdit` applies the same rules: a label on a disposal option is refused beside **Green or interim use**, so a labelled option cannot become a disposal until its label is removed, and a missing date beside **Review date**.

**Validating an edit (Phase 6, D27).** An edit never writes anything `validateParcels()` would reject: `validateParcelEdit(current, draft, context)` (pure) runs `validateParcels([draft])` and then the edit rules: the ID does not change; an estimated lot (D25) keeps its `estimateOf`, state, ministry, area, district `"Not recorded"`, null location and `idle` utilisation, so only its options, checks, ratings and evidence can change, and only with synthetic content; every evidence item stays `synthetic: true`; a new parcel's ID is generated, never typed (§10.7). The Server Action and `lib/db/parcel-edits.ts` both run it, and the database constraints in §9.2 act as a third check. *As built in ticket 38:* `validateParcelEdit(current, draft)` (no context argument yet) also refuses removing evidence that a check or rating (or a screening finding, ticket 45, or an emissions estimate, ticket 46) still cites (naming them), a parcel with no options, changed, added or removed Gate 1 criteria on a kept option, a new option without the six fixed criteria in order, a new option ID not made from the parcel ID, and a new evidence ID not of the form `E<n>`. The form layer, `validateOptionsEdit`, adds the length and count limits in §10.7.

Action tracker edits are validated by a second pure function, `validateActionEdit(input: unknown, knownParcelIds)`: the caller passes the IDs of the parcels that exist, so the function stays pure. Rules: the parcel exists, `approvalStatus` is one of the four allowed values, `dueDate` is `null` (or blank) or a valid ISO date, text fields are non-empty and at most 500 characters after trimming, and `version` is a whole number ≥ 0. It returns one error message per field for the form. The Server Action runs it before every write, and the database constraints in §9.2 act as a second check.

### 9.5 Loading (`lib/db/parcels.ts`)
- `getParcels()` reads all parcel tables, assembles `Parcel` objects in a stable order (parcel ID, then `sort_order`, then check position), and runs `validateParcels()` on the result. `getParcel(id)` does the same for one parcel and returns `null` if it does not exist.
- *Added 7 Dec 2026 (ticket 39).* **Archived parcels are left out** by `getParcels()` and `getParcel()` (`archived_at IS NULL`, in the parcel query and in every child query), so every screen, total, count, the map and search drop them, and `getParcel()` returns `null` for one, which gives the not-found page. The sidebar count (`getNavCounts()`) leaves them out too. Only the edit write path reads an archived parcel (`readParcelIn`), to restore it.
- **Parcel order is by ID** (byte order, the `"C"` collation), not the order of `parcels.json`: the `parcels` table has no column for file order. Everything inside a parcel (evidence, options, checks, evidence citations) keeps its file order through `sort_order` and `position`.
- All reads for one call run in **one read-only `REPEATABLE READ` transaction**, so a re-seed at the same moment is seen whole or not at all. `numeric` columns are cast to `float8` and dates are read as `YYYY-MM-DD` text, so nothing depends on `pg` type parsers or the server's time zone.
- If data read from the database fails validation, the loader **throws** `ParcelDataError`, with every issue listed in its message and its `issues` field. The page shows the error page (`app/error.tsx`) with a short "the demonstration data failed its checks" message, and the details go to the server log. Invalid data is never shown as if it were valid.
- Results are deep-frozen before they reach the engine, so nothing downstream can mutate them.
- `tests/db/parcels.test.ts` seeds a test database, reads it back, and asserts the result deep-equals `parcels.json` sorted by parcel ID. This proves the round trip loses nothing (nulls, array order, negative net costs).
- **Connections** (`lib/db/client.ts`): one `pg` pool per server process, created on first use from `DATABASE_URL` (the app role) and kept on `globalThis` so `next dev` hot reloads reuse it. `withTransaction()` commits, or rolls back and rethrows; a connection that fails mid-transaction or cannot roll back is discarded, never returned to the pool. A dropped connection is logged, never left to crash the process. The connection string is never printed.

---

## 10. Application layer

### 10.1 Rendering strategy
- Data pages are **rendered on the server per request**, reading from the database, so a saved edit or a re-seed shows up straight away. With about 40 parcels, each page needs a handful of small queries. Caching can be added later if it is ever needed (§17).
- `/method` does not read the database. It renders `SCORING_CONFIG` and stays static. *Changed 7 Dec 2026 (ticket 40, D28):* it now also reads its prose blocks from `site_text`, so it renders per request like the other pages and calls `requireUser()`. The weights, gates and bands are still rendered from `SCORING_CONFIG` and cannot be edited. *As built:* it reads `method.sources` and `method.limits` (one point per line) and the two figures' rows, from which the two figure source lines after the hand-written points are built (`buildMethodView(config, content)`).
- `assessment/[id]` and `scenarios/[id]` call `getParcel(id)`. If it returns `null`, the page calls `notFound()` and shows `not-found.tsx`.
- Engine calls run in server components on each request. Results are passed to client components as plain serialisable props.
- Builds no longer need the database: `npm run build` succeeds without `DATABASE_URL`, because no page reads data at build time.
- Filters on `/` and `/land` are held in **URL search parameters** (`?state=Selangor&ministry=…&utilisation=idle,underutilised&pathway=repurpose&review=…&q=…`), read on the client with `useSearchParams` inside a `<Suspense>` boundary. Filtered views can be linked to and survive a reload. The full (small) dataset is passed to the client and filtered there with `lib/filters.ts`, the same pure function used in tests. `utilisation` holds one or more utilisations, comma-separated (the register's chips can choose several; ticket 30); `pathway` is the parcel's outcome from the engine (a suggested pathway, or `further_review`).
- **Sorting** on `/land` (ticket 30) is held in the URL too, as `?sort=area&dir=desc` (`parcel`, `district`, `ministry`, `area`, `utilisation` or `pathway`; `asc` or `desc`). With no `sort`, the register lists parcels by ID, A to Z, and leaves both parameters out. Artboard 4 has no process stepper, so the register no longer shows it, as the Overview stopped doing in ticket 29; the assessment, scenarios and other pages keep theirs until their own Phase 3 tickets. `parseSort`, `serialiseSort`, `nextSort` and `sortParcels` in `lib/filters.ts` are pure and unit-tested; ties keep to parcel ID order. Filter changes and "Clear all filters" keep the sort.

### 10.2 Screens

| Route | Server responsibilities | Client islands | Engine / view-model calls |
|---|---|---|---|
| `/` Overview | `getParcels()` + `getActionRows()` + `getFigureRows()` (the figure summaries, ticket 40), compute all recommendations and each parcel's tracker row | `OverviewFilters`, `OverviewDashboard`: key figures, next steps, `StateMap` (§10.5), pathway bars and utilisation by area, all following the filters | `buildOverviewParcels`, `overviewFigures` (reconciles with `summarisePortfolio(parcels, filters)`), `nextSteps`, `utilisationByArea` |
| `/land` Register | `getParcels()` | `RegisterFilters` (live search; State, Ministry and Suggested pathway; utilisation chips with counts; "Showing N of 40 parcels · X ha" and "Clear all filters"), a sortable `ParcelTable` from 640 px and `ParcelCards` with a "Sort by" menu below it, row selection → detail panel (ticket 30) | `applyFilters`, `sortParcels`, `utilisationCounts`, evidence lookup |
| `/assessment/[id]` | `getParcel(id)`, assess all options; from ticket 42 `getParcelDocuments(id)` | `OptionPicker` (choose which options to show); `DocumentsSection` (ticket 42: the list and downloads for everyone; upload, new version, archive and restore for administrators) | `recommendParcel`; `toDocumentView`, `validateDocumentUpload`; Server Actions `uploadDocumentAction`, `uploadVersionAction`, `archiveDocumentAction`, `restoreDocumentAction`; *ticket 45:* `ScreeningPanel` (no script), from `screeningOf` and `screeningCoverage`; *ticket 47:* the option's label pill in the picker and its tabs |
| `/documents/[id]/[version]` | A route handler (ticket 42): `requireUser()`, `getDocumentDownload(id, version)`; not found for a malformed or missing version, or a document on an archived parcel | None: it sends the file as a download | `contentDisposition` |
| `/scenarios/[id]` | `getParcel(id)`, baseline comparisons | Column toggle (optional) | `assessOption` → `vsBaseline`; *ticket 46:* `ColumnChoiceProvider` shares the toggle with `EmissionsTable` and `ReductionsAndBenefits`, from `compareEmissions`, `possibleFutureReductions` and `reductionsNote`; *ticket 47:* a label pill in each column heading |
| `/actions` | `getParcels()` + `getActionRows()`, merge defaults with saved edits | `ActionTable`, `ActionEditor`, `ResetButton` | `buildDefaultActions`, `mergeActions`; Server Actions `updateAction`, `resetActions` |
| `/method` | `requireUser()`, `getSiteText()`, `getFigureRows()` (ticket 40); render `SCORING_CONFIG`, taxonomy, gate rules, sources, limitations | None | `buildMethodView`, `figuresFrom` |
| `/login`, `/signup`, `/pending` | Public. Sign-in, sign-up and "waiting for activation" (ticket 21) | Forms | `validateSignUp` |
| `/account/password` | `requireSignedIn()` (the one page a user who must change a reset password can open); change own password (ticket 22) | Form | `validatePasswordChange` |
| `/admin/users` | `requireAdmin()`, `listAccounts()`; list and manage accounts (ticket 22) | Row actions | `buildAccountRows`; Server Actions for activate, disable, re-enable, make/remove admin, password reset |
| `/admin/content` | `requireAdmin()`, `getSiteText()`, `getFigureRows()`, `getContentList()` (ticket 40) | A table of the five texts and two figures: current value, version and last change, each linking to its form | None |
| `/admin/content/[key]` | `requireAdmin()`, `getContentForEdit(key)`; not found for a key not on the list (ticket 40) | `ContentEditor`: the text form (a text area with its rules and a character count) or the figure form (lots fixed, an area field per row), History with Undo on the latest entry | `checkWording`, `checkFigureEdit`; Server Actions `saveText`, `undoText`, `saveFigureRows`, `undoFigureChange` |
| `/admin/changes` | `requireAdmin()`, `getRecentChanges(filters)`, `getChangeEditors()` (ticket 41); the filters from the URL (`parseChangesFilters`) | `ChangesFilterForm` (a GET form: Kind, Person, From, To), `ChangesList` (a table from 640 px, cards below) and `ChangesPager` | None: it only reads |
| `/admin/parcels` | `requireAdmin()`, `getParcelList("active")`, or `getParcelList("archived")` with `?show=archived` (ticket 39) | `ParcelList`: Edit links (active) or Restore (archived), with an announced outcome | Server Action `restore` |
| `/admin/parcels/new` | `requireAdmin()`; reads nothing (ticket 39) | `NewParcelForm`: State, then the Facts fields | `validateNewParcelForm`; Server Action `addParcel` |
| `/admin/parcels/[id]/edit` | `requireAdmin()`, `getParcelForEdit(id)`; not found for an unknown or archived parcel (tickets 37–39) | `ParcelEditor`: Facts and Options and evidence tabs, Revert, Archive, History | `validateFactsEdit`, `validateOptionsEdit`, `recommendParcel`, `compareOutcomes`; Server Actions `saveFacts`, `saveOptions`, `undoChange`, `revertParcel`, `archive`. *Ticket 45:* a Climate screening tab (`?tab=screening`, `ScreeningEditor`), with `validateScreeningEdit` and the Server Action `saveScreening`. *Ticket 46:* likely emissions and climate resilience benefits on each option of the Options and evidence tab. *Ticket 47:* **Green or interim use** on each option of the same tab |
| `/admin/ministries` | `requireAdmin()`, `getParcels()` (tickets 24, 31) | `LandByMinistry`: ministry search, state filter, hectares/parcels toggle, sortable table with 100% utilisation bars and a share column, total row last | `summariseByMinistry`, `parseMinistryView`, `ministryRowsShown`, `utilisationSplit` |
| `/states` | `requireUser()`, `getParcels()` (tickets 25, 31), and the figures' rows and notes (`getFigureRows()`, `getSiteText()`, ticket 40); renders `KlIdleFigureCard` below the island (ticket 33), then `PtpIdleFigureCard` (ticket 34) | `IdleByState`: state search, ministry filter, "Hide states with none", sortable table with stacked idle and underutilised bars, Malaysia total row last | `summariseStateTable` (`summariseIdleByState` plus every parcel), `parseStateView`, `stateRowsShown`, `stateBarScale`; `figureTotals`, `figureRows`; `ptpFigureTotals`, `ptpFigureRows` |
| `/find?q=` | `requireUser()`, `getParcels()`, then `redirect()`; renders nothing (ticket 27) | None | `findParcelHref` |

Every route in this table except the three public ones calls `requireUser()` or `requireAdmin()` before it reads any data (§10.6). `/method` reads no data and is protected by the proxy. *Changed 7 Dec 2026 (ticket 40):* `/method` reads `site_text` and calls `requireUser()` like the rest. Phase 6 adds `/admin/parcels`, `/admin/parcels/new`, `/admin/parcels/[id]/edit`, `/admin/parcels/[id]/report`, `/admin/content` and `/admin/changes` (admin only), and `/documents/[id]/[version]` (any signed-in user); see §10.7–§10.10.

**App shell (ticket 27, D23).** The root layout renders the synthetic-data banner, the top bar and, for a signed-in user, the sidebar, then the page and the footer. The layout builds the sidebar's groups on the server with `buildNavGroups(isAdmin, counts)`: **Portfolio** (Overview, By state, Land register), **Follow-up** (Action tracker), **Reference** (Method and limits), and, for administrators only, **Administration** (Accounts, Parcels from ticket 39, Land by ministry, Content from ticket 40). For anyone else the Administration group is never built, so it is never in their HTML. The counts come from `getNavCounts()`, two small count queries: the parcel count on Land register and, for administrators only, the number of accounts waiting for activation on Accounts. If the counts fail, the sidebar is shown without them. The current page is marked with `aria-current="page"`; a parcel's assessment and scenarios mark Land register. A user who must change a reset password, and anyone signed out, gets no sidebar and no search.

- **1200 px and up:** a 248 px sidebar with group titles, labels and counts.
- **960–1199 px:** a 72 px icon-only sidebar. Each link keeps its label as its accessible name and shows it as a tooltip on hover and keyboard focus. The tooltip touches its link, so the pointer can move onto it, and Esc hides it until focus or the pointer moves to another item (WCAG 1.4.13).
- **Below 960 px:** the top bar has a **Menu** button (`aria-expanded`) that opens a drawer: "Find a parcel" first, then the same groups, then the user and "Sign out". Focus moves to the search, Tab stays inside the top bar and drawer, the rest of the page is `inert`, and Esc, Close or a tap outside closes it and returns focus to the button. Following a link or searching closes it.

**"Find a parcel"** is a GET form to `/find`. A parcel matches when the text is part of its ID, district or ministry code (as the register's own search), or is its state's full name, ignoring case. An exact parcel ID, or a single match, goes to that parcel's assessment; a state's name with several parcels goes to `/land?state=…`; anything else, including no match, goes to `/land?q=…`, which shows the register's empty state when nothing matches. So the register always shows exactly the parcels the search found (`tests/find-parcel.test.ts` checks this against the real data).

**Kuala Lumpur idle-land figure, for learning only (ticket 33, D24).** `KL_IDLE_FIGURE` in `lib/config/kl-idle-figure.ts` holds the number of idle federal lots in W.P. Kuala Lumpur and their area in square metres, one row per ministry. Its source is JKPTG WPKL, Unit Tanah Persekutuan, *Senarai Tanah Terbiar di Wilayah Persekutuan Kuala Lumpur* (undated; latest title registration 21 Jan 2025). Totals and hectares are computed, never stored. `/states` shows it in full (`KlIdleFigureCard`, `id="kl-idle"`), below the synthetic table and outside its filters. The Overview shows a one-line summary linking there, and `/method` names the source. Every place marks it with a "For learning only" pill, says "For learning purposes only, not for official use", and says it is not added to the synthetic figures. At the owner's request the figure is never called official: the word appears only in that disclaimer. *From ticket 40 (D28):* its rows are held in `learning_figure_rows`, seeded from this constant, and an administrator may change a row's area (§10.8); its source stays in code, and its note under the table on `/states` is the `site_text` key `figure.kl.note`.

**PTP idle-land figure, for learning only (ticket 34, D24).** `PTP_IDLE_FIGURE` in `lib/config/ptp-idle-figure.ts` holds the number of idle federal lots held by Pesuruhjaya Tanah Persekutuan (PTP) and their area in hectares, one row per state, using the names in `lib/config/geography.ts`. Its source is the owner's MyLand extract, *Senarai Tanah Milik Persekutuan Mengikut Kementerian* for PTP (status as at 24 Apr 2026; latest title registration among the counted lots 21 Apr 2021). Of the 60 lots listed, a lot counts as idle when its note says there is no federal development plan for it ("TIADA URUSAN"); the 2 rented lots ("ADA URUSAN PENYEWAAN") are left out, giving 58 lots and 234.68 ha in 13 states and federal territories. Totals and shares are computed, never stored. `/states` shows it in full (`PtpIdleFigureCard`, `id="ptp-idle"`) after the Kuala Lumpur card, outside the filters; the Overview shows a one-line summary linking there, and `/method` names the source and the counting rule. It is marked and worded exactly like the Kuala Lumpur figure. Its 4 lots in W.P. Kuala Lumpur come from a different list and are never added to the Kuala Lumpur figure (11 lots, 41.65 ha); the card says so. *From ticket 40 (D28):* its rows are held in `learning_figure_rows` and its note is `figure.ptp.note`, as for the Kuala Lumpur figure.

**Estimated lots, for learning only (ticket 36, D25).** The 69 idle lots behind the two figures are parcels `DL-<state>-041` to `-109` in `data/parcels.json`, after the 40 synthetic parcels, each marked `estimateOf: "kl_idle_figure"` or `"ptp_idle_figure"`. A lot's area is an equal share of its figure row (a Kuala Lumpur ministry, or a PTP state), to six decimal places of a hectare with the rounding on the row's last lot; PTP lots are placed under NRES, because the stored figure has no ministry. District is "Not recorded"; title, costs and location are null; the one evidence record says which figure it came from; and its two options (retain and repurpose) have every Gate 1 check `unknown` and every rating null, so the engine suggests **Further review** for each, with no invented pathway. They appear on every screen like any parcel. The register's rows and cards, the selected-parcel panel and the assessment page mark each with an "Estimated, for learning only" pill (`EstimatePill`), and the panel and page add `estimateNote()`. Counts in page text come from `describeParcels()` ("40 synthetic parcels and 69 estimated lots"). They have no location, so they add to their state's counts and shading on the map but have no marker. The figure cards keep their own totals and say their lots are listed in the register. Hectare sums are rounded to six places (`roundArea`), not two, so the shares add up exactly.

**Page header.** Every page starts with `PageHeader`: a breadcrumb (group › page, such as "Portfolio › Land register › DL-SEL-001"), one `<h1>`, a one-line purpose, an optional smaller line (such as the scoring version) and at most one primary action. The heading's column shrinks (its purpose line wraps) before the action drops below it (ticket 32). Content is at most 1100 px wide.

**By state and Land by ministry (ticket 31; artboards 5 and 6).** Both pages keep their whole view in the URL (D3): `/states` takes `ministry`, `q` (part of a state's name), `hide=empty` and `sort`/`dir`; `/admin/ministries` takes `state`, `q` (part of a ministry's code, English or Malay name), `unit=parcels` and `sort`/`dir`. Defaults are left out of the URL, and unknown values give the default (`parseStateView`, `parseMinistryView`). Only the drop-down filters the parcels that are summarised; the search and the switch choose which rows are listed, so the total row, always last whatever the sort, stays the total for the filter and reconciles with `summarisePortfolio` (unit tests). By state shows three tiles (idle, underutilised, utilisation not recorded) and a table whose idle and underutilised figures link to the register; its stacked bars are drawn against the largest state for the ministry chosen (`stateBarScale`), so searching never rescales them. Land by ministry, marked "Administrators only", shows each ministry's parcels (linking to the register), hectares, a 100% bar split by utilisation in hectares or parcels with the split in text (letters keyed below the table, full words for screen readers), and its share. Every bar is decorative: its value is always in text beside it. Below 640 px the tables scroll sideways inside a labelled region with the first column fixed, and the caption is shown above the scrolling area.

### 10.3 Portfolio aggregation (`lib/portfolio.ts`)
`summarisePortfolio(parcels, filters)` returns:

- `parcelCount`, `totalAreaHa`
- `annualHoldingCost: { totalMyr, knownCount, missingCount }`. The missing count is always shown ("RM x across 9 of 11 parcels; 2 not recorded").
- `readinessCount`: parcels whose outcome is not `further_review`
- `pathwayBreakdown: Record<Pathway | 'further_review', number>`, which always sums to `parcelCount` (tested)
- `riskFlags`: counts by `ReviewFlag`, plus parcels with `restricted` or `verification_required` options, and `gate1IssueParcels`, the parcels with either (a parcel with both counts once)

The Overview runs the engine on the server and passes one small serialisable row per parcel (`buildOverviewParcels` in `lib/overview.ts`) to the client, which filters the rows and summarises them with `summariseRows`, the same function `summarisePortfolio` uses. Risk-flag sentences (`riskItems`, shown in the land register) are built from each parcel's engine result and the data's own reason strings.

**Overview redesign (ticket 29; artboards 1 and 2).** The page has, in order: the page header with the State, Ministry and Utilisation filters beside it (compact drop-downs in one row with the "Showing N of M parcels" count below, so they fit beside the heading at 1280 px, ticket 32; behind a **Filters** button below 640 px; a `?q=` search from a link still applies); four key figures; **Next steps to review**; the state map (§10.5); and the suggested-pathway bars beside **Utilisation by area** and its table. Every part reads the same filtered rows, so they change together, and every figure is computed (`tests/overview.test.ts` checks each against `summarisePortfolio` and `summariseIdleByState` for every filter). The process stepper, the risk-flags list and the "by state" tile were removed to match the artboards.

- **Key figures** (`overviewFigures`, `keyFigures`): parcels and hectares (and how many states); idle plus underutilised hectares, split into idle and underutilised in a bar and in text (`summariseIdleByState`); parcels with an option suggested for review (`readinessCount`) out of those shown, and how many need further review (the two always add up to the parcels shown); and the annual holding cost with its denominator ("Indicative · across 37 of 40 parcels; 3 not recorded"). Below 640 px each tile uses a shorter label and note.
- **Next steps to review** (`nextSteps`), the four prompts approved on the canvas, each counted by its own pure function: parcels with no option eligible at Gate 1 (`countNoEligibleOption`, the engine's `no_eligible_options` flag); parcels missing evidence (`countMissingEvidence`, `missing_evidence`); the two states holding the most idle plus underutilised hectares (`topIdleStates`, from `summariseIdleByState`; fewer when fewer states have any); and parcels whose action tracker row has a next step (`countOpenNextSteps`). The first two link to the land register with the page's filters plus a **review filter** (`?review=no_eligible_options` or `?review=missing_evidence`, in `lib/filters.ts`), so the register lists exactly the parcels counted; the register shows it as a chip with a link that removes it. The register takes one review filter, so while the page is filtered by one, the other prompt has no link. The states prompt links to `/states` (keeping the ministry) and the last to `/actions`. A prompt with nothing to show has no link.
- **Open next steps.** The tracker has no closed status, so "open" means every tracker row for the parcels shown that records a next action: the server merges each parcel's default row with the saved rows (`mergeActions`, as the tracker does) and passes `hasNextStep` per parcel. Validation requires a next action, so today this is every parcel shown.
- **Utilisation by area** (`utilisationByArea`): parcels, hectares and share of the area for each observed utilisation, as one split bar and a table (shown at every width).

All figures come from the filtered parcel data loaded from the database. None are copied from slides or national statistics.

### 10.4 Action tracker (`lib/actions.ts`, `lib/db/actions.ts`, `app/actions/actions.ts`)
- **Defaults** are computed, not stored: `buildDefaultActions(parcels)` (pure) builds one row per parcel for the suggested option (or the `further_review` next step), holding the simulated `responsibleAgency`, `nextAction`, `approvalStatus` (`not_started | in_consultation | pending_approval | on_hold`; there is deliberately **no** "approved"), `dueDate` and `reviewTrigger`.
- **Saved edits**: when a user saves a row, the full edited row is stored in `action_rows`. The page shows `mergeActions(defaults, savedRows)`: a saved row replaces the default for its parcel. Parcels with no saved row show the default.
- **Saving** (`updateAction` Server Action): `updateActionRow(input)` in `lib/db/actions.ts` validates the untrusted input with `validateActionEdit` itself, so nothing reaches the database unchecked → in one transaction, writes `action_rows` and an `action_history` entry → the Server Action refreshes `/actions`. Invalid input returns field-level error messages to the form, and nothing is saved.
- **Result**: `updateActionRow` returns `{ ok: true, row }`, or `{ ok: false, reason: 'invalid', errors }` (field-level messages), or `{ ok: false, reason: 'conflict', errors: { form } }`. A parcel removed by a re-seed during the save is reported as an `invalid` `parcelId`.
- **History entries**: an `update` entry stores the saved `ActionRow` (camelCase, as the app sees it) in `after`, and the previous saved row in `before`, or `null` when the edit started from a default. A `reset` entry has no parcel, `before` or `after`.
- **Conflicts**: every row carries a `version`. A default row is version 0; the first save stores version 1, and each later save adds 1. A save sends the version it was edited from; if someone else saved the row in the meantime, the save is rejected with "This row was changed by someone else. Reload to see the latest version." The check is part of the write statement itself (`INSERT … ON CONFLICT DO NOTHING` from version 0, `UPDATE … WHERE version = $n` otherwise), so two saves from the same version can never both succeed. A save from before a reset is also a conflict. Edits are never silently overwritten.
- **Reset** (`resetActions` Server Action) deletes all rows in `action_rows`, which restores every default, and logs one `reset` entry in `action_history`. The button asks for confirmation first, because the reset affects everyone using the demo.
- **Named change log** (ticket 22): every `update` and `reset` entry records the signed-in user in `changed_by`. `getActionChanges()` reads the latest `update` entry of each saved row with the editor's name, and the tracker shows "Last changed by <name>, <date>" (Malaysian date) on edited rows. Entries from before ticket 22, or by a deleted account, show "editor not recorded".
- **Optimistic UI**: the table shows the edit immediately and rolls back with an error message if the save fails.
- **Shared, not private**: edits are saved centrally and **everyone signed in sees them**, with who last changed each row. The page says so, and says the log is a change log, not an official record.

### 10.5 State map (ticket 28, D21)
*Replaces the MVP's schematic map (D9).* The Overview's map, `StateMap` (`components/map/state-map.tsx`, a client component), draws Malaysia's 13 states and 3 federal territories as SVG from simplified outlines bundled with the app. It is **illustrative**: its caption says "Illustrative map, not an authoritative boundary or cadastral map" and names the source, and the parcel positions are synthetic. It has no tiles, keys or requests to any other site, so the CSP (`default-src 'self'`) is unchanged.

- **Boundary data.** `lib/geo/malaysia-states.json` (about 9 KB) holds Natural Earth 1:10m admin-1 v5.1.2 (public domain), cut to Malaysia, with islands under 40 km² dropped and simplified with mapshaper to 10% of its points. `lib/geo/SOURCE.md` records the source file, its SHA-256, the licence and every simplification step. `npm run geo:build -- <source file>` (`scripts/build-geo.ts`) rebuilds it, and `--check` fails if a fresh build differs from the bundled file. States are named by their ISO 3166-2 code exactly as `lib/config/geography.ts` names them, and `tests/geo.test.ts` fails if any of the 16 is missing or extra. mapshaper is a development dependency only.
- **Projection** (`lib/map.ts`, pure). One linear longitude–latitude projection at 52 SVG units per degree draws the peninsula and Borneo side by side on the same scale; 4.1° of the South China Sea between them is cut out (`SEA_GAP_CUT`), and a band of sea is added to the west for the territory callouts. Every point inside `MALAYSIA_BOUNDS` lands inside the drawing. The same projection places the outlines (`projectStates`) and the parcel markers (`projectParcels`).
- **Figures.** `buildStateMapRows(parcels)` returns one row per state from `summariseIdleByState` (§10.2) unchanged, plus every parcel's count and area. The shading, each state's accessible name, the side panel and the table view all read these rows, so they cannot disagree. The parcels are the page's filtered list: the map follows the URL filters (D3).
- **Shading.** Each state is shaded by idle plus underutilised hectares **by default**, or by their parcel count, in five classes from `MAP_SCALE` (§11). The class limits are config (`MAP_CLASS_LIMITS` in `lib/config/map.ts`: under 5, 5 to under 10, 10 to under 20 and 20 ha or more; 1, 2, 3 and 4 or more parcels; class 0 is none). A legend lists each class.
- **Selecting a state.** Each state is an SVG `role="button"` with a full accessible name ("Johor: 26.6 hectares idle or underutilised. Idle: 1 parcel, 1.6 hectares. Underutilised: …"). A click, a tap, or Tab then Enter or Space selects it; a second click clears it. Hovering or focusing shows a tooltip with its figures but does not select (owner, 5 Dec 2026). Kuala Lumpur, Putrajaya and Labuan are too small to click, so each has a callout bubble, which is its button. The selected state is outlined in amber over a navy halo (§11). The panel beside the map shows its idle and underutilised parcels and hectares, every parcel in it, and links to the land register filtered to it (keeping the page's other filters) and to the summary by state. Its heading and figures are in a polite live region. Selecting a state never changes the URL. When the URL filters to one state, that state is selected; choosing another overrides it until the filter changes.
- **Moving around.** Zoom buttons, pan buttons, drag to pan (mouse or touch; a press that moves under 5 px stays a click), and region buttons for All of Malaysia, Peninsular and Sabah and Sarawak. Views are pure helpers (`regionView`, `zoomView`, `panView`, `moveView`) that keep the view's centre over the drawing and the zoom between 1× and 8×. Below 640 px the map starts on Peninsular and its zoom and pan buttons sit in a toolbar under it; from 640 px it starts on All, with the buttons on the map. There is no mouse-wheel zoom, so scrolling the page never gets caught by the map.
- **Markers.** One shape per utilisation (circle idle, diamond underutilised, square utilised, triangle unknown), so colour is never the only cue, keyed below the map. Each has a white ring inside a navy halo, so one of the two reaches 3:1 against every shade (`tests/palette.test.ts`). Markers keep their size on screen at any zoom and are pushed apart when they overlap (`spreadPoints`, recalculated at each zoom, so they move back towards their positions as the map zooms in). A marker is a button that opens a summary card (a non-modal dialog: focus moves to its close button, Esc closes it and returns focus to the marker) with the parcel's place, ministry, utilisation, area and outcome, and a link to its assessment. The card sits under the map, so it never hides the map or its buttons. "Show parcels" hides the markers. Parcels with `location: null` have no marker and are listed under the map as "location not recorded"; they still count in every figure.
- **"View as table".** A toggle button swaps the drawing for a table with the same figures per state and a Malaysia total row: the map's text alternative. Its state names are buttons that select the state too.

### 10.6 Accounts and sign-in (tickets 21–22, D18)
- **Two layers.** `proxy.ts` makes an *optimistic* check on every request: no `dland_session` cookie means a redirect to `/login?next=…`, except for `/login`, `/signup`, `/pending` and static files. It never queries the database. The *real* check is in `lib/auth/session.ts`: `requireUser()` and `requireAdmin()` look up the session in the database and are called first in every data page and every Server Action. The proxy alone is never relied on.
- **Accounts.** Sign-up creates a `pending` account with the `user` role. Only an administrator can activate it (§10.2, `/admin/users`). The UI says "activate" and "active", never "approved" (§11). A `disabled` account can't sign in, and disabling one deletes its sessions.
- **Roles.** `user` sees every screen except `/admin/*`. `admin` also manages accounts and sees the ministry summary. A non-admin gets the not-found page for admin routes, so they are not advertised, and the "Admin" link appears only for admins. There is always at least one active admin.
- **Account administration** (`/admin/users`, ticket 22). Each change is its own Server Action that calls `requireAdmin()` first. The rules are one pure function, `accountRefusal` in `lib/user-admin.ts`, which decides both which buttons the page shows and, again, whether `changeAccount()` (`lib/db/user-admin.ts`) applies the change: activate a pending account; disable a pending or active one (its sessions are deleted at once); re-enable a disabled one; make an active user an admin or remove an admin's role; reset an active account's password. An admin can't disable themselves, remove their own role or reset their own password there. `changeAccount()` locks every active admin's row and then the target's, in that order, in one transaction, so two admins can't demote or disable each other at the same moment and leave none.
- **Passwords** are hashed with `scrypt` from `node:crypto` (random salt per user), 12–128 characters. There is no reset by email: an admin issues a one-time temporary password (`generateTemporaryPassword`: four groups of five easy-to-read characters, about 93 bits), shown to the admin once and stored only as a hash. The reset ends the user's sessions and sets `must_change_password`. While it is set, `requireUser()` (and so `requireAdmin()`) redirects every page and Server Action to `/account/password`, the one page that uses `requireSignedIn()` instead, and the header hides the navigation.
- **Changing a password** (`/account/password`, any signed-in user): the current password, a new one that follows the sign-up rules and differs from it, and a confirmation (`validatePasswordChange`). The new hash is stored only if the stored hash has not changed meanwhile (for example, a reset), `must_change_password` is cleared, and every other session of the user is ended; the current one stays signed in.
- **Sessions** are random 32-byte tokens in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie; only their SHA-256 hash is stored. They last 12 hours. Sign-out deletes the session row.
- **Login failures** all give one generic message, take about the same time whether or not the email exists, and lock the account for 15 minutes after 5 failures in a row.
- **First admin:** `npm run user:create-admin` (owner connection, password read from a hidden prompt). `db:reset` drops all accounts, so it must be run again after a reset.
- **Server Actions** are protected by Next.js's built-in origin check against cross-site form posts, and each one checks the session itself.

### 10.7 Editing parcels (tickets 37–39 and 41, D27)
Administrators only. Every page and Server Action here calls `requireAdmin()` first; a user sees no edit controls and gets the not-found page for edit routes.

- **Where.** An **Edit** button on the assessment page header opens `/admin/parcels/[id]/edit`, with tabs for **Facts** (ticket 37: district, ministry, area, utilisation, title status, costs and value, location; the state is shown but fixed, because it is part of the parcel's ID) and **Options and evidence** (ticket 38: each option's pathway, Gate 1 checks with reasons and cited evidence, the five ratings with reasons, costs, funding, risks, agencies, approvals, next action and review date; the parcel's evidence list). `/admin/parcels/new` adds a parcel (ticket 39). Each tab shows the parcel's **History** (its `change_log` entries, newest first).
- **One write path.** `saveParcelEdit(id, draft, version, userId)` in `lib/db/parcel-edits.ts`, called by the Server Actions: in one transaction it locks the parcel row, checks `version`, runs `validateParcelEdit` (§9.4), replaces that parcel's rows in the parcel tables (the same per-table writes the seed uses, for one parcel), adds 1 to `version`, and appends a `change_log` entry with the whole parcel before and after and a generated `summary`. It returns `{ ok: true }`, `{ ok: false, reason: 'invalid', errors }` (field-level messages) or `{ ok: false, reason: 'conflict' }` ("This parcel was changed by someone else. Reload to see the latest version."). Nothing is ever written partly.
- **Outcome preview (ticket 38).** The engine is pure, so the edit page runs `recommendParcel` on the draft in the browser as the administrator types, and shows the current outcome beside the draft's: each option's Gate 1 status and Gate 2 score and band, and the parcel's suggested pathway or further review, with what changed highlighted in words, not colour alone. The server runs the engine again after saving; the preview is never stored (D13).
- **Undo.** Each history entry for a parcel has **Undo** while it is that parcel's latest entry: it saves the entry's `before` as a new edit (event `undo`, `undoes` set), through the same write path, so undo is itself in the history and can be undone. An older entry cannot be undone on its own, because later edits were made on top of it; the page says so.
- **Revert to original.** Saves the parcel's `parcel_originals` copy as a new edit (event `revert`), after a confirmation. Parcels added in the app have no original and show **Archive** instead.
- **Add (ticket 39).** A new parcel gets the next free ID for its state (`DL-<state code>-<nnn>`, generated on the server inside the transaction), one `retain` option and the six Gate 1 checks set to `unknown`, ready to edit. It is synthetic like every parcel, never an estimated lot (`estimateOf` absent).
- **Archive and restore (ticket 39).** Archiving sets `archived_at` after a confirmation that names the parcel's saved action tracker row, if any. `getParcels()` and `getParcel()` leave archived parcels out by default, so every screen, total, count and map shading drops them; the action tracker keeps their saved rows but does not show them. `/admin/parcels?show=archived` lists archived parcels with **Restore**. Archived and restored are both `change_log` events.
- **As built in ticket 39.** Decisions taken with the owner: **any parcel** can be archived (synthetic, estimated or added in the app); the Add form asks for the **state and every fact**; **Archive and Restore undo each other**, so adding, archiving and restoring have no Undo (`canUndo`), and a parcel added by mistake is archived; an archived parcel's pages are **not found for everyone**, administrators included.
  - **Where.** **Administration → Parcels** (`/admin/parcels`) lists the active parcels (ID, state, ministry, district, area, whether it is an estimated lot or added in the app, and the last change with who and when), each linking to its edit page, with **Add parcel**. **Archived** (`?show=archived`) lists archived ones with when and by whom, and **Restore**. The views are links, so they work by keyboard and can be bookmarked.
  - **Add.** `/admin/parcels/new` shows a State choice and the Facts fields (shared with the edit page: `FactsFormFields`). `validateNewParcelForm` checks the state and then runs `validateFactsEdit` unchanged, so the rules are ticket 37's, with the location inside the chosen state. `createParcel(input, userId)`, in one transaction: validates; takes a transaction-scoped advisory lock (`pg_advisory_xact_lock`, which needs no table privilege) so two adds cannot pick the same ID; works out the next free ID with `nextParcelId` over every parcel in the state, archived ones too, so an ID is never reused (one more than the highest number, three digits, refused past 999); builds the parcel with `newParcel` and checks it with `validateParcelEdit`; inserts it (only the columns the app role may insert) and its rows (`toRows`, `insertTable`); and appends a `create` entry (`before` null). The page then opens its edit page on Options and evidence with `?added=1`, which shows a "Parcel … added" note. Its Revert part says it has no original and can be archived instead.
  - **Archive and restore.** `archiveParcel(id, version, userId)` and `restoreParcel(id, version, userId)` lock the parcel row, check the version, refuse archiving an archived parcel or restoring an active one, set or clear `archived_at` and `archived_by` with 1 added to `version`, and append an `archive` or `restore` entry with the whole parcel as `before` and `after`. The edit page's **Archive parcel** part (every parcel) asks for confirmation, naming the saved action tracker row if there is one, and then opens the Archived view with `&archived=<id>`, which says so: the Server Action does not refresh the edit page, since an archived parcel's edit page is not found. Every other write (`saveParcelEdit`, undo, revert) and `getParcelForEdit` treat an archived parcel as not found.
  - **The action tracker.** An archived parcel's saved row stays in `action_rows` but is not shown (the tracker lists rows for the parcels `getParcels()` returns), a save to it is refused as for an unknown parcel (`FOR SHARE` on the parcel row, so a save and an archive wait for each other), and **Reset** leaves it alone, so it comes back as it was on restore.
- **As built in ticket 37.** Only the Facts part exists so far, on one page with Revert and History below it, without tabs. Its write path is three functions in `lib/db/parcel-edits.ts`: `saveParcelFacts(id, input, userId)`, `undoLatestChange(id, entryId, userId)` and `revertToOriginal(id, version, userId)`. Each locks the parcel row (`FOR UPDATE`), checks `version`, validates with `validateFactsEdit` and `validateParcelEdit` (`lib/parcel-edit.ts`), updates only the fact columns (the app role has `UPDATE` on those columns and nothing else in `parcels`), adds 1 to `version`, and appends a `change_log` entry, all in one transaction. A save that changes nothing is refused ("Nothing to save"). An estimated lot's facts are locked (D25), so its edit page shows no Facts form. Undo is offered only on the latest entry, and only while the parcel still matches that entry's `after`. Coordinates must be rounded to one decimal place and fall inside the parcel's state (`isInsideState`, the outlines in §10.5). *Changed in ticket 38:* these functions now write through `saveParcelEdit`; see the next item.
- **As built in ticket 38.** The edit page has two tabs (three from ticket 45, §10.11), **Facts** and **Options and evidence**, as links that put the tab in the URL (`?tab=options`); Revert and History sit below both. An estimated lot opens on Options and evidence, and its Facts tab still says its facts are fixed (D25). From ticket 46 each option also has **Likely emissions** and **Climate resilience benefits** (§10.11), saved by the same form; the outcome preview shows no change for them. From ticket 47 each option has a **Green or interim use** choice too, starting at **None** (§10.11).
  - **One write path, as described above.** `saveParcelEdit(id, draft, version, userId)` locks the parcel row, checks `version`, runs `validateParcelEdit`, refuses a draft that changes nothing, then writes the fact columns (adding 1 to `version` in the same `UPDATE … WHERE version = $n`), deletes the parcel's evidence and options (their checks, ratings and citations go by cascade) and inserts them again from the draft with `toRows` and `insertTable` (`lib/parcel-rows.ts`, the same code the seed uses), and appends one `update` entry with the whole parcel before and after. `saveParcelFacts` and `saveParcelOptions` validate their own form against the parcel as stored and hand it on; undo and revert write through the same function. Undo's check that the parcel still matches the entry, and "already matches its original", compare the whole parcel. Outcomes are `ok`, `invalid`, `conflict`, `refused` and `not_found`.
  - **What the Options and evidence form edits.** The evidence list (add, edit, remove: description, source, "as of"); each option's pathway, costs (the annual net cost may be negative), funding, lead agency, next action, review date and its four lists (one item per line); each Gate 1 check's status, reason and cited evidence; each rating's value (0–5 or Unknown), reason and cited evidence; and adding or removing options. The six Gate 1 criteria are fixed per option, by position (`GATE1_CRITERIA`), and cannot be renamed, added or removed. New evidence IDs (`E<n>`, the next free number, never reusing one removed in the same save) and option IDs (`<parcel id>-<pathway>`, then `-2`, `-3` …) are generated in `validateOptionsEdit`, never typed. While the form is open, citations name evidence by a form key, so a check can cite an item added in the same save. Limits: 500 characters per text, 20 items per list, 6 options and 30 evidence items per parcel.
  - **Refused.** Removing evidence that a check or rating, a screening finding (ticket 45) or an emissions estimate (ticket 46) still cites (the citation shows the error), removing the last option, a changed option ID, changed criteria, and anything `validateParcels()` refuses. Saved action tracker rows belong to the parcel, not to an option, so an options edit leaves them alone; a parcel without a saved row shows a default worked out from the new outcome.
  - **Outcome preview.** The form checks itself with the same `validateOptionsEdit` the server runs, on every edit, so each field shows its message beside it. When the draft is valid, the browser runs `recommendParcel` on it and on the stored parcel, and `compareOutcomes` says in words what changed: each option's Gate 1 status and Gate 2 score and band, and the parcel's outcome with its flags and suggested option ("Gate 1: Verification required → Eligible"). An invalid draft shows "Fix the highlighted fields to see the outcome" instead of a guess. The preview sits beside the form at 1280 px and above Save at 360 px. A visually hidden polite live region announces a one-line summary, debounced by 400 ms. Nothing in the preview is stored (D13).
- **Recent changes (ticket 41).** `/admin/changes`, in the Administration group: every `change_log` entry and every `action_history` entry, newest first, with who, when, what (the `summary`) and a link to the thing changed; filters for kind of change, person and date range, kept in the URL (D3); 50 per page. It reads only; undo stays on each parcel's own history. Account changes (ticket 22) are not logged and stay out (§17).
- **As built in ticket 41.** Decisions taken with the owner (8 Dec 2026): a **figure edit is one entry**, with the estimated lots it re-shared folded under it; **action tracker entries get their summary on read**, so there is no migration; and the **kinds** are Parcels, Figures, Wording and Action tracker.
  - **Where.** **Administration → Recent changes** (`/admin/changes`). The parcel edit page's and the content pages' History each link to it ("See all recent changes"). Each entry shows when (Malaysian date and time), who ("Editor not recorded" for a deleted account or an entry from before ticket 22), the kind and event, what it changed, linked, and the summary. A parcel links to its edit page, an archived one to the Archived view, and one that no longer exists has no link. A figure or text links to its content form, and a tracker entry to `/actions`. 50 entries to a page, with Previous and Next.
  - **Filters** (D3): a GET form, so it works without JavaScript and every view is a URL: `kind` (`parcel`, `figure`, `site_text`, `action`), `by` (a user ID, or `none` for "editor not recorded"), `from` and `to` (Malaysian days, both included), and `page`. `parseChangesFilters` (`lib/recent-changes.ts`, pure) drops anything it does not understand (an unknown kind, a person that is not a user ID, an impossible date, From after To, a page that is not a whole number from 1, a repeated parameter), and the page names what it ignored. `changesFilterHref` builds the links, and any filter change goes back to page 1.
  - **Reading** (`lib/db/recent-changes.ts`). `getRecentChanges(filters)` reads, in one read-only snapshot, the count and one page of a `UNION ALL` of `change_log` and `action_history`, ordered by `changed_at DESC`, then `change_log` before the tracker, then `id DESC`, so pages never repeat or skip entries that share a time. `getChangeEditors()` lists everyone in either log for the Person filter; two people with the same name are told apart by email. `dland_app` already has `SELECT` on both logs and on `users`, so there is no migration and no new grant.
  - **A figure edit is one entry.** A figure save writes one parcel entry per estimated lot it re-shares and then the figure entry, in one transaction (§10.8). They share the transaction's time to the microsecond (`now()`) and the editor, and nothing else links them. So an estimated lot's parcel entry with the same time and editor as a figure entry is folded under it, behind "and N estimated lots re-shared": `foldFigureLots` on the page, and the same rule in SQL, so the lot entries count once, with their figure, toward the page and the total. With the Parcels filter they are listed on their own; with the Figures filter they stay folded.
  - **Documents (ticket 42).** A fifth kind, **Documents** (`kind=document`), lists uploads, new versions, archives and restores. A document entry links to its parcel's Documents section (`/assessment/<id>#documents`), to the Archived view if the parcel is archived, or nowhere if it is gone; its parcel and title come from the entry's `after`.
  - **Land reports (ticket 43).** A sixth kind, **Land reports** (`kind=report`): parcel entries with the event `report`, tagged "Land report" with the event "Submitted". The SQL reads such an entry's kind as `report`, so the **Parcels** kind keeps every other parcel entry and no longer lists reports. A report entry links to its parcel's report page (`/admin/parcels/<id>/report`), the Archived view, or nowhere. On the parcel's own History a report is labelled **Land report** and has Undo while it is the latest entry (`canUndo('report')`).
  - **Action tracker summaries.** `action_history` has no `summary` column, so `describeActionChange(event, before, after)` writes one on read: the status and due date with their labels ("Status: Not started → In consultation; Due date: Not recorded → 15 Jan 2027"); the free-text fields (next action, responsible agency, review trigger) named but not quoted ("Next action changed"); a first save as "First edit saved: …"; and a reset as "Action tracker reset: every saved row back to its default".

### 10.8 Editing figures and wording (ticket 40, D28)
- **What can be edited.** The two learning figures' rows (lots and area per ministry or state), and the `site_text` keys: the banner's second sentence, each figure card's note, and the Method page's prose (sources, limitations, human oversight). **Not editable:** the banner's first sentence, `SCORING_CONFIG` (weights, gates, bands, trade-off rule) and anything the Method page renders from it, and the list of keys itself.
- **Where.** `/admin/content`, one form per key or figure, each with its version, last editor and history, and **Undo** for the latest change, as for parcels.
- **Wording checks** (`checkWording(key, text)` in `lib/wording.ts`, pure): plain text only (no HTML or Markdown, rendered as text), no NUL, a length limit per key; none of the words in `lib/config/wording.ts`, matched as whole words; per-key required phrases: the banner's second sentence and every figure text must contain "for learning purposes only" or "for learning only" and use "official" only in "not for official use" (the Phase 4 rule). A save that fails gives the exact reason beside the field and saves nothing.
- **Figure edits and the estimated lots (D25).** Each figure row's estimated lots must add up to it. A save that changes a row's **area** re-shares that area among the row's estimated lots, by the ticket 36 rule, in the same transaction, recording a `change_log` entry for each lot changed. A save that changes a row's **number of lots** is refused, because it would add or remove parcels; that needs a reviewed data change.
- **As built in ticket 40.** Decisions taken with the owner (8 Dec 2026): a figure's **lots are shown, not editable**, and rows cannot be added or removed; **five texts** are editable (the banner's second sentence, the two figure notes on By state, and the Method page's "Data and provenance" and "Human oversight and limits" points), while the figure source lines, the Overview summaries, the lessons table and the SDG note stay in code; re-sharing includes **archived** estimated lots; and **Undo** works as for parcels, on the latest entry only.
  - **Where.** **Administration → Content** (`/admin/content`) lists the five texts and two figures with their current value, version and last change. Each opens `/admin/content/<key>` (`banner.learning`, `figure.kl.note`, `figure.ptp.note`, `method.sources`, `method.limits`, `kl_idle_figure` or `ptp_idle_figure`); any other key is not found. A text form is a text area with its rules stated and a character count; a figure form is a table with each row's lots (fixed) and an area field in the figure's unit (m² for Kuala Lumpur, at most 2 decimal places; ha for PTP, at most 5), and says that saving re-shares the changed areas. History (newest first) and Undo on the latest entry sit below, as on the parcel edit page.
  - **Pure checks** (browser-safe, run by the form before it sends and by the server before it writes): `checkWording(key, text)` (`lib/wording.ts`) as above, with the limits in `lib/config/site-text.ts` (the banner 300 characters, the figure notes 800, the Method blocks 12 points of at most 400), refusing `< > \` * _ # [ ]` and control characters, and "official" (any form of the word) outside "not for official use" in the banner and figure notes; `checkFigureEdit(figure, rows, input)` (`lib/figures.ts`), which wants every row once, its lots unchanged and a positive area within the limit, and refuses an edit that changes nothing; `shareArea(totalHa, lotIds)` (`lib/estimates.ts`), the ticket 36 rule, which reproduces every estimated lot's area in `data/parcels.json` exactly (unit test).
  - **Write path** (`lib/db/content-edits.ts`), each in one transaction that checks everything before its first write: `saveSiteText` (a transaction-scoped advisory lock on the key, since a key may have no row yet; the version check; `checkWording`; an `update` entry) and `undoSiteText`; `saveFigure` (locks the figure's rows, checks the figure's version, runs `checkFigureEdit`, locks each changed row's estimated lots by `estimate_of` and ministry or state, archived ones included, refuses if their number is not the row's lots, then writes the areas, re-shares them with `shareArea`, logs each lot changed and then the figure) and `undoFigure`, which writes the entry's earlier areas back through the same path. Outcomes are `ok`, `invalid`, `conflict`, `refused` and `not_found`, as for parcels.
  - **An estimated lot's area follows its figure.** On a lot's own edit page an entry that changed its area (a figure edit) has no Undo, and the write path refuses one anyway (`validateParcelEdit` refuses any change to an estimated lot's facts); **Revert to original** puts back its options and evidence but keeps the area its figure now gives it.
  - **Reading.** `getSiteText()` (every key, with the defaults filled in) and `getFigureRows()`. The banner reads its sentence in the root layout and shows the default if the database cannot be reached, so the banner never fails. The figure components take the figure (`figuresFrom(rows)`, which shows the code constants for a figure with no rows) and their note as props, and every text is rendered as plain text.

### 10.9 Documents and land reports (tickets 42–43, D29)
- **Storage.** Documents are stored **in Postgres** (`document_versions.content`, `bytea`), not in the repository and not on a public URL. This keeps the one database, works unchanged in CI's Postgres container (D17), needs no new secret, and keeps the CSP at `default-src 'self'`. It suits a handful of small sample files; object storage is the choice to revisit under D26 (§18, item 9).
- **Upload (admin).** On the parcel's assessment page, a **Documents** section lists each document's title, kind, current version, size, uploader and date. An administrator uploads a new document or a new version of one. The server checks the type by its first bytes (PDF, PNG or JPEG only), not by its name, the size (≤ 4 MB), and stores a SHA-256. Until D26 is approved the form requires ticking "This is an invented sample document, not a real record", and `sample` must be `true`. Versions are kept for good; a document can be archived, not deleted.
- **Download (any signed-in user).** `/documents/[id]/[version]`, a route handler that calls `requireUser()`, sends the stored bytes with the stored media type, `Content-Length`, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, `Cache-Control: private, no-store` and `X-Content-SHA256` (the hash stored at upload), so a file is never run as part of the app.
- **No sample documents in Git.** Sample documents are uploaded in the app; tests build tiny valid files in memory. `npm run check:files` (ticket 35) is unchanged and still refuses PDFs and source-list names in the repository.
- **As built in ticket 42.** Decisions taken with the owner (9 Dec 2026): files are at most **4 MB**, not 5 MB, and the Server Action body limit is raised from Next.js's 1 MB default to 4,456,448 bytes (one file and 256 KB for the form), under Vercel's 4.5 MB (`next.config.ts`, `UPLOAD_BODY_LIMIT_BYTES`); **every change is logged** (`change_log`, entity `document`) and shown on Recent changes, and only **Archive and Restore undo each other**: an upload has no Undo, and a document uploaded by mistake is archived; **archived documents stay listed** under a closed "Archived documents (N)" disclosure and **can still be downloaded**; **every parcel** can have documents, estimated lots included, **at most 20** (archived ones count) with **at most 10 versions** each; the upload form is on the **assessment page**.
  - **Where.** The assessment page's **Documents** section (`id="documents"`), after the decision summary: a note that every document is an invented sample and always downloads; each active document with its title, kind, current version, type and size, uploader and time, a **Download** link and an **Earlier versions** disclosure; then Archived documents. Administrators also see **Upload a document** (title, kind, file, the sample tick box), **Upload a new version** on each document, **Archive** (after a confirmation) and **Restore**. At a limit the form gives way to a note.
  - **Checks** (`lib/documents.ts`, pure, run by the form and again by the server). `sniffMediaType` reads the first bytes: `%PDF-`, the PNG signature or `FF D8 FF`. `validateDocumentUpload` checks the title (1–120 characters, no control characters), the kind, the file (1 byte to 4 MB, one of the three types) and the tick box, and returns field-level messages or the upload with its file name cleaned by `cleanFilename` (folders, control characters, `"` and `;` dropped; the extension set to match the type). The form reads only the first 8 bytes before sending, so a wrong or large file is refused at once; the Server Action refuses a file over 4 MB by its size before reading it.
  - **Write path** (`lib/db/documents.ts`). Each change runs in one transaction that locks the parcel row `FOR SHARE` (so it waits for an archive of the parcel, and an archived or missing parcel is not found) and checks everything before its first write. `uploadDocument` takes a per-parcel advisory lock for the limit, inserts the document and version 1 with a SHA-256 worked out on the server, and logs an `upload`. `uploadDocumentVersion` locks the document row, refuses an archived document, a stale `currentVersion` (a conflict) and an 11th version, and logs an `upload` with the previous version as `before`. `archiveDocument` and `restoreDocument` set or clear `archived_at`/`archived_by` and log an `archive` or `restore`. Outcomes are `ok`, `invalid`, `conflict`, `refused` and `not_found`.
  - **Reading.** `getParcelDocuments(id)` reads every document and version of an active parcel in one snapshot, never the content. `getDocumentDownload(id, version)` returns one version's bytes, or null if there is none or the parcel is archived: an archived parcel's documents are hidden with it, as its pages are (ticket 39), and come back on restore.
  - **Download.** `/documents/[id]/[version]` calls `requireUser()`, then sends the bytes with the stored media type, `Content-Length`, `Content-Disposition: attachment` (`contentDisposition`: a safe ASCII `filename` and a UTF-8 `filename*`), `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, `Cache-Control: private, no-store` and `X-Content-SHA256`. `next.config.ts` sets the same CSP and cache header for `/documents/*` after the site-wide rule, so the strict one wins whichever source applies. Signed out, a download goes to the sign-in page and back.
- **Land report form (ticket 43, admin).** `/admin/parcels/[id]/report`: the inspection date, then for each of the six Gate 1 criteria a status (pass, fail, unknown, not applicable), a reason, and the document versions it cites; and which options the findings apply to. Submitting, in one transaction through the §10.7 write path: stores the report in `land_reports`; adds one evidence item per cited document version (`synthetic: true`, `documentId` and `documentVersion` set, `asOf` the inspection date); and updates the chosen options' checks and their citations. The engine then re-runs as for any edit, and the outcome preview (§10.7) is shown before submitting. A report cannot change ratings, costs or the parcel's facts; those are edited directly. Each report is one `change_log` entry, and Undo reverses it like any parcel edit.
- **As built in ticket 43.** Decisions taken with the owner (9 Dec 2026): **Undo keeps the report, marked undone** (the `land_reports` row is never changed; `reportStatus` reads the chain of `undo` entries, so undoing the undo puts it back in effect); **a report may cover some criteria** (each starts at **No change**; at least one finding); **a finding replaces the check** (status, reason and cited evidence, on every chosen option; evidence it cited before stays on the parcel); earlier reports are listed **on the report page and on Recent changes**. Claude's defaults, in the ticket for the owner to overrule: every active parcel, estimated lots included; any version of an **active** document can be cited; **one evidence item per document version**, reused across reports; a reason on every finding; a Pass or Fail cites at least one version, at most 10; at least one option, none chosen at first; the date from 2000-01-01 to today in Malaysia; a report that changes nothing is refused.
  - **Where.** `/admin/parcels/[id]/report` (`requireAdmin()`; an unknown or archived parcel is not found), opened from **Land report** beside the edit page's tabs and from **Write a land report** in the assessment page's Documents section (administrators only). The page has the form, with the outcome preview beside it at 1280 px and above Submit at 360 px, and **Earlier reports** (newest first, at most 50): the date, who submitted it and when, the options, each finding with its reason and cited versions (download links), and **In effect** or **Undone on … by …**.
  - **Pure parts** (`lib/land-report.ts`). `validateLandReport(input, parcel, citable, today)` returns the typed report or field-level errors (`inspectionDate`, `options`, `findings`, `findings.<n>.status|reason|citations`, `form`); citations are keyed `<document id>:<version>`; it also refuses a report that would take the parcel past 30 evidence items. `applyLandReport(parcel, report)` builds the draft: a reused or new evidence item per cited version (next `E<n>`, description `“<title>”, version <n> (<kind>)`, source `Land report, inspection of <date>`, `asOf` the date, `documentId`/`documentVersion` set) and the chosen options' checks replaced. `landReportSummary(report)` writes the change log line. `malaysianToday()` gives the date the server passes to the form, so the browser's clock does not matter.
  - **Write path** (`lib/db/land-reports.ts`). `submitLandReport(parcelId, input, userId)`, in one transaction: `lockParcel` (shared with `lib/db/parcel-edits.ts`; an archived or missing parcel is not found); a stale `version` is a conflict before anything else; reads the citable versions (active documents only; a document change waits for the parcel lock); `validateLandReport`, `applyLandReport`, `validateParcelEdit` and the "nothing changed" refusal; then `writeParcel` (the one parcel writer) with the event `report`, and the `land_reports` row naming its entry. Outcomes are `ok`, `invalid`, `conflict` and `not_found`; there is no `refused` case. `getLandReports(id)` and `getCitableDocuments(id)` read in one snapshot each.
  - **Evidence shows its document.** The Gate 1 table's evidence links add a **download** link for an item with a document, the land register's evidence list a **Download version N** link, and the Options and evidence form a note that the item came from a land report, with the link kept when its text is edited.

### 10.10 Land record source: mock MyLAND (ticket 44, D30)
- **One interface.** `LandRecordSource` in `lib/land-records/source.ts`: `getByReference(ref): Promise<LandRecordResult>`, which returns a record, "not found" or "unavailable". Only one implementation exists, `MockLandRecordSource`, which reads `data/mock-land-records.json`: invented records (synthetic titles, areas, land use, encumbrances and the date of the record), validated on load like the parcel data. It runs inside the app, so no network request is made.
- **By reference, read-only.** A parcel stores only `land_record_ref` (format `MOCK-<STATE CODE>-<nnnnn>`, so a real reference cannot be typed in), set on the Facts tab. The assessment page shows a **Land record (mock MyLAND)** panel, fetched on the server per request, beside the parcel's own facts, with any difference between the two named ("area differs: 2.40 ha here, 2.38 ha in the land record") but **never copied** into the parcel tables. An administrator who wants the parcel to agree edits it, which is logged like any edit.
- **Choosing the source.** `LAND_RECORD_SOURCE` selects it, and `mock` is the only accepted value: anything else stops the app at start-up with a message naming D26. Connecting to the real MyLAND system needs D26, an access agreement and a new, reviewed implementation of the same interface.
- **File names.** The ticket 35 file check refuses any tracked file whose name contains `myland`, so the code and data use `land-record` in their names, and only the screen text says "MyLAND". The check is not changed.
- **As built in ticket 44.** Claude's defaults, in the ticket for the owner to overrule: the reference uses the parcel's own state code and five digits, lower case is stored upper case, and blank means none; it is not looked up when saved (an unknown reference is saved and the panel says "not found") and need not be unique; an estimated lot has none; the Add form (ticket 39) has the field too; an unset or blank `LAND_RECORD_SOURCE` means the mock.
  - **The reference is a fact.** `landRecordRef` is a Facts field (`FACT_FIELDS`, `validateFactsEdit`, `pickFacts`, `describeFactChanges`: "Land record reference: None → MOCK-…"), written by `writeParcel` and `createParcel` and by the seed's rows, so history, undo, revert and Recent changes cover it. `withFacts(parcel, facts)` replaces every fact, so a cleared reference is removed rather than kept from the stored parcel.
  - **Modules** (`lib/land-records/`). `reference.ts`: the form and state-code rules. `source.ts`: `LandRecordSource`, `LandRecord`, `LandRecordResult` (`found`, `not_found`, `unavailable`) and `landRecordSourceSetting(env)`. `records.ts`: `validateLandRecords`, which checks `data/mock-land-records.json` (exact fields, the reference form, a state matching its code, unique references, text without control characters, an area above 0, a real record date, `synthetic: true`). `mock-source.ts`: `MockLandRecordSource`, answering from memory. `compare.ts`: `buildLandRecordView(parcel, result)`, which compares district (text, ignoring case and surrounding spaces), area (at two decimal places) and title status ("not recorded" on the parcel is a difference), and lists land use, encumbrances and the record date as not compared. `server.ts` (`server-only`, its own ESLint block): `landRecordSource()`, which checks the setting and the file once, and `lookUpLandRecord(ref)`, which turns a thrown error into `unavailable` and logs the error's name only.
  - **Start-up.** `instrumentation.ts` `register()` builds the source, so a wrong setting or a broken mock file fails before any request is served; on the Node.js server the process exits with the message, which names D26.
  - **Screen.** The assessment page looks the record up per request (never for a parcel without a reference) and shows **Land record (mock MyLAND)** below the decision summary and above Documents: the differences in words, a table of the parcel's and the record's values with **Agrees** or **Differs** in text, and, for administrators, **Edit parcel facts** when they differ. The Facts tab and the Add form have a **Land record reference** field.

### 10.11 Carbon and climate screening (tickets 45 to 47, D31 to D33)

**The screening (ticket 45, D31).**

Each parcel records seven conditions that matter for carbon and climate: vegetation, soil, drainage, flood exposure, heat, ecological value and surrounding land use. Each has a level of concern in words, a reason and the evidence behind it. It is evidence for people to read when they rate **Environmental sustainability and climate resilience** (20%). Nothing totals, averages or ranks the findings, and the engine, its weights, gates, bands and version do not change.

- **Not assessed.** A condition with nothing recorded is shown as "Not assessed" in the neutral style, never as low, zero or a blank. Every level, low included, needs a reason and at least one evidence item. A condition may be left not assessed with a reason.
- **Coverage** ("5 of 7 conditions assessed; 2 not assessed") counts what was looked at. It is not a result.
- **Pure functions** (`lib/screening.ts`, browser-safe): `screeningOf(parcel)` (all seven, in order), `screeningCoverage(parcel)`, `validateScreeningEdit(input, parcel)` (a typed screening, or errors by field such as `flood_exposure.evidence`; a reason has at most 500 characters), `describeScreeningChanges`, and the labels, guidance and level names.
- **Write path.** `saveParcelScreening(id, input, version, userId)` in `lib/db/parcel-edits.ts` saves through the same path as the other tabs (§10.7), so the version check, history, undo, revert and Recent changes apply. The other tabs and land reports leave the screening as it is. Evidence that a finding cites cannot be removed: the Options and evidence tab disables Remove and says why, and the server refuses it, naming the condition.
- **Older history.** A `change_log` snapshot or original version from before this ticket has no `screening` and reads as not assessed, so undoing or reverting to one clears it. The revert confirmation says so when that would happen. Production holds no original versions until it is re-seeded (ticket 37), so Revert is not offered there.
- **Screens.** The assessment page has a **Carbon and climate screening** panel for every signed-in user, between the decision summary and the land record, with an **Edit screening** link for administrators. The sustainability row of the Gate 2 scorecard links to it and shows the coverage line. The edit page has a third tab, **Climate screening**. The Options and evidence tab shows the coverage line for reference, and `/method` explains the screening from the same labels and guidance.
- **Estimated lots (D25)** start as not assessed. An administrator may screen them with invented content, as for their checks and ratings; their facts stay fixed.
- **Synthetic only until D26.** No real survey, flood map or inventory goes in.

**Likely emissions by option (ticket 46, D32).** The Scenarios page sets each option's likely emissions beside the retain baseline's, one source at a time: land clearing, construction and infrastructure (one-off, tCO₂e) and operations (tCO₂e a year). Each figure is typed in with a reason and evidence; the app holds no emission factors and no calculator.

- **No totals.** Sources, one-off and yearly figures, and the three kinds of result are never added up. A blank figure is "Not assessed", never 0, and a 0 needs a reason and evidence like any other figure. Retain is not assumed to emit nothing.
- **Pure functions** (`lib/carbon.ts`, browser-safe, never called by the engine): `compareEmissions(option, baseline)` gives one row per source with both figures and their difference (option minus baseline), or which side is missing; `possibleFutureReductions(rows)` lists the sources where the option is lower; `reductionsNote(rows)` says what that list leaves out; `formatTonnes(value, source)` and `formatDifference` give the words; `describeCarbonChanges` gives the history lines.
- **Write path.** Both fields are part of the Options and evidence form, so `validateOptionsEdit` and `saveParcelOptions` (§10.7) save them, with the version check, history, undo and revert. The other tabs and land reports leave them as they are. Evidence that an estimate cites cannot be removed. A new option starts as not assessed. A snapshot from before this ticket has neither field, so undoing or reverting to one clears them, and the revert confirmation says so when that would happen.
- **Screens** (`/scenarios/[id]`, every signed-in user). **Likely emissions compared with retain** is a table with the sources as rows and the options as columns, retain first, with the difference in words, and the reasons and evidence below. **Reductions and benefits** has three separately headed parts: measured operational reductions, possible future reductions (modelled) and climate resilience benefits. Every section follows the same column choice, held by `ColumnChoiceProvider` and in the URL. An option blocked at Gate 1 keeps its estimates, reductions and benefits, and is marked as blocked wherever it is named under Reductions and benefits. With no retain option, estimates show without differences.
- **Measured operational reductions** has no field, column or form. It always reads "Not assessed: nothing has been measured." until D26.
- **Method page.** The same section explains the four sources, the units, why there is no total and the three kinds of result.

**Green and interim use labels (ticket 47, D33).** An option can carry one label for its main green or interim use: green space, flood retention, green corridor, habitat or temporary community use.

- **A label earns nothing.** `recommendParcel` gives the same result with and without it, so the outcome preview shows no change, and a labelled option blocked at Gate 1 stays blocked. Pathway counts, rationale text, the register's filter, the Overview and the action tracker do not read it.
- **Pure functions** (`lib/green-use.ts`, browser-safe, never called by the engine): the labels, which pathways take one, which label needs a review date, and the history line ("Green or interim use: None → Habitat").
- **Screens.** `GreenUsePill` shows the label beside the pathway name in the assessment page's option cards and tabs, and in the column headings of both Scenarios tables. It is neutral, so it does not read as a passed check, and starts with "Green or interim use:" for screen readers. An option without a label shows nothing, because no label does not mean a green use was ruled out.
- **Method page.** The same section lists the five labels and says that a label is not a pathway and earns no points.

---

## 11. UI, accessibility and content

- **Design system** (ticket 26, D22): the colour tokens are in the `@theme` block of `app/globals.css` and, as data for charts and the map, in `lib/config/palette.ts`; `tests/palette.test.ts` checks the two match, that every pair in `CONTRAST_PAIRS` meets WCAG 2.2 AA (4.5:1 text, 3:1 graphics and control borders), and that no hex colour is written anywhere else in `app/`, `components/` or `lib/`. The theme also holds the canvas type scale (`text-display` 32/40, `text-h2` 22/30, `text-h3` 17/24, `text-figure` 30/36), radii (`rounded-control` 8 px, `rounded-card` 12 px, `rounded-panel` 16 px) and `shadow-card`. Inter is self-hosted through `next/font`, so no font request leaves the app's domain. Figures use tabular figures (`tabular-nums`) on the elements that show them, not on the whole page, because Inter's tabular forms also widen hyphens in parcel IDs. Every screen uses the shared components in `components/ui/`. Key values: navy 900 `#0B1F3F`, teal 700 `#0F766E`, canvas `#F5F7FA`, utilisation colours idle `#B45309`, underutilised `#6D4AA8`, utilised `#0F766E`, unknown `#5F6B7A`, and self-hosted Inter. The full set is on the Phase 3 design canvas and in `lib/config/palette.ts`. Two values differ from the canvas, as approved by the product owner on 4 Dec 2026: input, select and search borders use `#64748B` (4.76:1 on white), not the canvas's `#94A3B8` (2.56:1, below the 3:1 WCAG needs for control borders); `#E2E8F0` stays for card borders and rules, which are decorative. The map's selected-state outline, a 2 px amber `#F59E0B` line over a 4 px navy `#0B1F3F` halo, meets 3:1 when **at least one** of its two lines reaches 3:1 against each map shade (amber against the darkest shade, navy against the lightest). Map markers follow the same rule with a white ring inside a navy halo (ticket 28), because no utilisation colour reaches 3:1 against every shade. Map shades are not tested against white, because each value is always also given as text in the tooltip, panel and table. Status colours (pass, fail, unknown, not applicable; high, moderate, low) are always paired with a text label or icon.
- **App shell contrast and keyboard** (ticket 27 follow-up): the top bar's search field has an `on-dark-muted` border (10.4:1 on navy), because the canvas's darker border is about 1.4:1, below the 3:1 a field boundary needs (WCAG 1.4.11). A "Skip to main content" link comes first on every page and goes to `<main id="main">`, past the sidebar.
- **Synthetic banner**: rendered in `app/layout.tsx`, so it appears on every page and cannot be dismissed: "**Synthetic demonstration data — not for official decisions.** The idle-land figures and the 69 estimated lots built from them are for learning purposes only." (second sentence from ticket 33, extended to the PTP figure by ticket 34, D24, and to the estimated lots by ticket 36, D25). *Changed 7 Dec 2026 (ticket 40, D28):* the first sentence stays in code and cannot be edited; the second sentence is the `site_text` key `banner.learning` and must pass the wording checks (§10.8).
- **Accessibility**: semantic landmarks, one `<h1>` per page, labelled form controls, keyboard-operable filters and editors, visible focus, WCAG 2.2 AA contrast, `<table>` with `<caption>` and `scope` headers. On small screens, tables scroll horizontally inside a labelled region or collapse into cards.
- **Locale**: UK English. `format.ts` uses `Intl` with `en-GB` / `en-MY` for dates (`2 Dec 2026`), `RM 1,234,567`, and `12.5 ha`. Missing values show "Not recorded", never `0` or a dash alone.
- **Wording**: "suggested for review", "eligible for comparative appraisal", "indicative", "modelled". Avoid "approved", "recommended action", "savings" and "live". *From ticket 40 (D28)* the list lives in one place, `lib/config/wording.ts`, used by the in-app wording checks (§10.8) and by the Playwright banned-word checks alike. *As built:* `BANNED_WORDS` and `BANNED_PATTERN`; every unit and Playwright test imports them, and a unit test fails if a test keeps its own copy.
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

Other test files: `validation.test.ts` (each rule rejects a crafted bad input: duplicate IDs, an invalid date, negative area, rating 6, a dangling evidence ID, a non-synthetic record), `portfolio.test.ts` (totals reconcile with filters, pathway breakdown sums to the count, missing denominators), and `fixtures.test.ts` (the real `parcels.json` is valid, covers every case in §9.1 and all 16 states and federal territories, places every location inside its own state's outline, and keeps the 12 MVP parcels unchanged apart from DL-WPK-002's longitude). Tests that need exact figures run on the stored copy of the 12 MVP parcels; tests on the whole file count from the data rather than hard-coding a number. `validation.test.ts` also covers `validateActionEdit` (an `approved` status, an invalid date and over-long text are all rejected).

These unit tests need no database: the engine and view-model take plain objects.

### 12.2 Integration tests (`npm run test:db`)
Run against a real, disposable Postgres database, never against Neon production:

| Test | Expected |
|---|---|
| Migrations | All migrations apply cleanly to an empty database, and running them twice changes nothing |
| Seed round trip | Seed → `getParcels()` deep-equals `parcels.json` (nulls, array order, negative net costs preserved) |
| Invalid seed | A fixture that fails validation is rejected, and the previous data is untouched |
| Constraints | A direct insert of a rating of 6, an `approved` status or cross-parcel evidence is rejected by the database |
| Save an action | Saved row appears in `getActionRows()`; an `action_history` entry is written |
| Invalid action | Rejected with field errors; nothing written |
| Conflict | A save with an out-of-date `version` is rejected |
| Reset | `action_rows` is empty and the defaults show again; one `reset` history entry |
| Unknown parcel | `getParcel('DL-XXX-999')` returns `null` |
| Climate screening (ticket 45, `climate-screening.test.ts`) | As the app role: the migration adds no finding; a save writes the rows, one history entry and version +1; a stale or invalid save writes nothing; the other tabs and a land report leave it unchanged; undo and revert are exact, also for history from before the ticket; the database refuses an unknown condition or level, a blank reason and another parcel's evidence |
| Likely emissions (ticket 46, `option-emissions.test.ts`) | As the app role: the migration leaves existing options not assessed; an options save writes, changes and clears estimates and benefits with one history entry each; an invalid or stale save writes nothing; a facts save, a screening save and a land report leave them unchanged; undo and revert are exact, also for history from before the ticket; the database refuses a negative figure or NaN, an unknown source, a blank reason and another parcel's evidence |
| Green and interim use labels (ticket 47, `option-green-use.test.ts`) | As the app role: the migration leaves existing options without a label; an options save sets, changes and clears it with one history entry each; an invalid save writes nothing; a facts save leaves it unchanged; undo and revert are exact; the database refuses an unknown label, a label on a disposal option and a temporary community use without a review date |
| Account administration (ticket 22) | A non-admin is refused at `/admin/users` and by every admin Server Action; activate, disable (sessions ended), re-enable, make and remove admin work; an admin can't act on their own account; the last active admin can't be disabled or demoted, even by two admins at once |
| Password reset and change (ticket 22) | After a reset the old password and sessions fail, the temporary password signs in, and every page and Server Action sends the user to `/account/password` until they choose a new one; a change ends every other session |
| Named change log (ticket 22) | Updates and resets record the signed-in user; `getActionChanges()` names the last editor of each saved row |

### 12.3 Browser tests (Playwright)
One journey test per screen, run against a production build (`npm run build && npm start`) connected to a freshly seeded test database:

| Screen | The test proves |
|---|---|
| Overview (`overview.spec.ts`, tickets 29 and 32) | The four key figures, the four next steps (counts and links), the pathway bars and the utilisation table match the data; a filter changes the URL, figures, next steps, map and bars together and survives a reload; the Gate 1 and evidence prompts open the register filtered to exactly the parcels counted, and the review chip removes its filter; the other prompts open By state and the action tracker; the filters work from the keyboard (behind the Filters button at 360 px); at 1280 px the three filters sit in one row beside the heading, above the key figures. At 1280 px and 360 px |
| State map (`map.spec.ts`, ticket 28) | All 16 states and territories are drawn and each is reached and selected with the keyboard; a click and a callout select, and the panel's figures match `buildStateMapRows`; zoom, pan, region and drag move the view (Peninsular first at 360 px, All at 1280 px); a tap selects and a touch drag pans; a marker opens its card and links to the assessment; the table view shows the same figures; the map follows the URL filters and a state filter selects that state without the URL changing; no request leaves the app's own domain and there are no CSP violations. At 1280 px and 360 px |
| Land register (`register.spec.ts`, ticket 30) | Every parcel listed in ID order with the status line; search, the drop-downs (including Suggested pathway) and several utilisation chips combine, with each chip's count, and survive a reload; sorting by a header (or the "Sort by" menu at 360 px) is held in the URL, sets `aria-sort`, turns round on a second press, combines with the filters and survives a reload and "Clear all filters"; the empty state appears and "Clear all filters" restores the list; selecting a parcel opens its evidence and moves focus there; the filters and sort work from the keyboard; cards and a "Filters" button below 640 px. At 1280 px and 360 px |
| Assessment | `DL-SEL-001` shows a suggested option; `DL-WPK-002` shows the blocked state with its failed Gate 1 check; an unknown ID shows the not-found page |
| Scenarios | Every option is compared with the retain baseline; blocked options are marked |
| Action tracker | An edit is saved and survives a reload, and names the editor; an invalid edit shows a field error; reset (after confirming) restores the defaults |
| Method | Weights and bands match `SCORING_CONFIG` |
| Accounts (`admin-users.spec.ts`, ticket 22) | Activating a pending account lets it sign in; disabling signs the owner out at their next request; a password reset shows a temporary password once, ends the old session and forces a new password; a non-admin gets the not-found page. At 1280 px and 360 px |
| Accessibility (`accessibility.spec.ts`, tickets 20 and 32) | Every screen and state passes axe's WCAG 2.0–2.2 A and AA rules (any violation fails, not only serious and critical ones), has one `<h1>`, and can be walked through with Tab alone, reaching every control in document order with a focus ring of at least 3:1. Ticket 32 adds the register with a parcel selected and with filters and a sort, By state filtered and sorted, the admin pages (signed in as the test admin), the map with a state selected from the keyboard, a parcel's summary open and the table view, the menu drawer (the walk stays in the top bar and drawer, as the page behind is inert) and the filter panels behind the phone "Filters" buttons. At 1280 px and 360 px |
| Navigation (`navigation.spec.ts`, ticket 27) | The sidebar at 1280 px (three groups for a user, the current page marked, every page reached, the Administration group never in a user's HTML), the icon-only sidebar at 1024 px (names; tooltips on focus and hover, hoverable, dismissed with Esc), the menu drawer at 360 px (search first, focus kept inside, Esc and Close return focus, a link closes it), the same page header on every page, "Find a parcel" for one match, several, a state and none, and the skip link. The admin projects check the Administration group. At 1280 px and 360 px |
| Land by ministry (`admin-ministries.spec.ts`, ticket 24) | Every ministry's row and the total row match `summariseByMinistry`, largest area first; the state filter narrows every figure and survives a reload; each ministry links to the register filtered to it (keeping the state); the empty state appears for a state with no parcels; a non-admin gets the not-found page. At 1280 px and 360 px |

Every test also checks that the synthetic-data banner is visible. Tests run in Chromium at 1280 px, and the Overview, register and action tracker tests also at 360 px.

### 12.4 Pipeline
`.github/workflows/ci.yml` runs on pull requests and pushes to `main`, using the Node version from `.nvmrc`. It starts a Postgres 18 **service container**, so integration and browser tests need no Neon account or secret in CI:

```bash
npm ci && npm run check:files && npm run lint && npm run typecheck && npm test \
  && npm run db:migrate && npm run test:db \
  && npm run db:seed && npm run db:check && npm run build && npm run check:bundle \
  && npx playwright install --with-deps chromium && npm run test:e2e
```

Migrations, seeding and integration tests use the owner role (`DATABASE_URL_UNPOOLED`). After migrating, CI creates a `dland_web` login role in `dland_app`, and `db:check`, the build, `check:bundle` and the browser tests run the app as that role through `DATABASE_APP_USER` and `DATABASE_APP_PASSWORD`, as on Vercel (§13, §16). So a query that needs more than the `dland_app` rights fails in CI, not in production. `check:bundle` is the same check as the Vercel build command. The passwords in the workflow are throwaway values for the service container. *(Added in ticket 12, 3 Dec 2026.)* *Ticket 35:* `check:files` runs first and fails if a tracked file is a source list or of a type off the allowed list (§16).

Branch protection on `main` requires CI to pass. Changes go through feature branches and pull requests. Every pull request is also reviewed by a different model from the builder (Sonnet, via the `ticket-reviewer` agent) and merges only with a Clean verdict; the loop is in `TICKETS.md`.

### 12.5 Manual demonstration check (on the preview or production URL)
Every route loads, filters work and appear in the URL, all `[id]` pages exist and an unknown ID shows the not-found page, the action tracker can be edited, the edit survives a reload **and is visible from a second browser**, reset restores the defaults, the banner is visible everywhere, and the layout works at 360 px and 1280 px.

---

## 13. Deployment

- Vercel project imported from GitHub using the Next.js preset, the repository root, and the default build (`npm run build`) and install (`npm ci`).
- `main` → production. Every PR gets a preview deployment, which is used for review before merging.
- **Database branches** (Neon project `d.LAND`):

| Environment | Neon branch | How it gets its schema and data |
|---|---|---|
| Production (`main`) | `main` | Migrations run by a deploy step when `main` changes (below). Seeded once at launch with `db:seed --allow-production`. |
| Preview (each PR) | One branch per preview, created by the Neon–Vercel integration from `main` | Starts as a copy of production; the PR's new migrations run against it. Deleted when the PR closes. |
| Local development | `dev` | `npm run db:reset` (migrate + seed) whenever needed |
| CI | Postgres service container | Created fresh on every run (§12.4) |

- **Environment variables** (set in Vercel per environment, and in a local `.env.local` that is never committed):
  - `DATABASE_URL`: pooled connection, used by the app at runtime.
  - `DATABASE_URL_UNPOOLED`: direct connection, used only by `db:migrate` and `db:seed`.
  - `DATABASE_APP_USER` and `DATABASE_APP_PASSWORD`: the app's login role (`dland_web`) and its password (a Vercel *sensitive* variable), for production and previews.
  The Neon–Vercel integration sets `DATABASE_URL` and `DATABASE_URL_UNPOOLED` for production and previews, both with the **owner** role: it cannot give the two variables different roles, and each preview has its own host. So `lib/db/client.ts` replaces the user and password in `DATABASE_URL` with `DATABASE_APP_USER` and `DATABASE_APP_PASSWORD` when both are set, keeping the integration's pooled host. Locally and in CI they are left unset and `DATABASE_URL` already names the app role. `.env.example` lists the names with no values.
- **The app's login role** (`dland_web`, a member of `dland_app`) was created once by SQL on `main` (ticket 11), before any other branch. A Neon branch copies its parent's roles and passwords, so `dev` and every preview branch have it too. Its privileges come from `dland_app`'s grants, which each branch's own migrations apply. To rotate the password: `ALTER ROLE dland_web PASSWORD …` on `main` and on `dev`, then update `DATABASE_APP_PASSWORD` in Vercel and redeploy; open previews keep the old password until their branch is recreated.
- **Do not mark `main` as a protected branch in Neon.** For a branch created from a protected branch, Neon generates new role passwords, so `dland_web`'s password in Vercel would stop working on every preview. Point-in-time restore and the seed are the recovery path instead.
- **Preview data:** a preview branch copies `main` at the moment it is created, so previews show the seeded parcels only once production is seeded.
- **Checking an environment:** `npm run db:check` with that environment's variables confirms the app's role can log in (including through Neon's pooler) and has the `dland_app` rights only.
- **Running migrations:** the Vercel build command, set in `vercel.json`, is `npm run db:migrate && npm run build && npm run check:bundle` (the last step fails the deployment if a secret reached a client file), so each environment migrates its **own** branch before the new code goes live. Previews therefore never touch the production database. Migrations must be backwards-compatible with the code currently running (add columns before using them, remove them a release later), because the old deployment keeps serving until the new one is ready.
- **Rollback:** Vercel can roll back the code instantly. For the database, Neon's point-in-time restore can recover the `main` branch (confirmed in ticket 11; the current Neon plan keeps **6 hours** of history, which is accepted for synthetic data, and the seed can always rebuild it); migrations are forward-only, so a bad migration is fixed with a new one.
- Real repository and deployment URLs are recorded in `README.md`.
- Even if the deployment is public, it holds synthetic data only.

---

## 14. Key decisions

| # | Decision | Rationale | Alternatives considered |
|---|---|---|---|
| D1 | The app lives at the repository root (not in a `dland/` subfolder) | Simplest Vercel and CI setup; matches "use the repository root" in brief §3 | Monorepo subfolder |
| D2 | ~~All routes statically prerendered; fixture validation at build time~~ **Superseded by D11.** Data pages render per request; validation runs at seed time and on every load | Saved edits and re-seeds must show immediately; invalid data is still never shown (§9.5) | Static pages rebuilt on every edit |
| D3 | Filters held in URL search parameters | Shareable, reload-safe and testable; no global store needed | React context, `localStorage` |
| D4 | Hand-written validator, no schema library | Few rules, no runtime dependency, fully testable | Zod (a reasonable swap if rules grow) |
| D5 | Vitest for unit tests | TypeScript-native, fast, minimal configuration | Jest, `node:test` |
| D6 | Integer-exact scoring with a `===` tie check | Weights × ratings / 5 are integers for the current config; the engine asserts this | Rounding with a tolerance |
| D7 | `further_review` is an output only; tracker has no "approved" status | Enforces the advisory nature of the tool in the type system | Free-text status |
| D8 | Gate 2 typed as a discriminated union with `not_assessed` | Makes "score overrides Gate 1" impossible to write, not just untested | Nullable score field |
| D9 | Dependency-free SVG schematic map (**superseded by D21** in Phase 3) | No tiles, keys or authoritative-looking boundaries | Leaflet or Mapbox with base tiles |
| D10 | Material trade-off rule (≤ 1 vs baseline ≥ 3) kept in config | Brief requires flagging trade-offs; the rule is explicit and adjustable | Not flagging; free-form judgement |
| D11 | Store parcels and action tracker edits in Neon Postgres (**deviation from brief §11, approved 2 Dec 2026**) | Product owner request: shared, persistent action tracker edits, and a foundation for later phases | Keep the brief's JSON fixtures + `localStorage` design |
| D12 | Plain SQL migrations and hand-written queries, no ORM | Small schema; SQL stays readable for reviewers; no extra runtime dependency. Domain types already exist in `lib/types.ts` | Drizzle ORM (a reasonable swap if the schema grows) |
| D13 | Recommendations computed on every request, never stored | Results always match the current scoring version; no stale or contradictory copies | Storing results in a table, recomputed on change |
| D14 | Neon branch per preview deployment; Postgres container in CI | PRs and tests never touch production data; no database secret needed in GitHub | One shared staging database |
| D15 | Playwright browser tests, one journey per screen, in CI | Screens now depend on a database and Server Actions, which unit tests cannot cover; catches broken screens before merge | Manual checks only (§12.5 is kept as a final demo check) |
| D16 | Node.js 22 LTS pinned everywhere | Vercel was building with Node 26 because `engines` allowed any version from 22 up; one version avoids "works locally, fails on Vercel" | Floating `>=22` |
| D17 | `pg` (node-postgres) instead of `@neondatabase/serverless` (decided 3 Dec 2026, ticket 8) | The Neon driver speaks HTTP/WebSocket, which the plain Postgres container in CI (§12.4) does not serve. With `pg` everywhere, migrations, seeding, integration tests and the app use one driver, and CI needs no proxy. Neon accepts standard Postgres connections, and pooled connections suit Vercel functions | `pg` for scripts and tests only (tests would not cover the app's driver); the Neon driver with a WebSocket proxy in CI (more moving parts) |
| D18 | Sign-up and login with admin activation, built in the app with `node:crypto` (scrypt) and database sessions (**changes §1 non-goals; requested by the product owner, 4 Dec 2026**) | The owner wants nobody to see the prototype without an account an admin has activated. Hand-written code keeps to D4 and D12 (no runtime dependency, plain SQL migrations) and runs unchanged against the Postgres container in CI (D17). Database sessions can be ended at once when an account is disabled | Auth.js or Better Auth (their own table schemas and migration tools); Neon Auth (a managed service CI's Postgres container can't run); signed stateless cookies (can't be ended before they expire) |
| D19 | About 40 synthetic parcels covering all 16 states and federal territories (**deviation from the brief's 12 parcels; requested by the product owner, 4 Dec 2026**) | State and ministry summaries need every state represented. The original 12 parcels are kept unchanged, so every earlier test and demo case still holds | Keep 12 parcels (summaries would leave out four states); real data (needs the safeguards in §16 first) |
| D20 | Ministry summary for admins only; idle and underutilised land by state for every signed-in user (product owner, 4 Dec 2026) | The ministry view compares agencies, so it is for administrators; the state view supports everyone's work. Both are pure functions over `getParcels()`, like the Overview | Both for everyone; both admin-only |
| D21 | Interactive state map from bundled Natural Earth admin-1 outlines (public domain), simplified to about 9 KB (product owner, 4 Dec 2026) | The owner asked for an accurate, interactive Malaysia map. Bundled outlines keep CSP `default-src 'self'`, need no keys or tiles, and work offline. A caption and the synthetic markers keep it illustrative, not an authoritative boundary map | Street or satellite tiles via MapLibre and OpenStreetMap (an outside service, attribution, an authoritative look); keep the schematic outline |
| D22 | "Modern government" design system: navy and teal kept, a richer data palette, self-hosted Inter, tokens in Tailwind and `lib/config/palette.ts` (product owner, 4 Dec 2026). Input borders use `#64748B`, not the canvas's `#94A3B8`, and the map's selection outline passes when either of its two lines reaches 3:1 against each shade (§11; approved 4 Dec 2026) | A more attractive, consistent UI that still reads as trustworthy and meets WCAG 2.2 AA | Bold and vibrant; Malaysian-identity palette |
| D23 | A sidebar in four groups (Portfolio, Follow-up, Reference, Administration) replaces the top tabs; a menu drawer below 960 px; a "Find a parcel" search in the top bar (product owner, 4 Dec 2026) | Seven flat tabs no longer fit, and admin pages need their own group. Filters stay in the URL only (D3 unchanged) | Keep the top tabs; remember each user's filters |
| D24 | One aggregate figure **for learning purposes only, not for official use**: idle federal lots in W.P. Kuala Lumpur by ministry (lots and m²), compiled from JKPTG WPKL's list, held as a typed constant in `lib/config/kl-idle-figure.ts` and kept apart from the synthetic totals (product owner, 6 Dec 2026; the owner then asked that it never be labelled official) | The owner wants the scale of idle land in KL shown for learning without putting real plot numbers in a public repository, or presenting the app as an official source. Totals cannot be traced to a lot; area, ministry and place together could. A constant in code is reviewed in every PR and needs no migration, and the figure changes only when a new list arrives | Load the 11 lots as parcels (exposes lot numbers and locations); anonymised parcels (still traceable by area and place); add the lots to the synthetic KL totals (gives a figure that is neither real nor synthetic); label it "Official figure" (dropped at the owner's request). *Extended 6 Dec 2026 (ticket 34):* a second figure, idle federal lots held by PTP by state, from the owner's MyLand extract, on the same terms: state totals only, with no lot, PT, title or JKPTG file numbers, mukim, district, dates or land uses, and not added to the KL figure, whose list differs; add the PTP lots to the KL figure (double-counts or mixes two lists) |
| D25 | The 69 lots behind the two learning figures are listed as **estimated parcels**, for learning only, and counted in every total (**changes D24's "never added to the synthetic totals"; requested by the product owner, 6 Dec 2026**, ticket 36) | The owner wants the 11 Kuala Lumpur lots and the 58 PTP lots in the land register, and agreed to estimated data. Each lot holds only an equal share of its figure row's area, its ministry or state, and "not recorded" or null for everything else; every check is unknown, so each is suggested for further review and no pathway is invented. The two lists were compared lot by lot outside the repository and share no lot, so none is listed twice | Totals only (D24, as before); a note on the register linking to the figure cards; estimated scores and pathways for each lot |
| D26 | **To be decided by the product owner.** Real data, hosting and access: what may be stored, where, for how long and who may see it, before any real document, record or MyLAND connection is used (§18, item 9) | Phase 6 builds the features with synthetic and sample content only; this decision is the gate for anything real | — |
| D27 | Administrators edit, add and archive parcels in the app, with an outcome preview, a full-snapshot change log, undo of the latest change, revert to original and a Recent changes page (**changes §9.1's "no screens for adding or editing parcels"; requested by the product owner, 7 Dec 2026**, tickets 37–39, 41) | The owner wants the data kept current without a code change and a re-seed. One write path that validates the whole parcel keeps invalid data out as the seed did; whole snapshots make undo, revert and history simple and exact at this size; archive instead of delete keeps history whole; the engine stays pure and runs on the draft for the preview | Edit `parcels.json` in pull requests and re-seed (the current way; slow, wipes tracker edits); field-level diffs in the log (harder undo); hard delete; a separate admin database role (stronger, but a second connection and secret) |
| D28 | Administrators edit the learning figures, the banner's second sentence and the Method prose in the app, through wording checks; the banner's first sentence and the scoring configuration stay in code (product owner, 7 Dec 2026, ticket 40) | Wording should change without a deployment, but the safeguards from D7, D24 and §11 must hold. A pure check function, the same banned-word list the tests use, and a fixed set of keys keep them. Figures move to a table with only total columns, so the D24 "totals only" rule is enforced by the schema instead of a code review | Keep all text in code; a free-form content system; let admins edit the weights (would break reproducibility, D6 and §17) |
| D29 | Documents and land reports on each parcel: admin upload, every version kept, stored in Postgres; any signed-in user downloads; sample documents only until D26; a land report updates Gate 1 checks citing documents as evidence (product owner, 7 Dec 2026, tickets 42–43) | Gate 1 needs traceable evidence (brief §5, §7 traceability lesson). Postgres storage needs no new service or secret and works in CI; files are served as downloads, never inline, so they cannot run as part of the app; reports reuse the parcel write path, so they are validated, logged and undoable | Vercel Blob or another object store (revisit under D26); public file URLs; storing files in the repository (the ticket 35 file check forbids it) |
| D30 | A MyLAND connection behind a `LandRecordSource` interface, built against a mock source only: read-only, by reference, nothing copied, differences shown (product owner, 7 Dec 2026, ticket 44) | Shows how an official land record would sit beside the assessment without the app becoming a copy of the register (brief §2: JKPTG holds authoritative land status). The interface is the seam for a real connection later; the mock keeps the demo synthetic and offline | Copy the record into the parcel (two sources of truth); an HTTP mock server (another moving part, a CSP and network change); wait for real access (nothing to demonstrate) |
| D31 | **Approved by the product owner, 22 Dec 2026** (ticket 45). Each parcel records seven land and climate conditions (vegetation, soil, drainage, flood exposure, heat, ecological value, surrounding land use), each with a level of concern in words, a reason and evidence. This supports the existing 20% sustainability rating; there is no carbon score, and no weight, gate, band or engine function changes. A missing condition is "Not assessed", never low, and every parcel starts there, the 69 estimated lots (D25) included. Synthetic content only until D26 | The rating already covers environmental sustainability and climate resilience, but a reader cannot see which conditions were looked at. A second score would count the same things twice and break comparison with earlier results (D6, D13). Requiring evidence for "low" stops a gap from looking like good news | A separate carbon or climate score; a sixth Gate 2 dimension or new weights; a new Gate 1 check; setting the rating from the findings; free text only |
| D32 | **Approved by the product owner, 22 Dec 2026** (built in ticket 46). The Scenarios page compares each option's likely emissions with the retain baseline, source by source: land clearing, construction and infrastructure (one-off), and operations (a year). Figures are typed estimates with a reason and evidence; there are no totals, and a difference needs both sides. Measured operational reductions, possible future reductions and climate resilience benefits are shown apart and never added together. Nothing measured can be entered before D26. The comparison stays outside the decision engine | Shows the carbon effect before a commitment is made, without presenting a modelled figure as a result (§2, "Honest by design") or counting a benefit twice. On screen they are "reductions", because "savings" is a banned word (§11) | A calculator with built-in emission factors (looks exact, not validated); one lifetime total per option (needs an assumed lifetime and would act as a score); pricing carbon in ringgit (§8.4 keeps such impacts out of money) |
| D33 | **Approved by the product owner, 22 Dec 2026** (built in ticket 47). An option can carry one label for a green or interim use: green space, flood retention, green corridor, habitat or temporary community use. It is not a pathway, earns no points and passes no check. A disposal option cannot carry one, and a temporary use needs a review date | Makes keeping land green, or using it for a time, a visible choice, while the four pathways, the engine and every count stay as they are | A fifth pathway (changes the engine, filters and totals); free-text tags; several labels per option |

---

## 15. Traceability to acceptance criteria (brief §9)

| Acceptance criterion | Where it is met |
|---|---|
| Builds and deploys to Vercel from GitHub | §12.4, §13 |
| 12 labelled synthetic parcels can be browsed, searched and filtered | §9.1, `/land`, `lib/filters.ts` |
| Dashboard metrics reconcile with the selection | `summarisePortfolio`, `portfolio.test.ts` |
| Six-stage journey for a parcel | `/` → `/land` → `/assessment/[id]` → `/scenarios/[id]` → `/actions`, with `/method` |
| Gate 1 checks and evidence; failed/unknown checks block | §8.2, D8, `Gate1Table` |
| Gate 2 reproducible, explainable, handles missing values and ties | §8.3, §8.5, D6, tests |
| Scenario view with retain baseline; blocked options marked | §8.4, `/scenarios/[id]` |
| Gate 3 responsibilities without implying approval | §8.6, D7 |
| Action tracker edits and reset; limitations visible | §10.4, saved in the database (§9.2) |
| Edge-case tests | §12.1, §12.2, §12.3 |
| No confidential data, live integrations, AI output or approval claims | §1, §9, §11. The database (D11) holds synthetic data only. |
| Method page shows weights, sources and oversight | `/method` renders `SCORING_CONFIG` directly |

---

## 16. Security and data governance

- Synthetic parcel data only. No real identifiers, coordinates, valuations or official records in the repository, the database or the deployment. *Changed 6 Dec 2026 (D24):* the one exception is an aggregate figure shown for learning purposes only, not for official use: the count and area of idle federal lots in W.P. Kuala Lumpur by ministry, and (ticket 34) the count and area of idle federal lots held by PTP, by state. They hold no lot, PT, title or JKPTG file numbers, coordinates, mukim, districts, place names, per-lot dates, land uses or notes, and the source documents are never committed. A unit test per figure rejects any field beyond the allowed ones. *Ticket 35:* the source documents are kept out by a machine check as well as by review. `.gitignore` ignores the formats a source list arrives in (PDF, spreadsheets, CSV and TSV, Word files, archives), and `npm run check:files` (`scripts/lib/tracked-files.ts`), run first in CI, fails if a tracked file has one of those formats, has a name containing a source list's name (`senarai`, `terbiar`, `myland`), or has a type off an allowed list of the types the repository uses. A new type is added to that list only in a reviewed pull request. The check stops a source list reaching `main`; it cannot unpublish a file already pushed to a branch on GitHub, so the owner must be told at once if one ever is (README, "Source files"). Because they are aggregate only, the "still required before real land data" items below do not apply to it; they still apply to any parcel-level real data. *Changed 6 Dec 2026 (D25, ticket 36):* the 69 lots behind the figures are listed as estimated parcels, but each holds only an equal share of a figure row's area, its ministry (Kuala Lumpur) or state (PTP), and "not recorded" or null for everything else; validation and database constraints keep its district, location and utilisation to that. No lot-level fact from the source lists is stored. The comparison that showed the two lists share no lot was made outside the repository, and only its result is recorded (TICKETS.md, Phase 5).
- **Secrets:** the database connection strings and the app role's password (`DATABASE_APP_PASSWORD`) are the only secrets. They live in Vercel environment variables and local `.env.local` files, never in Git, never in client code (`lib/db/` is `server-only`) and never in logs.
- **Least privilege (accepted limit):** the Neon–Vercel integration also puts the owner role's credentials in the runtime environment (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`). The app role therefore limits what the app's own queries can do (a bug or injection cannot change parcel data or the schema), but does not protect against a leak of the environment itself. Accepted for synthetic data; revisit before any real data is stored.
- **Least privilege:** two database roles. The **owner** role owns every table and runs migrations and seeding (`DATABASE_URL_UNPOOLED`). The app's login role (`DATABASE_URL`) is a member of **`dland_app`** (created by `0002_app_role.sql`): it can read parcel data, save and clear `action_rows`, and append to `action_history`, but cannot change parcel data, rewrite the change log, read `schema_migrations` or change the schema. *Changed 7 Dec 2026 (D27):* from ticket 37 it can change parcel data; see the Phase 6 item below. The login role (`dland_web` on Neon, created once on `main` and copied to every branch; a role made by the test setup in CI) and its password are created outside Git, then granted `dland_app`. On Vercel the app logs in as it through `DATABASE_APP_USER` and `DATABASE_APP_PASSWORD` (§13).
- **SQL injection:** every query is parameterised. No SQL is built by joining strings.
- **Authentication (from ticket 21, D18):** every page and Server Action requires a signed-in, active account (§10.6). Until ticket 21 is live, the earlier accepted risk still applies: anyone with the link can edit and reset the action tracker.
- **Personal data:** the `users` table holds the only real personal data in the system: each user's name and email address, plus a password hash. Nothing else about a person is stored, apart from which account made each action tracker change (`action_history.changed_by`, ticket 22), whose name every signed-in user sees on the tracker. Accounts are not seeded and never appear in fixtures, tests or logs. Neon preview branches copy `main`, so **every preview database holds a copy of the user accounts**; previews must keep Vercel's deployment protection on. The `dland_app` role may read `users`, insert only a new account's name, email and password hash, and update only the sign-in counters (0003) and, for account administration, the status, role, password and activation columns (`0005_account_admin.sql`). It can never change an account's ID, email, name or creation time, delete an account, or alter the tables. It manages `sessions`, and may append to `action_history` but not rewrite it.
- **Phase 6 (D27–D30), added 7 Dec 2026.**
  - **The app role can now change parcel data.** `dland_app` gains insert, update and delete on the parcel tables and `parcel_originals` read-only, insert and update on `learning_figure_rows` and `site_text`, insert and read on `documents`, `document_versions`, `land_reports` and `change_log`, and no update or delete on `document_versions`, `land_reports` or `change_log`: the app can add to the change log but never rewrite it. A bug or injection could therefore now change parcel data, which §16 earlier ruled out; the change would still be logged. Accepted for synthetic data; revisit under D26 (a separate admin role is the alternative in D27). *As built so far:* ticket 37 granted `UPDATE` on the fact columns of `parcels` only (`0007_parcel_edits.sql`), and ticket 38 granted `INSERT`, `UPDATE` and `DELETE` on the six tables under it: `evidence`, `options`, `option_checks`, `option_ratings`, `check_evidence` and `rating_evidence` (`0008_parcel_option_edits.sql`). Ticket 39 (`0009_parcel_add_archive.sql`) granted `INSERT` on `parcels` for the columns a new parcel needs only (`id`, `state`, the fact columns, `created_by`, `updated_at`, `updated_by`), so the app can never add a parcel that is not synthetic, an estimated lot or one at a chosen version, and `UPDATE` on `archived_at` and `archived_by`. There is still no `DELETE` on `parcels`: nothing in the app deletes a parcel. Ticket 40 (`0010_content_edits.sql`) granted `SELECT` and `UPDATE (area, version)` on `learning_figure_rows`, so the app can change a figure row's area but never its lots, add or delete a row, or hold a lot-level fact; and `SELECT`, `INSERT` and `UPDATE` on `site_text`, never `DELETE`. A figure edit writes an estimated lot's `area_ha` with the parcel fact grant from ticket 37. Ticket 42 (`0011_documents.sql`) granted `SELECT` on `documents` and `document_versions`, `INSERT` on `documents` for `parcel_id`, `title`, `kind` and `created_by` only (the database picks the ID, and a document cannot be added archived), `UPDATE` on `documents` for `archived_at` and `archived_by` only, and `INSERT` on `document_versions`: never `UPDATE` or `DELETE` on a version, or `DELETE` on a document. Ticket 44 (`0014_land_record_ref.sql`) granted `UPDATE` and `INSERT` on `parcels.land_record_ref` only: a reference, never a record. Ticket 43 (`0013_land_reports.sql`) granted `SELECT` on `land_reports` and `INSERT` on it for `parcel_id`, `change_log_id`, `report` and `submitted_by` only: never `UPDATE` or `DELETE`, so a report is never rewritten or removed by the app (Undo adds an entry instead). The new `evidence` columns are covered by ticket 38's table grants; their foreign keys stop an item citing another parcel's document. `npm run db:check` (`scripts/lib/app-role-check.ts`) checks these column grants exactly. Their table constraints still hold every row: evidence stays synthetic, and citations name evidence on the same parcel.
  - **Climate screening (ticket 45).** `dland_app` has select, insert, update and delete on `screening_findings` and `screening_evidence`, as on the other tables under a parcel. `npm run db:check` fails if it has more or less. Every write goes through `requireAdmin()` and the parcel write path, which logs it.
  - **Likely emissions (ticket 46).** `dland_app` has select, insert, update and delete on `option_emissions` and `emission_evidence`, as on the other tables under a parcel; `options.resilience_benefits` falls under ticket 38's grant. `npm run db:check` fails if it has more or less on the two tables. Every write goes through `requireAdmin()` and the parcel write path, which logs it. *Ticket 47:* `options.green_use` falls under the same grant, so `0017_option_green_use.sql` adds none.
  - **Every edit is admin-only and checked twice:** `requireAdmin()` in each Server Action and route, and the validation in §9.4 before every write.
  - **Uploads** are type-checked by content, size-limited, stored privately, downloaded only by signed-in users as attachments under a sandbox CSP, and marked sample-only until D26. *As built in ticket 42:* at most 4 MB (§10.9); the database refuses a version that is not `sample`, too large, of another type or whose size does not match its content. Raising the Server Action body limit to 4.25 MB applies to every Server Action, not only uploads; each still calls `requireUser()` or `requireAdmin()` first. Previews copy the database, so **every preview holds a copy of the uploaded documents**, as it does of accounts.
  - **No real content before D26.** Edit, upload and report forms say that content must be synthetic or invented samples. This is a rule people follow, not something the app can detect, which is why D26 must come before any real use.
- **Still required before real land data:** an append-only audit trail, a decision on the data region (§18, question 8), and the leaked-environment risk above. *From 7 Dec 2026* these are part of D26 (§18, item 9), together with document storage, access to documents and MyLAND access.
- No third-party runtime requests from the browser. A strict Content Security Policy (`default-src 'self'`) still works, because the browser only talks to the app's own server.
- Coded rules are a **representation** of a proposed process, not legal authority. `/method` says so explicitly.

---

## 17. Extension points (future phases, not built)

The design leaves clean seams for a later, separately approved phase:

| Future capability | Seam |
|---|---|
| Official land records (JKPTG/JUPEM), JPPH valuation benchmarks | An import job that validates and loads official data into the same tables; `lib/db/`, validation and engine are unchanged. *From ticket 44 (D30):* a real MyLAND connection is a new implementation of `LandRecordSource`, after D26 |
| Enterprise audit trail | `action_history` records the user from ticket 22; `change_log` (Phase 6) is append-only for the app role. Making both append-only for every role, logging account changes, and keeping records off preview copies remain |
| Caching for larger datasets | Cache `getParcels()` results and clear the cache after a seed or an edit |
| GIS layers and authoritative boundaries | The Phase 3 state map (D21) is illustrative; authoritative layers would replace its bundled outlines, and parcel data would gain geometry |
| Revised weights after pilot feedback | New `SCORING_CONFIG.version`; old versions kept for reproducibility |
| Finer roles | Sign-in and the `user` and `admin` roles are built (§10.6). Roles for the stakeholders in brief §2 (for example per ministry) would extend `users.role` and `requireUser()` |

---

## 18. Open questions

1. ~~Confirm the material trade-off rule (D10).~~ **Confirmed** 2 December 2026 as written (top option rates ≤ 1 where the baseline rates ≥ 3). No "conflicting evidence" field is added for the MVP; conflicting evidence is described in the check or rating `reason`.
2. ~~Confirm the action tracker's `approvalStatus` values.~~ **Confirmed** 2 December 2026: `not_started`, `in_consultation`, `pending_approval`, `on_hold`. There is no `approved` value.
3. ~~Confirm the Node.js version.~~ **Confirmed** 2 December 2026: Node.js 22 LTS (D16).
4. ~~Rename `BRIEF MD FILE.md` to `BRIEF.md`.~~ Done.
5. ~~Approve the database deviation (D11).~~ **Approved** by the product owner, 2 December 2026. *Changed 4 Dec 2026:* at the product owner's request, `BRIEF.md` now lists every approved deviation (D11, D18–D23) in an amendments section at its top; its original text is not edited.
6. ~~Who may edit the shared action tracker?~~ **Approved** 2 December 2026: anyone with the link may edit and reset it during the synthetic-data demonstration. Authentication remains required before any real data is stored (§16).
7. ~~Is Neon region `ap-southeast-1` (Singapore) acceptable?~~ **Approved** 2 December 2026 for synthetic demonstration data. Whether a Malaysian region is needed is revisited before any real data is stored.
8. ~~From ticket 21 the database also holds users' names and email addresses (real personal data under the PDPA 2010) in `ap-southeast-1` (Singapore), and in every preview branch. Is that acceptable for the demonstration, or must accounts be limited (for example to work email addresses)?~~ **Approved** 4 December 2026: storing users' names and email addresses in `ap-southeast-1`, including the copies on preview branches, is acceptable for the demonstration. Sign-up stays open to any email address (no domain limit); an administrator still activates each account.
9. **Open (D26, added 7 Dec 2026).** Before any real document, record or MyLAND connection is used, the product owner decides: which real data may be stored (titles, plans, valuations, reports) and how it is classified; where it is hosted (a Malaysian region instead of `ap-southeast-1`, item 7); whether documents move from Postgres to object storage; who may see documents (every signed-in user, or by ministry or role, §17 "Finer roles"); how long documents and the change log are kept; whether preview copies may hold them; an append-only audit trail; the access agreement for MyLAND; and the leaked-environment risk (§16). Until it is decided, Phases 6 and 7 hold synthetic, estimated and sample content only. *Added 22 Dec 2026 (item 10):* D26 also covers real survey results, flood maps, land inventories, emission factors and measured reductions.
10. ~~Phase 7 (tickets 45–47): are D31–D33 approved, and with which choices?~~ **Approved** 22 December 2026, as proposed. `BRIEF.md` lists them as amendments.
    - **Levels (45).** Low, moderate and high concern for all seven conditions, with one line of guidance each.
    - **Estimated lots (45, 46).** They start as not assessed; administrators may screen them later with invented content, as for their checks and ratings.
    - **Estimates (46).** One typed figure per source, in tCO₂e.
    - **Totals (46).** None.
    - **Measured reductions (46).** This part stays empty, with no way to enter a figure, until D26.
    - **Labels (47).** One label per option, none on disposal, and a review date for temporary use.
    - **Sample data.** The 12 original parcels are kept word for word, so samples go on parcels 13–40 only. Production is not re-seeded: every parcel there starts as not assessed, and an administrator enters a few samples by hand.
    - **D26.** Real survey results, flood maps, land inventories, emission factors and measured reductions join the list in item 9.
