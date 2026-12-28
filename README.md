# d.LAND — Digital Land Architecture Platform

*Right Land. Right Use. Right Public Value.*

A working prototype of the d.LAND MVP described in [`BRIEF.md`](./BRIEF.md) and [`ARCHITECTURE.md`](./ARCHITECTURE.md): a decision-support tool that screens 40 synthetic federal land parcels, across every state and federal territory, through three gates and suggests options for human review. It also lists 69 **estimated lots, for learning only**: the idle lots behind the Kuala Lumpur and PTP idle-land figures, each holding only a share of its figure's totals (ticket 36, D25).

> **Synthetic demonstration data — not for official decisions.** Every parcel, valuation, score and agency action is invented for demonstration. Nothing here is an official record or an approval.

- **Production:** https://dland-sooty.vercel.app
- **Repository:** https://github.com/zaid5410/d.LAND

## Screens

| Route | Screen |
| --- | --- |
| `/` | Overview: four key figures, "Next steps to review", the interactive state map, the suggested-pathway bars and utilisation by area, all for the State, Ministry and Utilisation filters |
| `/states` | Idle and underutilised land by state: totals, a "Find a state" search, a ministry filter, and a sortable table with stacked bars and a Malaysia total row. Each figure links to the register |
| `/land` | Land register: search, drop-downs, utilisation chips and column sorting, all kept in the URL; a selected parcel's facts and evidence; cards and a Filters button on a phone; an empty state when nothing matches |
| `/assessment/[id]` | Decision matrix: Gates 1–3 for each option, an option picker and the decision summary. For example `/assessment/DL-SEL-001` (an option suggested for review) and `/assessment/DL-WPK-002` (options blocked at Gate 1). From ticket 42, a **Documents** section: sample documents on the parcel, each with its versions, to download (never opened in the app). Administrators upload documents (PDF, PNG or JPEG, at most 4 MB, ticked as invented samples) and new versions, and archive and restore them; archived documents stay listed and downloadable. From ticket 44, a **Land record (mock MyLAND)** panel above Documents: when the parcel has a land record reference, its invented record from a mock source inside the app, beside the parcel's own facts, with each difference named (for example `/assessment/DL-KDH-023`, district and title differ; `/assessment/DL-PRK-018`, area differs; `/assessment/DL-TRG-024`, a reference the mock does not hold). Nothing is copied into the parcel, and d.LAND is not connected to the MyLAND system (D26). From ticket 45, a **Carbon and climate screening** panel above the land record: seven conditions, each with a level of concern, a reason and evidence, or "Not assessed" (for example `/assessment/DL-SBH-021`, all seven assessed; `/assessment/DL-PHG-022`, two of seven). It supports the sustainability rating and changes no score or result. From ticket 47, an option's **green or interim use** label (green space, flood retention, green corridor, habitat or temporary community use) shows beside its pathway name, here and on the Scenarios page (for example `/assessment/DL-SWK-020`, Habitat; `/assessment/DL-WPK-029`, Temporary community use). A label is not a pathway and earns no points |
| `/documents/[id]/[version]` | Download one version of a document (ticket 42), for any signed-in user. Always sent as an attachment, with a sandbox Content Security Policy, so a file never runs in the app. Signed out, it goes to the sign-in page |
| `/scenarios/[id]` | Scenario comparison: every option against the retain baseline, with indicative / modelled costs, funding, risks and non-monetised impacts. From ticket 46, each option's likely emissions beside retain's, one source at a time (land clearing, construction, infrastructure; operations a year), with reasons and evidence, and a **Reductions and benefits** card. The figures are typed, invented estimates: there is no total and no score, and a missing one reads "Not assessed". For example `/scenarios/DL-SWK-034` (complete), `/scenarios/DL-KTN-013` (baseline not assessed) and `/scenarios/DL-SBH-021` (a gap, and a possible reduction) |
| `/actions` | Action tracker: one row per parcel, edited inline and saved for everyone signed in, showing who last changed each row, with a reset to the defaults |
| `/method` | Method and limitations, rendered from the scoring configuration |
| `/login`, `/signup`, `/pending` | Sign in; request an account; "waiting for an administrator to activate it". The only pages anyone can open without signing in |
| `/find?q=` | "Find a parcel" in the top bar (in the Menu drawer on a phone): goes to the parcel's assessment when one parcel matches, otherwise to the land register filtered to the state or by the text |
| `/account/password` | Change your own password (select your name in the top bar). After an administrator resets a password, the user must choose a new one here before seeing anything else |
| `/admin/users` | Administrators only: activate, disable, re-enable, make or remove administrators, and reset passwords (a temporary password shown once). Others get the not-found page |
| `/admin/ministries` | Administrators only: land by ministry, with each ministry's parcels and hectares split by utilisation, its share of the total, and a state filter. Others get the not-found page |
| `/admin/parcels/[id]/edit` | Administrators only, from **Edit parcel** on the assessment page. Three tabs: **Facts** (including, from ticket 44, the **Land record reference**: `MOCK-<state code>-<nnnnn>` in the mock MyLAND source, or blank), **Options and evidence** (`?tab=options`: each option's pathway, Gate 1 checks, ratings, costs and next steps, from ticket 46 its likely emissions and climate resilience benefits, from ticket 47 its **Green or interim use** label, and the evidence list, with an outcome preview that shows how the draft changes the outcome before saving), and, from ticket 45, **Climate screening** (`?tab=screening`: a level, a reason and the evidence for each of the seven conditions; every level needs both). Below all three: the history with who made each change, undo of the latest change, revert to the original, and **Archive parcel** (ticket 39). Synthetic or invented values only (D26). An estimated lot's facts cannot be edited; its options can. An archived parcel's pages are not found. Others get the not-found page |
| `/admin/parcels/[id]/report` | Administrators only, from **Land report** on the edit page or **Write a land report** in the assessment page's Documents section (ticket 43): record a site inspection's findings on some of the six Gate 1 criteria (a finding, a reason and the sample document versions it cites; a Pass or Fail must cite one) and the options they apply to, with an outcome preview before submitting. Submitting updates those options' checks and adds the cited documents to the evidence, as one change in the parcel's history, where Undo reverses it. **Earlier reports** lists each report, marked In effect or Undone. Every report is an invented sample until D26. Others get the not-found page |
| `/admin/parcels` | Administrators only (Administration → Parcels): the active parcels, each linking to its edit page, and **Add parcel**; **Archived** (`?show=archived`) lists archived parcels with **Restore**. An archived parcel is hidden from every screen, total, count and the map, but nothing is deleted, and its saved action tracker row comes back on restore. Others get the not-found page |
| `/admin/parcels/new` | Administrators only: add a synthetic parcel. Choose its state and record its facts; it gets the next free ID for the state (`DL-<code>-<nnn>`) and one Retain option with every check and rating unknown, then its edit page opens. Others get the not-found page |
| `/admin/content` | Administrators only (Administration → Content): the editable wording and figures (ticket 40): the banner's second sentence, the two learning figures' notes and areas, and the Method page's "Data and provenance" and "Human oversight and limits" points, each with its version and last change. The banner's first sentence and everything about scoring stay fixed in code. Others get the not-found page |
| `/admin/content/[key]` | Administrators only: edit one of them. Every save passes the wording checks (no banned words, plain text, a length limit; the banner and figure notes must say they are for learning only, and use "official" only in "not for official use"). A figure row's lots are fixed; changing its area re-shares it among that row's estimated lots. History with who changed what, and Undo of the latest change. Others get the not-found page |
| `/admin/changes` | Administrators only (Administration → Recent changes): every change made in the app, newest first, 50 to a page: parcel edits, adds, archives and undos, figure and wording edits, document uploads, archives and restores (ticket 42), land reports (ticket 43), and action tracker saves and resets, each with who, when, what changed and a link to it. A figure edit is one entry, with the estimated lots it re-shared listed under it. Filter by kind, person and dates (Malaysian days); the filters are kept in the URL. It only reads: undo stays on each item's own page. Account changes are not listed. Others get the not-found page |

Every other page, and every save, needs a signed-in, active account (ARCHITECTURE.md §10.6). A new sign-up is pending until an administrator activates it.

The sidebar groups the screens into Portfolio (Overview, By state, Land register), Follow-up (Action tracker), Reference (Method and limits) and, for administrators only, Administration (Accounts, Parcels, Land by ministry). From 960 to 1199 px it shows icons only; below 960 px a Menu button opens it as a drawer (ARCHITECTURE.md §10.2, D23).

Filters and sorting are kept in the URL, so a view can be shared or reloaded. Every screen except `/method` is computed per request from the database by the decision engine (`lib/decision-engine.ts`); nothing it suggests is stored.

### The state map

The Overview's map of Malaysia's 13 states and 3 federal territories is **illustrative, not an authoritative boundary or cadastral map**. It is shaded by idle and underutilised hectares (or parcel count), a state is selected with a click, a tap or the keyboard, and "View as table" shows the same figures as a table. Parcel positions are synthetic and approximate.

- **Outlines:** [Natural Earth](https://www.naturalearthdata.com/) 1:10m *Admin 1 – States, Provinces*, v5.1.2, simplified to about 9 KB and bundled with the app as `lib/geo/malaysia-states.json`. Nothing is loaded from another site: no tiles, no keys, and the Content Security Policy stays `default-src 'self'`.
- **Licence:** public domain. Natural Earth needs no permission or credit; the map's caption credits it anyway.
- **Rebuilding:** `lib/geo/SOURCE.md` records the source file, its SHA-256 and each simplification step; `npm run geo:build -- <file> --check` confirms the bundled file matches.

## Run locally (from a clean clone)

You need Node.js 22 (see `.nvmrc`; `nvm use` picks it up) and access to the Neon project `d.LAND`.

1. Install dependencies:

   ```bash
   npm ci
   ```

2. Create `.env.local` from the template. It is ignored by Git; never commit it.

   ```bash
   cp .env.example .env.local
   ```

   Fill it in from the Neon console, using the **`dev` branch** (never `main`, which is production):

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL_UNPOOLED` | The `dev` branch's **direct** connection string (no `-pooler` in the host) for the owner role. Used by the database scripts. |
   | `DATABASE_URL` | The `dev` branch's **pooled** connection string. Used by the app. |
   | `DATABASE_APP_USER`, `DATABASE_APP_PASSWORD` | `dland_web` and its password, so the app logs in with its least-privilege role instead of the owner in `DATABASE_URL`. Set both or neither. |
   | `LAND_RECORD_SOURCE` | Optional: `mock`, or leave it unset. The land record source (ticket 44). Any other value stops the app at start-up, because a real MyLAND connection waits for D26. |

3. Create the tables and load the synthetic parcels into `dev`:

   ```bash
   npm run db:reset
   ```

4. Create your administrator account (it asks for your name and a password, which is not shown as you type):

   ```bash
   npm run user:create-admin -- you@example.gov.my
   ```

   `db:reset` drops every account, so run this again after each reset.

5. Start the app, open http://localhost:3000 and sign in:

   ```bash
   npm run dev
   ```

`npm run db:check` confirms the app's login works and has the `dland_app` rights only.

**Without Neon:** any Postgres 16+ works. Point both URLs at it, run `npm run db:migrate`, create a login role in `dland_app` (for example `CREATE ROLE dland_local_web LOGIN PASSWORD '…' IN ROLE dland_app;`), set `DATABASE_APP_USER` / `DATABASE_APP_PASSWORD` to it, then run `npm run db:seed`. CI does the same; see `.github/workflows/ci.yml`.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Development server on port 3000 |
| `npm run build` | Production build |
| `npm start` | Serves the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | Generates route types, then `tsc --noEmit` |
| `npm test` | Unit tests (Vitest); no database needed |
| `npm run test:db` | Integration tests against a real, disposable Postgres (below) |
| `npm run test:e2e` | Playwright browser tests (below) |
| `npm run db:migrate` | Applies pending migrations in `db/migrations/` |
| `npm run db:seed` | Validates `data/parcels.json`, then replaces all parcel data and clears saved action tracker edits. Refuses while any parcel edit is in the change log, unless `--discard-edits` is passed |
| `npm run db:reset` | Drops the d.LAND tables, migrates and seeds |
| `npm run db:check` | Connects as the app does; fails unless its role has the `dland_app` rights only |
| `npm run check:bundle` | After a build, fails if a connection string, database password or password hash reached any file sent to browsers |
| `npm run check:files` | Fails if a tracked file is a source list (PDF, spreadsheet, CSV, Word file, archive, or a name containing `senarai`, `terbiar` or `myland`) or of a type off the allowed list in `scripts/lib/tracked-files.ts` (below) |
| `npm run user:create-admin -- <email>` | Makes `<email>` an active administrator: promotes and activates an existing account, or creates one after asking for a name and a password (hidden prompt, never on the command line) |
| `npm run user:activate -- <email>` | Activates a pending account from the command line. Usually done at `/admin/users` instead |
| `npm run geo:build -- <file> [--check]` | Rebuilds the state map's outlines (`lib/geo/malaysia-states.json`) from the Natural Earth file named in `lib/geo/SOURCE.md`; `--check` fails if the bundled file differs |

The database scripts read `.env.local` when it exists; variables already set in the environment win.

`db:seed` never touches accounts. `user:create-admin` and `user:activate` connect with `DATABASE_URL_UNPOOLED` (the owner role). They are not blocked on production: that is where the first administrator is made. After that, administrators manage accounts at `/admin/users`.

A seed also deletes the saved action tracker edits and their `update` entries in the change log (`reset` entries are kept). `db:reset` drops **every** table, view, sequence and function in the `public` schema that the connected role owns, not only d.LAND's, so point it only at a database used for d.LAND.

From ticket 37 the seed file is each parcel's **original version** (what Revert goes back to). Because a seed would overwrite edits made in the app, `db:seed` refuses while the change log holds any parcel edit and changes nothing; `npm run db:seed -- --discard-edits` replaces the parcels anyway and deletes those entries. From ticket 39 that also removes parcels added in the app and clears every archive mark, because the seed replaces every parcel with the file's. `db:reset` always starts empty.

`db:seed` and `db:reset` refuse to run against production unless `--allow-production` is passed (`npm run db:seed -- --allow-production`). Production is the Neon `main` branch, recognised by its endpoint `ep-raspy-thunder-biixn2ri` (recorded in `scripts/lib/guard.ts`). Other Neon branches (`dev`, previews) and a local or CI Postgres are not production.

## Source files

The Kuala Lumpur and PTP idle-land figures are totals compiled from lists the owner holds: a JKPTG WPKL PDF and a MyLand extract. Those lists name lots, titles and places, so they are **never committed** (ARCHITECTURE.md §16, D24). Keep them outside the repository folder.

- `.gitignore` ignores PDFs, spreadsheets, CSV and TSV files, Word files and archives, so `git add .` skips them.
- `npm run check:files` checks every tracked file, including staged ones; run it before committing. CI runs it first, so a pull request that adds a source list cannot pass.
- It also rejects any file type the repository does not use yet. If a new type is really needed, add it to `ALLOWED_EXTENSIONS` in `scripts/lib/tracked-files.ts` in its own reviewed pull request.

The 69 estimated lots in `data/parcels.json` (ticket 36) are built from the figures' totals only: an equal share of a ministry's or state's area, with everything else "not recorded". Never add a lot, title or PT number, place, date or exact area from a source list to them; validation and the database reject a location or district on an estimated lot.

**If a source list is ever pushed**, deleting it in a later commit is not enough: it stays in the branch's history on GitHub. Do not merge. Tell the owner at once, so the branch can be deleted and its history removed from GitHub.

## Testing

Every pull request runs the full chain in CI (`.github/workflows/ci.yml`): the source-file check, lint, typecheck, unit tests, migrations, integration tests, seed, `db:check`, build, `check:bundle` and the browser tests, against a fresh Postgres container. Run the same locally:

```bash
npm run lint
```

```bash
npm run typecheck
```

```bash
npm test
```

**Integration tests** create and drop their own databases and roles, so they need a disposable Postgres and refuse to run against Neon. Point `DATABASE_URL_UNPOOLED` and `DATABASE_URL` at a local Postgres database that has been migrated (`npm run db:migrate`), and leave `DATABASE_APP_USER` / `DATABASE_APP_PASSWORD` unset (move a Neon `.env.local` aside while they run):

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/dland DATABASE_URL_UNPOOLED=postgresql://postgres:postgres@localhost:5432/dland npm run test:db
```

**Browser tests** run in Chromium against a production build. They change the shared action tracker rows, so run them against a freshly seeded local or `dev` database, never production. Install the browser once, seed, then run them (the first run builds the app):

```bash
npx playwright install chromium
```

```bash
npm run db:seed
```

```bash
npm run test:e2e
```

The browser tests sign in first: a setup project (`tests/e2e/auth.setup.ts`) uses `DATABASE_URL_UNPOOLED` to create an active test user and admin (`@example.test` addresses, random passwords), signs each in through the login form and saves the session for the other tests. `auth.spec.ts` covers sign-up, sign-in, sign-out and the redirects, starting signed out.

There is one journey test per screen in `tests/e2e/`, plus `smoke.spec.ts` (every route, the banner, the Content Security Policy and the not-found pages) and `accessibility.spec.ts` (WCAG 2.2 AA rules with axe, one `<h1>` per page, and a keyboard walk-through of every screen with a visible focus ring on every stop; it also covers the admin pages, the map with a state selected, a parcel's summary and the table view, the menu drawer and the phone filter panels). They run at 1280 px, and the register, action tracker, method, accessibility, sign-in, by-state, navigation and admin tests also at 360 px; the navigation test also checks the icon-only sidebar at 1024 px.

Before a demonstration, run the manual check in ARCHITECTURE.md §12.5 on the production URL. The last results, with the artboard comparison and the §15 traceability, are in [`docs/demo-check.md`](./docs/demo-check.md).

## Deployment

Deployed on Vercel (project `dland`) from the `main` branch using the Next.js preset. Every pull request gets a preview deployment. The build command, set in `vercel.json`, is `npm run db:migrate && npm run build && npm run check:bundle`: each deployment migrates its own database branch first, and the deployment fails if a connection string or database password ends up in any file sent to browsers.

**Data changes reach production only by a deliberate re-seed** after merge: `npm run db:seed -- --allow-production` with the owner's go-ahead. It clears the saved action tracker edits. Ticket 36's estimated lots need one. Ticket 37 needs one too, before Revert works on production: the migration adds the table of original versions empty, and the seed fills it; until then each edit page says there is no original version to go back to. Ticket 38 needs no re-seed: its migration only adds the app role's rights to change options and evidence. Ticket 40 needs none either: its migration adds the two learning figures' rows as the code holds them, and every text shows its default until an administrator changes it. A later re-seed (with `--discard-edits` once anything has been edited) puts the figures and texts back to those defaults. Ticket 45 needs none: its migration adds two empty tables, so every parcel on production starts as not assessed, and an administrator can enter samples by hand (invented content only, D26). Production holds no original versions until it is re-seeded, so **Revert to original** is not offered there. Where a parcel's original version has no screening, a revert clears the current one, and the confirmation says so. Ticket 46 needs none either: its migration adds two empty tables and an empty column, so every option on production starts as not assessed, and an administrator can enter samples by hand (invented content only, D26).

Database: Neon project `d.LAND` (`ap-southeast-1`). Production uses the `main` branch; each preview gets its own branch copied from `main` by the Neon–Vercel integration and deleted when the PR closes; local development uses `dev`.

Environment variables in Vercel (production and preview; never in Git):

| Variable | Set by | Used for |
|---|---|---|
| `DATABASE_URL` | Neon–Vercel integration (owner role, pooled) | The app's host; its user and password are replaced by the two below |
| `DATABASE_URL_UNPOOLED` | Neon–Vercel integration (owner role, direct) | `db:migrate` during the build |
| `DATABASE_APP_USER` | Set by hand: `dland_web` | The app's least-privilege login role |
| `DATABASE_APP_PASSWORD` | Set by hand (sensitive) | Its password |
| `LAND_RECORD_SOURCE` | Optional; leave unset or set to `mock` | The land record source (ticket 44). Any other value stops the app at start-up (D26) |

## Stack

Next.js (App Router) · TypeScript (strict) · Tailwind CSS · Postgres (Neon) with `pg` · Vitest · Playwright · npm.
