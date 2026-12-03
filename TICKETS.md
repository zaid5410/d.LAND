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
