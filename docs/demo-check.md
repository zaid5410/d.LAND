# Ticket 20: design, accessibility and demonstration check

Record of the final check before the demonstration (TICKETS.md, ticket 20), carried out on 3 Dec 2026. Repeat the §12.5 check before each demonstration.

## 1. Side-by-side comparison with the artboards

Each screen was screenshotted at 1280 px next to its artboard in the [mockup canvas](https://claude.ai/artifact/Ew3kZyw6Dgzhw2nDiQ6vP6).

| Artboard | Screen | Result |
| --- | --- | --- |
| 1 · Overview | `/` | Matches |
| 2 · Land register (parcel selected) | `/land?parcel=DL-SEL-001` | Matches |
| 3 · Decision matrix (favourable parcel) | `/assessment/DL-SEL-001` | Matches |
| 4 · Decision matrix (blocked by Gate 1) | `/assessment/DL-WPK-002` | Matches |
| 5 · Scenario comparison | `/scenarios/DL-SEL-001` | Matches |
| 6 · Action tracker (editing a row) | `/actions` | Matches |
| 7 · Method & limits | `/method` | Matched after the footer fix below |
| 8 · Land register (no results) | `/land?q=zzzz` | Matches |

**Fixed in this ticket**
- **Focus ring on navy.** See §2.
- **Link underlines.** The artboards underline text links, such as breadcrumbs, evidence links, register parcel IDs, "Clear filters", the risk-flag "View assessment" links and the footer. The app did not, so those links differed from text by colour alone (WCAG 1.4.1). Text links are now underlined. Navigation, the brand and button-style links keep no underline. Checked by screenshot at 1280 px and 360 px.
- **Method footer.** The artboard's footer reads "Back to overview". The app linked "Method & limits" to the page it was on.

**Intentional differences, left as they are**
- The banner reads only "Synthetic demonstration data — not for official decisions.", the exact text set in ticket 13. The artboards added "Prototype only: …".
- Figures and wording come from `data/parcels.json` and the engine, not from the mockup's hand-written values.
- The register adds an "Open" column with Assess / Scenarios links. On the overview, "Clear filters" appears only when a filter is set.
- The action tracker notice reads "Shared with everyone using this demo." because edits are saved in the database (D11), not stored in the browser as the mockup said.
- The register artboard's "Try a filter with no matches" link was a mockup shortcut and is not reproduced.

## 2. Accessibility

Automated in `tests/e2e/accessibility.spec.ts`, at 1280 px and 360 px, on every screen and state (overview, filtered overview, register, register empty state, both assessment cases, scenarios, action tracker, method, not-found) plus the open action editor:

- axe-core, with the WCAG 2.0, 2.1 and 2.2 A and AA rules: contrast, labelled controls, accessible names, landmarks and target size.
- Exactly one `<h1>` per page.
- Focus ring contrast. Every focus ring has at least 3:1 contrast against the background behind it (WCAG 1.4.11). On navy (the header and the decision summary), the teal ring measured only 2.7:1, so those areas now use a light ring (`teal-mist`, 9.8:1).
- Keyboard walk-through. Tab reaches every link, button and form control (so there is no keyboard trap), every stop shows a visible focus ring, and focus moves in document order. The assessment option tabs use a roving tab stop, and `tests/e2e/assessment.spec.ts` checks their arrow-key navigation.

Status colours are always paired with text: every pill carries its label (Pass, Idle, Blocked at Gate 1, …), and the map legend names each colour.

## 3. Manual demonstration check (ARCHITECTURE.md §12.5) on production

Run on https://dland-sooty.vercel.app, serving `main` at commit `6eabde8` (ticket 19; this ticket changes no behaviour that the check covers), with Playwright at 1280 px and 360 px, using two separate browser contexts. All items passed.

- [x] Every route loads (200): `/`, `/land`, `/actions`, `/method`, and `/assessment/[id]` and `/scenarios/[id]` for all 12 parcels.
- [x] An unknown ID or route (`/assessment/DL-XXX-999`, `/scenarios/DL-XXX-999`, `/no-such-page`) shows the not-found page (404).
- [x] Filters work, appear in the URL (`?state=Selangor`, `?q=Kuching`) and survive a reload.
- [x] An action tracker edit shows at once, survives a reload, and is visible from a second browser.
- [x] Reset restores the defaults (`12 parcels · none edited`), as seen from both browsers.
- [x] The banner is visible on every page, including the not-found pages.
- [x] There is no sideways page scroll at 360 px or 1280 px, and wide tables scroll inside their own box.

Production had no saved edits before the check, and was reset to the defaults after it. The check script is not committed, because it edits and resets production data.

## 4. Traceability (ARCHITECTURE.md §15)

| Acceptance criterion | Demonstrated by |
| --- | --- |
| Builds and deploys to Vercel from GitHub | Production serves `main`, and every pull request gets a preview deployment |
| 12 parcels browsed, searched and filtered | `/land`; §3 above; `register.spec.ts` |
| Dashboard metrics reconcile with the selection | `/`; `portfolio.test.ts`, `overview.spec.ts` |
| Six-stage journey | `/` → `/land` → `/assessment/[id]` → `/scenarios/[id]` → `/actions`, with `/method`; the stepper on each screen |
| Gate 1 checks and evidence; failed or unknown checks block | `/assessment/DL-WPK-002`; `decision-engine.test.ts`, `assessment.spec.ts` |
| Gate 2 reproducible, explainable, handles missing values and ties | `/assessment/DL-KDH-003` (missing rating), `/assessment/DL-PHG-007` (tie); engine tests |
| Scenario view with retain baseline; blocked options marked | `/scenarios/DL-SEL-001`; `scenarios.spec.ts` |
| Gate 3 responsibilities without implying approval | Gate 3 panel; banned-word checks in every journey test |
| Action tracker edits and reset; limitations visible | `/actions`; §3 above; `actions.spec.ts` |
| Edge-case tests | The §12.1–12.3 suites |
| No confidential data, external integrations, AI output or approval claims | Synthetic data only; banned-word checks |
| Method page shows weights, sources and oversight | `/method`; `method.test.ts`, `method.spec.ts` |
