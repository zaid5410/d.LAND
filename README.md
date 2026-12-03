# d.LAND — Digital Land Architecture Platform

*Right Land. Right Use. Right Public Value.*

Clickable front-end mockup of the d.LAND MVP described in [`BRIEF.md`](./BRIEF.md) and [`ARCHITECTURE.md`](./ARCHITECTURE.md).

> **Synthetic demonstration data — not for official decisions.** Every parcel, valuation, score and agency action is invented for demonstration. Nothing here is an official record or an approval.

## Status

This phase contains **the screens only**:

| Route | Screen |
| --- | --- |
| `/` | Portfolio overview |
| `/land` | Land register: search, filters, a selected parcel's evidence, and an in-page empty state when no parcels match (ticket 15) |
| `/assessment/[id]` | Decision matrix for any of the 12 parcels: Gates 1–3 per option, an option picker and the decision summary, computed by the engine (ticket 16). For example `/assessment/DL-SEL-001` (suggested option) and `/assessment/DL-WPK-002` (options blocked at Gate 1) |
| `/scenarios/[id]` | Scenario comparison for any of the 12 parcels: every option against the retain baseline, with indicative / modelled costs, funding, risks and non-monetised impacts, and a column toggle (ticket 17). For example `/scenarios/DL-SEL-001` |
| `/actions` | Action tracker: one row per parcel, edited inline and saved for everyone using the demo, with a conflict check on stale edits and a reset with confirmation (ticket 18) |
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
npm run build
```

## Database scripts

Set `DATABASE_URL_UNPOOLED` (the owner role's direct connection) in `.env.local` first, and `DATABASE_URL` (the app role's pooled connection) for the app itself; see `.env.example`. For local development use the Neon `dev` branch, or a local Postgres.

```bash
npm run db:migrate   # apply pending migrations
npm run db:seed      # validate data/parcels.json, then replace all parcel data and clear saved action edits
npm run db:reset     # drop the d.LAND tables, migrate, seed
npm run db:check     # connect as the app does; fail unless the role has the dland_app rights only
```

A seed also deletes the saved action tracker edits and their `update` entries in the change log (`reset` entries are kept). `db:reset` drops **every** table, view, sequence and function in the `public` schema that the connected role owns, not only d.LAND's, so point it only at a database used for d.LAND.

`db:seed` and `db:reset` refuse to run against production unless `--allow-production` is passed (`npm run db:seed -- --allow-production`). Production is the Neon `main` branch, recognised by its endpoint `ep-raspy-thunder-biixn2ri` (recorded in `scripts/lib/guard.ts`). Other Neon branches (`dev`, previews) and a local or CI Postgres are not production.

## Deployment

Deployed on Vercel (project `dland`) from the `main` branch using the Next.js preset. Every pull request gets a preview deployment. The build command, set in `vercel.json`, is `npm run db:migrate && npm run build && npm run check:bundle`: each deployment migrates its own database branch first, and the deployment fails if a connection string or database password ends up in any file sent to browsers.

Database: Neon project `d.LAND` (`ap-southeast-1`). Production uses the `main` branch; each preview gets its own branch copied from `main` by the Neon–Vercel integration and deleted when the PR closes; local development uses `dev`.

Environment variables in Vercel (production and preview; never in Git):

| Variable | Set by | Used for |
|---|---|---|
| `DATABASE_URL` | Neon–Vercel integration (owner role, pooled) | The app's host; its user and password are replaced by the two below |
| `DATABASE_URL_UNPOOLED` | Neon–Vercel integration (owner role, direct) | `db:migrate` during the build |
| `DATABASE_APP_USER` | Set by hand: `dland_web` | The app's least-privilege login role |
| `DATABASE_APP_PASSWORD` | Set by hand (sensitive) | Its password |

- Repository: https://github.com/zaid5410/d.LAND
- Production URL: https://dland-sooty.vercel.app

## Stack

Next.js (App Router) · TypeScript (strict) · Tailwind CSS · npm.
