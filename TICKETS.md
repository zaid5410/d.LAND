# d.LAND — Build tickets

Tickets for building the MVP described in [`ARCHITECTURE.md`](./ARCHITECTURE.md). The screens must match the [mockup canvas](https://claude.ai/artifact/Ew3kZyw6Dgzhw2nDiQ6vP6) (artboard names are given on each screen ticket) and the current clickable mockup in this repository.

**Order.** Tickets keep their numbers, but they are built in this order (changed 3 Dec 2026):

**1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 12 → 10 → 11 → 13 → 14 → 15 → 16 → 17 → 18 → 19 → 20**

Ticket 12 (CI) moves up to straight after ticket 9, the first point where all its dependencies (1, 8, 9) are met. Every PR from ticket 10 onwards is then checked automatically before it can merge. The architecture's "logic before UI" principle (§2) still applies: tickets 1–12 build and test everything below the screens, and tickets 13–20 connect the screens. Each ticket lists what it depends on. The table below the review loop is listed by ticket number, not build order.

**Definition of done (every ticket).**
- Delivered as a pull request into `main`, with a passing CI run (once ticket 12 is merged, which is from ticket 10 onwards).
- `npm run lint`, `npm run typecheck` and `npm test` pass; new logic has unit tests.
- No real data, no secrets in Git, no wording that implies approval ("approved", "recommended action", "savings", "live"), per §11.
- Screen tickets: matches its artboard, works at 360 px and 1280 px, keyboard-operable, and has a Playwright journey test (§12.3). The journey test also checks that the rendered page contains none of the banned words above.
- **Reviewed by Sonnet** through the review loop below, with a final verdict of **Clean**, and every finding fixed or answered in the pull request.

## Review loop (every ticket)

Every ticket is built by one model and reviewed by a different one. **Sonnet is the reviewer.** The builder never reviews its own work.

1. **Build.** The builder works on its session's assigned branch, or on a branch named `ticket/<number>-<short-name>`, and opens a pull request into `main` that names the ticket.
2. **Review.** The builder runs the `ticket-reviewer` agent (`.claude/agents/ticket-reviewer.md`, pinned to Sonnet) with only the ticket number and branch name. The reviewer reads the ticket and the raw diff itself; it gets no summary from the builder, and it cannot edit files.
3. **Record.** The builder posts the reviewer's findings, unchanged, as a comment on the pull request.
4. **Fix.** The builder fixes each finding, or replies on the pull request explaining why it is not a problem.
5. **Repeat.** Run the reviewer again on the updated branch. Repeat steps 2–4 until the verdict is **Clean**.
6. **Merge.** Only when the verdict is Clean, CI passes and the definition of done is met. The owner gives the go-ahead to merge.

The reviewer reports findings as **Blocking**, **Should fix** or **Minor**, each with the file, the line and a fix. A Clean verdict means no Blocking or Should-fix findings remain; Minor findings may be left with a reply.

If the reviewer agent is unavailable, run the same review in a separate Claude Code session on Sonnet: give it the ticket text and the output of `git diff origin/main...HEAD`, and the instructions in `.claude/agents/ticket-reviewer.md`.

| # | Ticket | Depends on |
|---|---|---|
| 1 | Project tooling and Node 22 pin | — |
| 2 | Domain types and scoring configuration | 1 |
| 3 | Synthetic parcel data file (12 parcels) | 2 |
| 4 | Validation: parcel data and action edits | 2, 3 |
| 5 | Decision engine part 1: Gates 1–3 | 2 |
| 6 | Decision engine part 2: baseline comparison and recommendation | 5 |
| 7 | View-model: filters, portfolio totals, formatting, default actions | 6 |
| 8 | Database schema and migration runner | 1 |
| 9 | Seed and reset scripts | 4, 8 |
| 10 | Server-only data access layer | 8, 9 |
| 11 | Neon and Vercel environments | 8, 9 |
| 12 | CI pipeline, Playwright setup and branch protection | 1, 8, 9 |
| 13 | App shell: banner, error pages, mockup clean-up, security headers | 10, 12 |
| 14 | Overview screen, including map positions | 7, 10, 13 |
| 15 | Land register screen | 7, 10, 13 |
| 16 | Assessment screen | 6, 10, 13 |
| 17 | Scenarios screen | 6, 10, 13 |
| 18 | Action tracker screen | 4, 7, 10, 13 |
| 19 | Method & limits screen (static) | 2, 13 |
| 20 | Design, accessibility and demo check; README | 14–19, 11 |

---

## 1. Project tooling and Node 22 pin

**Goal.** Give the repository the tools and scripts every later ticket needs.

**Scope**
- Add dev dependencies: `vitest`, `@playwright/test`, `tsx` (to run scripts). Add dependencies: `@neondatabase/serverless`, `server-only`.
- Add the `package.json` scripts listed in §4: `test`, `test:db`, `test:e2e`, `db:migrate`, `db:seed`, `db:reset` (script bodies can be placeholders until tickets 8, 9 and 12).
- `vitest.config.ts` with two projects: unit (`tests/*.test.ts`) and db (`tests/db/**`).
- ESLint `no-restricted-imports` rules for the dependency rules in §5: `lib/` (except `lib/db/`) may not import React, Next.js or `lib/db/`; `lib/db/` may not import the engine or view-model; components may not import `lib/db/`.
- Pin Node.js 22 (D16): `package.json#engines` = `22.x`, `.nvmrc` = `22`, and the Vercel project's Node.js version = `22.x`.
- `.env.example` with `DATABASE_URL=` and `DATABASE_URL_UNPOOLED=` (names only). `.gitignore` keeps ignoring `.env*` but not `.env.example`.

**Acceptance criteria**
- [ ] `npm ci && npm run lint && npm run typecheck && npm test && npm run build` passes on Node 22.
- [ ] A deliberate bad import (for example React inside `lib/decision-engine.ts`) fails `npm run lint`.
- [ ] The next Vercel build log shows Node 22.

**Architecture:** §4, §5, §6, D16.

---

## 2. Domain types and scoring configuration

**Goal.** Write the shared types and the single, versioned scoring configuration.

**Scope**
- `lib/types.ts`: the brief §6 source types exactly (`Utilisation`, `Pathway`, `CheckStatus`, `Evidence`, `Check`, `Rating`, `Dimension`, `Parcel`, `LandOption`) and the derived types in §7.2 (`Gate1Result`, `Gate2Result` as a discriminated union with `not_assessed`, `Gate3Result`, `OptionAssessment`, `ReviewFlag`, `ParcelRecommendation`).
- Action tracker types: `ApprovalStatus` (`not_started | in_consultation | pending_approval | on_hold`, no `approved`) and `ActionRow`.
- `lib/config/scoring.ts`: `SCORING_CONFIG` as in §8.1, including the material trade-off thresholds (≤ 1 vs baseline ≥ 3, D10).
- `tests/helpers/builders.ts`: `makeParcel()`, `makeOption()`.

**Acceptance criteria**
- [ ] A test asserts the weights sum to 100 and every `Dimension` has a weight.
- [ ] `further_review` is not a member of the `Pathway` input type (it appears only in outputs).
- [ ] No `approved` value exists in `ApprovalStatus`.

**Architecture:** §7, §8.1, D7, D8, D10.

---

## 3. Synthetic parcel data file (12 parcels)

**Goal.** Write `data/parcels.json`: the seed source for the database. The mockup's `lib/mock-data.ts` does not follow the brief's data model, so this is written fresh (reusing the mockup's parcel IDs, names and figures where they fit, so the screens keep their look).

**Scope**
- 12 parcels in the brief §6 shape, every evidence record `synthetic: true`, illustrative coordinates within the stated state, synthetic IDs such as `DL-SEL-001`.
- Every parcel has a `retain` option.
- Covers all 10 required cases in §9.1, including: community space, green space (inspired by former SK Danau Perdana), housing/encroachment (inspired by the KL case), a Gate 1 legal fail, unknown title, flood-risk uncertainty, strategic retention, complete competing options, a tie, and a favourable score blocked by law (`DL-WPK-002`).
- At least one parcel with `location: null`, and at least one with a missing `annualHoldingCostMyr`.
- `tests/fixtures.test.ts`: the file has 12 parcels, passes `validateParcels()`, and each required case is present, checked from the engine's output rather than hand-maintained flags. The validation and engine assertions are switched on as tickets 4 and 6 land; ticket 6 is not done until all 10 cases pass.

**Acceptance criteria**
- [ ] All 10 required cases are found by the fixtures test.
- [ ] `DL-SEL-001` produces a suggested option and `DL-WPK-002` is blocked at Gate 1, matching the Assessment and AssessmentBlocked artboards.
- [ ] No real lot numbers, titles, valuations or exact coordinates.

**Architecture:** §9.1, brief §6.

---

## 4. Validation: parcel data and action edits

**Goal.** Hand-written, pure validators with clear issue lists.

**Scope**
- `validateParcels(input: unknown)` in `lib/validation.ts` with every rule in §9.4 (unique IDs, enums, area > 0, costs ≥ 0 except signed net cost, ratings 0–5 or null with all five present, evidence references on the same parcel, ISO dates, reasons for `fail`/`not_applicable`, Malaysia bounding box, `synthetic === true`; warning for no `retain` option).
- `validateActionEdit(input: unknown, knownParcelIds)` (the caller passes the existing parcel IDs, keeping it pure): parcel exists, `approvalStatus` is one of the four values, `dueDate` null or ISO date, text fields non-empty and at most 500 characters. Returns field-level errors for the form.

**Acceptance criteria**
- [ ] `tests/validation.test.ts` has one failing input per rule (duplicate IDs, invalid date, negative area, rating 6, dangling evidence ID, non-synthetic record, missing dimension, `approved` status, over-long text).
- [ ] The real `data/parcels.json` passes.

**Architecture:** §9.4.

---

## 5. Decision engine part 1: Gates 1–3

**Goal.** Pure gate functions with the exact rules in §8.

**Scope**
- `evaluateGate1(option)`: `restricted` on any fail, `verification_required` on any unknown or **zero checks**, otherwise `eligible`; `not_applicable` is non-blocking.
- `evaluateGate2(option, gate1, config?)`: `not_assessed` unless Gate 1 is `eligible`; `incomplete` with the missing dimensions if any rating is null (no partial total); otherwise the integer score and band. Assert `Number.isInteger(score)`.
- `evaluateGate3(option)`: map responsibility fields and always attach the advisory notice.
- `scoreBand(score, config?)`.

**Acceptance criteria**
- [ ] Unit tests cover every Gate 1–3 row in the §12.1 table: all 5s = 100 `high`; all 0s = 0 `low`; null rating → `incomplete`; Gate 1 fail with all 5s → `not_assessed`; unknown → blocked; `not_applicable` non-blocking; zero checks → `verification_required`; band boundaries 49/50/74/75.
- [ ] No code path can produce a score for a non-eligible option (enforced by the type, D8).

**Architecture:** §8.2, §8.3, §8.6, D6, D8.

---

## 6. Decision engine part 2: baseline comparison and recommendation

**Goal.** Compare options with the retain baseline and produce the parcel recommendation.

**Scope**
- `assessOption(option, baseline, config?)` including `vsBaseline` (§8.4): score difference only when both scores are complete, capital and annual net cost, funding status, risks and non-monetised impacts side by side. Costs labelled indicative/modelled.
- `recommendParcel(parcel, config?)` (§8.5): `no_eligible_options`, `missing_evidence`, `tie`, `low_score`, `material_trade_off`, `no_baseline` flags; strategic retention preserved; `suggestedOptionIds` shown for review even under `further_review`; deterministic `rationale[]` from fixed templates; `scoringVersion` on every result.

**Acceptance criteria**
- [ ] Unit tests for the remaining §12.1 rows: tie → both IDs, `further_review`; retain on top → `retain`; no eligible options → blocking checks listed; material trade-off flag raised.
- [ ] Determinism test: same input → deep-equal output; input not mutated (frozen input).
- [ ] Never outputs an "approved" state or auto-selects through a tie.

**Architecture:** §8.4, §8.5, §8.7, D10.

---

## 7. View-model: filters, portfolio totals, formatting, default actions

**Goal.** The pure functions the screens call.

**Scope**
- `lib/filters.ts`: filter type, parse/serialise URL search parameters (`state`, `ministry`, `utilisation`, `q`), `applyFilters`.
- `lib/portfolio.ts`: `summarisePortfolio(parcels, filters)` per §10.3, with known/missing counts for holding cost and a pathway breakdown that always sums to the parcel count.
- `lib/format.ts`: RM amounts, hectares, `en-GB` dates (`2 Dec 2026`), percentages; null shows "Not recorded".
- `lib/actions.ts`: `buildDefaultActions(parcels)` from Gate 3 / `further_review` next steps, and `mergeActions(defaults, savedRows)`.
- Map projection helper for §10.5: linear lat/lng → SVG coordinates for Peninsular Malaysia and Borneo; parcels with `location: null` returned separately.

**Acceptance criteria**
- [ ] `tests/portfolio.test.ts`: totals reconcile with filters; breakdown sums to the count; missing denominators reported.
- [ ] Filter parse → serialise round-trips; unknown parameters are ignored.
- [ ] `format.ts` never renders `0` or a bare dash for a missing value.
- [ ] `mergeActions` replaces only the parcels that have a saved row.

**Architecture:** §10.1, §10.3, §10.4, §10.5, §11.

---

## 8. Database schema and migration runner

**Goal.** Create the tables in §9.2 through numbered SQL migrations.

**Scope**
- `db/migrations/0001_init.sql`: `parcels`, `evidence`, `options`, `option_checks`, `option_ratings`, `check_evidence`, `rating_evidence`, `action_rows`, `action_history`, with every constraint in §9.2 (enum checks, ranges, both-or-neither lat/lng, `synthetic` must be true, `ON DELETE CASCADE`, composite evidence keys).
- `scripts/migrate.ts` (`npm run db:migrate`): applies pending files in order, each in a transaction, recorded in `schema_migrations`. Uses `DATABASE_URL_UNPOOLED`.
- Two database roles (§16): an owner role for migrations, and an app role that can read and write data but not change the schema.
- ~~**Open question for the owner, settle before building:** `@neondatabase/serverless` connects over HTTP/WebSocket, which the plain Postgres 18 container used in CI (§12.4) does not serve. Decide how scripts and tests connect outside Neon, for example a standard Postgres driver for scripts and tests, or a Neon-compatible proxy in the CI job.~~ **Settled** 3 December 2026: the standard `pg` driver for the app, scripts and tests; `@neondatabase/serverless` is removed (D17).

**Acceptance criteria**
- [ ] Migrations apply to an empty database; running them again changes nothing.
- [ ] Direct inserts of a rating of 6, an `approved` status, or cross-parcel evidence are rejected by the database.
- [ ] No score, band, gate or recommendation columns exist (D13).

**Architecture:** §9.2, §9.3, §16, D12, D13.

---

## 9. Seed and reset scripts

**Goal.** Load `data/parcels.json` into the database safely.

**Scope**
- `scripts/seed.ts` (`npm run db:seed`): validate first and stop with all issues if invalid; otherwise replace all parcel data and clear `action_rows` in **one transaction**.
- `npm run db:reset`: drop, migrate, seed.
- Production guard: both refuse to run against the Neon `main` branch unless `--allow-production` is passed.

**Acceptance criteria**
- [ ] An invalid fixture leaves the previous data untouched.
- [ ] Running the seed twice gives the same result.
- [ ] Without the flag, the scripts refuse to run against production.

**Architecture:** §9.3.

---

## 10. Server-only data access layer

**Goal.** The only code that talks to the database.

**Scope**
- `lib/db/client.ts` (`pg` connection pool from `DATABASE_URL`, D17), `lib/db/parcels.ts` (`getParcels()`, `getParcel(id)`), `lib/db/actions.ts` (`getActionRows()`, `updateActionRow()` with `version` check and history entry in one transaction, `resetActionRows()` with one `reset` history entry).
- Every module starts with `import 'server-only'`. Parameterised queries only.
- Loaded parcels are assembled in a stable order, validated with `validateParcels()`, and deep-frozen; invalid data throws with every issue listed (§9.5).
- Integration tests in `tests/db/` for every row of the §12.2 table.

**Acceptance criteria**
- [ ] Seed → `getParcels()` deep-equals `parcels.json` in parcel ID order (§9.5), with nulls, array order within each parcel and negative net costs preserved.
- [ ] An out-of-date `version` is rejected; a reset empties `action_rows`.
- [ ] `getParcel('DL-XXX-999')` returns `null`.
- [ ] Importing `lib/db/` from a client component fails the build.

**Architecture:** §5, §9.5, §10.4, §12.2.

---

## 11. Neon and Vercel environments

**Goal.** Each environment uses its own database branch (§13).

**Scope**
- Neon project `d.LAND` (`ap-southeast-1`): `main` (production) and `dev` (local development) branches.
- Install the Neon–Vercel integration so each preview deployment gets its own branch from `main`, deleted when the PR closes. It sets `DATABASE_URL` and `DATABASE_URL_UNPOOLED` for production and previews.
- Vercel build command: `npm run db:migrate && npm run build`.
- The app connects as the app role (ticket 8) and migrations as the owner role (`DATABASE_URL_UNPOOLED`). The integration puts the owner role in both variables, so on Vercel the app role's login (`dland_web`) comes from `DATABASE_APP_USER` and `DATABASE_APP_PASSWORD`, which replace the user and password in `DATABASE_URL` (§13). *(Changed while building, 3 Dec 2026.)*
- Record the `main` branch's compute endpoint ID (`ep-…`) in `PRODUCTION_NEON_ENDPOINT` (`scripts/lib/guard.ts`), and remove the unit test that expects it to be unset, so `db:reset` works on `dev` without `--allow-production`.
- Migrate and seed production once, deliberately, with `--allow-production`.
- Confirm point-in-time restore is available on the `main` branch.

**Acceptance criteria**
- [ ] A test PR's preview deployment uses its own Neon branch (not `main`) and runs its migrations there.
- [ ] Production shows the 12 seeded parcels.
- [ ] No connection string appears in Git, CI logs or client bundles.

**Architecture:** §13, §16, D14.

---

## 12. CI pipeline, Playwright setup and branch protection

**Goal.** Every PR is checked automatically before it can merge.

**Scope**
- `.github/workflows/ci.yml` on PRs and pushes to `main`, Node from `.nvmrc`, Postgres 18 service container, running the §12.4 command chain, plus `npx playwright install --with-deps chromium` before `test:e2e`. CI sets both `DATABASE_URL` and `DATABASE_URL_UNPOOLED` to the Postgres service container (no secrets). *(Added while building, 3 Dec 2026: CI also creates a `dland_web` login role and runs `db:check`, the build, `check:bundle` and the browser tests as that role, as on Vercel; §12.4.)*
- `playwright.config.ts` (Chromium; 1280 px default, 360 px project for the register and action tracker) that builds, starts the app against the seeded CI database, and runs `tests/e2e/`. One smoke test that loads `/` and checks that the banner shows the exact text "Synthetic demonstration data — not for official decisions." (already in `app/layout.tsx`). The smoke test runs in both the 1280 px and 360 px projects until tickets 15 and 18 add their journeys.
- A first integration test, `tests/db/smoke.test.ts`: after `db:migrate`, every §9.2 table exists, and running migrations a second time changes nothing. Ticket 12 is built before ticket 10, so without it `npm run test:db` would find no test files and fail CI. Do not set `passWithNoTests`: an empty `tests/db/` should stay a failure. Ticket 10 adds the full §12.2 integration tests alongside it. *(As built, 3 Dec 2026: tickets 10 and 11 merged before ticket 12, so `tests/db/` already had the §12.2 tests. The smoke test checks the database the real `npm run db:migrate` command migrated, which the other integration tests, each on a fresh database, do not.)*
- Branch protection on `main`: CI must pass; changes come through pull requests. The owner sets this in GitHub (Settings → Rules → Rulesets), because the build session cannot change repository settings. A ruleset that already requires pull requests only needs the CI status check added.

**Acceptance criteria**
- [ ] A PR that breaks a unit, integration or browser test cannot be merged. The owner confirms this after adding the CI check to the ruleset, because the build session cannot read or change repository settings. For integration tests this is shown with the smoke test; ticket 10's tests are covered by the same CI step when they land.
- [ ] CI needs no secrets.

**Architecture:** §12.3, §12.4, D14, D15.

---

## 13. App shell: banner, error pages, mockup clean-up, security headers

**Goal.** Turn the mockup shell into the real app shell.

**Scope**
- Banner text exactly: "**Synthetic demonstration data — not for official decisions.**" (replaces "Clickable mockup…"); not dismissible; on every page. Ticket 12's smoke test must still pass; extend it to check that the "Clickable mockup" sentence is gone.
- `app/error.tsx`: "The demonstration data failed its checks" (or "could not be loaded"), with details only in the server log.
- `not-found.tsx` used for unknown parcel IDs via `notFound()`.
- Remove mockup leftovers: `generateStaticParams`/`dynamicParams` from the assessment and scenario pages; the separate `/land/no-results` route (replaced by the in-page empty state in ticket 15); `lib/mock-data.ts` once tickets 14–19 no longer use it; disabled placeholder buttons.
- Content Security Policy header (`default-src 'self'`) alongside the existing headers in `next.config.ts`.
- Shared UI primitives reorganised into `components/ui/` and `components/layout/` per §6, keeping the mockup's tokens and look.

**Acceptance criteria**
- [ ] The banner is visible on every route, including error and not-found pages.
- [ ] `/assessment/DL-XXX-999` shows the not-found page.
- [ ] No page imports `lib/mock-data.ts` (final check in ticket 20).
- [ ] No CSP violations in the browser console on any page.

**Architecture:** §6, §9.5, §10.1, §11, §16.

---

## 14. Overview screen, including map positions

**Design:** artboard **Main**. **Route:** `/`.

**Scope**
- Server: `getParcels()`, recommendations for all parcels, `summarisePortfolio`.
- Client: `FilterBar` (URL parameters, inside `<Suspense>`), metric tiles that respond to filters, pathway breakdown, risk flags.
- `SchematicMap` places markers from each parcel's coordinates (ticket 7 helper), coloured by utilisation with text labels, and lists "location not recorded" parcels beside the map. Caption: "Schematic, illustrative locations — not parcel boundaries."
- Holding cost shows its denominator ("RM x across 9 of 11 parcels; 2 not recorded").

**Acceptance criteria**
- [ ] Matches the Main artboard.
- [ ] Changing a filter updates the URL, tiles and map together; reloading keeps the filter.
- [ ] No figure on the page is hard-coded.
- [ ] Playwright: `tests/e2e/overview.spec.ts`.

**Architecture:** §10.2, §10.3, §10.5.

---

## 15. Land register screen

**Design:** artboards **Register** and **RegisterEmpty**. **Route:** `/land`.

**Scope**
- Server: `getParcels()`.
- Client: search and filters in URL parameters; parcel table; selecting a row opens a detail panel with the parcel's evidence (`EvidenceList`); in-page empty state "No parcels match these filters — clear filters" (replaces `/land/no-results`).
- Each row links to its assessment and scenarios.

**Acceptance criteria**
- [ ] Matches both artboards.
- [ ] Search and filters narrow the table and survive a reload; the empty state appears and "clear filters" restores the list.
- [ ] Table has a caption and scoped headers; scrolls inside a labelled region at 360 px.
- [ ] Playwright: `tests/e2e/register.spec.ts` (1280 px and 360 px).

**Architecture:** §10.1, §10.2, §11.

---

## 16. Assessment screen

**Design:** artboards **Assessment** (`DL-SEL-001`) and **AssessmentBlocked** (`DL-WPK-002`). **Route:** `/assessment/[id]`.

**Scope**
- Server: `getParcel(id)` (or `notFound()`), `recommendParcel`.
- Components: `DecisionSummary`, `Gate1Table` (every check with evidence), `Gate2Scorecard` (contributions, missing dimensions, band), `Gate3Panel` (responsibilities and advisory notice), stepper, `OptionPicker` (client) to choose which options to show.
- Works for all 12 parcels, not only the two in the mockup.
- Wording: "suggested for review", "eligible for comparative appraisal".

**Acceptance criteria**
- [ ] `DL-SEL-001` matches Assessment; `DL-WPK-002` matches AssessmentBlocked, with no score shown for the blocked option.
- [ ] Tie, missing-evidence and retain outcomes display their flags and rationale.
- [ ] `scoringVersion` is shown.
- [ ] Playwright: `tests/e2e/assessment.spec.ts`.

**Architecture:** §8, §10.2, D8.

---

## 17. Scenarios screen

**Design:** artboard **Scenarios**. **Route:** `/scenarios/[id]`.

**Scope**
- Server: `getParcel(id)` (or `notFound()`), `assessOption` → `vsBaseline` for each option.
- `ScenarioTable`, `BaselineDelta`, `NonMonetisedImpacts`; blocked options clearly marked; optional column toggle.
- Works for every parcel (the mockup only has `DL-SEL-001`). A parcel without a retain baseline shows the `no_baseline` notice.
- Costs labelled "indicative / modelled"; never "savings".

**Acceptance criteria**
- [ ] Matches the Scenarios artboard for `DL-SEL-001`.
- [ ] Every option is compared with the retain baseline; score differences only when both scores are complete.
- [ ] Playwright: `tests/e2e/scenarios.spec.ts`.

**Architecture:** §8.4, §10.2.

---

## 18. Action tracker screen

**Design:** artboard **Actions**. **Route:** `/actions`.

**Scope**
- Server: `getParcels()` + `getActionRows()`, shown as `mergeActions(buildDefaultActions(parcels), saved)`.
- Server Actions in `app/actions/actions.ts`: `updateAction` (validate with `validateActionEdit`, save with `version`, write history, refresh the page) and `resetActions`.
- Client: `ActionTable`, `ActionEditor` with field-level errors, working Save and Cancel, optimistic update that rolls back with a message on failure, conflict message "This row was changed by someone else. Reload to see the latest version.", `ResetButton` with a confirmation step.
- Notice: edits are shared with everyone using the demo, are not linked to any person, and are not an official record.
- Status options are the four approved values; no "approved".

**Acceptance criteria**
- [ ] Matches the Actions artboard.
- [ ] An edit survives a reload and is visible from a second browser.
- [ ] Invalid input shows field errors and saves nothing.
- [ ] A stale edit is rejected with the conflict message.
- [ ] Reset asks for confirmation, then restores every default.
- [ ] Playwright: `tests/e2e/actions.spec.ts` (1280 px and 360 px).

**Architecture:** §9.2, §10.4, §16.

---

## 19. Method & limits screen (static)

**Design:** artboard **Method**. **Route:** `/method`.

**Scope**
- Renders `SCORING_CONFIG` directly (weights, bands, version, "illustrative, unvalidated" status), the pathway and utilisation taxonomy, gate rules, data sources, limitations and human oversight. **Does not read the database** (§10.1).
- States that coded rules represent a proposed process and are not legal authority; that the data is synthetic and held in a demonstration database; and that action tracker edits are shared and unaudited.

**Acceptance criteria**
- [ ] Matches the Method artboard.
- [ ] Changing a weight in `SCORING_CONFIG` changes the page with no other edit.
- [ ] Playwright: `tests/e2e/method.spec.ts`.

**Architecture:** §8.1, §10.1, §16.

---

## 20. Design, accessibility and demo check; README

**Goal.** Final check before the demonstration.

**Scope**
- Side-by-side comparison of every screen with its artboard; fix differences.
- Accessibility: keyboard-only walk-through of every screen, visible focus, one `<h1>` per page, labelled controls, WCAG 2.2 AA contrast, status colours always paired with text.
- Manual demonstration check on the production URL (§12.5).
- README: production URL, local setup (`.env.local` from `.env.example`, `npm run db:reset` against the `dev` branch), all scripts, and the testing commands.
- Confirm `lib/mock-data.ts` is deleted and nothing references it.

**Acceptance criteria**
- [ ] Every item in §12.5 passes on production.
- [ ] Every row of the §15 traceability table can be demonstrated.
- [ ] README lets a new developer run the app locally from a clean clone.

**Architecture:** §11, §12.5, §15.

---

# Phase 2 — accounts and land summaries

Added 4 December 2026 at the product owner's request, after the MVP (tickets 1–20) went live. Decisions D18–D20 in `ARCHITECTURE.md` §14 record why. The same definition of done and review loop apply.

**Order:** **21 → 22 → 23 → 24 → 25**. Ticket 23 (data) does not depend on 21 or 22 and may be built alongside them. Tickets 24 and 25 need 21 (login) and 23 (data); 24 also needs 22 (admin pages).

**Wording.** "Approved" is still a banned word on rendered pages (§11), including for accounts: an administrator **activates** an account, and the account is **active**. Test with the existing banned-word check.

**New screens have no artboard yet.** Until the owner adds one to the mockup canvas, a new screen uses the existing shell, page header, tables, tiles and tokens, and the reviewer checks it against the screens already built instead of an artboard.

| # | Ticket | Depends on |
|---|---|---|
| 21 | Accounts, sign-up, login and route protection | 10, 13 |
| 22 | Admin: manage accounts, passwords and named change log | 21 |
| 23 | Expanded synthetic data: every state and federal territory | 3, 4, 9 |
| 24 | Admin: land summary by ministry | 7, 22, 23 |
| 25 | Idle and underutilised land by state | 7, 21, 23 |

---

## 21. Accounts, sign-up, login and route protection

**Goal.** Nobody can see any page or data, or save anything, without signing in to an active account.

**Scope**
- **Migration** `0003_accounts.sql` (§9.2): `users` and `sessions` tables, and the exact `dland_app` grants they need. `db:seed` never touches them; `db:reset` drops them like every other table.
- **Passwords** (`lib/auth/password.ts`, pure apart from `node:crypto`): `scrypt` with a random 16-byte salt per user; the stored string records the algorithm and parameters, so they can be raised later. Comparison with `timingSafeEqual`. Rules: 12–128 characters. No new runtime dependency (D18).
- **Sessions** (`lib/db/sessions.ts`, server-only): a 32-byte random token in the cookie `dland_session` (`HttpOnly`, `Secure` outside local development, `SameSite=Lax`, `Path=/`). The database stores only the token's SHA-256 hash. Sessions last 12 hours from sign-in; sign-out deletes the row. Only an `active` user's session is valid.
- **Auth layer** (`lib/auth/session.ts`, server-only): `getCurrentUser()` (memoised per request with React `cache`), `requireUser()` (redirects to `/login`) and `requireAdmin()` (non-admins get the not-found page). Every page that reads data and every Server Action (`updateAction`, `resetActions`) calls one of them **first**. This is the real check (§10.6).
- **Proxy** (`proxy.ts`, Next.js 16's renamed middleware): an optimistic check only. A request with no `dland_session` cookie is redirected to `/login?next=<path>`, except the public routes `/login`, `/signup`, `/pending` and static files. It never queries the database.
- **Screens:** `/signup` (name, email, password, confirm password), `/login` (email, password), `/pending` ("Your account is waiting for an administrator to activate it"), and a sign-out button with the user's name in the header. The synthetic-data banner stays on every page, including these. `next` is followed only if it is a path on this site (starts with a single `/`), so it cannot redirect away.
- **Sign-up** creates a `pending` user with the `user` role. A pending or disabled account can't sign in; it sees `/pending` (pending) or the generic login error (disabled).
- **Login errors** are always the same generic message ("Email or password is incorrect"), and an unknown email takes about as long as a wrong password (hash a dummy password), so the form doesn't reveal which emails have accounts. After 5 wrong passwords in a row the account is locked for 15 minutes, with the same generic message.
- **Emails** are trimmed, lower-cased and unique. Names are 1–100 characters. Validation is a pure function, `validateSignUp`, in `lib/validation.ts` (no NUL characters, per §9.4).
- **First administrator:** `npm run user:create-admin` creates an active admin, or promotes and activates an existing account. It reads the email from an argument and the password from a hidden prompt, never from the command line. Until ticket 22 ships, `npm run user:activate -- <email>` activates a pending account.
- **Tests:** the journey tests sign in through a Playwright setup project that creates an active user and an admin in the test database and saves their sessions (`storageState`). CI's existing steps are unchanged apart from that setup.

**Acceptance criteria**
- [ ] Signed out, every route except `/login`, `/signup` and `/pending` redirects to `/login`, and returns to the requested page after sign-in.
- [ ] Calling `updateAction` or `resetActions` with no valid session (for example a stale cookie) is refused and saves nothing (integration test).
- [ ] A new sign-up can't see any data until it is activated; a disabled account can't sign in.
- [ ] Sign-out ends the session in the database, not only in the browser.
- [ ] Login gives the same message for an unknown email, a wrong password and a locked account.
- [ ] No password, hash or session token appears in logs, client bundles (`check:bundle`) or the page.
- [ ] `npm run db:check` still passes: the app role has exactly the grants §16 lists.
- [ ] Playwright: `tests/e2e/auth.spec.ts` (sign-up → pending, sign-in, sign-out, protected redirect); every existing journey test still passes, now signed in.

**Architecture:** §9.2, §10.6, §13, §16, D18.

---

## 22. Admin: manage accounts, passwords and named change log

**Design:** no artboard (see above). **Route:** `/admin/users`.

**Goal.** Admins activate and manage accounts in the app, and action tracker edits show who made them.

**Scope**
- `/admin/users` (admins only, via `requireAdmin()`): a table of every account with name, email, role, status and when it was created and last signed in. Pending accounts are listed first.
- Actions, each a Server Action that calls `requireAdmin()` first: **activate**, **disable** (also deletes that user's sessions), **re-enable**, **make admin** / **remove admin**, and **reset password**. An admin can't disable themselves or remove their own admin role, and the last active admin can't be removed or disabled.
- **Reset password** generates a random temporary password and shows it to the admin **once**, to pass on in person. It ends the user's sessions and sets `must_change_password`; at their next sign-in the user must choose a new password at `/account/password` before seeing anything else.
- `/account/password`: any signed-in user can change their password (current password, new password, confirm).
- **Named change log:** migration `0004_action_history_user.sql` adds `changed_by` (user ID, nullable for older rows, `ON DELETE SET NULL`) to `action_history`. `updateActionRow` and `resetActionRows` record the signed-in user. The action tracker shows "Last changed by <name>, <date>" on edited rows, and its notice changes from "not linked to any person" to "shared with everyone signed in; a change log, not an official record".
- An "Admin" link in the navigation, shown only to admins.

**Acceptance criteria**
- [ ] A non-admin gets the not-found page at `/admin/users`, and each admin Server Action refuses a non-admin (integration tests).
- [ ] Activating a pending user lets them sign in; disabling one signs them out at their next request.
- [ ] The last active admin can't be disabled or demoted.
- [ ] After a password reset, the old password and the user's old sessions no longer work, and the user must change the temporary password before seeing any page.
- [ ] An action tracker edit records and shows the editor's name.
- [ ] No rendered page contains "approved".
- [ ] Playwright: `tests/e2e/admin-users.spec.ts`, at 360 px and 1280 px.

**Architecture:** §9.2, §10.4, §10.6, §16.

---

## 23. Expanded synthetic data: every state and federal territory

**Goal.** Enough synthetic parcels that the ministry and state summaries cover all of Malaysia.

**Scope**
- `lib/config/geography.ts`: the 16 states and federal territories in a fixed order (the 13 states, then W.P. Kuala Lumpur, W.P. Putrajaya and W.P. Labuan), spelt exactly as the data already spells them.
- `lib/config/ministries.ts`: each ministry code used in the data (`KPM`, `KKM`, …) with its full name in Malay and English.
- Validation (§9.4): a parcel's `state` must be one of the 16 and its `ministry` one of the codes in `ministries.ts`.
- `data/parcels.json` grows from 12 to about 40 parcels: every state and federal territory has at least one parcel, and at least 10 ministries are used. Each utilisation value (`idle`, `underutilised`, `utilised`, `unknown`) appears in at least 8 states. All new data is synthetic, with synthetic identifiers in the existing pattern and illustrative coordinates inside the stated state (W.P. Labuan falls inside the Borneo map projection).
- **The 12 existing parcels stay exactly as they are**, so the demo parcels and every required case in §9.1 still hold. New parcels must keep `tests/fixtures.test.ts` passing; their options, checks and ratings follow the same rules.
- Update the tests and journey tests that assume 12 parcels (for example `fixtures.test.ts`, `overview.test.ts`, `seed.test.ts` and the overview, register and action tracker journeys) to use the fixture's real counts, not a new hard-coded number.
- The schematic map, register and action tracker still read clearly with about 40 parcels (markers are spread apart, tables scroll), at 360 px and 1280 px.
- Production is re-seeded once after merging (`db:seed --allow-production`), which clears saved action tracker edits (§9.3). The owner is told before this happens.

**Acceptance criteria**
- [ ] `fixtures.test.ts` checks that all 16 states and territories appear, at least 10 ministries are used, and every §9.1 case still holds.
- [ ] Validation rejects an unknown state or ministry code.
- [ ] The 12 original parcels are unchanged (a test compares them with a stored copy).
- [ ] Every journey test passes with the larger data.

**Architecture:** §9.1, §9.4, D19.

---

## 24. Admin: land summary by ministry

**Design:** no artboard (see above). **Route:** `/admin/ministries`.

**Goal.** Admins can see how many federal parcels each ministry holds, and their total area.

**Scope**
- Pure function `summariseByMinistry(parcels)` in `lib/ministries.ts`. For each ministry it gives the number of parcels and the total area (ha), split by utilisation (`idle`, `underutilised`, `utilised`, `unknown`: count and hectares each), and its share of all parcels and all hectares. It also gives a total row.
- `/admin/ministries` (admins only, via `requireAdmin()`): metric tiles for the total number of ministries, parcels and hectares; a table with one row per ministry (full name and code), sorted by total area, largest first, with the total row last. A state filter (URL parameter, `FilterBar` style) narrows the summary.
- Each ministry links to the land register filtered to that ministry (`/land?ministry=…`).
- Figures come from the database through `getParcels()`, never hard-coded. Area uses `format.ts` (`12.5 ha`); shares are percentages to one decimal place.
- The "Admin" navigation from ticket 22 gains this page.

**Acceptance criteria**
- [ ] The totals reconcile: the sum of the ministry rows equals the total row, and the total equals `summarisePortfolio`'s parcel count and area for the same filter (unit test).
- [ ] Each ministry's utilisation counts add up to its parcel count (unit test).
- [ ] A non-admin gets the not-found page.
- [ ] The empty state appears when a filter matches no parcels.
- [ ] Playwright: `tests/e2e/admin-ministries.spec.ts`, at 360 px and 1280 px.

**Architecture:** §10.2, §10.3, D20.

---

## 25. Idle and underutilised land by state

**Design:** no artboard (see above). **Route:** `/states`.

**Goal.** Every signed-in user can see how much idle and underutilised federal land each state holds.

**Scope**
- Pure function `summariseIdleByState(parcels)` in `lib/states.ts`. It returns all 16 states and territories in the order of `geography.ts`, **including those with none**, each with idle (parcels, ha), underutilised (parcels, ha) and combined (parcels, ha). It also gives a Malaysia total row, and counts parcels whose utilisation is `unknown` separately, because they are neither counted nor treated as zero ("Null means unknown", §2).
- `/states` (any signed-in user): metric tiles for the Malaysia totals (idle, underutilised, combined, in parcels and hectares); a table by state with a total row; and a horizontal bar chart of combined hectares by state. Each bar is labelled with its value in text, so colour is not the only cue, and the table holds the same figures for screen readers.
- A line under the totals: "N parcels with unknown utilisation are not included."
- In each state's row, the idle and underutilised figures link to the land register filtered to that state and that utilisation (`/land?state=…&utilisation=idle`). The register filters one utilisation at a time, so there is no combined link.
- A "By state" link in the main navigation, and an Overview tile linking to `/states`.
- Optional ministry filter (URL parameter).

**Acceptance criteria**
- [ ] Exactly 16 rows, in a fixed order; states with no idle or underutilised land show 0 parcels and 0 ha.
- [ ] The total row equals the sum of the states, and its idle and underutilised counts each match `applyFilters` for that utilisation (unit test).
- [ ] Parcels with `unknown` utilisation are excluded from the totals and their number is shown.
- [ ] The chart and table show the same figures; the chart has a text alternative.
- [ ] Playwright: `tests/e2e/states.spec.ts`, at 360 px and 1280 px.

**Architecture:** §2, §10.2, §10.3, D20.

---

# Phase 3 — interactive map, visual refresh and UX

Added 4 December 2026. The product owner approved the **Phase 3 design canvas**, [d.LAND Phase 3 design](https://claude.ai/artifact/1Ms4k4wwR8uqqPUpwq4DAy), and its recommended answers to the design's open questions. Decisions D21–D23 in `ARCHITECTURE.md` §14 record them. Each Phase 3 screen ticket must match its artboard on that canvas, which replaces the MVP canvas for the screens it covers. The same definition of done and review loop apply.

**Owner's answers to the design questions (4 Dec 2026):**
1. The map is shaded by idle plus underutilised **hectares** by default; the parcel-count view stays as a toggle.
2. A **left sidebar** replaces the top tabs.
3. The Overview's **"Next steps to review"** block keeps the four prompts shown on the canvas.
4. Filters stay **in the URL only** (D3). Nothing is remembered per user.
5. Each federal territory keeps **its own row** and its own map callout.

**Order:** **26 → 27 → 28 → 29 → 30 → 31 → 32**. Ticket 28 (the map) needs only 26, so it may be built alongside 27. Tickets 30 and 31 need only 26 and 27, so they may be built alongside 28 and 29.

**Rules that still hold:** the synthetic-data banner on every page; advisory wording only ("approved", "recommended action", "savings" and "live" stay banned on rendered pages); sign-in on every page; admin-only areas; CSP `default-src 'self'`, so nothing is loaded from another site, fonts and map data included; WCAG 2.2 AA.

| # | Ticket | Depends on |
|---|---|---|
| 26 | Design system: tokens, type and UI components | 20, 25 |
| 27 | App shell: sidebar navigation, top bar search, page header | 26 |
| 28 | Interactive Malaysia state map | 26 |
| 29 | Overview redesign | 27, 28 |
| 30 | Land register: search, sort, filters and phone cards | 27 |
| 31 | By state and land by ministry: sortable tables and bars | 27 |
| 32 | Phase 3 design, accessibility and demo check | 26–31 |

---

## 26. Design system: tokens, type and UI components

**Design:** artboard **0 · Design system**.

**Goal.** One set of colours, type and components that every screen uses, so later tickets only arrange them.

**Scope**
- **Tokens** in the Tailwind theme (`app/globals.css`): the canvas palette with its hex values, including navy 900 `#0B1F3F`, teal 700 `#0F766E`, canvas `#F5F7FA` and muted text `#556070`. Utilisation colours: idle `#B45309`, underutilised `#6D4AA8`, utilised `#0F766E`, unknown `#5F6B7A`. Pathway colours, with further review neutral grey, never red. The five-step map scale. Spacing, radius (cards 12–16 px) and shadow.
- **Type:** Inter, **self-hosted** with `next/font` (no request to another site, so the CSP is unchanged), with tabular figures for numbers. The canvas's type scale.
- **Components** in `components/ui/`: buttons (primary, secondary, quiet), status pills (colour **and** word), filter chips with counts, search field, select, metric tile, advisory callout, card, sortable table header (`aria-sort`), empty state and segmented toggle. Replace the existing primitives; don't keep two versions.
- `lib/config/palette.ts`: the utilisation, pathway and map-scale colours as data, for charts and the map, and a unit test that checks every text/background pair the canvas lists meets its contrast ratio (4.5:1 for text, 3:1 for graphics).
- Apply the new tokens and components to every existing screen **without** changing layouts; later tickets change layouts.

**Acceptance criteria**
- [ ] Every colour pair on the design-system board meets WCAG 2.2 AA (unit test).
- [ ] No hard-coded hex colours outside the theme and `palette.ts` (a lint rule or test).
- [ ] The font loads from the app's own domain; no CSP violations.
- [ ] Every existing journey test still passes.

**Architecture:** §11, D22.

---

## 27. App shell: sidebar navigation, top bar search, page header

**Design:** artboard **3 · Navigation** and the side navigation and top bar components.

**Goal.** An easier way around the app that also works on a phone.

**Scope**
- A **sidebar** with four groups:
  - **Portfolio:** Overview, By state, Land register
  - **Follow-up:** Action tracker
  - **Reference:** Method and limits
  - **Administration:** Accounts, Land by ministry. Admins only, and not rendered for anyone else.
  The current page is marked with `aria-current="page"`.
- **Breakpoints:** 1200 px and up, the full sidebar; 960–1199 px, an icon-only sidebar with labels as tooltips and accessible names; below 960 px, a top bar with a **Menu** button that opens a drawer (search first, focus trapped, Esc closes, focus returns to the button).
- **Top bar:** the banner, the signed-in user's name, sign-out, and a **"Find a parcel"** search. It matches parcel ID, district, state and ministry, and goes to the parcel's assessment page, or to the land register filtered by the text when several match.
- **Page header**, the same on every page: breadcrumb, one `<h1>`, a one-line purpose, and at most one primary action.

**Acceptance criteria**
- [ ] Matches the Navigation artboard at 1280 px, 1024 px and 360 px.
- [ ] A non-admin never receives the Administration group in the HTML.
- [ ] The drawer and search are fully keyboard-operable; focus is visible and never lost.
- [ ] Playwright: `tests/e2e/navigation.spec.ts` (sidebar at 1280 px, drawer at 360 px, "Find a parcel" for one match and for several).

**Architecture:** §10.2, §11, D23.

---

## 28. Interactive Malaysia state map

**Design:** the interactive state map component, and artboards **1** and **2** (Overview with a selected state).

**Goal.** Replace the schematic map with an accurate, interactive state map that stays illustrative and loads nothing from another site.

**Scope**
- **Boundary data:** Natural Earth admin-1 at 1:10m (public domain), cut to Malaysia's 13 states and 3 federal territories. Simplify it, dropping tiny islets, as in the design (about 9 KB), and bundle it in `lib/geo/` with a `SOURCE.md` that records the source, version, licence and how it was simplified. A script in `scripts/` rebuilds it from the source file, so it can be checked. State names map exactly to `lib/config/geography.ts`; a unit test fails if any of the 16 is missing or extra.
- **Projection and layout** as pure helpers in `lib/map.ts`: Peninsular Malaysia and Borneo side by side on one scale, with the sea gap shortened. Markers are placed from parcel coordinates and pushed apart when they overlap (`spreadPoints`). Unit-tested like today's helpers.
- **Component** `components/map/state-map.tsx` (client), replacing `SchematicMap`:
  - **Shading:** each state shaded by idle plus underutilised hectares, in 5 classes, **by default**, with a toggle to shade by parcel count. The class limits are a config value. A legend shows each class.
  - **Selecting a state:** a click, a tap, or Tab then Enter selects it; hovering or focusing shows a tooltip with its figures but does not select (owner, 5 Dec 2026). Each state has `role="button"` and a full accessible name. The selected state is outlined in amber over a navy halo, at least 3:1 against every shade. A panel, announced through a live region, shows that state's parcels and hectares by utilisation, with links to the land register filtered to that state.
  - **Federal territories:** Kuala Lumpur, Putrajaya and Labuan get callout bubbles that can be clicked like states.
  - **Moving around:** +/− zoom, pan buttons, **drag to pan**, and region buttons for All, Peninsular, and Sabah and Sarawak. The map starts on All at 1280 px and on Peninsular at 360 px.
  - **Markers:** one shape per utilisation (circle idle, diamond underutilised, square utilised, triangle unknown), so colour is never the only cue. Clicking one opens a summary card with a link to the parcel's assessment.
  - **"View as table":** a switch to a table with the same figures, as the text alternative.
  - **Caption:** "Illustrative map, not an authoritative boundary or cadastral map", naming the source.
- **Filters:** the map follows the page's existing filters (URL parameters), and selecting a state doesn't change the URL.
- Update ARCHITECTURE.md §10.5 to describe the new map; it replaces the schematic map.

**Acceptance criteria**
- [ ] All 16 states and territories render, and every one can be reached and selected with the keyboard.
- [ ] The figures for each state match `summariseIdleByState` (unit test), and the table view shows the same numbers as the map.
- [ ] No network request leaves the app's own domain; no CSP violations.
- [ ] The map works at 360 px (touch: tap to select, drag to pan) and at 1280 px.
- [ ] Playwright: `tests/e2e/map.spec.ts` (select by click and by keyboard, zoom and region buttons, a marker card, the table view, at 360 px and 1280 px).

**Architecture:** §10.5, D21.

---

## 29. Overview redesign

**Design:** artboards **1 · Overview 1280** and **2 · Overview 360**.

**Goal.** An Overview that answers "where do we stand and what needs attention" at a glance.

**Scope**
- **Four key figures**, all from the engine and view-model, never hard-coded:
  - parcels and total hectares;
  - idle plus underutilised hectares (with idle and underutilised shown separately);
  - parcels with an option suggested for review, against those needing further review;
  - annual holding cost with its denominator ("RM x across 37 of 40 parcels").
- **"Next steps to review"**, with the four prompts approved on the canvas, each computed by a pure function in `lib/overview.ts` and linking to a filtered view:
  1. parcels with no option eligible at Gate 1;
  2. parcels missing evidence;
  3. the two states holding the most idle plus underutilised hectares;
  4. open next steps in the action tracker.
- The **interactive map** (ticket 28), the **suggested-pathway bars**, and **utilisation by area** with its table.
- The existing filters keep working and update every part of the page together.

**Acceptance criteria**
- [ ] Matches both Overview artboards.
- [ ] Every figure reconciles with `summarisePortfolio` for the same filter (unit tests), and the "next steps" counts are unit-tested.
- [ ] No figure is hard-coded.
- [ ] Playwright: update `tests/e2e/overview.spec.ts` (filter → figures, map and next steps change together; at 360 px and 1280 px).

**Architecture:** §10.2, §10.3, §10.5.

---

## 30. Land register: search, sort, filters and phone cards

**Design:** artboard **4 · Land register**.

**Goal.** Finding and comparing parcels is quick, on a desk or a phone.

**Scope**
- **Search and filters:** live search; filters for state, ministry and **suggested pathway** (new); utilisation chips that show their counts.
- **Status line:** "Showing N of 40 · X ha", a **Clear all filters** link, and an explicit empty state.
- **Sorting:** every column header is a sort button with `aria-sort`, and the sort is held in the URL (`?sort=area&dir=desc`), like the filters.
- A **selected-parcel panel** with its evidence, as today.
- **Below 640 px, rows become cards** with the same information and actions.
- Extend `lib/filters.ts` with the pathway filter and sort (pure, unit-tested, used on server and client).

**Acceptance criteria**
- [ ] Matches the Land register artboard at 1280 px and 360 px.
- [ ] Sorting, filtering and search combine correctly, and survive a reload (unit tests plus Playwright).
- [ ] Every control is keyboard-operable and announced correctly.
- [ ] Playwright: update `tests/e2e/register.spec.ts`.

**Architecture:** §10.1, D3.

---

## 31. By state and land by ministry: sortable tables and bars

**Design:** artboards **5 · By state** and **6 · Admin, land by ministry**.

**Goal.** The two summary screens are easy to scan, sort and filter.

**Scope**
- **By state:**
  - a ministry filter, a state search, and a "Hide states with none" switch;
  - a sortable table, with stacked idle and underutilised bars on one shared scale;
  - the note on parcels whose utilisation is not recorded.
  The Malaysia total row stays last, whatever the sort.
- **Land by ministry** (admins only):
  - a state filter, a hectares/parcels toggle, and sorting;
  - 100% utilisation bars, each with its split in text, and a share column;
  - marked "Administrators only".
- Sort, filters and toggles are held in the URL. Every bar has its value in text; colour is never the only cue.
- Reuse `summariseIdleByState` and `summariseByMinistry` unchanged, or extend them with unit tests.

**Acceptance criteria**
- [ ] Matches both artboards at 1280 px and 360 px.
- [ ] The total rows still reconcile with the portfolio totals for every filter (existing unit tests still pass).
- [ ] Playwright: update `tests/e2e/states.spec.ts` and `tests/e2e/admin-ministries.spec.ts`.

**Architecture:** §10.2, D20.

---

## 32. Phase 3 design, accessibility and demo check

**Goal.** A final check of Phase 3 on the live site, like ticket 20.

**Scope**
- Compare every screen side by side with its Phase 3 artboard at 1280 px and 360 px, and fix the differences.
- Accessibility: a keyboard-only walk-through of every screen, including the map and the drawer; visible focus; one `<h1>` per page; labelled controls; AA contrast; no colour-only cues. Run an automated check (axe) in Playwright on every screen.
- Repeat the manual demonstration check (§12.5) on production, signed in as an admin and as a user.
- Update README (screens, the map data source and licence) and `docs/demo-check.md`.

**Acceptance criteria**
- [ ] Every item in §12.5 passes on production.
- [ ] The automated accessibility check reports no serious or critical issues on any screen.
- [ ] README and ARCHITECTURE.md match what was built.

**Architecture:** §11, §12.5.

---

# Phase 4 — idle-land figures, for learning only

Added 6 December 2026. The product owner approved showing one **aggregate figure for learning purposes**: the number and area of idle federal lots in W.P. Kuala Lumpur, by ministry, compiled from JKPTG WPKL's list *Senarai Tanah Terbiar di Wilayah Persekutuan Kuala Lumpur*. Decision D24 in `ARCHITECTURE.md` §14 records it. *Changed 6 Dec 2026:* at the owner's request the figure is **not** presented as official. Every place says it is for learning purposes only, not for official use, and the word "official" appears on screen only in that disclaimer and the existing banner.

**Totals only:** no lot, PT or title numbers, coordinates, maps, addresses, place names or notes from the list enter the repository, the database or the deployment, and the source PDF is never committed. The parcel data stays synthetic, and the figure is never added to the synthetic totals. The same definition of done and review loop apply. For this ticket, the definition of done's "No real data" line means "no real parcel-level data".

*Extended 6 Dec 2026 (ticket 34):* the owner approved a second aggregate figure on the same terms: the idle federal lots held by Pesuruhjaya Tanah Persekutuan (PTP), by state, from the owner's MyLand extract. State totals only: no lot, PT or title numbers, JKPTG file numbers, mukim, district, per-lot dates or land uses enter the repository, the database or the deployment, and the extract is never committed. The same rules on the word "official" and on the definition of done apply.

| # | Ticket | Depends on |
|---|---|---|
| 33 | Kuala Lumpur idle-land figure, for learning only | 32 |
| 34 | PTP idle-land figure by state, for learning only | 33 |
| 35 | Phase 4 check: source-file guard, accessibility and demo check | 33, 34 |

---

## 33. Kuala Lumpur idle-land figure, for learning only

**Design:** no artboard; uses the existing design system (`Card`, `Pill`, `TableScroll`). **Routes:** `/states`, `/`, `/method`.

**Goal.** Users see the count and area of idle federal lots in W.P. Kuala Lumpur, by ministry. The figure is clearly marked as for learning only, not for official use, and kept apart from the synthetic demonstration data.

**Scope**
- `lib/config/kl-idle-figure.ts`: one typed, frozen figure, `KL_IDLE_FIGURE`. It holds:
  - the state (`W.P. Kuala Lumpur`) and the utilisation (`idle`);
  - the source: publisher, unit and document title; `asOf: null`, because the list is undated; and the latest title registration date in it, 21 Jan 2025;
  - one row per ministry, with its number of lots and its area in square metres as the list gives it:
    - KPKT: 1 lot, 145,719.21 m²
    - KKD: 1 lot, 90,800 m²
    - KPM: 4 lots, 90,194 m²
    - KPKM: 3 lots, 47,619 m²
    - JPM: 2 lots, 42,209 m²
  
  Totals: **11 lots, 416,541.21 m² (41.65 ha)**. Nothing finer than a ministry's total is stored.
- Pure helpers in the same file:
  - `figureTotals(figure)`: lots and hectares, summed from the rows, never stored;
  - `figureRows(figure)`: the rows with hectares, largest area first, each with its ministry's full name from `ministries.ts`.
- `lib/config/ministries.ts`: add `JPM` (Jabatan Perdana Menteri, Prime Minister's Department) and `KKD` (Kementerian Komunikasi dan Digital, Ministry of Communications and Digital, as the list names it), so every code in the figure resolves to a name. The list stays in alphabetical order.
- `components/kl-figure/kl-idle-figure.tsx` (server components):
  - `KlIdleFigureCard`:
    - a "For learning only" pill and the heading "Idle federal land in W.P. Kuala Lumpur";
    - the totals, and a table by ministry (lots, hectares, share of the area) with a caption and a total row;
    - the source line, saying the list is undated and naming its latest title registration date;
    - the note "For learning purposes only, not for official use", that it is totals only, is not added to the synthetic figures and does not follow the page's filters.
    
    Its section has `id="kl-idle"`.
  - `KlIdleFigureSummary`: a compact card for the Overview with the pill, "11 idle federal lots · 41.65 ha in W.P. Kuala Lumpur", the source and the same note in one line, and a link to `/states#kl-idle`.
- Where it appears:
  - `/states`: `KlIdleFigureCard` below the synthetic table, outside the filtered client island;
  - `/` (Overview): `KlIdleFigureSummary` after the dashboard;
  - `/method`: the "Data and provenance" list gains a line on the figure, its source, and that it is for learning only.
- Banner: keeps its text, "Synthetic demonstration data — not for official decisions.", and adds a second sentence, "The Kuala Lumpur idle-land figure is for learning purposes only."
- Docs: the `BRIEF.md` amendments list (6 Dec 2026, D24); `ARCHITECTURE.md` D24, §1 non-goals, §6, §10.2, §11 and §16.

**Acceptance criteria**
- [ ] Unit tests check that:
  - the totals are 11 lots and 41.65 ha;
  - every ministry code resolves in `ministries.ts`;
  - every row has a whole, positive number of lots and a positive area;
  - the rows are sorted largest first;
  - the figure object is frozen.
- [ ] A unit test fails if the figure holds any field other than the allowed ones, so lot numbers, titles or coordinates cannot be added by mistake.
- [ ] The rendered card and summary contain the word "official" only in "not for official use" (unit and Playwright tests).
- [ ] The synthetic totals on `/states` and the Overview are unchanged (existing tests still pass), and the figure is not counted in them.
- [ ] Playwright, at 1280 px and 360 px:
  - `/states` shows the card with its table, totals, source and note, unchanged when the ministry filter changes;
  - the Overview shows the summary, and its link goes to the card;
  - `/method` names the source;
  - the banner's second sentence is on every page;
  - no banned word appears.
- [ ] The automated accessibility check (axe) still reports no serious or critical issues on `/states`, `/` and `/method`.

**Architecture:** §11, §14 (D24), §16.

---

## 34. PTP idle-land figure by state, for learning only

**Design:** no artboard; follows ticket 33's card and summary with the existing design system (`Card`, `Pill`, `TableScroll`). **Routes:** `/states`, `/`, `/method`.

**Goal.** Users see the count and area of idle federal lots held by Pesuruhjaya Tanah Persekutuan (PTP) across Malaysia, by state. The figure is marked as for learning only, not for official use, and kept apart from the synthetic data and from the Kuala Lumpur figure (ticket 33).

**Source and counting rule (owner approved).** The owner's MyLand extract *Senarai Tanah Milik Persekutuan Mengikut Kementerian*, Kementerian/Agensi: Pesuruhjaya Tanah Persekutuan: 60 lots, status notes as at 24 Apr 2026; the latest title registration among the counted lots is 21 Apr 2021. A lot counts as idle when its note is "TIADA URUSAN" (no federal development plan for the land). The 2 lots marked "ADA URUSAN PENYEWAAN" (rented, in Perak) are left out. Result: **58 idle lots, 234.683 ha**. The extract is not in the repository and must never be committed.

**Scope**
- `lib/config/ptp-idle-figure.ts`: one typed, deep-frozen figure, `PTP_IDLE_FIGURE`. It holds:
  - the holder (`Pesuruhjaya Tanah Persekutuan (PTP)`) and the utilisation (`idle`);
  - the source: system, title, `asOf` (2026-04-24), the latest title registration among the counted lots (2021-04-21), and the number of lots listed (60);
  - one row per state, named as in `lib/config/geography.ts`, with its number of lots and its area in hectares as the list gives it:

    | State | Lots | Hectares |
    |---|---|---|
    | W.P. Labuan | 1 | 101.30000 |
    | Selangor | 3 | 75.48609 |
    | Terengganu | 15 | 23.90402 |
    | Negeri Sembilan | 2 | 18.91235 |
    | W.P. Kuala Lumpur | 4 | 5.53710 |
    | Perak | 5 | 4.37249 |
    | Melaka | 20 | 2.71510 |
    | Sabah | 1 | 0.61400 |
    | Sarawak | 1 | 0.60550 |
    | Pahang | 1 | 0.40460 |
    | Pulau Pinang | 1 | 0.37850 |
    | Kelantan | 2 | 0.30250 |
    | Johor | 2 | 0.15075 |

  Totals: **58 lots, 234.68300 ha**. Nothing finer than a state's total is stored: no lot or PT numbers, title numbers, JKPTG file numbers, mukim, district, per-lot dates or land-use descriptions.
- Pure helpers in the same file: `ptpFigureTotals(figure)` (lots and hectares, summed, never stored) and `ptpFigureRows(figure)` (rows with their share of the area, largest area first, ties by state name; throws on a state not in `geography.ts`).
- `lib/config/deep-freeze.ts`: `deepFreeze()`, moved out of `kl-idle-figure.ts` so both figures share it.
- `components/ptp-figure/ptp-idle-figure.tsx` (server components):
  - `PtpIdleFigureCard` (section `id="ptp-idle"`): a "For learning only" pill; the heading "Idle federal land held by Pesuruhjaya Tanah Persekutuan (PTP)"; the totals; a table by state (idle lots, area, share of area), largest area first, with a caption and a total row in `tfoot`; the source line; the counting rule, saying how many listed lots were left out; and the note "For learning purposes only, not for official use", that it is totals by state only, is not added to the synthetic figures, does not follow the page's filters, and that its W.P. Kuala Lumpur lots come from a different list from the Kuala Lumpur figure and are not added to it.
  - `PtpIdleFigureSummary`: a compact Overview card with the pill, "58 idle federal lots · 234.68 ha held by PTP in 13 states and federal territories", the source and the same note in one line, and a link to `/states#ptp-idle`.
- Where it appears:
  - `/states`: `PtpIdleFigureCard` after `KlIdleFigureCard`, outside the filtered client island;
  - `/` (Overview): `PtpIdleFigureSummary` after the Kuala Lumpur summary;
  - `/method`: the "Data and provenance" list gains a line on the figure, its source, the counting rule, and that it is for learning only.
- Banner: the second sentence becomes "The Kuala Lumpur and PTP idle-land figures are for learning purposes only."
- The Kuala Lumpur figure (11 lots, 41.65 ha) is unchanged: the 4 PTP lots in Kuala Lumpur are shown only within this figure.
- Docs: the `BRIEF.md` amendments list (D24); `ARCHITECTURE.md` D24, §1 non-goals, §6, §10.2, §11 and §16.

**Acceptance criteria**
- [ ] Unit tests check that:
  - the totals are 58 lots and 234.683 ha, out of 60 lots listed;
  - every row's state is in `STATE_NAMES`, appears once, and has a whole, positive number of lots and a positive area;
  - the figures by state match the table above exactly;
  - the rows are sorted largest first, and the shares add up to 100%;
  - the figure is frozen, its source and rows included;
  - the Kuala Lumpur figure still totals 11 lots and 41.65 ha.
- [ ] A unit test fails if the figure holds any field other than the allowed ones, so lot, title or file numbers, places or dates cannot be added by mistake.
- [ ] The rendered card, summary and Method line contain the word "official" only in "not for official use" (unit and Playwright tests).
- [ ] The synthetic totals on `/states` and the Overview are unchanged (existing tests still pass), and the figure is not counted in them.
- [ ] Playwright, at 1280 px and 360 px:
  - `/states` shows the card after the Kuala Lumpur card, with its table, totals, source, counting rule and note, unchanged when the ministry filter changes;
  - the Overview shows the summary, and its link goes to the card;
  - `/method` names the source;
  - the banner names the PTP figure;
  - no banned word appears, and the page does not scroll sideways.
- [ ] The automated accessibility check (axe) still reports no issues on `/states`, `/` and `/method`.

**Architecture:** §10.2, §11, §14 (D24), §16.

---

## 35. Phase 4 check: source-file guard, accessibility and demo check

*Added 6 Dec 2026 at the owner's request.* Closes Phase 4, as tickets 20 and 32 closed Phases 1 and 3.

**Goal.** The rule that the source lists behind the two learning figures (tickets 33 and 34) are never committed is checked by a machine, not only by review; and Phase 4 is checked on the live site.

**Scope**
- **Source-file guard.**
  - `.gitignore` ignores the formats a source list arrives in: PDF, spreadsheets (`.xls`, `.xlsx`, `.xlsm`, `.ods`), `.csv`, `.tsv`, Word files (`.doc`, `.docx`) and archives (`.zip`, `.7z`, `.rar`), so `git add .` skips them.
  - `scripts/lib/tracked-files.ts`: a pure `checkTrackedFiles(paths)` that returns each path breaking the rules, with a reason:
    - its extension is not on an **allowed list** (the types the repository uses today: `.ts`, `.tsx`, `.mts`, `.mjs`, `.json`, `.md`, `.css`, `.sql`, `.yml`), unless the path itself is on a short list of allowed files (`.gitignore`, `.nvmrc`, `.env.example`, `app/favicon.ico`). A source-list format gets its own reason, naming D24;
    - its name contains the name of a source list (`senarai`, `terbiar`, `myland`), whatever its extension.
  - `npm run check:files` (`scripts/check-files.ts`) runs it on `git ls-files` and fails, listing each path and reason. CI runs it straight after `npm ci`.
  - A new file type is allowed only by adding it to the list in a reviewed pull request.
- **Accessibility.** The axe scan and keyboard walk-through on `/states`, `/` and `/method` check that the two figure cards (or their summaries, or the Method line) are on the page while they run, so the scan cannot pass with a figure missing. Also scan `/states#ptp-idle` and `/states#kl-idle` (the Overview links' targets) at 1280 px and 360 px.
- **Manual demonstration check** (§12.5) on production, signed in as an administrator and as a user, at 1280 px and 360 px, plus the Phase 4 items: on `/states` both figure cards show their totals (11 lots · 41.65 ha; 58 lots · 234.68 ha), unchanged under a ministry filter; the Overview's two summaries link to their cards; `/method` names both sources; the banner names both figures; and the figures' own text (the two cards, the two Overview summaries and the two Method lines) uses "official" only in "not for official use". *Clarified 6 Dec 2026 (owner):* the Phase 4 rule on the word "official" covers the figures' own text, as tickets 33 and 34 tested it. The Method page's older lines that say the app is not official ("not an official taxonomy", "not an official record", "not official thresholds") and its line on possible future official sources stay as they are.
- **Docs:** `docs/demo-check.md` (a Ticket 35 section, first), README (the new script and what to do if a source file is ever pushed), ARCHITECTURE.md §6, §12.4 and §16.

**Acceptance criteria**
- [ ] Unit tests check that `checkTrackedFiles`:
  - passes every file tracked in the repository today;
  - rejects a PDF, a spreadsheet, a CSV, a Word file and an archive, in any folder and in upper case (`Data/LIST.PDF`), with the D24 reason;
  - rejects an unknown type (`notes.txt`, a file with no extension) with the allowed-list reason;
  - rejects a name containing a source list's name, even as `.json` or `.md`;
  - allows the four listed files only at their own paths (`app/favicon.ico` yes, `public/other.ico` no).
- [ ] A unit test checks, with `git check-ignore`, that `.gitignore` ignores each source-list format.
- [ ] `npm run check:files` passes on the branch, and CI runs it.
- [ ] The accessibility check reports no issues on `/states` (also at `#ptp-idle` and `#kl-idle`), `/` and `/method`, at 1280 px and 360 px, with the figures present.
- [ ] Every item in §12.5 and the Phase 4 items above pass on production, recorded in `docs/demo-check.md`.
- [ ] README and ARCHITECTURE.md match what was built.

**Architecture:** §6, §12.4, §12.5, §14 (D24), §16.

---

# Phase 5 — the idle lots in the land register

Added 6 December 2026 at the product owner's request. The owner wants every lot behind the two learning figures (tickets 33 and 34), 11 in W.P. Kuala Lumpur and 58 held by PTP, listed in the Land register, and agreed to estimated data for them. Decision D25 in `ARCHITECTURE.md` §14 records it and changes D24: the lots are now added to the totals. The same definition of done and review loop apply.

**No lot is listed twice.** *Checked 6 Dec 2026 at the owner's request:* the 4 W.P. Kuala Lumpur lots in the PTP list were compared one by one with the 11 lots in the Kuala Lumpur list, using the per-lot extractions made for tickets 33 and 34 (outside the repository). None matches: no lot's area is the same as any of the 11 (the closest differ by 528 m² or more), no 4 of the 11 add up to the PTP lots' 5.5371 ha, and their recorded land uses differ. The PTP list holds land registered to PTP for its own use, while the Kuala Lumpur list places each lot with a ministry. So all 15 Kuala Lumpur lots are distinct, and all 69 lots are listed.

**Still never stored:** lot, PT or title numbers, file numbers, mukim, addresses, place names, coordinates, per-lot dates, per-lot areas or anything else from the source lists. Every field of an estimated lot is either a figure total shared out, or "not recorded".

| # | Ticket | Depends on |
|---|---|---|
| 36 | The 69 idle lots in the land register, as estimated parcels | 35 |

---

## 36. The 69 idle lots in the land register, as estimated parcels

*Added 6 Dec 2026 at the owner's request.* **Design:** no artboard; uses the existing design system (`Pill`, register table and cards). **Routes:** every parcel screen.

**Goal.** The Land register (and every other screen) lists all 69 idle lots behind the two learning figures as parcels, each clearly marked "Estimated, for learning only", so a user filtering on W.P. Kuala Lumpur sees 2 demo parcels and 15 estimated lots, not 2.

**Scope**
- **Data** (`data/parcels.json`, after the 40 synthetic parcels, which stay byte for byte unchanged): 69 parcels, `DL-<state code>-041` to `-109`.
  - 11 from the Kuala Lumpur figure: one per lot, in its ministry (KPKT 1, KKD 1, KPM 4, KPKM 3, JPM 2).
  - 58 from the PTP figure: one per lot, in its state, as the figure gives the lot counts. The ministry is **NRES** (estimated: PTP's ministry), because the stored figure has none.
  - **Area (estimated):** each figure row's area (Kuala Lumpur rows converted from m²) shared equally among its lots, in hectares rounded to six decimal places, with the rounding remainder on the row's last lot, so each row's lots add up to the row's total (the figures stay 41.65 ha and 234.68 ha).
  - `utilisation: "idle"`; `district: "Not recorded"`; `titleStatus`, `annualHoldingCostMyr`, `indicativeValueMyr` and `location` all `null` (unknown).
  - One evidence item: "Estimated from the Kuala Lumpur (or PTP) idle-land figure, for learning only", `synthetic: true`, `asOf: null`.
  - Two options, `retain` and `repurpose`: all six Gate 1 checks `unknown` ("Not assessed: estimated lot"), all five ratings `null`, costs `null`, `fundingStatus: "unconfirmed"`. The engine therefore suggests **Further review** for every one. No estimated pathway, score or check result is invented.
  - A new optional field `estimateOf: "kl_idle_figure" | "ptp_idle_figure"`, absent on the 40 synthetic parcels.
- **Database:** migration `0006_parcel_estimate.sql` adds `parcels.estimate_of text NULL` with a check on the two values; seed and loader map it (absent ⇄ `NULL`), so the round-trip test still deep-equals the file.
- **Validation:** `estimateOf` is optional and one of the two values; a parcel with `estimateOf` must be `idle`, have `location: null` and `district: "Not recorded"`.
- **Screens:**
  - an "Estimated, for learning only" pill on the parcel's register row and phone card, and on its assessment page header, next to a one-line note that its area is a share of the figure's total and nothing else about it is known;
  - the register's lead and caption say "40 synthetic parcels and 69 estimated lots" (counts from data, not typed);
  - the map shows the estimated lots in their state's counts and shading; they have no marker (no location);
  - Overview, By state, Land by ministry, Scenarios and the Action tracker include them like any parcel.
- **Figure cards and banner:** the two cards and Overview summaries keep their totals; their note now says the lots are also listed in the register as estimated parcels and counted in the totals. The PTP card's note on its 4 W.P. Kuala Lumpur lots now says they are different lots from the Kuala Lumpur figure's 11 (checked, above), so the register lists 15 in Kuala Lumpur. The banner's second sentence becomes "The idle-land figures and the 69 estimated lots built from them are for learning purposes only."
- **Production:** the new data reaches production only by `npm run db:seed -- --allow-production` after merge, with the owner's go-ahead; it clears saved action tracker edits (§9.3).
- **Docs:** `BRIEF.md` amendments (D25), ARCHITECTURE.md §1, §9.1, §9.2, §9.4, §10.2, §14 (D25), §16; README; `docs/demo-check.md`.

**Acceptance criteria**
- [ ] Unit tests check that:
  - the file holds 109 parcels, the first 40 unchanged;
  - the estimated lots' counts and areas, grouped by `estimateOf` and ministry (KL) or state (PTP), equal the figure rows (to within 0.000001 ha);
  - every estimated lot holds only the fields above, with nothing from the source lists;
  - every estimated lot's recommendation is Further review;
  - validation rejects a bad `estimateOf`, or an estimated lot with a location, a district or a non-idle utilisation.
- [ ] The database round trip (`npm run test:db`) deep-equals the file, including `estimateOf`.
- [ ] Playwright, at 1280 px and 360 px: the register with State = W.P. Kuala Lumpur shows 17 parcels, 15 with the pill; an estimated lot's assessment page shows the pill and note; the banner shows the new sentence; no banned word, and "official" appears in the new text only in "not for official use".
- [ ] The accessibility check (axe) reports no issues on `/register` (filtered to W.P. Kuala Lumpur), an estimated lot's page, `/states` and `/`.
- [ ] `npm run check:files` passes; no source list is committed.
- [ ] README and ARCHITECTURE.md match what was built.

**Architecture:** §1, §9, §10.2, §14 (D24, D25), §16.

---

# Phase 6 — admin editing, documents and a mock MyLAND connection

Added 7 December 2026 at the product owner's request. Administrators keep the data current in the app (tickets 37–41), parcels gain sample documents and land reports (42–43), and the assessment page shows a land record from a mock MyLAND source (44). Decisions D27–D30 in `ARCHITECTURE.md` §14 record them, and `BRIEF.md` lists them as approved amendments. The same definition of done and review loop apply.

**Nothing real goes in.** Decision D26 (real data, hosting and access) is still open (§18, item 9). Until the owner approves it, every edit, upload and report holds synthetic, estimated or invented sample content only, and the synthetic-data banner stays on every page.

**Order.** 37 first; then 38 (it reuses 37's write path); 39, 40 and 41 in any order after 38; 42 before 43; 44 last. Each ticket's full text is added here before it is built, as ticket 37's is below.

| # | Ticket | Depends on |
|---|---|---|
| 37 | Admins edit a parcel's facts in place, with history, undo and revert to original | 36 |
| 38 | Admins edit options, checks, ratings and evidence, with an outcome preview | 37 |
| 39 | Admins add and archive parcels | 38 |
| 40 | Admins edit the figures, banner and method wording, with wording checks | 37 |
| 41 | A "Recent changes" page for admins, covering all edits | 38 |
| 42 | Documents and reports on each parcel: admin upload, private storage, versions, sample documents only | 38 |
| 43 | Land report form that updates the checks, citing documents as evidence | 42 |
| 44 | MyLAND connection with a mock data source, read-only, by reference | 37 |

---

## 37. Admins edit a parcel's facts in place, with history, undo and revert to original

*Added 7 Dec 2026 at the owner's request.* **Design:** no artboard; uses the existing design system (`PageHeader`, `Card`, `Field`, `Select`, `Button`, `Callout`). **Routes:** `/admin/parcels/[id]/edit` (new), `/assessment/[id]` (an Edit link for admins).

**Goal.** An administrator corrects a parcel's facts in the app, without a code change or a re-seed. Every change is kept with who made it and when, the latest one can be undone, and the parcel can be put back to its original (seeded) version. Every other screen shows the change on its next load.

**Scope**
- **Database** (`0007_parcel_edits.sql`):
  - `parcels` gains `version integer NOT NULL DEFAULT 0` (≥ 0), `updated_at timestamptz NULL` and `updated_by uuid NULL` (`REFERENCES users ON DELETE SET NULL`).
  - `parcel_originals (parcel_id PRIMARY KEY REFERENCES parcels ON DELETE CASCADE, data jsonb NOT NULL)`: each parcel as `data/parcels.json` held it at the last seed.
  - `change_log` (§9.2): `id` identity, `entity` (only `parcel` in this ticket), `entity_id text`, `event` (`update`, `undo` or `revert` in this ticket), `before jsonb`, `after jsonb`, `summary text` (non-empty), `undoes bigint NULL REFERENCES change_log`, `changed_by uuid NULL REFERENCES users ON DELETE SET NULL`, `changed_at timestamptz DEFAULT now()`. Not linked to `parcels`, so it survives an archive later (ticket 39).
  - Grants to `dland_app`: `UPDATE` on the fact columns of `parcels` and on `version`, `updated_at`, `updated_by` only; `SELECT` on `parcel_originals`; `SELECT, INSERT` on `change_log` and its sequence. No `UPDATE` or `DELETE` on `change_log`, and no new rights on the other parcel tables (ticket 38 adds those).
- **Seed** (§9.3): `db:seed` writes `parcel_originals` in the same transaction as the parcels. It **refuses**, changing nothing, when `change_log` has any entry, saying how many and naming `--discard-edits`; with `--discard-edits` it also clears `change_log`. `db:reset` is unchanged (it drops everything).
- **What can be edited** (the Facts form): district, ministry, area (ha), utilisation, title status, annual holding cost, indicative value and location.
  - **State is shown but not editable**, because the parcel ID carries the state's code.
  - Blank title status, cost, value or location means **not recorded** (`null`), never `0` or empty text.
  - Location: latitude and longitude both blank, or both set, each **rounded to at most one decimal place** (about 11 km, as §9.1 requires of illustrative coordinates), inside Malaysia's bounding box and **inside the parcel's own state outline** on the state map (`lib/geo/malaysia-states.json`).
  - Area: greater than 0, at most six decimal places. Costs and value: 0 or more, at most two decimal places. District and title status: at most 200 characters, no control characters.
  - **Estimated lots (D25)** cannot have their facts edited: the page says so and shows no form. Their history, if any, is still shown.
  - Options, checks, ratings and evidence are not edited in this ticket (ticket 38).
- **Pure functions** (`lib/parcel-edit.ts`):
  - `validateFactsEdit(input, state)` turns untrusted form input into typed facts, or field-level error messages. It takes the parcel's state, which is fixed, to check that the location falls inside it.
  - `validateParcelEdit(current, draft)` runs `validateParcels([draft])` and the edit rules (§9.4): the ID, state, `estimateOf`, evidence and options are unchanged; an estimated lot's facts are unchanged.
  - `describeFactChanges(before, after)` builds the history summary, such as "Title status: Not recorded → Registered; Area: 2.4 ha → 2.5 ha". An edit that changes nothing is refused ("Nothing to save: no fact was changed.").
- **One write path** (`lib/db/parcel-edits.ts`, §10.7). Each function runs in one transaction that locks the parcel row first:
  - `saveParcelFacts(id, input, userId)` validates (both functions above), writes the facts with `version = version + 1 … WHERE version = $n` (the check is part of the statement), and appends an `update` entry with the whole parcel before and after.
  - `undoLatestChange(id, entryId, userId)` applies the entry's `before` as a new `undo` entry (`undoes` set), only if that entry is still the parcel's latest; otherwise it is refused, because later changes were made on top of it.
  - `revertToOriginal(id, version, userId)` applies `parcel_originals` as a `revert` entry. It is refused when the parcel already matches its original.
  - Each returns `ok`, `invalid` (field errors), `conflict` ("This parcel was changed by someone else. Reload to see the latest version.") or `not_found`. Nothing is ever written partly. `getParcelForEdit(id)` reads, in one snapshot, the parcel, its version, who last changed it, its original (to tell whether it differs), and its history entries, newest first, with editors' names ("editor not recorded" when the account is gone).
- **Screens**
  - `/assessment/[id]`: administrators see an **Edit parcel** link in the page header; other users do not.
  - `/admin/parcels/[id]/edit` (`requireAdmin()`; anyone else gets the not-found page, and so does an unknown ID). It holds:
    - a page header with the parcel ID, and a reminder that values must be synthetic or invented, never real land records, until D26;
    - the **Facts** form, which shows its errors beside each field and keeps the typed values;
    - **Revert to original**, which asks for confirmation first;
    - **History**, newest first: when, who, what changed, and an **Undo** button on the latest entry only.
  - Each Server Action (`app/admin/parcels/[id]/edit/actions.ts`) calls `requireAdmin()` first, outside its `try`, and refreshes the page after a change. A database failure shows a short message and saves nothing.
  - The form works at 360 px and 1280 px and by keyboard. After a save, undo or revert, a status message is announced and focus moves to it.
- **Docs:** ARCHITECTURE.md §9.2, §9.3, §10.2 and §10.7 (what ticket 37 built: the Facts form only, and why state is fixed); README (the new route, and `db:seed --discard-edits`); `docs/demo-check.md` (the edit, undo and revert check).

**Acceptance criteria**
- [ ] Unit tests check that:
  - `validateFactsEdit` accepts a full set of facts and blanks as `null`;
  - it rejects each bad input with its field's message: a zero or negative area; more than six decimal places; a negative cost; a non-number; one coordinate without the other; a coordinate with two decimal places; a point outside Malaysia or outside the parcel's state; an unknown ministry or utilisation; text with a control character; text over 200 characters; and a missing or bad version;
  - `validateParcelEdit` rejects a changed ID, state, `estimateOf`, evidence or option, and any fact change on an estimated lot;
  - `describeFactChanges` names each changed fact and shows "Not recorded" for `null`.
- [ ] Database tests (`npm run test:db`) check that:
  - a save updates the facts, adds 1 to `version` and appends one `update` entry with the right before, after, summary and editor;
  - two saves from the same version: exactly one succeeds;
  - an invalid save, a save to an estimated lot and a save to an unknown parcel write nothing;
  - undo of the latest entry restores the facts and records `undoes`; undo of an older entry is refused;
  - revert restores the seeded facts, and is refused when nothing differs;
  - the seed writes `parcel_originals`, refuses when `change_log` has entries, and clears it with `--discard-edits`;
  - the app role can update fact columns and insert into `change_log`, but cannot update or delete `change_log`, insert or delete parcels, change `id`, `state` or `estimate_of`, or write `parcel_originals`;
  - the round-trip test still deep-equals `data/parcels.json` after a seed.
- [ ] Playwright, at 1280 px and 360 px, signed in as the test admin, on one synthetic parcel no other journey test uses, ending with that parcel back at its original:
  - the parcel's assessment page has an Edit parcel link, which opens the form;
  - changing the title status saves, and shows in the land register's parcel details and as the latest history entry, with the admin's name;
  - Undo puts the old value back;
  - after another save, Revert to original puts the seeded value back;
  - an invalid area shows the error beside the field, and nothing is saved;
  - an estimated lot's edit page shows no Facts form;
  - signed in as the test user, there is no Edit link, and the edit URL gives the not-found page;
  - no banned word appears on the edit page.
- [ ] The accessibility check (axe) reports no issues on the edit page, including with its errors shown.
- [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db` and `npm run check:files` pass.
- [ ] README and ARCHITECTURE.md match what was built.

**Architecture:** §9.2, §9.3, §9.4, §10.7, §14 (D27), §16.

---

## 38. Admins edit options, checks, ratings and evidence, with an outcome preview

*Added 7 Dec 2026 at the owner's request.* **Design:** no artboard; uses the existing design system (`PageHeader`, `Card`, `Field`, `Select`, `Button`, `Callout`) and the edit page from ticket 37. **Routes:** `/admin/parcels/[id]/edit` (a second tab).

**Goal.** An administrator corrects a parcel's options, Gate 1 checks, ratings and evidence in the app. Before saving, they see how the draft changes the outcome. Every change goes through the same write path, history, undo and revert as ticket 37's facts.

**Decisions taken with the owner (7 Dec 2026)**
- Options and evidence items can be **added and removed**, not only edited. A save is refused if it removes evidence that a check or rating still cites, or removes a parcel's last option.
- Saved action tracker rows belong to the parcel, not to an option (`action_rows.parcel_id`), so an option edit never orphans one. A saved row is kept as it is. A parcel with no saved row shows its default row, which is worked out again from the new outcome.
- **Estimated lots (D25)** get this tab: their options, checks, ratings and evidence can be edited (§9.4), and their facts stay fixed.
- **One write path.** `saveParcelEdit` saves the whole parcel and replaces `saveParcelFacts`'s own writer. Undo, revert and history work as in ticket 37, over the whole parcel.
- The outcome preview is part of this ticket, not a separate one.

**Scope**
- **Database** (`0008_parcel_option_edits.sql`): grants to `dland_app` of `INSERT, UPDATE, DELETE` on `evidence`, `options`, `option_checks`, `option_ratings`, `check_evidence` and `rating_evidence`. No new rights on `parcels` (it still cannot insert or delete one, or change `id`, `state`, `estimate_of` or `synthetic`), `parcel_originals` or `change_log`. No new table or column.
- **What can be edited** (the **Options and evidence** tab):
  - **Evidence list:** add, edit and remove items: description, source and "as of" date (blank means not recorded). The ID is generated (the next free `E<n>`), never typed. Every item stays `synthetic: true`, and the form has no way to change that.
  - **Each option:** pathway; capital cost; annual net cost (it may be negative, a net income); funding status; lead agency (blank means not recorded); next action; review date; and the lists of risks, non-monetised impacts, consulted agencies and required approvals (one per line, blank lines dropped).
  - **Gate 1 checks:** each option keeps the six criteria in their fixed order (Ownership, Title conditions, Statutory powers, Planning restrictions, Environmental constraints, Rights and encroachment). The criterion names cannot be edited, added or removed. For each: status, reason, and the evidence items it cites (chosen from the parcel's list).
  - **Ratings:** for each of the five dimensions, a value of 0–5 or **Unknown** (`null`, never 0), a reason, and the cited evidence.
  - **Add option:** a new option has the chosen pathway, the six checks set to `unknown`, all five ratings unknown, funding `unconfirmed`, and the next action "Assess this option". Its ID is generated as `<parcel id>-<pathway>`, with `-2`, `-3` and so on added if that ID is taken. It is never typed and never changes afterwards, even if the pathway does. **Remove option** asks for confirmation first.
  - Limits: text at most 500 characters (option and evidence text, reasons and list items), at most 20 items in each list, no control characters. Amounts: at most two decimal places, within ticket 37's `AMOUNT_MAX_MYR`, and only the annual net cost may be below 0. Dates are real `YYYY-MM-DD` calendar dates. A `fail` or `not_applicable` check needs a reason (§9.4). At most 6 options and 30 evidence items per parcel.
- **Pure functions** (`lib/parcel-edit.ts`, browser-safe):
  - `validateOptionsEdit(input, current)` turns untrusted form input into a typed `evidence` and `options` pair, or field-level errors with a path, such as `options.1.checks.4.reason`. It generates the new IDs and keeps the check criteria fixed.
  - `validateParcelEdit(current, draft)`: the rule "options and evidence unchanged" is removed. It now refuses evidence that a check or rating still cites when that evidence is removed (naming the option and the check or dimension), a parcel with no options, a changed option ID on an option it kept, and changed check criteria. The rules from ticket 37 stay, including "an estimated lot's facts are unchanged".
  - `describeParcelChanges(before, after)` replaces `describeFactChanges` for the history line. It names what changed in words, for example "Option DL-SEL-001-repurpose: Planning restrictions: Unknown → Pass; Readiness rating: 3 → 4; Evidence E7 added". A long summary is cut after the first eight changes with "and N more". A save that changes nothing is refused ("Nothing to save: nothing was changed.").
  - `compareOutcomes(before, after)` takes two `recommendParcel` results. It lists, per option and for the parcel, what changed: each option's Gate 1 status, its Gate 2 score and band, and the parcel's suggested pathway or further review (with its flags), including options added or removed.
- **One write path** (`lib/db/parcel-edits.ts`, §10.7):
  - `saveParcelEdit(id, draft, version, userId)`: in one transaction it locks the parcel row, checks `version`, runs `validateParcelEdit`, replaces that parcel's rows in the six child tables, writes the facts with `version = version + 1 … WHERE version = $n`, and appends one `update` entry with the whole parcel before and after. It uses the same per-table row building as the seed, moved to a shared module so both use one copy.
  - `saveParcelFacts` and `saveParcelOptions` (the two tabs) validate their own form and then call it. Neither writes on its own.
  - `undoLatestChange` and `revertToOriginal` write through it too, so they restore options and evidence as well as facts. Undo's check that the parcel still matches the entry, and "already matches its original", compare the whole parcel, not only the facts.
  - Outcomes as in ticket 37: `ok`, `invalid`, `conflict`, `refused`, `not_found`. Nothing is ever written partly.
- **Screens**
  - `/admin/parcels/[id]/edit` gains two tabs, **Facts** (ticket 37) and **Options and evidence**, plus **History** below them. The URL shows which tab is open (`?tab=options`), and the tabs work by keyboard. An estimated lot opens on Options and evidence, and its Facts tab still says its facts cannot be changed.
  - The Options and evidence form shows each option as its own section. Errors appear beside their field and in a summary at the top that links to each one. Typed values are kept after a refused save.
  - **Outcome preview:** beside the form at 1280 px, or above the Save button at 360 px. It runs `recommendParcel` in the browser on the draft as it is edited, and shows the current outcome next to the draft's: each option's Gate 1 status and Gate 2 score and band, and the parcel's suggested pathway or further review. What changed is said in words ("Changed: Restricted → Eligible"), not shown by colour alone. A draft that is not valid yet says "Fix the highlighted fields to see the outcome" instead of a guess. The preview is never stored (D13), and the server runs the engine again when the page loads after saving. The region is a polite live region, with its updates debounced so a screen reader is not flooded.
  - Server Actions as in ticket 37: `requireAdmin()` first, outside the `try`; refresh after a change; a database failure shows a short message and saves nothing. After a save, a status message is announced and focus moves to it.
- **Docs:** ARCHITECTURE.md §9.4 and §10.7 (what ticket 38 built, the one write path, the fixed criteria, generated IDs, the preview), §16 (the new grants); README (the Options and evidence tab); `docs/demo-check.md` (the options edit and preview check).

**Acceptance criteria**
- [ ] Unit tests check that:
  - `validateOptionsEdit` accepts the current options and evidence unchanged, a blank rating as `null` and a blank date or lead agency as `null`. It generates the next evidence ID and a new option's ID, with a suffix when the ID is taken.
  - It rejects, each with its field's message: a rating outside 0–5 or not a whole number; a `fail` or `not_applicable` check with no reason; a cited evidence ID that is not on the parcel; a bad date; a negative capital cost; more than two decimal places; text over 500 characters or with a control character; too many list items, options or evidence items; an unknown pathway, status or funding status; and an edited criterion name.
  - `validateParcelEdit` refuses removed evidence that is still cited, no options, a changed option ID and `synthetic` not true. It now accepts option and evidence changes, including on an estimated lot, and still refuses fact changes on one.
  - `describeParcelChanges` names added, removed and changed options, checks, ratings and evidence, shows "Unknown" for a `null` rating, and cuts a long list with "and N more".
  - `compareOutcomes` reports a Gate 1 change, a score and band change, a new suggested pathway, and an added or removed option, and reports nothing when the outcome is the same.
- [ ] Database tests (`npm run test:db`) check that:
  - an options save replaces the child rows, adds 1 to `version` and appends one `update` entry with the whole parcel before and after. The parcel read back deep-equals the draft.
  - two saves from the same version: exactly one succeeds. That includes one facts save and one options save made from the same version.
  - an invalid save, removing cited evidence, removing the last option and a save to an unknown parcel write nothing, in any table.
  - undo of an options change restores the options and evidence exactly. Revert restores the seeded options, evidence and facts, and is refused when the whole parcel already matches.
  - an estimated lot's options can be saved, and its facts still cannot.
  - a saved action tracker row for the parcel is unchanged by an options save.
  - the app role can insert, update and delete rows in the six child tables. It still cannot insert or delete a parcel, change `id`, `state`, `estimate_of` or `synthetic`, write `parcel_originals`, or update or delete `change_log`.
  - the round-trip test still deep-equals `data/parcels.json` after a seed.
- [ ] Playwright, at 1280 px and 360 px, signed in as the test admin, on one synthetic parcel no other journey test uses, ending with that parcel back at its original:
  - the Options and evidence tab opens from the edit page and by its URL;
  - changing a check from unknown to pass updates the outcome preview, in words, before saving;
  - saving shows the new outcome on the parcel's assessment page and the change as the latest history entry, with the admin's name;
  - adding an evidence item, citing it from a check and saving works; removing it while it is still cited is refused, with the error beside the field;
  - adding an option and then removing it (after confirming) works;
  - Undo puts the previous options back, and Revert to original puts the seeded ones back;
  - an estimated lot's Options and evidence tab saves a rating change;
  - signed in as the test user, the edit URL with `?tab=options` gives the not-found page;
  - no banned word appears on the tab or in the preview.
- [ ] The accessibility check (axe) reports no issues on the Options and evidence tab, including with its errors shown and with the preview showing a change.
- [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db` and `npm run check:files` pass.
- [ ] README and ARCHITECTURE.md match what was built.

**Architecture:** §9.4, §10.7, §14 (D27), §16.

---

## 39. Admins add and archive parcels

*Added 7 Dec 2026 at the owner's request.* **Design:** no artboard; uses the existing design system (`PageHeader`, `Card`, `Field`, `Select`, `Button`, `Callout`) and the edit page from tickets 37–38. **Routes:** `/admin/parcels` (new: the parcel list, with `?show=archived`), `/admin/parcels/new` (new), `/admin/parcels/[id]/edit` (an Archive part).

**Goal.** An administrator adds a new synthetic parcel in the app, and archives a parcel that should no longer be shown, without a code change or a re-seed. An archived parcel is hidden from every screen, total, count and the map, but nothing is deleted, and it can be restored. Adding, archiving and restoring are kept in the parcel's history with who did it and when.

**Decisions taken with the owner (7 Dec 2026)**
- **Any parcel can be archived and restored:** the synthetic parcels, the estimated lots (D25) and parcels added in the app. Archiving never deletes anything, so it is safe.
- **The Add form asks for the state and every fact** (the Facts form of ticket 37, plus a state choice). Saving creates the parcel with one `retain` option, the six Gate 1 checks `unknown`, all five ratings unknown and no evidence, and opens its edit page on Options and evidence.
- **Archive and Restore undo each other; there is no Undo on them.** The history entries for adding, archiving and restoring have no Undo button. A mistaken add is archived. Undo stays as it is for edits, undos and reverts.
- **An archived parcel's pages give the not-found page to everyone,** administrators included: `/assessment/[id]`, `/scenarios/[id]` and `/admin/parcels/[id]/edit`. Administrators restore it from `/admin/parcels?show=archived`, a new admin page that lists the parcels (active or archived) and holds **Add parcel**.

**Scope**
- **Database** (`0009_parcel_add_archive.sql`):
  - `parcels` gains `archived_at timestamptz NULL`, `archived_by uuid NULL` and `created_by uuid NULL` (both `REFERENCES users ON DELETE SET NULL`). `archived_by` is null unless `archived_at` is set. `created_by` is null for seeded parcels.
  - `change_log`: events `create`, `archive` and `restore` are allowed. A `create` entry has no `before` (null) and the new parcel as `after`; every other parcel entry still has both, with the parcel's ID.
  - Grants to `dland_app`: `INSERT` on `parcels` for the columns a new parcel needs only (`id`, `state`, the fact columns, `created_by`, `updated_at`, `updated_by`), so the app can never insert `synthetic`, `estimate_of` or a version, which keep their defaults (true, null, 0); `UPDATE` on `archived_at` and `archived_by`. Still no `DELETE` on `parcels`, no write on `parcel_originals`, and no `UPDATE` or `DELETE` on `change_log`.
- **Seed** (§9.3): unchanged. Adding or archiving writes `change_log`, so `db:seed` refuses until `--discard-edits` is passed; with it, the seed removes app-added parcels and clears every archive mark, as it replaces all parcels.
- **Hiding archived parcels.** `getParcels()` and `getParcel()` leave archived parcels out, so the overview, the land register, by state, land by ministry, the map, search, scenarios and the action tracker drop them. The sidebar's parcel count leaves them out. The edit write path treats an archived parcel as not found. The action tracker keeps an archived parcel's saved row but does not show it, refuses a save to it, and a tracker reset leaves it alone, so it comes back as it was on restore.
- **Pure functions** (`lib/parcel-edit.ts`, browser-safe):
  - `validateNewParcelForm(input)` turns untrusted form input into a state and typed facts, or field-level errors: the state must be one of the 16; the facts follow ticket 37's Facts rules exactly (`validateFactsEdit`), including the location inside the chosen state.
  - `nextParcelId(stateName, takenIds)` gives the next free `DL-<state code>-<nnn>` (one more than the highest number used in that state, three digits). It returns null past `999`.
  - `newParcel(id, state, facts)` builds the parcel: no evidence, one option `<id>-retain` with the six checks `unknown`, the five ratings unknown, funding `unconfirmed` and the next action "Assess this option". It passes `validateParcels()`. `estimateOf` is absent.
  - `CHANGE_EVENT_LABELS` gains "Added", "Archived" and "Restored"; `canUndo(event)` is true only for `update`, `undo` and `revert`.
- **Write path** (`lib/db/parcel-edits.ts`), each in one transaction:
  - `createParcel(input, userId)`: validates the form, takes a transaction-scoped advisory lock so two adds cannot pick the same ID, works out the next free ID for the state over every parcel (archived ones too, so an ID is never reused), inserts the parcel and its rows, and appends a `create` entry. Refused when the state has no free ID.
  - `archiveParcel(id, version, userId)` and `restoreParcel(id, version, userId)`: lock the parcel row, check `version`, set or clear `archived_at` and `archived_by`, add 1 to `version`, and append an `archive` or `restore` entry with the whole parcel as `before` and `after`. Archiving an archived parcel, or restoring an active one, is refused. A restored parcel must still pass `validateParcels()`.
  - `undoLatestChange` refuses an entry whose event cannot be undone ("Archive and restore undo each other; an added parcel is archived instead").
  - `getParcelForEdit(id)` also returns whether the parcel has a saved action tracker row (for the archive confirmation) and whether it was added in the app. `getParcelList(show)` lists active or archived parcels for the admin page: ID, state, district, ministry, area, estimated or added in the app, version, and the last change or the archive with who and when.
- **Screens**
  - **Administration → Parcels** in the sidebar (admins only), opening `/admin/parcels` (`requireAdmin()`; anyone else gets the not-found page). Two views as links, **Active** and **Archived** (`?show=archived`), and an **Add parcel** button. Each row links to the parcel's edit page (active) or has **Restore** (archived). Restore is announced, and focus moves to the message.
  - `/admin/parcels/new` (`requireAdmin()`): a State choice, then the Facts fields, with errors beside each field and the typed values kept. The same reminder as the edit page that values must be synthetic or invented until D26. Saving opens the new parcel's edit page on Options and evidence, with a message naming the new ID.
  - `/admin/parcels/[id]/edit` gains an **Archive parcel** part for every parcel. It asks for confirmation first, naming the parcel and, if it has one, its saved action tracker row ("its saved action tracker row is kept, and comes back if the parcel is restored"). After archiving, the page opens the Archived view, which says the parcel was archived. A parcel added in the app says, under Revert, that it has no original and can be archived instead. The history shows Added, Archived and Restored entries without Undo.
  - Server Actions (`requireAdmin()` first, outside the `try`). After a successful add or archive the page itself opens the next page (the new parcel's edit page, or the Archived view), because an archived parcel's edit page no longer exists; `restore` refreshes the list. A database failure shows a short message and saves nothing.
  - Works at 360 px and 1280 px and by keyboard.
- **Docs:** ARCHITECTURE.md §9.2 (the new columns and events), §9.5 (archived parcels left out), §10.2 (routes), §10.7 (what ticket 39 built), §16 (the grants); README (the routes); `docs/demo-check.md` (the add, archive and restore check).

**Acceptance criteria**
- [ ] Unit tests check that:
  - `validateNewParcelForm` accepts a full form and blanks as `null`, and rejects a missing or unknown state, each fact error from ticket 37 (with its field's message), a location outside the chosen state, and an extra field;
  - `nextParcelId` gives `-001` for a state with none, one more than the highest number (not the count), ignores other states and other ID forms, and returns null past `999`;
  - `newParcel` passes `validateParcels()`, has one `retain` option with the six criteria `unknown`, all ratings `null`, no evidence and no `estimateOf`;
  - `canUndo` is false for `create`, `archive` and `restore`;
  - the Administration group has a Parcels link for administrators only.
- [ ] Database tests (`npm run test:db`) check that:
  - an add inserts the parcel with the next free ID, `created_by`, version 0, its rows, and one `create` entry with no `before`; the parcel read back deep-equals `newParcel`;
  - two adds in the same state at once get two different IDs; an ID of an archived parcel is not reused; an invalid add writes nothing;
  - archiving hides the parcel from `getParcels()`, `getParcel()`, the sidebar count and the edit read, adds 1 to `version` and appends one `archive` entry; restoring brings it back unchanged and appends a `restore` entry;
  - archiving from a stale version, archiving twice and restoring an active parcel are refused and write nothing; an edit, undo or revert of an archived parcel is not found;
  - an archived parcel's saved action tracker row is kept, not listed, not saveable, and not cleared by a reset; after restore it is shown again;
  - undo of a `create`, `archive` or `restore` entry is refused;
  - the app role can insert a parcel and set `archived_at`, but cannot insert one with `synthetic` false, `estimate_of` set or a chosen version, delete a parcel, or update or delete `change_log`;
  - the round-trip test still deep-equals `data/parcels.json` after a seed, and a seed with `--discard-edits` removes added parcels and archive marks.
- [ ] Playwright, at 1280 px and 360 px, signed in as the test admin:
  - Administration → Parcels opens the list; Add parcel opens the form; a bad area shows its error beside the field and nothing is added;
  - adding a parcel in a chosen state opens its edit page with its new ID, and it appears in the land register;
  - archiving it (after confirming) opens the Archived view; it is gone from the land register and its assessment page gives the not-found page;
  - Restore brings it back to the land register; archiving it again leaves the database clean for the next run (an added parcel can only be archived);
  - signed in as the test user, there is no Parcels link, and `/admin/parcels` and `/admin/parcels/new` give the not-found page;
  - no banned word appears on the list, the Add form or the archive confirmation.
- [ ] The accessibility check (axe) reports no issues on the parcel list (both views) and the Add form, including with its errors shown.
- [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db` and `npm run check:files` pass.
- [ ] README and ARCHITECTURE.md match what was built.

**Architecture:** §9.2, §9.3, §9.5, §10.2, §10.7, §14 (D27), §16.

---

## 40. Admins edit the figures, banner and method wording, with wording checks

*Added 8 Dec 2026 at the owner's request.* **Design:** no artboard; uses the existing design system (`PageHeader`, `Card`, `Field`, `Button`, `Callout`) and the history and Undo pattern from tickets 37–38. **Routes:** `/admin/content` (new), `/admin/content/[key]` (new: one form per text or figure), and every page that shows the banner, the two learning figures or the Method prose.

**Goal.** An administrator changes the two learning figures' areas, the banner's second sentence, the two figure notes and the Method page's prose in the app, without a code change or a deployment. Every save passes the wording checks first, so the safeguards of D7, D24 and §11 still hold: no banned words, and the figures and banner stay marked for learning only, not for official use. Each change is kept in a history with who and when, and the latest one can be undone (ARCHITECTURE.md §10.8, D28).

**Decisions taken with the owner (8 Dec 2026)**
- **A figure's lots are shown but not editable, and rows cannot be added or removed.** Changing a row's number of lots would add or remove estimated parcels (D25), so §10.8 refuses it; the form therefore shows lots as read-only text instead of a field that always fails. Only each row's **area** is editable. The figure's source (publisher, title, dates) stays in code.
- **The editable texts are a fixed list of five keys** in `lib/config/site-text.ts`:
  - `banner.learning`: the banner's second sentence;
  - `figure.kl.note` and `figure.ptp.note`: the long note under each figure's table on By state;
  - `method.sources` and `method.limits`: the hand-written points under "Data and provenance" and "Human oversight and limits", one point per line.
  Everything else stays in code: the banner's first sentence; the two figure source lines on Method and the short Overview notes (built from the figure, so they follow its numbers); the lessons table and SDG note; and everything rendered from `SCORING_CONFIG`.
- **Re-sharing a figure's area includes archived estimated lots,** so a row's lots always add up to the row, whether or not some are archived (ticket 39). Their archive mark is kept.
- **Undo works as for parcels:** only on a key's or figure's latest entry. Undoing a figure edit restores the earlier areas and re-shares them again, logging the lots it changes.

**Scope**
- **Database** (`0010_content_edits.sql`):
  - `learning_figure_rows` (`figure`, `key`, `lots integer > 0`, `area numeric > 0`, `version`), primary key `(figure, key)`, `figure` one of `kl_idle_figure` and `ptp_idle_figure`. **No other columns**, so the table cannot hold a lot-level fact (D24).
  - `site_text` (`key` primary key, `value text NOT NULL`, `version`, `updated_by` `REFERENCES users ON DELETE SET NULL`, `updated_at`). A key with no row shows its default from `lib/config/site-text.ts`.
  - `change_log`: entities `figure` and `site_text` are allowed. A figure entry's `entity_id` is the figure; `before` and `after` are its whole rows. A text entry's `entity_id` is the key; `before` and `after` are `{ value }` (`before` is the default when the key had no row).
  - Grants to `dland_app`: `SELECT`, `INSERT` and `UPDATE` on `site_text`; `SELECT` and `UPDATE (area, version)` on `learning_figure_rows` (no insert or delete, so rows and lots cannot change from the app); `UPDATE (area_ha, version, updated_at, updated_by)` on `parcels` is already held from ticket 37. Still no `UPDATE` or `DELETE` on `change_log`.
- **Seed** (§9.3): writes `learning_figure_rows` from `lib/config/kl-idle-figure.ts` and `ptp-idle-figure.ts` (KL areas in m², PTP in ha) in the same transaction as the parcels. Content edits write `change_log`, so `db:seed` refuses after one until `--discard-edits` is passed; with it, the seed also clears `site_text`. The parcels round trip still deep-equals `data/parcels.json` after a seed.
- **One banned-word list.** `lib/config/wording.ts` holds the banned words ("approved", "recommended action", "savings", "live"). Every unit test and Playwright spec that checks banned words imports it instead of its own copy.
- **Pure functions** (browser-safe):
  - `checkWording(key, text)` in `lib/wording.ts` returns `{ ok: true, value }` (trimmed, line endings made `\n`) or `{ ok: false, reason }` with one exact reason in words. Refused: an empty text; NUL or other control characters except line breaks; HTML or Markdown (`<`, `>`, `` ` ``, `*`, `_`, `#`, `[`, `]`); longer than the key's limit (banner 300 characters; figure notes 800; Method blocks 12 lines of at most 400 characters); any banned word, matched as a whole word, in any letter case. For `banner.learning`, `figure.kl.note` and `figure.ptp.note` only: the text must contain "for learning purposes only" or "for learning only" (any case), and "official" may appear only inside "not for official use".
  - `checkFigureEdit(figure, rows, input)` turns untrusted form input into new areas, or field-level errors: every row of the figure exactly once, no others; each area a number greater than 0 with at most 2 decimal places (KL, m²) or 5 (PTP, ha), as the source figures are given; a submitted `lots` that differs from the stored one is refused ("The number of lots cannot be changed here: it would add or remove estimated lots. That needs a reviewed data change."). A save that changes nothing is refused.
  - `shareArea(totalHa, lotIds)` in `lib/estimates.ts`: the ticket 36 rule (equal shares in hectares, six decimal places, remainder on the last lot by ID), used by the seed data test and the write path alike.
- **Write path** (`lib/db/content-edits.ts`), each in one transaction, returning `ok`, `invalid` (with the reason or field errors), `conflict` ("This was changed by someone else. Reload to see the latest version.") or `refused`:
  - `saveSiteText(key, text, version, userId)`: an unknown key is refused; runs `checkWording`; locks the row (or inserts it for a key with no row yet, using version 0); checks `version`; writes the value with 1 added to `version`; appends an `update` entry. A text equal to the current one is refused ("Nothing to save").
  - `saveFigure(figure, input, versions, userId)`: runs `checkFigureEdit`; locks the figure's rows; checks each row's `version`; writes the new areas; for each changed row, re-shares its area in hectares among that row's estimated lots (by `estimate_of` and ministry for KL, state for PTP, archived included) with `shareArea`, updates each lot whose area changes (1 added to its `version`) and appends a parcel `update` entry for it; then appends one `figure` `update` entry. Refused if a row's lot count no longer matches its estimated lots.
  - `undoContentChange(entryId, userId)`: only the latest entry for that key or figure, and only while it still matches the entry's `after`; saves the `before` through the same function as an `undo` entry (`undoes` set).
  - `getSiteText()` and `getFigure(figure)` read the current values, falling back to the defaults for keys with no row. They are read per request (`cache` per request, as `getParcels()`).
- **Screens and components**
  - The banner (`app/layout.tsx`) reads `banner.learning`; the first sentence stays in code. The KL and PTP figure components, Overview, By state and the Method source lines read the figure rows from the database (with the source from code) and the notes from `site_text`. `/method` reads its two prose blocks from `site_text`, renders per request and calls `requireUser()`. Every text is rendered as plain text, never as HTML.
  - **Administration → Content** in the sidebar (admins only), opening `/admin/content` (`requireAdmin()`; anyone else gets the not-found page): the five texts and two figures, each with its current value (shortened), version, who last changed it and when, linking to its form.
  - `/admin/content/[key]` (`requireAdmin()`; an unknown key gives the not-found page): for a text, a labelled text area with its limit and required phrase stated, a live character count, and **Save**; for a figure, a table with each row's name, lots (read-only) and an area field with its unit, plus a note that saving re-shares each changed area among the row's estimated lots. A failed save shows the exact reason beside the field, keeps the typed value and saves nothing. Below the form, **History** (newest first, with the before and after) and **Undo** on the latest entry, as on the parcel edit page. The same reminder as the parcel pages that content must be synthetic, estimated or invented until D26.
  - Server Actions call `requireAdmin()` first, outside the `try`; a database failure shows a short message and saves nothing. Works at 360 px and 1280 px and by keyboard; save results are announced.
- **Docs:** ARCHITECTURE.md §9.2, §9.3, §10.2, §10.8 (what was built), §11, §16 (the grants); README (the routes); `docs/demo-check.md` (the content edit check).

**Acceptance criteria**
- [ ] Unit tests check that:
  - `checkWording` accepts every default text; and refuses an empty text, a control character, each HTML or Markdown character, a text over each key's limit, each banned word (any case, whole word only: "deliver" and "olive" pass), a banner or figure note without the learning phrase, and "official" outside "not for official use"; and that the Method blocks may use "official" (as "future official sources");
  - `checkFigureEdit` accepts a changed area, and refuses a missing, extra or repeated row, a zero, negative or non-numeric area, too many decimals, a changed lot count, and no change;
  - `shareArea` gives the same areas as `data/parcels.json` for every figure row, and its shares add up to the total to within 0.000001 ha;
  - every site text key has a default, the defaults match what the pages showed before this ticket, and no test keeps its own banned-word list;
  - the figure tables still hold only the allowed fields (the ticket 33 and 34 tests).
- [ ] Integration tests (`npm run test:db`) check that:
  - the seed writes the figure rows equal to the code constants, and the round trip still deep-equals `data/parcels.json`;
  - `saveSiteText` saves, refuses a failed wording check and an unknown key with nothing written, refuses a stale version, and logs one entry; undo restores the earlier text and is itself logged;
  - `saveFigure` changes a KL row's area, and that ministry's estimated lots (an archived one included) now add up to the new area, with one parcel entry per changed lot and one figure entry; a changed lot count is refused with nothing written; undo restores the earlier areas and lots;
  - `dland_app` cannot insert or delete `learning_figure_rows`, nor update its `lots`, nor update or delete `change_log`;
  - `db:seed` refuses after a content edit without `--discard-edits`, and with it clears `site_text` and restores the figures.
- [ ] Playwright, at 1280 px and 360 px, signed in as the test admin:
  - Administration → Content lists the five texts and two figures;
  - editing the banner's second sentence shows the new sentence on every page; a text with "savings", or without "for learning only", is refused with its reason beside the field and the banner unchanged; Undo restores the original;
  - editing a Method block changes `/method`; the weights, gates and bands are not editable anywhere;
  - changing a KL figure row's area changes the KL card and the hectares of that ministry's estimated lots in the register; Undo restores both;
  - signed in as the test user, there is no Content link, and `/admin/content` and `/admin/content/banner.learning` give the not-found page;
  - no banned word appears on the content pages, and "official" appears in the banner and figure notes only in "not for official use".
- [ ] The accessibility check (axe) reports no issues on `/admin/content`, a text form and a figure form, including with their errors shown.
- [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db` and `npm run check:files` pass.
- [ ] README and ARCHITECTURE.md match what was built.

**Architecture:** §9.2, §9.3, §10.2, §10.8, §11, §14 (D24, D25, D28), §16.

---

## 41. A "Recent changes" page for admins, covering all edits

*Added 8 Dec 2026 at the owner's request.* **Design:** no artboard; uses the existing design system (`PageHeader`, `Card`, `Field`, `Select`, `Button`, `Callout`) and the history list from tickets 37–40. **Routes:** `/admin/changes` (new).

**Goal.** An administrator sees, on one page, every change made in the app, newest first: parcel edits, adds, archives, restores, undos and reverts; figure and wording edits; and action tracker saves and resets. Each entry says who made it, when, and what changed, and links to the thing changed. Filters for kind of change, person and dates narrow the list, and they are kept in the URL (D3). The page only reads. Undo stays on each parcel's or content item's own history (ARCHITECTURE.md §10.7).

**Decisions taken with the owner (8 Dec 2026)**
- **A figure edit is one entry, not one per lot.** A figure save writes one `figure` entry and one `parcel` entry for each estimated lot it re-shares (ticket 40). A single PTP row can re-share dozens of lots, which would fill pages with near-identical entries. The page therefore shows the figure entry with "and N estimated lots re-shared", and a disclosure that lists the lots, each linking to its edit page. The lot entries are matched to their figure entry by the same transaction: the same `changed_at` (Postgres's `now()` is fixed for a transaction) and the same `changed_by`. Only `parcel` entries for estimated lots are folded in. Every other entry is shown on its own.
- **Action tracker entries get their summary on read.** `action_history` has no `summary` column. The page writes one from `before` and `after` with a pure function. There is no migration and the stored history is unchanged. Free text (next action, responsible agency, review trigger) is named but not quoted, for example "Next action changed". The status and due date are shown with their labels, for example "Status: Not started → In consultation; Due date: Not recorded → 15 Jan 2027". A first save (no `before`) names what was saved. A reset reads "Action tracker reset: every saved row back to its default".
- **Kinds of change** are four: Parcels, Figures, Wording and Action tracker, plus All. Events (edit, undo, revert, added, archived, restored) are shown on each entry but are not a separate filter.

**Scope**
- **Database:** no migration. `dland_app` already has `SELECT` on `change_log`, `action_history` and `users`. No write of any kind is added.
- **Pure functions** (`lib/recent-changes.ts`, browser-safe):
  - `parseChangesFilters(searchParams)` turns untrusted URL parameters into typed filters: `kind` (`parcel`, `figure`, `site_text`, `action`, or all), `by` (a user ID, `none` for "editor not recorded", or all), `from` and `to` (real `YYYY-MM-DD` dates, `from` not after `to`), and `page` (a whole number from 1). A value it does not understand is dropped and reported, and the page says which filter was ignored. It never errors.
  - `changesFilterHref(filters, change)` builds the URL for a filter change. Any filter change goes back to page 1.
  - `describeActionChange(event, before, after)` builds an action tracker summary as above.
  - `changeLink(entry)` gives the link for an entry. A parcel goes to its edit page (`/admin/parcels/<id>/edit`). An archived parcel goes to the Archived view (`/admin/parcels?show=archived`). A parcel that no longer exists gets no link, and its ID is shown as text. A figure or text goes to `/admin/content/<key>`. An action tracker entry goes to `/actions`.
  - `foldFigureLots(entries)` folds lot entries into their figure entry by the rule above. It never moves an entry that does not match.
  - `CHANGE_KIND_LABELS`, and labels for the events (reusing `CHANGE_EVENT_LABELS`, plus "Saved" and "Reset" for the tracker).
- **Read path** (`lib/db/recent-changes.ts`, `server-only`):
  - `getRecentChanges(filters)` reads one page of 50 from `change_log` and `action_history` together (a `UNION ALL`), newest first (`changed_at DESC`, then source and `id DESC`, so the order is stable). It also returns the total number of matching entries and the folded lot entries for the figure entries on the page. Dates are days in Malaysian time (`Asia/Kuala_Lumpur`): `from` is that day's start, and `to` takes in the whole of that day. Each entry has the editor's name, or `null` when the account is gone or the entry predates ticket 22. It also says whether a parcel still exists and is archived, for the link. It reads in one snapshot.
  - `getChangeEditors()` lists the people who appear in either log (ID and name, sorted by name) for the person filter, and whether any entry has no editor recorded.
  - Lot entries folded into a figure entry count once, with that entry, toward the page size and total. With the Parcels kind filter on, they are shown on their own as parcel entries.
- **Screens**
  - **Administration → Recent changes** in the sidebar (admins only), opening `/admin/changes`. The page calls `requireAdmin()`, and anyone else gets the not-found page.
  - The page holds:
    - a page header saying that the page lists every change made in the app, newest first, and that account changes are not listed (§17);
    - the **filters**: a form using GET, so it works without JavaScript and every view can be bookmarked, with Kind, Person and From/To dates, **Apply**, and **Clear filters**;
    - a line saying how many entries match, and which ones are shown ("Showing 51–100 of 132");
    - the **list**: each entry shows when (Malaysian date and time), who ("editor not recorded" when unknown), the kind and event, what it changed (its ID or key, with the link), and the summary;
    - **Previous** and **Next** page links, which keep the filters;
    - a message when nothing matches, with a link that clears the filters.
  - At 1280 px the list is a table. At 360 px each entry is a card. It works by keyboard, and the filter labels and the page's position are announced.
  - The parcel edit page's History and the content pages' History each gain a link, "See all recent changes".
- **Docs:** ARCHITECTURE.md §10.2 (the route) and §10.7 (what ticket 41 built: the folding rule, the generated tracker summaries, no migration); README (the route); `docs/demo-check.md` (the Recent changes check).

**Acceptance criteria**
- [ ] Unit tests check that:
  - `parseChangesFilters` accepts each valid filter and drops and reports a bad kind, a bad user ID, a non-date or impossible date (`2026-02-30`), `from` after `to`, and a page that is not a whole number of 1 or more;
  - `changesFilterHref` keeps the other filters and goes back to page 1;
  - `describeActionChange` names each changed field, shows "Not recorded" for no due date, does not quote free text, handles a first save and a reset, and says "No change recorded" when before and after are equal;
  - `changeLink` gives the right link for an active, archived and missing parcel, each content key, each figure and a tracker entry;
  - `foldFigureLots` folds only estimated-lot parcel entries with the same time and editor as a figure entry, keeps every other entry, and keeps the order;
  - the Administration group has a Recent changes link for administrators only.
- [ ] Integration tests (`npm run test:db`) check that:
  - after a parcel edit, a figure edit, a text edit and a tracker save and reset, every entry appears once, newest first, with its editor's name, and the figure's lot entries are folded under it;
  - each filter, and the filters combined, return only matching entries, with the right total. The date filter uses Malaysian days: an entry at 23:30 on 8 Dec in Malaysia (15:30 UTC) is in `to=2026-12-08` and not in `from=2026-12-09`;
  - page 2 starts where page 1 ended, with nothing repeated or skipped when two entries share the same time;
  - an entry whose editor's account was deleted shows no name, and matches `by=none`;
  - an archived parcel's and a removed parcel's entries are still listed, with the right link or none;
  - the page's reads need no new grant: the tests run as `dland_app`.
- [ ] Playwright, at 1280 px and 360 px, signed in as the test admin:
  - Administration → Recent changes opens the page. After a parcel facts edit on a parcel no other test uses, that edit is the first entry, with the admin's name and a link that opens the parcel's edit page. The test then undoes the edit, so the parcel is back at its original;
  - choosing Kind "Action tracker" shows only tracker entries, the URL holds the filter, and reloading keeps it;
  - Next and Previous keep the filters;
  - a bad `from` in the URL shows the note that the filter was ignored;
  - signed in as the test user, there is no Recent changes link, and `/admin/changes` gives the not-found page;
  - no banned word appears on the page.
- [ ] The accessibility check (axe) reports no issues on `/admin/changes` with entries, with the filters applied, and with no entries matching.
- [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db` and `npm run check:files` pass.
- [ ] README and ARCHITECTURE.md match what was built.

**Architecture:** §9.2, §10.2, §10.4, §10.7, §14 (D3, D27), §16, §17.

---

## 42. Documents on each parcel: admin upload, private storage, versions, sample documents only

*Added 9 Dec 2026 at the owner's request.* **Design:** no artboard; uses the existing design system (`Card`, `Field`, `Select`, `Button`, `Callout`, `Pill`) and the assessment page from ticket 16. **Routes:** `/assessment/[id]` (a new **Documents** section), `/documents/[id]/[version]` (new, a download).

**Goal.** Each parcel can hold a few documents (a title search, a site report, a plan, a photo), so that ticket 43's land reports can cite them as Gate 1 evidence. An administrator uploads a document, or a new version of one, on the parcel's assessment page. Every signed-in user sees the list and downloads any version. Files are kept in Postgres, never on a public URL, and are always sent as downloads, so a file can never run as part of the app. Until D26 is approved, every document is an invented sample (ARCHITECTURE.md §10.9, D29).

**Decisions taken with the owner (9 Dec 2026)**
- **4 MB per file, not 5 MB.** Uploads go through a Server Action, and Vercel refuses a request body over 4.5 MB. So a file may be at most 4 MB (4,194,304 bytes), and the Server Action body limit is raised from Next.js's 1 MB default to 4.25 MB (4,456,448 bytes) to fit one file and the form around it. This changes §9.2's "≤ 5 MB". Object storage, which would allow larger files, stays a D26 choice.
- **Every change is logged; only archive and restore undo each other.** An upload, a new version, an archive and a restore each add one `change_log` entry (entity `document`), and appear on Recent changes (ticket 41) under a new **Documents** kind. The app can never delete a version, so an upload has no Undo: a document uploaded by mistake is archived.
- **Archived documents stay listed and downloadable.** They sit under a closed "Archived documents" disclosure below the list. Any signed-in user can still download them, and an administrator can restore them.
- **Every parcel can have documents**, estimated lots (D25) included, because ticket 43's reports will cite documents on them. An archived parcel's pages are not found for everyone (ticket 39), so its documents are hidden with it, downloads included, and come back when it is restored. At most **20 documents per parcel** (archived ones count) and **10 versions per document**, to stay well inside the database's storage.
- **The upload form is on the assessment page**, as §10.9 says, not a third tab on the edit page. Everyone sees the Documents section; only administrators see its upload, new version, archive and restore controls.

**Scope**
- **Database** (`0011_documents.sql`, and `0012_documents_c1.sql` for the C1 checks):
  - `documents`: `id uuid` (generated by the database), `parcel_id` (`ON DELETE CASCADE`, so a re-seed clears them), `title` (not blank, at most 120 characters), `kind` (`title_search`, `site_report`, `valuation`, `plan`, `photo`, `other`), `created_by`, `created_at`, `archived_at` and `archived_by` (both null unless archived).
  - `document_versions`: `(document_id, version)` key, `version` from 1 to 10, `filename` (not blank, at most 120 characters), `media_type` (`application/pdf`, `image/png` or `image/jpeg`), `size_bytes` (1 to 4,194,304, and equal to the content's length), `sha256` (64 lower-case hex digits), `content bytea`, `sample boolean` (must be `true` until D26), `uploaded_by` (`ON DELETE SET NULL`), `uploaded_at`.
  - `change_log` gains the entity `document` and the event `upload`. A document entry is an `upload`, `archive` or `restore`; it always has `after`; its `before` is null only for a document's first upload.
  - Grants to `dland_app`: `SELECT` on both tables; `INSERT` on `documents` for `parcel_id`, `title`, `kind` and `created_by` only (so the database picks the ID and a document cannot start archived); `UPDATE` on `documents` for `archived_at` and `archived_by` only; `INSERT` on `document_versions`. No `UPDATE` or `DELETE` on `document_versions`, and no `DELETE` on `documents`. `npm run db:check` checks these exactly.
  - `db:seed --discard-edits` clears documents with the rest (they cascade from `parcels`); without it the seed still refuses while `change_log` has entries.
- **Pure functions** (`lib/documents.ts`, browser-safe):
  - `sniffMediaType(bytes)` says what a file is from its first bytes: PDF (`%PDF-`), PNG (its 8-byte signature) or JPEG (`FF D8 FF`), or null. The name and the type the browser claims are never trusted.
  - `validateDocumentUpload(input)` checks a new document (title, kind, file) or a new version (file only): the title is 1–120 characters with no control characters; the kind is one of the six; the file is 1 byte to 4 MB and sniffs as one of the three types; "This is an invented sample document, not a real record" is ticked. It returns field-level errors, or the typed upload with the file name cleaned (any folder dropped, control characters and `/ \ " ;` removed, at most 120 characters) and its extension set to match the type (`.pdf`, `.png`, `.jpg`).
  - `contentDisposition(filename)` builds `attachment; filename="…"; filename*=UTF-8''…`, with the plain name limited to safe ASCII.
  - `documentSummary(event, before, after)` writes the change log line, for example "Uploaded “Site visit photo” (photo, version 1, JPEG, 812 KB)", "Uploaded version 2 of “Title search”", "Archived “Title search”".
  - `DOCUMENT_KIND_LABELS`, `formatFileSize`, and the limits as constants.
- **Write path** (`lib/db/documents.ts`, `server-only`). Each change runs in one transaction that checks everything before its first write. It locks the parcel row (`FOR SHARE`, so it waits for an archive) and treats an archived or missing parcel as not found:
  - `uploadDocument(parcelId, input, userId)`: takes a per-parcel advisory lock, refuses a 21st document, inserts the document and version 1 with its SHA-256 (worked out on the server), and adds an `upload` entry.
  - `uploadDocumentVersion(documentId, input, currentVersion, userId)`: locks the document row, refuses an archived document, a version count already at 10, and a `currentVersion` that is no longer the latest (a conflict), then inserts the next version and adds an `upload` entry with the previous version as `before`.
  - `archiveDocument(documentId, userId)` and `restoreDocument(documentId, userId)`: lock the document row, refuse archiving an archived document or restoring an active one, set or clear `archived_at` and `archived_by`, and add an `archive` or `restore` entry.
  - Outcomes as for parcels: `ok`, `invalid` (field-level messages), `conflict`, `refused`, `not_found`. Nothing is ever written partly.
- **Read path:** `getParcelDocuments(parcelId)` lists a parcel's documents (active first, by upload time) with every version's details but never the content. `getDocumentDownload(documentId, version)` returns one version's bytes and details, or null if there is no such version or its parcel is archived.
- **Download route** (`app/documents/[id]/[version]/route.ts`): `GET` calls `requireUser()` first; a malformed ID or version, or a missing one, is not found. It sends the stored bytes with the stored media type, `Content-Length`, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, `Cache-Control: private, no-store` and `X-Content-SHA256` (the hash stored at upload, so a download can be checked). `next.config.ts` sets the same CSP for `/documents/*` after the site-wide one, so whichever header wins is the strict one.
- **Server Actions** (`app/assessment/[id]/actions.ts`): `uploadDocumentAction(formData)`, `uploadVersionAction(formData)`, `archiveDocumentAction(id)` and `restoreDocumentAction(id)`. Each calls `requireAdmin()` first, outside the `try`; checks the file's size before reading it; refreshes the page after a change; and on a database failure shows a short message and saves nothing. `next.config.ts` raises `serverActions.bodySizeLimit` to 4,456,448 bytes.
- **Screens**
  - The assessment page gains a **Documents** section (`id="documents"`) after the decision summary. It says that every document is an invented sample, not a real record, and that documents download and never open in the app. Each document shows its title, kind, current version, file type and size, who uploaded it and when ("Uploader not recorded" for a deleted account), a **Download** link for the current version, and an **Earlier versions** disclosure listing the rest, each with its own link. A parcel with none says "No documents yet."
  - Administrators also see an **Upload a document** form (title, kind, file, the sample tick box), a **New version** form on each document (file and the tick box), and **Archive** on each document, which asks for confirmation first. **Archived documents (N)** is a closed disclosure with each archived document, its links, and **Restore** for administrators. At the limits the forms are replaced by a note ("This parcel has 20 documents, the most allowed; archived documents count too.") and ("This document has 10 versions, the most allowed.").
  - The forms check the file in the browser first (size and type) with the same rules, so a large file is refused before it is sent. Errors appear beside their field and in a summary. After a change a status message is announced and focus moves to it.
  - **Recent changes** gains the **Documents** kind. A document entry links to its parcel's Documents section, or to the Archived view if the parcel is archived, or has no link if the parcel is gone.
- **Docs:** ARCHITECTURE.md §9.2 (the two tables as built, 4 MB), §9.3 (the seed), §10.2 and §10.4 (the route), §10.7 (the Documents kind), §10.9 (as built), §16 (the new grants and headers); README (Documents); `docs/demo-check.md` (the documents check).

**Acceptance criteria**
- [ ] Unit tests check that:
  - `sniffMediaType` recognises a PDF, a PNG and a JPEG from their first bytes and refuses a GIF, an HTML file renamed `.pdf`, an empty file and a file shorter than a signature;
  - `validateDocumentUpload` accepts a valid new document and a valid new version, and refuses a blank or over-long title, a control character, an unknown kind, an empty file, a file over 4 MB, a file that is not one of the three types whatever its name, and an unticked sample box; it cleans the file name and sets its extension;
  - `contentDisposition` gives `attachment`, keeps a plain name, and escapes quotes, non-ASCII and folder separators;
  - `documentSummary` writes each event's line, and `formatFileSize` shows bytes, KB and MB;
  - Recent changes accepts `kind=document`, labels it Documents, and links a document entry to its parcel's Documents section, the Archived view or nowhere.
- [ ] Integration tests (`npm run test:db`) check that:
  - an upload stores the bytes exactly, with the right size, media type, SHA-256 and `sample = true`, and one `upload` entry; a new version keeps version 1 unchanged;
  - a stale `currentVersion` is a conflict; an 11th version and a 21st document are refused; a document on an archived or missing parcel is not found; nothing is written by any refusal;
  - archive and restore set and clear the mark, each with its entry, and refuse a repeat; an archived document can still be downloaded but takes no new version;
  - `getDocumentDownload` returns null for an archived parcel's document;
  - as `dland_app`, an `UPDATE` or `DELETE` on `document_versions`, a `DELETE` on `documents`, a version with `sample = false`, a file over 4 MB, a size that does not match the content and an unknown media type are all refused by the database;
  - `db:check` passes with the new grants and fails if one is widened;
  - a seed with `--discard-edits` clears the documents.
- [ ] Playwright, at 1280 px and 360 px:
  - signed in as the test admin, on a parcel no other test uses: upload a small PNG built in the test, see it listed with its details and an entry on Recent changes; download it and get the same bytes with `Content-Disposition: attachment`, `nosniff` and the sandbox CSP; upload a new version and see version 2 with version 1 under Earlier versions; archive it and see it under Archived documents; restore it;
  - an HTML file named `.png` and a file over 4 MB are refused with a message beside the file field, and nothing is listed;
  - signed in as the test user: the list and downloads work, and there is no upload, version, archive or restore control;
  - signed out, a download link goes to the sign-in page.
- [ ] The accessibility check (axe) reports no issues on an assessment page with documents (as admin and as user) and with none.
- [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db` and `npm run check:files` pass.
- [ ] README and ARCHITECTURE.md match what was built.

**Architecture:** §9.2, §9.3, §10.2, §10.4, §10.7, §10.9, §14 (D26, D29), §16, §18 (item 9).

---

## 43. Land report form that updates the checks, citing documents as evidence

*Added 9 Dec 2026 at the owner's request.* **Design:** no artboard; uses the existing design system (`PageHeader`, `Card`, `Field`, `Select`, `Button`, `Callout`, `Pill`), the outcome preview from ticket 38 and the documents from ticket 42. **Routes:** `/admin/parcels/[id]/report` (new).

**Goal.** After a site inspection, an administrator records a land report on a parcel: the inspection date, a finding for some or all of the six Gate 1 criteria, the document versions each finding cites, and the options the findings apply to. Submitting updates those options' checks and adds the cited documents to the parcel's evidence, through the one parcel write path, so the change is validated, logged and undoable like any edit. Before submitting, the administrator sees how the report changes the outcome. Until D26 is approved, every report and document is an invented sample (ARCHITECTURE.md §10.9, D29).

**Decisions taken with the owner (9 Dec 2026)**
- **Undo keeps the report, marked undone.** A report is one parcel `change_log` entry, and Undo reverses it like any parcel edit (the checks and evidence go back). The `land_reports` row is never deleted or changed: the report page shows it as **Undone**, with who undid it and when, worked out from the `undo` entry that names the report's entry. If that undo is itself undone, the report shows as in effect again.
- **A report may cover some criteria.** Each of the six criteria starts as **No change**. Only the criteria given a status are written to the chosen options; a report needs at least one.
- **A finding replaces the check.** For each chosen option, a criterion's status, reason and cited evidence become exactly what the report says. Evidence the check cited before stays on the parcel's list; it is only no longer cited by that check.
- **Where reports are seen.** The report page lists the parcel's earlier reports, newest first and read-only. Each report is also on **Recent changes** under a new **Land reports** kind.

**Further choices (Claude's defaults, for the owner to overrule)**
- **Who and which parcels.** Administrators only. Every active parcel can have reports, estimated lots (D25) included, since only checks and evidence change. An archived parcel's report page is not found, as its other pages are (ticket 39); its reports stay in the table and come back on restore.
- **Which documents can be cited.** Any version of any of the parcel's **active** documents (ticket 42). An archived document cannot be newly cited; evidence that already cites it stays.
- **One evidence item per document version.** If the parcel's evidence list already has an item for that document version (from an earlier report), it is reused; otherwise a new item is added with the next free `E<n>` ID, the description `“<title>”, version <n> (<kind>)`, the source `Land report, inspection of <date>` and "as of" the inspection date. A report that would take the parcel past 30 evidence items is refused.
- **Findings.** The reason is required for every finding (1–500 characters, no control characters). A **Pass** or **Fail** must cite at least one document version; **Unknown** and **Not applicable** may cite none. At most 10 citations per finding.
- **Options.** At least one option is chosen; none is chosen to start with. Ratings, costs and facts are never changed by a report (§10.9).
- **The inspection date** is a real `YYYY-MM-DD` date, not after today (Malaysian time) and not before 2000-01-01.
- **A report that changes nothing is refused** ("Nothing to save: every finding already matches the chosen options."), as every save is.
- **Where it opens.** A **Land report** link on the parcel edit page (beside the tabs) and in the assessment page's Documents section, for administrators.

**Scope**
- **Database** (`0013_land_reports.sql`):
  - `evidence` gains `document_id uuid` and `document_version integer`, both null or both set. A foreign key `(document_id, document_version)` → `document_versions`, and `(document_id, parcel_id)` → `documents (id, parcel_id)` (a new unique key on `documents`), so an item can only cite a version of a document on its own parcel. Both are `ON DELETE CASCADE`, which only a re-seed reaches.
  - `land_reports`: `id uuid` (generated by the database), `parcel_id` (`ON DELETE CASCADE`), `change_log_id bigint` (unique, references `change_log`, `ON DELETE CASCADE`), `report jsonb` (an object), `submitted_by` (`ON DELETE SET NULL`), `submitted_at`.
  - `change_log` gains the event `report` (entity `parcel`, `before` and `after` set, as for `update`).
  - Grants to `dland_app`: `SELECT` on `land_reports`, and `INSERT` on it for `parcel_id`, `change_log_id`, `report` and `submitted_by` only. No `UPDATE` or `DELETE`. The existing grants on `evidence` already cover the new columns. `npm run db:check` checks these exactly.
  - `db:seed --discard-edits` clears land reports with the rest; without it the seed still refuses while `change_log` has entries.
- **Types and validation:** `Evidence` gains optional `documentId` and `documentVersion`; `validateParcels` wants both or neither (a UUID and a whole number from 1 to 10). `data/parcels.json` and the round-trip test are unchanged. The Options and evidence form keeps an item's document link when the item is kept, and shows which document it comes from; the assessment page's evidence list links to that version's download.
- **Pure functions** (`lib/land-report.ts`, browser-safe):
  - `emptyReportForm()`, and `validateLandReport(input, parcel, citable, today)`, which turns untrusted form input into a typed report or field-level errors keyed by path (`inspectionDate`, `options`, `findings.3.reason`, `findings.3.citations`). `citable` is the parcel's active documents and their versions.
  - `applyLandReport(parcel, report, citable)` returns the draft parcel: reused or new evidence items, and each chosen option's checks replaced for the criteria with findings. The browser runs it for the outcome preview, and the server runs it inside the transaction.
  - `landReportSummary(report)` writes the change log line, for example "Land report, inspection of 8 Dec 2026: Ownership: Pass; Planning restrictions: Fail; on 2 options; cites 3 document versions".
  - `reportStatus(entryId, undoEntries)` says whether a report is in effect or undone, and by whom and when, from the chain of `undo` entries.
- **Write path** (`lib/db/land-reports.ts`, `server-only`): `submitLandReport(parcelId, input, userId)` (the parcel version travels inside `input`), in one transaction: locks the parcel row and reads the parcel; checks the version (a stale one is a conflict); reads its active documents and versions; runs `validateLandReport` and `applyLandReport`; then writes through the same writer as `saveParcelEdit` (`validateParcelEdit`, the "nothing changed" refusal, the version check, the child rows, one `report` entry with the whole parcel before and after), and inserts the `land_reports` row naming that entry. Outcomes: `ok`, `invalid`, `conflict`, `not_found` (no change is refused outright, so there is no `refused`); nothing is ever written partly. `canUndo('report')` is true, so `undoLatestChange` undoes a report like an edit.
- **Read path:** `getLandReports(parcelId)` lists a parcel's reports, newest first, each with its submitter (or "Submitter not recorded") and its status from `reportStatus`.
- **Server Action** (`app/admin/parcels/[id]/report/actions.ts`): `submitLandReportAction(parcelId, input)` calls `requireAdmin()` first, outside the `try`; refreshes the page after a change; on a database failure shows a short message and saves nothing.
- **Screens**
  - `/admin/parcels/[id]/report` (`requireAdmin()`; anyone else gets the not-found page): a header naming the parcel, a note that reports and documents are invented samples, and the form: inspection date; the options as check boxes (pathway and ID); then one fieldset per criterion with a status choice (**No change**, Pass, Fail, Unknown, Not applicable), a reason, and the citable document versions as check boxes (title, version, kind), shown only when a status is chosen. A parcel with no active documents says so and links to its Documents section; findings of Unknown or Not applicable can still be recorded.
  - The **outcome preview** from ticket 38, beside the form at 1280 px and above Submit at 360 px, compares the parcel now with the parcel after the report.
  - Errors appear beside their field and in a summary at the top that links to each. Typed values are kept after a refused submit. After submitting, a status message is announced, focus moves to it, and the form is cleared.
  - **Earlier reports** below the form: each with its inspection date, who submitted it and when, the options, each finding with its reason and cited documents (download links), and **In effect** or **Undone on … by …**.
  - The parcel's **History** (edit page) shows a report entry as **Land report**, with Undo while it is the latest entry.
  - **Recent changes** gains the **Land reports** kind (`kind=report`): parcel entries with event `report`, linking to the parcel's report page (or the Archived view, or nowhere, as for parcels). The Parcels kind keeps every other parcel entry.
- **Docs:** ARCHITECTURE.md §9.2 (the new columns and table), §9.3 (the seed), §9.4 (the evidence rule), §10.7 (the Land reports kind, `report` event), §10.9 (as built), §16 (the grants); README (Land reports); `docs/demo-check.md` (the land report check).

**Acceptance criteria**
- [ ] Unit tests check that:
  - `validateLandReport` accepts a report with one finding and one option, and refuses: no finding; no option; an unknown option; a bad, future or too early date; a blank or over-long reason, or one with a control character; a Pass or Fail with no citation; a citation of a document or version the parcel does not have, or of an archived document; a repeated citation; more than 10 citations; an unknown status;
  - `applyLandReport` replaces only the chosen options' checks for the criteria with findings, reuses an existing evidence item for a cited version, adds new ones with the next `E<n>` ID, the description, source and date above, and leaves ratings, costs and facts alone;
  - `validateParcels` accepts evidence with both document fields or neither, and refuses one without the other;
  - `landReportSummary` and `reportStatus` (in effect, undone, undone and redone);
  - Recent changes accepts `kind=report`, labels it Land reports, and the Parcels kind leaves report entries out.
- [ ] Integration tests (`npm run test:db`) check that:
  - a report updates the checks, adds or reuses evidence with its document link, adds 1 to the version, writes one `report` entry and one `land_reports` row naming it;
  - a stale version is a conflict; an invalid report, one that changes nothing, one past 30 evidence items, one on an archived or missing parcel and one citing another parcel's document write nothing;
  - Undo of a report restores the checks and evidence exactly, keeps the `land_reports` row, and the report reads as undone; undoing that undo makes it read as in effect;
  - as `dland_app`, an `UPDATE` or `DELETE` on `land_reports` and an evidence row citing another parcel's document are refused by the database;
  - `db:check` passes with the new grants and fails if one is widened;
  - a seed with `--discard-edits` clears land reports, and the round-trip test still deep-equals `data/parcels.json`.
- [ ] Playwright, at 1280 px and 360 px, signed in as the test admin, on a parcel no other test uses, ending with that parcel back at its original:
  - upload a small PNG document, open the land report from the edit page, set one criterion to Pass citing it on one option, and see the outcome preview change in words before submitting;
  - submit, and see the report under Earlier reports, the check on the assessment page with the evidence linking to the download, a Land report entry on Recent changes, and the History entry;
  - a Pass with no citation and a report with no option are refused with messages beside the fields;
  - Undo the report from History, and see it marked Undone on the report page;
  - signed in as the test user, the report URL gives the not-found page.
- [ ] The accessibility check (axe) reports no issues on the report page, with and without errors shown, and with earlier reports.
- [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db` and `npm run check:files` pass.
- [ ] README and ARCHITECTURE.md match what was built.

**Architecture:** §9.2, §9.3, §9.4, §10.7, §10.9, §14 (D26, D29), §16.

---

## 44. MyLAND connection with a mock data source, read-only, by reference

*Added 9 Dec 2026 at the owner's request.* **Design:** no artboard; uses the existing design system (`Card`, `Callout`, `Pill`, `TableScroll`, `Field`) and the Facts tab from ticket 37. **Routes:** `/assessment/[id]` (a new panel), `/admin/parcels/[id]/edit` and `/admin/parcels/new` (a new field).

**Goal.** Show how an official land record would sit beside the assessment without d.LAND becoming a copy of the register (brief §2: JKPTG holds authoritative land status). A parcel stores only a reference to its land record. The assessment page looks the record up on the server, from a **mock** MyLAND source inside the app, shows it beside the parcel's own facts and names every difference. Nothing from the record is ever copied into the parcel. The source sits behind one interface, `LandRecordSource`, so a real connection can replace the mock later, after D26 (ARCHITECTURE.md §10.10, D30).

**Decisions taken with the owner (7 Dec 2026, D30)**
- **Read-only, by reference.** A parcel stores only `land_record_ref`, in the form `MOCK-<state code>-<nnnnn>`, so a real reference cannot be typed in. An administrator sets it on the Facts tab.
- **Never copied.** The record is fetched on the server for each request and shown beside the parcel's facts, with each difference named ("Area differs: 2.80 ha here, 2.75 ha in the land record"). To make the parcel agree, an administrator edits it, and that edit is logged like any other.
- **Mock only.** `LAND_RECORD_SOURCE` chooses the source, and `mock` is the only accepted value. Any other value stops the app at start-up with a message naming D26. The mock reads invented records from `data/mock-land-records.json` inside the app, so no network request is made and the security headers do not change.
- **File names.** The ticket 35 file check refuses any tracked file whose name contains `myland`, so code and data use `land-record`, and only the screen text says "MyLAND". The check is not changed.

**Further choices (Claude's defaults, for the owner to overrule)**
- **The reference.** It must use the parcel's own state code (`MOCK-SEL-…` on a Selangor parcel) and five digits. Lower case is accepted and stored upper case, and blank means no land record. It is not looked up when it is saved: a reference that the source does not hold is saved, and the panel says "not found". Two parcels may name the same reference.
- **Estimated lots (D25)** have no land record, and none can be set: an estimated lot is a share of a learning figure, not a lot. Their facts stay fixed, as before.
- **The Add form** (ticket 39) gets the same field, because it shares the Facts fields.
- **What is compared.** District, area and title status. Area is compared at two decimal places. Title status is compared as text, ignoring letter case and spaces at either end, and "not recorded" on either side counts as a difference. State always agrees, because the reference carries the state code and the record is checked against it. The record's land use, encumbrances and record date are shown, with nothing to compare them with.
- **Where the panel goes.** On the assessment page, below the decision summary and above Documents, for every signed-in user. It has a table with the parcel's value and the land record's value side by side, the differences in words above it, and a note that the record is an invented sample from a mock source. When there are differences, administrators also get an **Edit parcel facts** link.
- **When the source fails.** If a lookup throws, the panel says the land record could not be read just now, and the rest of the page still loads. The error goes to the server log without the reference.
- **No setting means mock.** An unset or blank `LAND_RECORD_SOURCE` uses the mock. Any other value stops the app.

**Scope**
- **Database** (`0014_land_record_ref.sql`): `parcels.land_record_ref text NULL`, with a check on its form (`^MOCK-[A-Z]{3}-[0-9]{5}$`) and a check that an estimated lot has none. Grants to `dland_app`: `UPDATE` and `INSERT` on that one column. `npm run db:check` checks this exactly. No new table.
- **Types and validation:** `Parcel` gains an optional `landRecordRef` (absent when there is none, as `estimateOf` is). `validateParcels` checks its form and state code, and refuses one on an estimated lot. Some synthetic parcels in `data/parcels.json` get a reference, and the round-trip test still deep-equals the file.
- **The facts:** `landRecordRef` joins the Facts form (`validateFactsEdit`, `factsToForm`, `pickFacts`, `describeFactChanges`, with "Land record reference: None → MOCK-…" in the history). It goes through the one parcel write path (`writeParcel`, `createParcel`, the seed's rows), so undo, revert, history and Recent changes cover it.
- **The source** (`lib/land-records/`):
  - `source.ts`: the `LandRecordSource` interface (`getByReference(ref): Promise<LandRecordResult>`: a record, `not_found` or `unavailable`), the `LandRecord` type, the reference format, and `landRecordSourceSetting(env)`, which accepts unset, blank or `mock` and throws a message naming D26 for anything else.
  - `records.ts`: `validateLandRecords(data)`, which checks the mock file like the parcel data: the reference form, a state that matches the reference's code, unique references, a district, an area above 0, a title status, a land use, a list of encumbrances, a real record date, and `synthetic: true`.
  - `mock-source.ts`: `MockLandRecordSource`, built from validated records. It answers from memory, so it makes no network request.
  - `compare.ts`: `buildLandRecordView(parcel, result)`, which is pure and returns the panel's rows, its differences in words, and its state (no reference, an estimated lot, found, not found, unavailable).
  - `server.ts` (`server-only`): `landRecordSource()`, which reads the setting and the mock file once, and `lookUpLandRecord(ref)`, which turns a thrown error into `unavailable`.
- **Start-up:** `instrumentation.ts` calls the setting check and loads the mock file in `register()`, so a wrong `LAND_RECORD_SOURCE` or a broken mock file stops the server before it handles a request. `.env.example` lists `LAND_RECORD_SOURCE=mock`.
- **Screens**
  - **Facts tab and Add form:** a **Land record reference** field with the hint "From the mock MyLAND source, such as MOCK-SEL-00017. Leave blank if there is none." Errors appear beside the field, as for the other facts.
  - **Assessment page:** the **Land record (mock MyLAND)** panel, described above, as a labelled section with a heading. Its table has a caption and header cells, scrolls inside a labelled region at 360 px, and marks each difference with text ("Differs"), never by colour alone.
- **Docs:** ARCHITECTURE.md §9.2 (the column), §9.4 (the rules), §10.10 (as built), §16 (the grant); README (Land records); `docs/demo-check.md` (the land record check); `.env.example`.

**Acceptance criteria**
- [ ] Unit tests check that:
  - `validateFactsEdit` accepts a reference in the parcel's state, blank as none and lower case stored upper case, and refuses a wrong form, another state's code and control characters;
  - `validateParcels` accepts a parcel with a good reference and refuses a bad form, another state's code, and a reference on an estimated lot; `validateParcelEdit` refuses setting one on an estimated lot;
  - `describeFactChanges` names a reference that was set, changed or cleared;
  - `validateLandRecords` accepts `data/mock-land-records.json` and refuses each broken field, a state that does not match its code, and a repeated reference;
  - `MockLandRecordSource` finds a record, and answers `not_found` for an unknown or badly formed reference;
  - `landRecordSourceSetting` accepts unset, blank and `mock`, and throws for anything else, naming D26; `register()` in `instrumentation.ts` throws with a wrong setting;
  - `buildLandRecordView` names a district, area and title difference, treats "not recorded" as a difference, reports no differences when all agree, and handles no reference, an estimated lot, not found and unavailable;
  - `lookUpLandRecord` turns a thrown error into `unavailable`;
  - no rendered panel text contains a banned word.
- [ ] Integration tests (`npm run test:db`) check that:
  - a Facts save sets, changes and clears the reference, adds 1 to the version, and logs it; undo and revert put it back;
  - the database refuses a bad form, and a reference on an estimated lot;
  - as `dland_app`, the column can be updated and inserted; `db:check` passes with the new grants and fails if one is widened;
  - the round-trip test still deep-equals `data/parcels.json`.
- [ ] Playwright, at 1280 px and 360 px, signed in as the test admin, on a parcel no other test uses, ending with that parcel back at its original:
  - set the reference on the Facts tab, open the assessment page and see the land record with its differences named, and see that the parcel's own facts did not change;
  - a reference in another state's form is refused beside the field;
  - a seeded parcel whose reference the source does not hold shows "not found";
  - clear the reference, and see the panel say there is none;
  - signed in as the test user, the panel shows and no edit link does.
- [ ] The accessibility check (axe) reports no issues on an assessment page with a land record and differences.
- [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db` and `npm run check:files` pass.
- [ ] README and ARCHITECTURE.md match what was built.

**Architecture:** §9.2, §9.4, §10.10, §14 (D26, D30), §16.

---

# Phase 7 — carbon and climate screening

Added 22 December 2026 at the product owner's request. **Draft for the owner's review: nothing here is built.** Each parcel gains a record of its land and climate conditions (ticket 45), the Scenarios page compares each option's likely emissions with the retain baseline (46), and an option can carry a green or interim use label (47). Proposed decisions D31–D33 in `ARCHITECTURE.md` §14 record the design, and §18 item 10 lists what the owner still has to answer. Once the owner approves them, `BRIEF.md` lists them as approved amendments, before ticket 45 is built. The same definition of done and review loop apply.

**Rules for the whole phase (the owner's, 22 Dec 2026)**
- **No separate carbon score.** The screening and the emissions are evidence for people to read when they rate **Environmental sustainability and climate resilience** (20%). Nothing sets, suggests or changes a rating, a Gate 1 check, a score or an outcome. `SCORING_CONFIG` (its weights, bands and version), the gates and `lib/decision-engine.ts` do not change.
- **Missing means "Not assessed".** It is never shown as low, as zero or as a blank. The 69 estimated lots (D25) start as not assessed throughout.
- **Three kinds of benefit, never added together:** measured operational reductions, possible future reductions, and climate resilience benefits. The first two are never combined into one figure, and the third is never given in tonnes.
- **Wording.** "Savings" is a banned word (`lib/config/wording.ts`), so the screens say "reductions". "Approved", "recommended action" and "live" stay banned too. The list does not change.
- **A green use is a label, not a pathway.** `Pathway` keeps its four values.
- **Synthetic data only until D26.** No real survey, flood map, inventory or measurement goes in. The background paper for this phase stays outside the repository.

**Order.** 45, then 46, then 47. Ticket 47 does not need 45 or 46, but building in this order keeps the migrations in sequence.

| # | Ticket | Depends on |
|---|---|---|
| 45 | Carbon and climate screening of each parcel | 38, 43 |
| 46 | Carbon comparison by option, against the retain baseline | 17, 45 |
| 47 | Green and interim use labels on options | 17, 38 |

---

## 45. Carbon and climate screening of each parcel

*Added 22 Dec 2026 at the owner's request.* **Design:** no artboard; uses the existing design system (`Card`, `Callout`, `Pill`, `TableScroll`, `Field`, `Select`, `Button`) and the edit page from tickets 37–38. **Routes:** `/assessment/[id]` (a new panel), `/admin/parcels/[id]/edit` (a third tab), `/method` (a short section).

**Goal.** For each parcel, record seven conditions that matter for carbon and climate: vegetation, soil, drainage, flood exposure, heat, ecological value and surrounding land use. Each has a finding, a reason and the evidence behind it. A reader can then see what supports a sustainability rating and what nobody has looked at yet (ARCHITECTURE.md §14, D31).

**Rules set by the owner (22 Dec 2026)**
- **Evidence, not a score.** The screening supports the 20% sustainability rating. The app never totals, averages or ranks the findings, and gives no overall level.
- **Missing is "Not assessed",** never low.
- **The 69 estimated lots start as not assessed.**
- **Synthetic only until D26.**

**Further choices (Claude's defaults, for the owner to overrule)**
- **The finding is a level of concern in words:** **Low concern**, **Moderate concern**, **High concern** or **Not assessed**. It says how much the condition should weigh when a change of use is considered, so high concern can mean something worth protecting (dense tree cover) or a hazard (frequent flooding). Each condition has one fixed line of guidance:

| Condition | What high concern means |
|---|---|
| Vegetation | Dense or mature cover that clearing would remove |
| Soil | Carbon-rich, unstable or contaminated soil |
| Drainage | Standing water, blocked drains or no outlet |
| Flood exposure | Frequent or deep flooding |
| Heat | Strong heat exposure, with little shade or tree cover |
| Ecological value | Habitat, a water corridor or protected species |
| Surrounding land use | Neighbours that a change of use would strongly affect |

- **Every level needs a reason and at least one evidence item,** low concern included: "low" is a finding that has to be shown, not a default. **Not assessed** may have a reason ("The drainage study has not been received") and, if it has one, may cite evidence. It needs neither.
- **One screening per parcel, not per option.** The conditions belong to the land. What an option would do to them is ticket 46.
- **Estimated lots can be screened later** by an administrator, with invented content only, as their checks and ratings already can (ticket 38). Their facts stay fixed.
- **No date or history of its own.** Evidence carries the "as of" date, and the parcel's history keeps every change.
- **Not in this ticket:** a land register filter or column, anything on the Overview, and changing the screening from a land report (ticket 43), which still covers Gate 1 only.

**Scope**
- **Database** (`0015_climate_screening.sql`, or the next free number):
  - `screening_findings`: key `(parcel_id, factor)`; `parcel_id` references `parcels` (`ON DELETE CASCADE`); `factor` is one of the seven (`vegetation`, `soil`, `drainage`, `flood_exposure`, `heat`, `ecological_value`, `surrounding_land_use`); `level` is `low`, `moderate`, `high` or null for not assessed; `reason text`, not blank. A condition with no row is not assessed. A row with a null level exists only to keep its reason and citations.
  - `screening_evidence`: a link table like `check_evidence`, with foreign keys to `screening_findings` and to `evidence (parcel_id, id)`, so a finding cannot cite another parcel's evidence.
  - No score, total or overall column (§9.2, "No derived data is stored").
  - The migration adds no rows, so **every parcel starts as not assessed**, the 69 estimated lots included.
  - Grants to `dland_app`: `SELECT`, `INSERT`, `UPDATE` and `DELETE` on the two tables, as ticket 38 gave on the other tables under a parcel. `npm run db:check` checks these exactly.
- **Types and validation** (`lib/types.ts`, `lib/validation.ts`):
  - `SCREENING_FACTORS` (the seven, in the order above), `ScreeningLevel`, and `ScreeningFinding` (`level: ScreeningLevel | null`, `reason`, `evidenceIds`). `Parcel` gains an optional `screening`, holding only the conditions with something recorded. It is absent when there is none, as `estimateOf` is.
  - `validateParcels` refuses an unknown condition or level, a level without a reason or without evidence, a recorded condition with a blank reason, a repeated citation, evidence that is not on the parcel, and an empty `screening`.
- **Seed data** (`data/parcels.json`): invented screenings on at least five of synthetic parcels 13–40, including one fully assessed parcel, one partly assessed parcel and one high-concern flood exposure. The 12 original parcels stay byte for byte as they are (§9.1), so they start as not assessed; so do the estimated lots. No rating, check or outcome in the file changes.
- **Pure functions** (`lib/screening.ts`, browser-safe):
  - `screeningOf(parcel)` returns all seven conditions in order, with "Not assessed" filled in for any that is missing.
  - `screeningCoverage(parcel)` returns how many are assessed, for "5 of 7 conditions assessed; 2 not assessed". It is a count of what was looked at, not a result.
  - `validateScreeningEdit(input, parcel)` turns untrusted form input into a typed screening, or field-level errors such as `flood_exposure.evidence`. Reasons are at most 500 characters, with no control characters.
  - `SCREENING_LABELS`, `SCREENING_GUIDANCE` and `SCREENING_LEVEL_LABELS`.
- **Write path** (`lib/db/parcel-edits.ts`, §10.7): `saveParcelScreening(id, input, version, userId)` validates its form and saves through `saveParcelEdit`, so the version check, history, undo and Recent changes apply unchanged.
  - `writeParcel` also replaces the parcel's screening rows; `toRows` and the read path include them.
  - The other tabs, land reports, undo and revert keep or restore the screening as part of the whole parcel. A `change_log` snapshot from before this ticket has no `screening` and reads as not assessed.
  - `validateParcelEdit` refuses removing evidence that a screening finding still cites, naming the condition.
  - `describeParcelChanges` names each change, for example "Screening, Flood exposure: Not assessed → High concern".
  - **Revert to original** restores the seeded parcel. Production was seeded before this ticket, so its originals hold no screening and a revert clears it. The confirmation says so when that would happen.
- **Screens**
  - **Assessment page:** a **Carbon and climate screening** panel for every signed-in user, below the decision summary and above the land record. It has the coverage line, then a table of the seven conditions with level, reason and evidence (with the download link for an item that has a document). It says "This screening supports the sustainability rating. It is not a score and does not change the result." Not assessed uses the neutral style for unknown, never the style for low, and each level is given in text, not by colour alone. A parcel with nothing recorded still lists all seven as "Not assessed". Administrators also get an **Edit screening** link.
  - **Gate 2 scorecard:** the sustainability row links to the panel and shows its coverage line. The rating, points and score stay as they are.
  - **Edit page:** a third tab, **Climate screening** (`?tab=screening`), with one fieldset per condition: its guidance, the level, the reason, and the parcel's evidence as check boxes. Evidence is still added on the Options and evidence tab, and this tab links there. Errors appear beside their field and in a summary at the top, and typed values are kept after a refused save. In place of the outcome preview, the tab says that the screening does not change the outcome. It repeats the reminder that content must be synthetic or invented until D26.
  - **Options and evidence tab:** the coverage line and a link to the screening sit beside the sustainability rating field, for reference. Nothing is filled in from it.
  - **Method page:** a section in code, not editable text: the seven conditions, the levels, that they are illustrative and not validated, and that they feed no score.
  - Server Action `saveScreening`: `requireAdmin()` first, outside the `try`; a database failure shows a short message and saves nothing. Everything works at 360 px and 1280 px and by keyboard.
- **Docs:** ARCHITECTURE.md §7.1, §9.1, §9.2, §9.4, §10.2, §10.7, a new §10.11 (as built), §14 (D31) and §16 (the grants); README (Climate screening); `docs/demo-check.md` (the screening check, including that production starts with every parcel not assessed).

**Acceptance criteria**
- [ ] Unit tests check that:
  - `screeningOf` always returns the seven conditions in order, and a missing one reads "Not assessed", never "Low concern";
  - all 69 estimated lots and the 12 original parcels have no screening in `data/parcels.json`, and the 12 are still byte for byte the same;
  - `validateParcels` and `validateScreeningEdit` accept each level with a reason and evidence, and a not assessed condition with or without a reason, and refuse each case listed under Scope with its field's message, low concern without evidence included;
  - for every parcel in `data/parcels.json`, `recommendParcel` gives a deep-equal result with its screening, without one, and with all seven at high concern;
  - `SCORING_CONFIG` still has its version, weights and bands from before this ticket;
  - `validateParcelEdit` refuses removing cited evidence, and `describeParcelChanges` names a level that was set, changed or cleared;
  - the panel, tab and Method section contain no banned word and no total, average or overall level.
- [ ] Integration tests (`npm run test:db`) check that:
  - the migration alone leaves every parcel not assessed; a seed writes the file's screenings, and the round-trip test still deep-equals `data/parcels.json`;
  - a save writes the rows, adds 1 to the version and appends one `update` entry; a stale version is a conflict; an invalid save writes nothing;
  - a facts save, an options save and a land report leave the screening unchanged;
  - undo restores the earlier screening exactly; undo of an entry from before this ticket works; revert to an original without a screening clears it;
  - an estimated lot's screening can be saved, and its facts still cannot;
  - the database refuses an unknown condition or level, a blank reason and a citation of another parcel's evidence;
  - `db:check` passes with the new grants and fails if one is widened.
- [ ] Playwright, at 1280 px and 360 px, signed in as the test admin, on a parcel no other test uses, ending with that parcel back at its original:
  - the assessment page lists seven conditions, all "Not assessed";
  - setting flood exposure to high concern with no evidence is refused beside the field; citing an item saves it, and the panel shows the level, reason, evidence and "1 of 7 conditions assessed; 6 not assessed";
  - the parcel's scores and suggested pathway are the same before and after;
  - the change is the latest history entry, and Undo removes it;
  - an estimated lot shows all seven as "Not assessed";
  - signed in as the test user, the panel shows, no edit link does, and `?tab=screening` gives the not-found page.
- [ ] The accessibility check (axe) reports no issues on an assessment page with a full, a partial and no screening, or on the tab with and without errors.
- [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db` and `npm run check:files` pass.
- [ ] README and ARCHITECTURE.md match what was built.

**Architecture:** §8 (unchanged), §9.1, §9.2, §9.4, §10.7, §14 (D25, D26, D27, D31), §16, §18 (item 10).

---

## 46. Carbon comparison by option, against the retain baseline

*Added 22 Dec 2026 at the owner's request.* **Design:** no artboard; uses the existing design system (`Card`, `Callout`, `TableScroll`, `Field`) and the Scenarios page from ticket 17. **Routes:** `/scenarios/[id]` (new sections), `/admin/parcels/[id]/edit?tab=options` (new fields).

**Goal.** Before anyone commits to clearing or building, the Scenarios page shows the likely emissions of each option from land clearing, construction, infrastructure and operations, beside those of keeping the land as it is. Every figure is an estimate with a reason and evidence, and a gap is shown as a gap (ARCHITECTURE.md §14, D32).

**Rules set by the owner (22 Dec 2026)**
- **Four sources, compared with the retain baseline.**
- **No carbon score,** and no effect on the sustainability rating, the gates or the outcome.
- **Measured operational reductions, possible future reductions and climate resilience benefits stay separate** and are never added together.
- **Missing is "Not assessed",** never zero.

**Further choices (Claude's defaults, for the owner to overrule)**
- **An estimate is typed in, not calculated.** Each is one figure in tonnes of CO₂ equivalent (tCO₂e). Its reason says how it was worked out. The app holds no emission factors and no calculator, because unvalidated factors would make invented figures look exact.
- **One-off and yearly stay apart.** Land clearing, construction and infrastructure are one-off (tCO₂e). Operations are per year (tCO₂e a year). They are never combined, because that would need an assumed lifetime.
- **No totals.** Each source is compared on its own row. One headline carbon figure per option would work as a score.
- **Zero must be recorded.** Retain is not assumed to emit nothing: a 0 needs a reason and evidence like any other figure.
- **A difference is shown only when both sides have an estimate.** Otherwise the cell says "Not compared: not assessed for this option", "… for the baseline" or "… for either".
- **Estimates cannot be negative.** Carbon taken up by trees or soil is not netted off an option's emissions. It is described in words under climate resilience benefits.
- **What the three kinds hold:**
  - **Measured operational reductions** would come from real before-and-after records of the assessment work, such as fewer duplicate site visits. No such record exists, and none may be entered before D26. This part has no field and no form: it always reads "Not assessed: nothing has been measured."
  - **Possible future reductions** are the sources where an option's estimate is lower than the baseline's. They are worked out from the comparison, labelled modelled, listed source by source and never summed.
  - **Climate resilience benefits** are a short list in words for each option (shade, flood storage, habitat). They are never in tonnes and never in the comparison table.

**Scope**
- **Database** (`0016_option_emissions.sql`, or the next free number):
  - `option_emissions`: key `(parcel_id, option_id, source)`, referencing `options` (`ON DELETE CASCADE`); `source` is `land_clearing`, `construction`, `infrastructure` or `operations`; `tonnes_co2e numeric` (0 or more, or null for not assessed); `reason text`, not blank. A source with no row is not assessed. The unit follows from the source, so it is not stored.
  - `emission_evidence`: a link table like `rating_evidence`.
  - `options.resilience_benefits text[] NOT NULL DEFAULT '{}'`.
  - No column for a total, a difference or a measured amount.
  - Grants to `dland_app`: `SELECT`, `INSERT`, `UPDATE` and `DELETE` on the two tables. The new column falls under ticket 38's grant on `options`. `npm run db:check` checks these exactly.
- **Types and validation:** `LandOption` gains an optional `emissions` (only the sources with something recorded) and an optional `resilienceBenefits`, both absent when empty. `validateParcels` refuses:
  - an unknown source;
  - a negative or non-finite figure, one over 1,000,000, or one with more than two decimal places;
  - a figure without a reason or without evidence, and evidence that is not on the parcel;
  - more than 20 benefits, or one that is blank or over 500 characters.
- **Seed data:** invented estimates on at least three of synthetic parcels 13–40: one parcel complete on every option, one with the baseline not assessed, and one with a gap on an option. The 12 original parcels do not change, and the 69 estimated lots hold none.
- **Pure functions** (`lib/carbon.ts`, browser-safe):
  - `compareEmissions(option, baseline)` gives one row per source: both figures, their difference (option minus baseline), or why they are not compared.
  - `possibleFutureReductions(rows)` lists the sources where the option's estimate is lower.
  - `formatTonnes(value, source)` gives "120 tCO₂e", "4.5 tCO₂e a year" or "Not assessed".
  - None of them returns a total, and none is called by `lib/decision-engine.ts`. `BaselineComparison` (§8.4) does not change.
- **Editing** (the Options and evidence tab, ticket 38): each option gains **Likely emissions** (for each source: tonnes, where blank means not assessed; reason; cited evidence) and **Climate resilience benefits** (one per line, in words, not tonnes). They pass through `validateOptionsEdit` and `saveParcelEdit`, so history, undo, revert and the outcome preview work as they do now, and the preview shows no change. A new option starts as not assessed. `describeParcelChanges` names each change, and removing cited evidence is refused.
- **Screens** (`/scenarios/[id]`, every signed-in user)
  - A **Likely emissions compared with retain** card below the side-by-side comparison: a table with the four sources as rows and the options as columns, retain first, following the same column choice. One-off sources and yearly operations sit under separate headings. Each cell shows the estimate and, for other options, the difference in words ("30 tCO₂e more than retain").
  - Below the table, each option's reasons and evidence. A note says that the figures are modelled estimates from invented data, that they are not a score, and that they do not change the result.
  - An option blocked at Gate 1 still shows its emissions, as it does its costs, and stays marked as blocked. With no retain option, estimates show without differences.
  - A **Reductions and benefits** card with three separately headed parts: **Measured operational reductions**, **Possible future reductions (modelled)** and **Climate resilience benefits**. A note says that they are different kinds of result and are never added together. A part with nothing in it says why.
  - A link to the parcel's climate screening on the assessment page (ticket 45).
  - At 360 px the table scrolls inside a labelled region. More and less are said in words, never by colour alone.
- **Method page:** the section from ticket 45 also explains the four sources, the units, the missing totals and the three kinds of benefit.
- **Docs:** ARCHITECTURE.md §7.1, §8.4 (a note that the comparison is outside the engine), §9.2, §9.4, §10.2, §10.7, §10.11 (as built), §14 (D32) and §16 (the grants); README; `docs/demo-check.md` (the comparison check).

**Acceptance criteria**
- [ ] Unit tests check that:
  - `compareEmissions` handles higher, lower and equal figures, a recorded 0, each kind of "not compared", and no baseline; a missing figure is never treated as 0;
  - `possibleFutureReductions` lists only sources where both figures exist and the option's is lower, each with its own unit;
  - no function or view returns a sum across sources, across one-off and yearly figures, or across the three kinds of benefit;
  - `validateParcels` and `validateOptionsEdit` refuse each case listed above with its field's message, and accept 0 with a reason and evidence;
  - for every parcel, `recommendParcel` gives a deep-equal result with and without emissions and benefits, and `SCORING_CONFIG` does not change;
  - the measured part reads "Not assessed: nothing has been measured." for every parcel, and `Parcel` has no field that could hold a measured amount;
  - the rendered sections contain no banned word; "savings" never appears.
- [ ] Integration tests (`npm run test:db`) check that:
  - an options save writes, changes and clears estimates and benefits, with one history entry; undo and revert restore them exactly, and an entry from before this ticket can be undone;
  - a facts save, a screening save and a land report leave them unchanged;
  - the database refuses a negative figure, an unknown source, a blank reason and another parcel's evidence;
  - `db:check` passes with the new grants and fails if one is widened; the round-trip test still deep-equals `data/parcels.json`.
- [ ] Playwright, at 1280 px and 360 px, on a parcel no other test uses, ending with that parcel back at its original:
  - as the test admin, an estimate without evidence is refused beside the field; with evidence it saves, and the Scenarios page shows it with "Not compared: not assessed for the baseline";
  - adding the baseline's estimate shows the difference in words, and a lower figure appears under Possible future reductions;
  - scores, outcome and preview do not change;
  - hiding an option's column hides it in both tables;
  - an estimated lot shows "Not assessed" for every source and option;
  - as the test user, everything can be read and nothing edited.
- [ ] The accessibility check (axe) reports no issues on a Scenarios page with full, partial and no estimates, or on the form with its errors shown.
- [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db` and `npm run check:files` pass.
- [ ] README and ARCHITECTURE.md match what was built.

**Architecture:** §8.4, §9.2, §9.4, §10.2, §10.7, §11, §14 (D13, D26, D32), §16, §18 (item 10).

---

## 47. Green and interim use labels on options

*Added 22 Dec 2026 at the owner's request.* **Design:** no artboard; uses the existing design system (`Pill`, `Select`, `Field`). **Routes:** `/assessment/[id]`, `/scenarios/[id]`, `/admin/parcels/[id]/edit?tab=options`.

**Goal.** Idle land is not always waiting to be built on. An option can say that it is for green space, flood retention, a green corridor, habitat or a temporary community use, so that such uses are seen and compared like any other option (ARCHITECTURE.md §14, D33).

**Rules set by the owner (22 Dec 2026)**
- **A label on an option, not a new pathway.** The option keeps its pathway and goes through the same gates, ratings and comparison.
- **Five labels:** Green space, Flood retention, Green corridor, Habitat, Temporary community use.

**Further choices (Claude's defaults, for the owner to overrule)**
- **At most one label per option:** its main use. Other uses go in its impacts or climate resilience benefits.
- **Retain, Repurpose and Lease / shared use can carry a label. Consider disposal cannot,** because a buyer's use is not controlled. Changing a labelled option to disposal is refused until the label is removed.
- **A temporary community use needs a review date,** so that an interim use always has a point at which it is looked at again. The four green uses do not need one.
- **A label earns nothing.** It gives no points and passes no check. A labelled option blocked at Gate 1 stays blocked.
- **An option without a label shows nothing,** because no label means nobody has labelled it, not that it has been ruled out.
- **Not in this ticket:** a land register or Overview filter, map markers, and counts by label.

**Scope**
- **Database** (`0017_option_green_use.sql`, or the next free number): `options.green_use text NULL`, one of `green_space`, `flood_retention`, `green_corridor`, `habitat` or `temporary_community`. A check keeps it null on `consider_disposal`, and another requires `review_date` with `temporary_community`. The column falls under ticket 38's grant on `options`, so there is no new grant.
- **Types and validation:** `GreenUse`, `GREEN_USES` and `GREEN_USE_LABELS`. `LandOption` gains an optional `greenUse`, absent when there is none. `validateParcels` applies the two rules above. `Pathway`, `PATHWAYS` and `PATHWAY_LABELS` do not change.
- **Seed data:** labels on at least three options of synthetic parcels 13–40 whose existing text already describes that use, such as the habitat protection option on `DL-SWK-020`. A label that fits no existing option is left unused, not forced. The 12 original parcels do not change, and the 69 estimated lots carry no label.
- **Editing** (the Options and evidence tab): a **Green or interim use** choice on each option, starting at **None**. Errors appear beside the field. It passes through `validateOptionsEdit` and `saveParcelEdit`; `describeParcelChanges` names the change ("Green or interim use: None → Habitat"); undo and revert restore it. The outcome preview shows no change.
- **Screens:** the label is a text pill beside the option's pathway name in the assessment page's option picker and option headings, and in the Scenarios column headings. It never replaces the pathway name. Rationale text, pathway counts, the register's pathway filter, the Overview and the action tracker do not change. The Method page's section from ticket 45 gains the five labels and says that a label is not a pathway and earns no points.
- **Docs:** ARCHITECTURE.md §7.1, §9.2, §9.4, §10.2, §10.7, §10.11 (as built) and §14 (D33); README; `docs/demo-check.md` (the label check).

**Acceptance criteria**
- [ ] Unit tests check that:
  - `validateParcels` and `validateOptionsEdit` accept each label on retain, repurpose and lease, and none; they refuse an unknown label, any label on disposal, and a temporary community use without a review date, each with its field's message;
  - `PATHWAYS` still has exactly its four values;
  - for every parcel, `recommendParcel` gives a deep-equal result with and without labels, and `pathwayBreakdown` does not change;
  - `describeParcelChanges` names a label that was set, changed or removed;
  - a labelled option blocked at Gate 1 is still shown as blocked;
  - no label or rendered text contains a banned word.
- [ ] Integration tests (`npm run test:db`) check that:
  - an options save sets, changes and clears the label with one history entry, and undo and revert restore it;
  - the database refuses an unknown label, a label on disposal and a temporary community use without a review date;
  - `db:check` still passes, and the round-trip test still deep-equals `data/parcels.json`.
- [ ] Playwright, at 1280 px and 360 px, on a parcel no other test uses, ending with that parcel back at its original:
  - as the test admin, set a label, and see it beside the pathway name on the assessment and Scenarios pages, with the same scores and outcome as before;
  - a temporary community use without a review date, and a label on a disposal option, are refused beside the field;
  - Undo removes the label;
  - as the test user, the label shows and there is no way to change it.
- [ ] The accessibility check (axe) reports no issues on the assessment page, the Scenarios page and the Options and evidence tab with a labelled option.
- [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db` and `npm run check:files` pass.
- [ ] README and ARCHITECTURE.md match what was built.

**Architecture:** §7.1, §8 (unchanged), §9.2, §9.4, §10.2, §10.7, §14 (D7, D33), §18 (item 10).
