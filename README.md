# d.LAND — Digital Land Architecture Platform

*Right Land. Right Use. Right Public Value.*

Clickable front-end mockup of the d.LAND MVP described in [`BRIEF.md`](./BRIEF.md) and [`ARCHITECTURE.md`](./ARCHITECTURE.md).

> **Synthetic demonstration data — not for official decisions.** Every parcel, valuation, score and agency action is invented for demonstration. Nothing here is an official record or an approval.

## Status

This phase contains **the screens only**:

| Route | Screen |
| --- | --- |
| `/` | Portfolio overview |
| `/land` | Land register with a parcel selected |
| `/land/no-results` | Land register, empty search state |
| `/assessment/DL-SEL-001` | Decision matrix: favourable parcel (Gates 1–3) |
| `/assessment/DL-WPK-002` | Decision matrix: high score blocked at Gate 1 |
| `/scenarios/DL-SEL-001` | Scenario comparison against the retain baseline |
| `/actions` | Action tracker |
| `/method` | Method and limitations |

Navigation and links work. Filters, option switching, editing and reset are **shown but not functional yet**, and the display values are written by hand in `lib/mock-data.ts`. The next phase adds the typed fixtures, validation, the decision engine and unit tests set out in `ARCHITECTURE.md`, and replaces the hand-written values with computed ones.

## Run locally

Requires Node.js 22 or later (see `.nvmrc`).

```bash
npm ci
npm run dev
```

Then open http://localhost:3000.

## Checks

```bash
npm run lint
npm run typecheck
npm test             # unit tests, no database
npm run build
```

Integration and browser tests need a disposable Postgres (never Neon). Point `DATABASE_URL` and `DATABASE_URL_UNPOOLED` at it, for example `postgresql://postgres:postgres@localhost:5432/dland`, then:

```bash
npm run db:migrate && npm run test:db   # integration tests (tests/db/)
npm run db:seed && npm run test:e2e     # Playwright browser tests (tests/e2e/); builds and starts the app on port 3100
```

Run `npx playwright install chromium` once before the first `test:e2e`.

## Continuous integration

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main`: lint, typecheck, unit tests, migrate, integration tests, seed, build and browser tests, against a fresh Postgres 18 service container. It needs no secrets. Branch protection on `main` (set by the owner in Settings → Rules → Rulesets) requires this check to pass before a pull request can merge.

## Database scripts

Set `DATABASE_URL_UNPOOLED` (the owner role's direct connection) in `.env.local` first; see `.env.example`.

```bash
npm run db:migrate   # apply pending migrations
npm run db:seed      # validate data/parcels.json, then replace all parcel data and clear saved action edits
npm run db:reset     # drop the d.LAND tables, migrate, seed
```

A seed also deletes the saved action tracker edits and their `update` entries in the change log (`reset` entries are kept). `db:reset` drops **every** table, view, sequence and function in the `public` schema that the connected role owns, not only d.LAND's, so point it only at a database used for d.LAND.

`db:seed` and `db:reset` refuse to run against production unless `--allow-production` is passed (`npm run db:seed -- --allow-production`). Until the production endpoint is recorded in `scripts/lib/guard.ts` (ticket 11), every Neon database counts as production. A local or CI Postgres never does.

## Deployment

Deployed on Vercel from the `main` branch using the standard Next.js preset. No environment variables are needed. Every page is prerendered as static HTML.

- Repository: https://github.com/zaid5410/d.LAND
- Production URL: *to be recorded once the Vercel project is created*

## Stack

Next.js (App Router) · TypeScript (strict) · Tailwind CSS · npm.
