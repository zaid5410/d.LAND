# Demonstration checks

Repeat the ARCHITECTURE.md §12.5 check on production before each demonstration. The latest check comes first.

## Ticket 47: green and interim use labels

Ticket 47 (D33) lets an option carry one label for its main green or interim use: green space, flood retention, green corridor, habitat or temporary community use. The label shows beside the pathway name on the assessment and Scenarios pages. Administrators set it on the Options and evidence tab. It is not a pathway and changes no gate, score or outcome. Record of its checks on 28 Dec 2026.

### 1. Automated, on the branch

Run locally against a freshly migrated and seeded Postgres 16 (109 parcels, 3 of them with a labelled option):

- `npm run check:files`, lint, typecheck, `npm run build`, `npm run db:check` (as the app role; no new grant) and `npm run check:bundle` pass.
- Unit tests: 2,222 passed, including: every parcel gives the same recommendation and the same pathway counts with and without labels; there are still four pathways; a label on a disposal option, an unknown label and a temporary community use without a review date are refused beside their field; a labelled option blocked at Gate 1 still shows as blocked; no banned word.
- Integration tests (`npm run test:db`): 519 passed. As the app role, a save sets, changes and clears the label with one history entry each; undo and revert are exact; the database refuses the same three cases.
- Browser tests: 476 passed (46 skipped by project, as before), 6 of them in `tests/e2e/green-use.spec.ts`. At 1280 px and 360 px, each on a parcel no other journey uses: both refusals show beside their field; a Habitat label then shows on both pages with the same scores and outcome; Undo removes it. As the test user the label shows and there is no way to change it. The axe scan reports no issues on the three pages, with a label and with each error showing.

### 2. Production

**Passed.** Run on 28 Dec 2026 (15:08–15:12 UTC) on https://dland-sooty.vercel.app, serving `main` at commit `6fe531c` (this ticket, merged). Vercel's build applied `0017_option_green_use.sql`. Production is not re-seeded, so no option there had a label at first.

The check used Playwright, signed in through the login form as the temporary administrator and user from ticket 32 (`@example.test`). Both accounts were re-enabled with new passwords for the check, used in separate browser contexts, and disabled again afterwards.

- [x] At 1280 px and 360 px, for both accounts, `DL-JHR-019` shows no label on the assessment and Scenarios pages, and the Method page names the five labels.
- [x] As the administrator (1280 px), on `DL-JHR-019`: a temporary community use without a review date, and a label on a disposal option, are each refused beside their field. Habitat on the Repurpose option is then saved and logged, and the outcome preview says there is no change.
- [x] The label shows on both pages for both accounts at both widths. The scores, costs, highlights, gates and outcome are the same as before it.
- [x] As the user, `?tab=options` is not found and there is no **Edit parcel** link, at both widths.
- [x] Undo removes the label, and the parcel's result is the same as at the start.
- [x] The axe scan reports no issues on the three pages, with and without a label, and on the form with each error showing. None of them scrolls sideways or uses a banned word.

**Sample labels.** At the owner's request, the administrator then added the three sample labels of the seed data through the form (15:12–15:15 UTC): `DL-SWK-020-repurpose` and `DL-JHR-035-retain` (Habitat), and `DL-WPK-029-lease-shared` (Temporary community use).

- [x] Each shows on both pages at both widths, with a clean axe scan. The scores, costs, highlights and outcome are unchanged: for the first two, compared with production just before the save; for `DL-WPK-029`, whose run was cut off by the script's own time limit after the save, compared with a local copy without the label.

**Afterwards:** `DL-JHR-019` has no label (version 7). `change_log` has 5 more entries (54 in all): the check's save and undo, and the three sample labels. The two temporary accounts are disabled again, their sessions are deleted, their password hashes are replaced, and the passwords are deleted. The script is not committed.

**If the deployment is ever rolled back to a build from before this ticket.** That build does not know the labels. Saving a parcel on it writes the parcel's options again without them, and its history does not show it. So do not edit parcels on the older build; if any were, set their labels again from the latest earlier history entry.

## Ticket 46: likely emissions by option

Ticket 46 (D32) adds each option's likely emissions to the Scenarios page, beside those of retain: land clearing, construction and infrastructure (one-off) and operations (a year), each with a reason and evidence. A **Reductions and benefits** card keeps measured operational reductions, possible future reductions and climate resilience benefits apart. Administrators enter the estimates on the Options and evidence tab. There is no total and no score, and a missing figure is "Not assessed", never 0. Record of its checks on 28 Dec 2026.

### 1. Automated, on the branch

Run locally against a freshly migrated and seeded Postgres 16 (109 parcels, 3 of them with invented estimates):

- `npm run check:files`, lint, typecheck, `npm run build`, `npm run db:check` (as the app role, with the new grants) and `npm run check:bundle` pass.
- Unit tests: 2,197 passed, including: higher, lower, equal and missing figures and a recorded 0; no sum across sources, timings or options on the page; every parcel gives the same recommendation with and without estimates; the scoring configuration is unchanged; the 12 original parcels and the 69 estimated lots hold no estimate; each refusal beside its field; no banned word.
- Integration tests (`npm run test:db`): 509 passed. As the app role, a save writes, changes and clears estimates and benefits with one history entry each; the other tabs and a land report leave them unchanged; undo and revert are exact; the database refuses a negative figure, an unknown source, a blank reason and another parcel's evidence; `db:check` fails with a wider grant or without one it needs.
- Browser tests: 470 passed (46 skipped by project, as before), 14 of them in `tests/e2e/option-emissions.spec.ts`. At 1280 px and 360 px, each on a parcel no other journey uses: an estimate without evidence is refused beside the field; with evidence it shows "Not compared: not assessed for the baseline"; the baseline's estimate then gives the difference in words and a possible future reduction; the scores, costs and highlights are the same throughout; Revert says it will clear the estimates, then puts the parcel back. Hiding an option hides it in both tables. As the test user everything can be read and the tab is not found. The axe scan reports no issues with complete, partial and no estimates, or on the form with an error.

### 2. Production

**Passed.** Run on 28 Dec 2026 (14:20–14:22 UTC) on https://dland-sooty.vercel.app, serving `main` at commit `0a71302` (this ticket, merged). Vercel's build applied `0016_option_emissions.sql`. Production is not re-seeded, so every option there starts as "Not assessed".

The check used Playwright, signed in through the login form as the temporary administrator and user from ticket 32 (`@example.test`). Both accounts were re-enabled with new passwords for the check, used in separate browser contexts, and disabled again afterwards.

- [x] At 1280 px and 360 px, for both accounts, `/scenarios/DL-SEL-001` and the estimated lot `/scenarios/DL-WPK-050` show "Not assessed" for every source and option, and "Not assessed: nothing has been measured." The axe scan reports no issues and the page does not scroll sideways. The Method page shows **Likely emissions by option**.
- [x] As the administrator, on `DL-JHR-019`: an estimate without evidence is refused beside the field, and the axe scan of the form with the error reports no issues. With E6 cited it is saved and logged, and the outcome preview says there is no change.
- [x] As the user, that estimate shows "Not compared: not assessed for the baseline". Once the baseline has one, the page shows "2.5 tCO₂e a year less than retain", also under possible future reductions, with the climate resilience benefit beside it. `?tab=options` is not found, at both widths.
- [x] The scores, costs, highlights, gates and outcome are the same with the estimates as before them.
- [x] Clearing the fields puts the parcel back exactly as it was.

**Not seen on production:** the revert confirmation that estimates will be cleared, because production holds no original versions; the browser tests cover it.

**Afterwards:** `DL-JHR-019` has no estimates or benefits (version 5). `change_log` has 3 more entries (49 in all): two saves and the one that cleared them. `action_history` (13) and the parcels (109) are unchanged. The two temporary accounts are disabled again, their sessions are deleted, their password hashes are replaced, and the passwords are deleted. The script is not committed.

- [ ] With the owner's go-ahead, an administrator enters a few invented estimates by hand for the demonstration.

**If the deployment is ever rolled back to a build from before this ticket.** That build does not know the estimates. Saving a parcel on it writes the parcel's options again without them, so that parcel's estimates and climate resilience benefits are lost, and its history does not show it. Pages still load. So do not edit parcels on the older build; if any were, enter their estimates again from the latest earlier history entry.

## Ticket 45: the carbon and climate screening

Ticket 45 (D31) records seven land and climate conditions on each parcel, each with a level of concern, a reason and evidence, and shows them in a **Carbon and climate screening** panel on the assessment page. Administrators edit them on a third tab of the edit page. A condition with nothing recorded is "Not assessed", never low. The screening is evidence for the sustainability rating and changes no score or result. Record of its checks on 22 Dec 2026.

### 1. Automated, on the branch

Run locally against a freshly migrated and seeded Postgres 16 (109 parcels, 6 of them with an invented screening):

- `npm run check:files`, lint, typecheck, `npm run build`, `npm run db:check` (as the app role, with the new grants) and `npm run check:bundle` pass.
- Unit tests: 2,134 passed, including: every parcel gives the same recommendation with its screening, without one and with all seven at high concern; the scoring configuration is unchanged; the 12 original parcels and the 69 estimated lots have no screening; a level without a reason or evidence is refused, low concern included; no banned word, total or overall level on the panel, the tab or Method.
- Integration tests (`npm run test:db`): 495 passed. As the app role, a save writes the rows, one history entry and version +1; a stale or invalid save writes nothing; the other tabs and a land report leave the screening unchanged; undo and revert are exact, also for history from before this ticket; an estimated lot can be screened while its facts stay fixed; `db:check` fails with a wider grant or without one it needs.
- Browser tests: 456 passed (46 skipped by project, as before), 12 of them in `tests/e2e/climate-screening.spec.ts`. At 1280 px and 360 px, each on a parcel no other journey uses: high concern without evidence is refused beside the field; citing an item saves it; the scores and suggested pathway are the same before and after; Undo removes it. As the test user the panel shows with no edit link, and the tab is not found. The axe scan reports no issues on a full, a partial and no screening, or on the tab with and without errors.

### 2. Production

**Passed, with one fault found in a message.** Run on 23 Dec 2026 (08:24–08:29 UTC) on https://dland-sooty.vercel.app, serving `main` at commit `0778dda` (this ticket, merged). Vercel's build applied `0015_climate_screening.sql`. Production is not re-seeded, so every parcel there starts with all seven conditions "Not assessed".

The check used Playwright, signed in through the login form as the temporary administrator and user from ticket 32 (`@example.test`). Both accounts were re-enabled with new passwords for the check, used in separate browser contexts, and disabled again afterwards.

- [x] At 1280 px and 360 px, for both accounts, `/assessment/DL-SEL-001` and the estimated lot `DL-WPK-050` list the seven conditions, all "Not assessed", with "0 of 7 conditions assessed; 7 not assessed". Only the administrator sees **Edit screening**. The axe scan reports no issues and the page does not scroll sideways.
- [x] As the user, `?tab=screening` is not found, at both widths. As the administrator, the Method section shows at both widths.
- [x] On `DL-JHR-019`, high concern without evidence is refused beside the field, and the axe scan of the tab with the error reports no issues. With E5 cited it is saved and logged, and the user sees "1 of 7 conditions assessed; 6 not assessed".
- [x] The scores and suggested pathway are the same with the screening and after its Undo.
- [x] Undo removes the change.
- [x] **Revert to original** is not offered: "This parcel has no original version to go back to." Production has not been re-seeded since ticket 37, so it holds no original versions. The confirmation that a screening will be cleared was therefore not seen on production; the browser tests cover it.

**Found: an old message stays while a save runs.** After a refused save, "Nothing was saved. Correct the fields listed at the top of the form." stayed on screen for at least 5 seconds after the corrected save was pressed, although that save had been written. The editor replaces its message only when the action has finished; the Undo message took 7.4 seconds to appear, measured from this environment. No data was affected. **Fixed** in the follow-up to this ticket: the parcel, content, land report and documents forms clear the earlier message as soon as a new action starts, and the browser test holds a save to check it. The fix is not yet checked on production.

**Afterwards:** `DL-JHR-019` has no screening again (version 2). `change_log` has 2 more entries (46 in all): the save and its undo. `action_history` (13) and the parcels (109) are unchanged. The two temporary accounts are disabled again, their sessions are deleted, their password hashes are replaced, and the passwords are deleted. The script is not committed.

- [ ] With the owner's go-ahead, an administrator enters a few invented screenings by hand for the demonstration.

**If the deployment is ever rolled back to a build from before this ticket.** That build does not know the screening tables. Saving a parcel on it removes the parcel's evidence rows and writes them again, which drops the screening's citations and leaves its levels without evidence. The current build refuses such data, and because it loads every parcel together, pages would fail to load. So do not edit parcels on the older build. If any were, then before going forward again, delete the `screening_findings` rows that have a level and no `screening_evidence` row, and enter those findings again.

## Ticket 44: the land record from a mock MyLAND source

Ticket 44 (D30) adds a land record reference to each parcel (`MOCK-<state code>-<nnnnn>`, set on the Facts tab) and a **Land record (mock MyLAND)** panel on the assessment page: the invented record from a mock source inside the app, beside the parcel's own facts, with each difference named. Nothing is copied into the parcel, and `LAND_RECORD_SOURCE` accepts only `mock` (D26). Record of its checks on 17 Dec 2026.

### 1. Automated, on the branch

Run locally against a freshly migrated and seeded Postgres 16 (109 parcels, 4 of them with a seeded reference):

- `npm run check:files`, lint, typecheck, `npm run build`, `npm run db:check` (as the app role, with the new grant) and `npm run check:bundle` pass.
- Unit tests: 2,073 passed, including the reference rules (form, own state code, lower case stored upper case, blank as none, none on an estimated lot), clearing a reference (`withFacts`), the mock file's checks, the mock source, the setting check and `register()`, the comparison (district, area at two decimal places, title, "not recorded"), an unavailable source, and no banned word in any panel state.
- Integration tests (`npm run test:db`): 472 passed. As the app role, a Facts save sets, changes and clears a reference and logs it; undo and revert put it back; a parcel is added with one; the database refuses a bad form and a reference on an estimated lot; `db:check` fails with a wider grant or without this one.
- Browser tests: 444 passed (46 skipped by project, as before), 6 of them in `tests/e2e/land-records.spec.ts`. At 1280 px and 360 px, each on a parcel no other journey uses: another state's code is refused beside the field; a reference typed in lower case is saved upper case and logged; the panel names the area difference and the parcel's area is unchanged; clearing it shows "No land record reference". A seeded reference the mock does not hold shows "not found". As the test user, the panel shows two differences with no edit link, and the axe scan reports no issues.
- `next start` with `LAND_RECORD_SOURCE=myland` exits with code 1 and the D26 message.

### 2. Production

**Passed, after a recheck of one step.** Run on 17 Dec 2026 (01:12–01:17 UTC) on https://dland-sooty.vercel.app, serving `main` at commit `5110135` (this ticket, merged).

Vercel's build applied `0014_land_record_ref.sql` (`npm run db:migrate` in `vercel.json`). `LAND_RECORD_SOURCE` is not set on production, so the mock source is used. Before the check, production held 109 parcels, 30 `change_log` entries and 13 `action_history` entries. No parcel had a reference: the seed, which adds the four sample references, does not run on production. So the check set the two references it needed on the Facts tab, as an administrator would.

The check used Playwright, signed in through the login form as the temporary administrator and user from ticket 32 (`@example.test`). Both accounts were re-enabled with new passwords for the check, used in separate browser contexts, and disabled again afterwards.

- [x] At 1280 px, the administrator sees the **Land record (mock MyLAND)** panel on `/assessment/DL-KDH-023` with "No land record reference is set for this parcel." The axe scan reports no issues.
- [x] On the Facts tab, `MOCK-PRK-00001` (another state's code) is refused beside the field.
- [x] `mock-kdh-12023`, typed in lower case, is saved as `MOCK-KDH-12023`.
- [x] The change is logged as "Land record reference: None → MOCK-KDH-12023".
- [x] `/assessment/DL-KDH-023` names 2 differences: "District differs: “Kubang Pasu” here, “Kota Setar” in the land record." and the title status. It shows the **Edit parcel facts** link, and no banned word. The axe scan reports no issues. The parcel's area and district are unchanged.
- [x] `DL-TRG-024` set to `MOCK-TRG-00099` shows "The mock source holds no land record with the reference MOCK-TRG-00099." The axe scan reports no issues.
- [x] At 360 px, the administrator sees the panel's table region with no sideways page scroll. The axe scan reports no issues.
- [x] At 1280 px and 360 px, the user sees the 2 differences, with no edit link and no banned word. The axe scan reports no issues.
- [x] Signed out, `/assessment/DL-KDH-023` goes to the sign-in page.

The first run made 9 checks and passed 8. The one that failed was "saved upper case": the script read the field the moment "Saved." appeared, before the form had re-rendered, and got the typed `mock-kdh-12023`. The database showed `MOCK-KDH-12023`, logged once, and the next check had already found it on the assessment page. A recheck reloaded the Facts tab and passed: the field shows `MOCK-KDH-12023`, with the history entry.

**Afterwards:** production keeps the two references, which match the seed: `DL-KDH-023` → `MOCK-KDH-12023` and `DL-TRG-024` → `MOCK-TRG-00099`. The 2 edits are logged in `change_log` (32 entries in all), and each can be undone. `DL-SEL-017` and `DL-PRK-018`, which the seed also links, have no reference on production. `action_history` (13) and the parcels (109) are unchanged. The two temporary accounts are disabled again, their sessions are deleted, and the passwords are deleted. The check script is not committed, because it signs in to production and changes data.

## Ticket 43: land reports that update the checks

Ticket 43 (D29) adds a **land report** page for administrators (`/admin/parcels/[id]/report`): an inspection date, findings on some of the six Gate 1 criteria citing the parcel's sample documents, and the options they apply to, with an outcome preview. A report updates those checks and adds the cited document versions to the evidence, as one parcel change that Undo reverses; the report stays listed, marked Undone. Reports are stored in `land_reports` (`0013_land_reports.sql`).

### 1. Automated, on the branch

Run locally against a freshly migrated and seeded Postgres 16 (109 parcels, 18 learning figure rows):

- `npm run check:files`, lint, typecheck, `npm run build`, `npm run db:check` (as the app role, with the new grants) and `npm run check:bundle` pass.
- Unit tests: 2,016 passed, including the report rules (no finding, no option, unknown or repeated options, bad, future and too-early dates, reasons, a Pass or Fail with no citation, another parcel's or an archived document, repeated and too many citations, the 30-evidence limit), applying a report (only the chosen options' checks for the criteria with findings; reused and new evidence items with their document link; ratings, costs and facts untouched), the evidence document fields in `validateParcels`, the change log line, the undone status through a chain of undos, the Land reports kind on Recent changes, the new grants in `db:check`, and the Server Action refusing anyone who is not an administrator and hiding database errors (`tests/land-report*.test.ts`).
- Integration tests (`npm run test:db`): 459 passed. As the app role, a report updates the check, adds linked evidence, adds 1 to the version and writes one `report` entry and one `land_reports` row naming it; a second report reuses the evidence item; an estimated lot takes a report; a stale version is a conflict; an invalid report, another parcel's document, a report that changes nothing, one past 30 evidence items and an archived document's citation write nothing; an archived or missing parcel is not found; Undo restores the parcel exactly and the report reads as undone, and undoing that undo puts it back in effect; the database refuses the app role updating, deleting or choosing the ID of a report, and evidence citing another parcel's document or half a link; a seed with `--discard-edits` clears reports.
- Browser tests: 438 passed (46 skipped by project, as before), 14 of them in `tests/e2e/land-reports.spec.ts`, which runs after the options journeys and before the add-and-archive ones. At 1280 px and 360 px, each on a parcel no other journey uses, as the test admin: the page opens from the edit page and says the parcel has no documents; a PNG is uploaded and the Documents section's link opens the report; a Pass citing it on one option shows "Gate 1: Verification required → Eligible" in the preview before submitting; the report is listed In effect, the assessment page shows the check passed with a download link on its evidence, Recent changes lists it under Land reports and the History as Land report; a Fail with no document and no option are refused beside the fields; Undo marks it Undone and puts the check back to Unknown. As the test user, the report page is not found and there is no report link. The axe scans report no issues, with and without errors and with a report listed.

### 2. Production

**Passed, after a fix.** The first check failed on one accessibility issue, and every other check passed, two of them after a recheck. The issue was fixed (zaid5410/d.land#71) and passed a check on production (see **After the fix**, below). The first check ran on 17 Dec 2026 (01:55–02:01 UTC) on https://dland-sooty.vercel.app, serving `main` at commit `fe9a3b4` (tickets 43 and 44, merged, and ticket 44's record).

Vercel's build had applied `0013_land_reports.sql` (`npm run db:migrate` in `vercel.json`). Before the check, production held 109 parcels, 32 `change_log` entries, 13 `action_history` entries, no land reports and one document (ticket 42's archived sample). Parcel `DL-LBN-016`, which the check used, was as seeded: version 0, no history and no documents.

The check used Playwright, signed in through the login form as the temporary administrator and user from ticket 32 (`@example.test`). Both accounts were re-enabled with new passwords for the check, used in separate browser contexts, and disabled again afterwards. It used one invented file built in memory: a 70-byte 1×1 PNG.

- [x] At 1280 px, the administrator opens the report page from the parcel's edit page. It says the parcel has no documents and "No land reports yet.", with the invented-sample notice. The axe scan reports no issues.
- [x] The PNG is uploaded on `/assessment/DL-LBN-016` as "Site visit photo (invented sample, production check)", and the Documents section's link opens the report page.
- [x] With the inspection date, option `DL-LBN-016-retain`, and a Pass on Rights and encroachment citing the PNG's version 1, the preview shows "Gate 1: Verification required → Eligible" before submitting.
- [x] Submitting shows "Land report submitted.", focused. The report is listed In effect, "Inspection of 1 Dec 2026", with "Rights and encroachment: Pass" and a link to version 1. The form is empty again, and no banned word appears. *(Passed on the recheck; see below.)*
- [ ] On `/assessment/DL-LBN-016`, the check shows Pass and its evidence downloads the same 70 bytes as an attachment, with no banned word. **The axe scan reports one serious issue** (see below).
- [x] Recent changes, filtered to Land reports, lists "Land report, inspection of 1 Dec 2026", and its link opens the report page.
- [x] The parcel's History lists it as Land report.
- [x] A Fail with no document and no option is refused beside the fields: "Choose at least one option" and "“Fail” must cite at least one document". The notice reads "Nothing was submitted.", one report is still listed, and the axe scan reports no issues.
- [x] At 360 px, the administrator's report page lists the report In effect, with no sideways page scroll. The axe scan reports no issues.
- [x] At 360 px, the assessment page shows the check as Pass, with no sideways page scroll.
- [x] At 1280 px, the user gets the not-found page for the report URL.
- [ ] At 1280 px, the user sees the check as Pass and the Documents section, with no report link and no banned word. **The axe scan reports the same issue.**
- [x] At 360 px, the user gets the not-found page for the report URL.
- [x] At 360 px, the user sees the check as Pass and the Documents section, with no report link, no banned word and no sideways page scroll. The axe scan reports no issues.
- [x] Signed out, the report URL goes to the sign-in page.
- [x] Undo in the parcel's History shows "Undone.". *(Passed on the recheck; see below.)*
- [x] The report then reads Undone, saying the checks and evidence it set were put back. The axe scan reports no issues.
- [x] The assessment page shows the check back to Unknown.
- [x] The sample document is archived after confirmation.

**The accessibility issue.** On the assessment page at 1280 px, while a report's evidence is cited, axe reports `target-size` (WCAG 2.2, 2.5.8), serious, on the evidence ID link (`E7`) in the Gate 1 table: "Target has insufficient size (16.3px by 17px, should be at least 24px by 24px)" and "Safe clickable space has a diameter of 23px instead of at least 24px". In `components/assessment/evidence-links.tsx`, ticket 43 puts the "(download)" link one space after the evidence ID. In the narrow evidence column, it wraps onto the line directly below the ID, at the same left edge (both 17 px tall), so the two links are too close. At 360 px the checks are cards and the scan reports no issues. The same page passes axe once the report is undone, as it did in ticket 44's check. The ticket 43 browser tests did not catch it because they run axe on the report page, not on the assessment page with a report in effect. It was fixed on its own branch (zaid5410/d.land#71), and checked again below.

The first run made 19 checks, one per line above, and passed 15. Two failures were the accessibility issue. The other two, "Land report submitted." and "Undone.", were the script's: it waited 5 seconds for each notice, and production took longer. Both actions had succeeded: the next checks found the report In effect, then Undone with the check back to Unknown. A recheck at 1280 px in the same session waited 15 seconds and made 5 checks. It restored the sample document, submitted the same report (passing the "Land report submitted." line above, with 2 reports now listed), ran axe on the assessment page (the same `target-size` issue), undid it ("Undone.", both reports Undone, the check back to Unknown), and archived the document again. It passed 4 of the 5.

**Afterwards:** `DL-LBN-016` holds the same checks and evidence as before the check (version 4 after the two reports and their undos). It lists 2 land reports, both Undone. Production holds 2 documents, both archived: ticket 42's, and this check's PNG (one version, marked sample). `change_log` has 8 new entries (40 in all): upload, report, undo, archive, then restore, report, undo, archive. `action_history` (13) and the parcels (109) are unchanged. The two temporary accounts are disabled again, their sessions are deleted, their password hashes are replaced, and the passwords are deleted. The check script is not committed, because it signs in to production and changes data.

**After the fix.** Run on 17 Dec 2026 (02:46–02:49 UTC) on https://dland-sooty.vercel.app, serving `main` at commit `b22d84a` (zaid5410/d.land#71, merged). The fix makes each evidence link (the ID and the download) at least 24 by 24 px, and the land report browser test now runs axe on the assessment page with a report in effect. The same temporary accounts were re-enabled with new passwords, and disabled again afterwards. On `DL-LBN-016`, the check restored the sample document, submitted the same report, checked the assessment page, undid the report and archived the document again.

- [x] The archived sample document is restored.
- [x] The same report is submitted, and the assessment page shows Rights and encroachment as Pass. *(See below.)*
- [x] At 1280 px, the administrator's assessment page with the report in effect shows the evidence ID link at 24 × 24 px and the download link at 74.9 × 24 px. No banned word appears, and **the axe scan reports no issues**.
- [x] At 360 px, the administrator's page shows the check as Pass, and the axe scan reports no issues.
- [x] At 1280 px, the user's page shows the check as Pass, with no report link and no banned word, and the axe scan reports no issues.
- [x] At 360 px, the same, and the axe scan reports no issues.
- [x] Undo reverses the report: all 3 reports read Undone, and the check is back to Unknown. *(See below.)*
- [x] The sample document is archived again.

The script made 8 checks and passed 6. The two that failed were the script's again: they waited 5 seconds for the "Land report submitted." and "Undone." notices, because the longer wait it set did not apply. Both actions succeeded. The change log shows the report and its undo, and the next check found the report in effect on the assessment page. After the "Undone." wait failed, the script skipped the rest of that check. So a read-only visit in the same session confirmed it: the report page lists 3 reports, all Undone, none In effect, and the assessment page shows the check as Unknown.

**Afterwards:** `DL-LBN-016` again holds the same checks and evidence as before the first check (E1 to E6, version 6). It lists 3 land reports, all Undone. Both documents are archived. `change_log` has 4 more entries (44 in all): restore, report, undo, archive. `action_history` (13) and the parcels (109) are unchanged. The two temporary accounts are disabled again, their sessions are deleted, their password hashes are replaced, and the passwords are deleted. The script is not committed.

## Ticket 42: documents on each parcel

Ticket 42 (D29) adds a **Documents** section to each parcel's assessment page: invented sample documents (PDF, PNG or JPEG, at most 4 MB), every version kept, downloaded by any signed-in user and never opened in the app; administrators upload, add versions, archive and restore. Files are stored in Postgres (`0011_documents.sql`). Record of its checks on 9 Dec 2026.

### 1. Automated, on the branch

Run locally against a freshly migrated and seeded Postgres 16 (109 parcels, 18 learning figure rows):

- `npm run check:files`, lint, typecheck, `npm run build`, `npm run db:check` (as the app role, with the new grants) and `npm run check:bundle` pass.
- Unit tests: 1,978 passed, including the type check by first bytes (a PDF, PNG and JPEG accepted; a GIF, HTML named `.pdf`, an empty and a too-short file refused), the upload rules (title, kind, empty and over-4 MB files, the sample tick box), the cleaned file name and its extension, the `Content-Disposition` header, the change log lines and file sizes (`tests/documents.test.ts`); the Documents kind and document links on Recent changes; the download CSP and the Server Action body limit in `next.config.ts`; the new grants in `db:check`; and the four Server Actions refusing anyone who is not an administrator, refusing a file over 4 MB before reading it, and hiding database errors (`tests/document-server-actions.test.ts`).
- Integration tests (`npm run test:db`): 445 passed. As the app role: an upload stores the bytes exactly with their size, type, SHA-256 and the sample mark, and one entry; a new version keeps version 1; a stale version is a conflict; a 21st document (archived ones counting), two uploads racing for the last place, and an 11th version are refused; an archived or missing parcel is not found; archive and restore log and refuse a repeat; an archived document still downloads but takes no version; and the database itself refuses the app role changing or deleting a version, deleting a document, choosing its ID, a non-sample, over-size, mismatched-size or unknown-type version, a title or file name with a control character (C1 included), and a bad document change log entry. A seed refuses while documents are logged and clears them with `--discard-edits`.
- Browser tests: 424 passed (46 skipped by project, as before). At 1280 px and 360 px, each on a parcel no other journey uses: as the test admin, an HTML file named `.png` and a file over 4 MB are refused beside the file field; a PNG is uploaded, listed with its details and logged on Recent changes, whose link opens the Documents section; it downloads with the same bytes, `attachment`, `nosniff`, the sandbox CSP and `no-store`; a PDF becomes version 2 with version 1 under Earlier versions; it is archived after confirmation, still downloads, and is restored. As the test user, the list and downloads work with no upload, version, archive or restore control. Signed out, a download goes to the sign-in page. The axe scans report no issues with no documents, with documents as admin and as user, and with the error summary showing; no banned word appears.

### 2. Production

**Passed, after a rerun of two checks.** Run on 9 Dec 2026 (09:49–10:00 UTC) on https://dland-sooty.vercel.app, serving `main` at commit `e8932b0` (this ticket, merged).

Vercel's build applied `0011_documents.sql` and `0012_documents_c1.sql` (`npm run db:migrate` in `vercel.json`). Before the check, production had both migrations, with no documents. It held 22 `change_log` entries, 13 `action_history` entries and 109 parcels.

The check used Playwright, signed in through the login form as the temporary administrator and user from ticket 32 (`@example.test`). Both accounts were re-enabled with new passwords for the check, used in separate browser contexts, and disabled again afterwards. It used parcel `DL-KTN-013` and two invented files built in memory: a 70-byte 1×1 PNG and an 84-byte PDF.

- [x] At 1280 px, the administrator's Documents section says "No documents yet.", with the sample notice and the upload form. The axe scan reports no issues.
- [x] An HTML file named `.png` and a file over 4 MB are refused beside the file field.
- [x] The PNG uploads and is listed as "Version 1 · PNG image, 70 bytes · Uploaded by …".
- [x] Recent changes, filtered to Documents, lists the upload, and its link opens `/assessment/DL-KTN-013#documents`.
- [x] The download returns the same bytes, with `image/png`, `attachment; filename="site.png"`, `nosniff`, `sandbox; default-src 'none'`, `private, no-store` and an `X-Content-SHA256` header.
- [x] The PDF becomes version 2, and version 1 under Earlier versions still downloads.
- [x] The document is archived after confirmation, listed under Archived documents with "Archived by …", still downloads, and is restored.
- [x] With a document listed and the error summary showing, the axe scan reports no issues and no banned word appears.
- [x] At 360 px, the administrator sees the document and the upload form, with no sideways page scroll, and the axe scan reports no issues.
- [x] At 1280 px and 360 px, the user sees and downloads the document, with no upload, version, archive or restore control, and no banned word. The axe scan reports no issues.
- [x] Signed out, a download link goes to the sign-in page.
- [x] The document is archived again.

The first run made 13 checks; the list above groups them in 12 lines. It passed 11 of the 13. Two failed: "version 2 is current" and "restore removes the Archived list". The script read the page once, the moment the notice appeared, before the list had re-rendered. The `change_log` showed both steps had succeeded: upload, upload, archive, restore, archive. A rerun in the same session waited for the list to update, as the repository's browser tests do, and passed 3 of 3: restore, version 2 current with version 1 downloading, and archive again. The state below is the rerun's; its restore and archive are the last 2 of the 7 document entries.

**Afterwards:** production holds one archived sample document (`Site photo (invented sample, production check)`, on `DL-KTN-013`) with 2 versions, both marked sample, and 7 document entries in `change_log` (29 entries in all). `action_history` (13) and the parcels (109) are unchanged. The two temporary accounts are disabled again, their sessions are deleted, and the passwords are deleted. The check script is not committed, because it signs in to production and changes data.

## Ticket 41: the Recent changes page

Ticket 41 (D27) adds **Administration → Recent changes** (`/admin/changes`): every change made in the app, from both logs, newest first, with filters for kind, person and dates kept in the URL. It only reads, and needs no migration. Record of its checks on 8 Dec 2026.

### 1. Automated, on the branch

Run locally against a freshly migrated and seeded Postgres 16 (109 parcels, 18 learning figure rows):

- `npm run check:files`, lint, typecheck, `npm run build`, `npm run db:check` (as the app role, with no new grants) and `npm run check:bundle` pass.
- Unit tests: 1,891 passed, including the URL filters (a bad kind, person, date, From after To or page is dropped and named), the filter links going back to page 1, the tracker summaries (labels for the status and due date, free text named but not quoted), each entry's link, and the folding of a figure's lot entries (`tests/recent-changes.test.ts`); and the Recent changes link for administrators only.
- Integration tests (`npm run test:db`): 422 passed. As the app role, one change of each kind is listed once, newest first, with its editor, and a Kuala Lumpur figure edit is one entry with its four KPM lots under it (on their own under the Parcels filter); each filter and filters combined return only matching entries with the right total; the dates are Malaysian days (23:30 on 8 Dec in Malaysia is on the 8th); 120 entries at the same moment page as 50, 50 and 20 with nothing repeated or skipped; a deleted account's entry has no name and matches "editor not recorded"; an archived and a removed parcel's entries are still listed.
- Browser tests: 406 passed (46 skipped by project, as before). At 1280 px and 360 px, signed in as the test admin, on a parcel no other journey uses: Administration → Recent changes opens the page; a title status edit is the newest entry for its parcel, with the admin's name, and its link opens the edit page, where it is undone; Kind "Action tracker" is kept in the URL, after a reload and by Next and Previous; a bad From in the URL is named as ignored; the test user has no link and gets the not-found page; no banned word appears. The accessibility check scans the page unfiltered, filtered and with nothing matching, at both widths. The keyboard walk-through found that a date field showed no focus ring on its calendar button in Chrome; a ring is now drawn whenever focus is anywhere inside a date field, which also covers the action tracker's due date.

### 2. Production

**Passed.** Run on 8 Dec 2026 (about 13:50 UTC) on https://dland-sooty.vercel.app, serving `main` at commit `61efc5d` (this ticket, merged). No migration and no re-seed were needed: production already had all 10 migrations.

Before the check, production's logs held 22 `change_log` entries: ticket 40's check left 4 figure entries, 16 lot entries and 2 wording entries. They also held 13 `action_history` entries.

The check used Playwright, signed in through the login form as the temporary administrator and user from ticket 32 (`@example.test`). Both accounts were re-enabled with new passwords for the check, in separate browser contexts, and disabled again afterwards. The check only read: it changed no data.

- [x] At 1280 px and 360 px, the administrator signs in and lands on Administration → Recent changes, with no sideways page scroll at 360 px.
- [x] The page lists **19 entries in all**: 4 figure, 2 wording and 13 action tracker.
- [x] Ticket 40's two Kuala Lumpur figure saves and two undos are **four entries**. Each one reads "and 4 estimated lots re-shared", and the list opens to the KPM lots `DL-WPK-043` to `DL-WPK-046`, each with its own change.
- [x] The filters:
  - Wording lists the banner's save and undo (2 entries);
  - Figures lists the 4 figure entries;
  - Parcels lists the 16 lot entries on their own;
  - the Person list names the temporary administrator, the temporary user, the owner's account and "Editor not recorded", for the resets from before ticket 22.
- [x] No banned word appears on the page.
- [x] At both widths, the user has no Recent changes link, and `/admin/changes` is not found (404).

**Afterwards:** the two temporary accounts are disabled again, and their sessions are deleted. Production data is unchanged.

## Ticket 40: editing the figures, banner and method wording

Ticket 40 (D27) lets administrators edit the areas of the KL and PTP idle land figures, the banner's learning note, the two figure notes and the method page's sources and limits, from Administration → Content, with the wording checks of §11 run in the browser and again on the server. Record of its checks on 8 Dec 2026.

### 1. Automated, on the branch

Run locally against a freshly migrated and seeded Postgres 16 (109 parcels, 18 learning figure rows):

- `npm run check:files`, lint, typecheck, `npm run build`, `npm run db:check` (as the app role, with the new grants) and `npm run check:bundle` pass.
- Unit tests: 1,859 passed, including the wording checks and the one list of words d.LAND never uses, now shared by every test (`tests/wording.test.ts`); the figure rules, the area re-share and the migration's rows matching the seed (`tests/figures.test.ts`); the banner, figure cards and method page showing edited text (`tests/content-rendering.test.tsx`); the Content link for administrators only; and the four new Server Actions refusing anyone who is not an administrator and hiding database errors (`tests/content-server-actions.test.ts`).
- Integration tests (`npm run test:db`): 414 passed. They include a text saved, read back and undone; a refused text (a banned word, markup, a missing learning note) writing nothing; two saves from the same version, of which exactly one succeeds; a figure area changed, its estimated lots re-shared (archived ones included) to add up exactly to the new area, with one history entry per lot and Undo putting the areas back; lots that no longer match their row refused with nothing written; Undo on a lot's re-share refused; Undo finding the latest change by number; and the app role able to change only a figure row's area and version and to write the five texts, and still unable to add or delete a figure row.
- Browser tests: 392 passed (46 skipped by project, as before). At 1280 px and 360 px, signed in as the test admin, after every other journey: the Content page lists the five texts and the two figures; the banner's second sentence is checked in the browser, saved, shown on every page and undone; a Method limits point is added and shows on /method, then undone, and nothing on the content pages edits the weights, gates or bands; a bad KPM area is refused beside its field, then 100,000 m² moves the KL card to 42.63 ha and a KPM lot to 2.5 ha, and Undo restores 41.65 ha and 2.3 ha; and the axe scans report no issues, errors showing. Signed in as a user, there is no Content link and both routes are not found.

### 2. Production

**Passed.** Run on 8 Dec 2026 (ending about 12:20 UTC) on https://dland-sooty.vercel.app, serving `main` at commit `03b69b7` (this ticket, merged). No re-seed was needed.

Before the check, production already had migration `0010_content_edits.sql`, with the same checksum as the file in `main`. It had the 18 figure rows (KL 41.65 ha, PTP 234.68 ha), no stored texts and an empty change log.

The check used Playwright, signed in through the login form as the temporary administrator and user from ticket 32 (`@example.test`). Both accounts were re-enabled with new passwords for the check, used in separate browser contexts, and disabled again afterwards. **All 37 checks passed.**

- [x] At 1280 px and 360 px, the administrator's Administration → Content lists the five texts and two figures, with no sideways page scroll at 360 px. The PTP figure form opens at 360 px.
- [x] The banner's second sentence:
  - a version with a banned word is refused beside the field;
  - a valid edit is saved and shows on `/` and `/method`;
  - Undo puts the original back.
- [x] The Kuala Lumpur figure: the KPM area 90,194 is changed to 100,000 m², with the history line "Area KPM: 90,194 → 100,000 m²". Then:
  - the KL card on `/states` shows 11 lots · 42.63 ha;
  - the Method page's source line shows "11 idle federal lots (42.63 ha)";
  - the KPM lot `DL-WPK-043` shows 2.5 ha;
  - Undo puts back 41.65 ha on both pages and 2.3 ha on the lot.
- [x] No banned word appears on `/`, `/states`, `/method` or `/admin/content`.
- [x] At both widths, the user has no Content link, and `/admin/content`, `/admin/content/banner.learning` and `/admin/content/kl_idle_figure` are not found.

The first run of the check script expected the Method page to show the KPM row's 100,000 m². The page gives the figure's total instead, so that one check was repeated with the right expectation (a second save and undo of the figure), and it passed.

**Afterwards:**
- The figure rows are exactly as seeded: KPM 90,194 m², KL 41.65 ha, PTP 234.68 ha.
- The four KPM lots are back at 2.25485 ha each.
- One `site_text` row holds the default banner text.
- The two temporary accounts are disabled.
- The change log keeps the check's history: the banner save and undo, two figure saves and undos, and 16 lot entries.
- A production re-seed would therefore now need `--discard-edits`.

## Ticket 39: adding, archiving and restoring parcels

Ticket 39 (D27) lets administrators add a synthetic parcel, and archive and restore any parcel, from Administration → Parcels and the edit page. Record of its checks on 7 Dec 2026.

### 1. Automated, on the branch

Run locally against a freshly migrated and seeded Postgres 16 (109 parcels):

- `npm run check:files`, lint, typecheck, `npm run build`, `npm run db:check` (as the app role, with the new column grants) and `npm run check:bundle` pass.
- Unit tests: 1,803 passed, including the Add form's rules, the next free ID, the new parcel passing `validateParcels()`, no Undo on add, archive or restore (`tests/parcel-add.test.ts`), the Parcels link for administrators only, and the new Server Actions refusing anyone who is not an administrator.
- Integration tests (`npm run test:db`): 391 passed. They include an add with the next free ID, its rows and a `create` entry with no `before`; two adds at once getting two IDs; an archived parcel's ID never reused; nothing written for an invalid add or a state with no free ID; an archived parcel left out of every read and the sidebar count, and restored unchanged; stale, repeated and wrong-way archives and restores refused; edits, undo and revert of an archived parcel not found; Undo refused on add, archive and restore; an archived parcel's saved action tracker row kept, hidden, unsaveable and untouched by a reset; `--discard-edits` removing added parcels; and the app role able to insert a parcel only with the default synthetic, estimate and version values, and still unable to delete one.
- Browser tests: 376 passed (46 skipped by project, as before), plus the six new accessibility scans of the parcel list (both views) and the Add form at both widths. At 1280 px and 360 px, signed in as the test admin, after every other journey: an area of 0 on the Add form shows its error beside the field and adds nothing; a parcel added in Perlis (Kedah at 360 px) opens its edit page with its new ID and shows on its decision matrix and in the register; archiving it after a confirmation opens the Archived view, and its pages give the not-found page; Restore brings it back, with the outcome announced and focused; its history has Added, Archived and Restored with no Undo. Signed in as a user, there is no Parcels link and both admin routes are not found. The test removes the parcels it added with the owner role.

### 2. Production

Not yet run: after merge (no re-seed needed), an administrator adds one parcel, checks it in the register, archives it, checks it is gone, restores it and archives it again.

## Ticket 38: editing options, checks, ratings and evidence

Ticket 38 (D27) lets administrators edit a parcel's options, Gate 1 checks, ratings and evidence on a second tab of the edit page, with an outcome preview, through the same write path, history, undo and revert as ticket 37. Record of its checks on 7 Dec 2026.

### 1. Automated, on the branch

Run locally against a freshly migrated and seeded Postgres 16 (109 parcels):

- `npm run check:files`, lint, typecheck, `npm run build`, `npm run db:check` (as the app role) and `npm run check:bundle` pass.
- Unit tests: 1,770 passed, including the options form, the new edit rules, the history line and the outcome comparison (`tests/parcel-options-edit.test.ts`), and the `saveOptions` Server Action refusing anyone who is not an administrator.
- Integration tests (`npm run test:db`): 372 passed. They include an options save replacing the parcel's rows and reading back exactly as drafted; a facts save and an options save from the same version, of which exactly one succeeds; nothing written in any table for an invalid save, removing cited evidence, removing the last option or an unknown parcel; Undo and Revert restoring options and evidence; Undo finding the latest change by number when its ID gains a digit (9, then 10); an estimated lot's options saved while its facts stay refused; a saved action tracker row left alone; and the app role able to change the six tables under `parcels` but still not parcels' IDs, states or estimate markers, the originals or the change log.
- Browser tests: 370 passed. At 1280 px and 360 px, signed in as the test admin: the Options and evidence tab opens from the edit page and by its URL; a check changed from unknown to pass shows in the preview in words before saving, then saves and moves the outcome on the decision matrix; an added evidence item is cited and saved, and removing it while cited is refused beside the field; an option is added, then removed after a confirmation; Undo and Revert to original put the options back; an estimated lot opens on this tab and saves a rating; and the axe scan reports no issues with errors and a preview change showing. Signed in as a user, `?tab=options` gives the not-found page. These run after the journeys that count outcomes, because a saved check moves one parcel's outcome until the test puts it back.

### 2. Production

Not yet run: after merge (no re-seed needed), an administrator changes one synthetic parcel's unknown check to pass, sees the preview change, saves, checks the decision matrix and the history, then reverts it, and the parcel ends as seeded.

## Ticket 37: editing a parcel's facts

Ticket 37 (D27) lets administrators correct a parcel's facts, with history, undo and revert to the original. Record of its checks on 7 Dec 2026.

### 1. Automated, on the branch

Run locally against a freshly migrated and seeded Postgres 16 (109 parcels):

- `npm run check:files`, lint, typecheck, `npm run build` and `npm run db:check` (as the app role) pass.
- Unit tests: 1,718 passed, including the edit rules (`tests/parcel-edit.test.ts`) and the Server Actions refusing anyone who is not an administrator.
- Integration tests (`npm run test:db`): 351 passed. They include saving, a stale version refused, Undo of the latest change only, Revert, an estimated lot refused, the app role unable to change the state, ID or originals or to rewrite the change log, and `db:seed` refusing while edits exist unless `--discard-edits` is passed.
- Browser tests: 356 passed. At 1280 px and 360 px, signed in as the test admin: **Edit parcel** on the assessment page opens the editor; a new title status saves, shows in the land register's parcel details and as the latest history entry with the admin's name; Undo puts it back; a second change is reverted to the original after a confirmation; an area of 0 shows its error beside the field and saves nothing; an estimated lot has no Facts form; and the axe scan reports no issues. Signed in as a user, there is no Edit link and the edit page is not found.

### 2. Production

Not yet run: after merge and the production re-seed (README, Deployment), an administrator edits one synthetic parcel's title status, checks it in the register and the history, undoes it, then reverts a second change, and the parcel ends as seeded.

## Ticket 36: the estimated lots in the land register

Ticket 36 (D25) lists the 69 idle lots behind the two learning figures as estimated parcels. Record of its checks on 6 and 7 Dec 2026.

### 1. Automated, on the branch

Run locally against a freshly migrated and seeded Postgres 16 (109 parcels: 40 synthetic, 69 estimated):

- `npm run check:files`, lint and typecheck pass.
- Unit tests: 1,652 passed. They include the checks that the estimated lots' counts and areas equal the figures' rows, that each lot holds nothing beyond its share of a figure total, and that each is suggested for further review.
- Integration tests (`npm run test:db`): 315 passed, including the round trip of `estimateOf` and the two new constraints.
- Browser tests: 344 passed, 46 skipped as usual. At 1280 px and 360 px the register filtered to W.P. Kuala Lumpur lists 17 parcels, 15 marked "Estimated, for learning only"; an estimated lot's panel and assessment page show the label and note; and the banner names the estimated lots. The axe scan reports no issues on `/land` filtered to W.P. Kuala Lumpur, on `/assessment/DL-WPK-041`, and on every page scanned before.

### 2. Production

**Passed.** Run on 7 Dec 2026 (00:24–00:27 UTC) on https://dland-sooty.vercel.app, serving `main` at commit `82e2482` (this ticket, merged), after the production re-seed. The check used Playwright at 1280 px and 360 px, signed in through the login form as the temporary administrator and user from ticket 32 (`@example.test`), re-enabled with new passwords for the check, in separate browser contexts. **All 16 checks passed**: for each account at each width, the 4 items below.

- [x] The register shows 109 parcels (`Showing 109 of 109 parcels`), and filtering to W.P. Kuala Lumpur shows 17, 15 of them marked "Estimated, for learning only", with no sideways page scroll.
- [x] An estimated lot's panel (`DL-WPK-041`) and assessment page show the label and the Kuala Lumpur note, and suggest further review. A PTP lot's assessment page (`DL-MLK-082`) shows the PTP note. No banned word appears.
- [x] By state and the Overview count "40 synthetic parcels and 69 estimated lots", and the figure cards still show 11 lots · 41.65 ha and 58 lots · 234.68 ha.
- [x] On `/`, `/land`, `/states` and `/method`, the banner's second sentence names the estimated lots.

**The re-seed.** This environment cannot reach the database's Postgres port, so `npm run db:seed -- --allow-production` could not run from it. The owner agreed to the re-seed, which was done instead as one SQL transaction through the Neon connection. That transaction:
- took the seed's advisory lock;
- cleared saved action tracker edits (there were none);
- added the 69 estimated lots with their evidence, options, checks and ratings, exactly as the seed writes them.

The 40 synthetic parcels were already in place and identical to the seed. Before the transaction ran on production, it was tested on a local database: the result equalled a normal seed. Afterwards, a fingerprint (md5) of every row in all seven parcel tables on production equalled the fingerprint of a normal seed of `data/parcels.json`.

Production had no saved edits before the check and none after it (0 saved action rows, 109 parcels). Both temporary accounts were then disabled and their sessions ended, and the passwords were deleted. The check script is not committed, because it signs in to production.

## Ticket 35: Phase 4 check

Record of the check that closes Phase 4 (TICKETS.md, ticket 35), on 6 Dec 2026. Phase 4 added the two learning figures (tickets 33 and 34, D24) and changed no screen layout, so there is no artboard comparison.

### 1. Source-file guard

`npm run check:files` (README, "Source files") passes on this branch: no tracked file is a source list or of a type off the allowed list. A trial `.CSV` file staged on purpose was rejected with the D24 reason, then removed. CI runs the check first.

### 2. Accessibility

Automated in `tests/e2e/accessibility.spec.ts`, run locally against a freshly seeded Postgres, at 1280 px and 360 px. No axe violations (WCAG 2.0, 2.1 and 2.2 A and AA), one `<h1>`, and a keyboard walk-through with a visible focus ring on every stop. These pages were checked with both learning figures present:

- `/states`: both cards, and each card's table, caption and total row;
- `/states#kl-idle` and `/states#ptp-idle`: each card scrolled into view, as the Overview's links leave it;
- `/`: both summaries and their links;
- `/method`: both figure lines.

The scans first check that the figures are on the page, so a scan cannot pass with a figure missing. The full browser suite passed: 330 tests, with 46 skipped as usual.

### 3. Manual demonstration check (ARCHITECTURE.md §12.5) on production

Run on 6 Dec 2026 (21:24–21:52 UTC) on https://dland-sooty.vercel.app, serving `main` at commit `a698e02` (ticket 34; this ticket changes no app behaviour that the check covers). The check used Playwright at 1280 px and 360 px, signed in through the login form as the temporary administrator and user from ticket 32 (`@example.test`), re-enabled with new passwords for the check, in separate browser contexts. **All 34 checks passed**: for each account at each width, the 8 items below (32), plus the action tracker edit and the reset at 1280 px (2).

- [x] Every route loads (200), with the banner, one `<h1>` and no sideways page scroll, for an administrator and a user at 1280 px and 360 px: `/`, `/states`, `/land`, `/actions`, `/method`, `/account/password`, and `/assessment/[id]` and `/scenarios/[id]` for all 40 parcels (86 routes each).
- [x] Unknown IDs and routes (`/assessment/DL-XXX-999`, `/scenarios/DL-XXX-999`, `/no-such-page`) show the not-found page (404), with the banner. `/admin/users` and `/admin/ministries` load for the administrator and give the not-found page to the user.
- [x] Filters change the view, appear in the URL (`/?state=Selangor`, `/land?q=Kuching`, `/land?utilisation=idle,underutilised&sort=area&dir=desc`, `/states?ministry=KPM`) and survive a reload.
- [x] An action tracker edit (as the user) shows at once, survives a reload, names its editor and is visible from the administrator's browser. Reset (as the administrator) restores the defaults (`40 parcels · none edited`), as seen from both browsers.
- [x] `/states` shows both figure cards, the Kuala Lumpur card first (11 lots · 41.65 ha; 58 lots · 234.68 ha in 13 rows), each saying "For learning purposes only, not for official use.". Both cards are unchanged under the ministry filter (`?ministry=KPM`).
- [x] The Overview's two summaries link to their cards (`/states#kl-idle`, `/states#ptp-idle`), which scroll into view. `/method` names both sources.
- [x] On `/`, `/states` and `/method`, the banner names both figures, the figures' own text uses "official" only in "not for official use", and no banned word appears.

**The word "official" elsewhere.** `/` and `/states` have no other use of the word. `/method` has four older lines, from before Phase 4: "not an official taxonomy", "not official thresholds", "Possible future official sources: JKPTG and JUPEM land records…" and "the change log is not an official record". At the owner's decision (6 Dec 2026, recorded in ticket 35), the Phase 4 rule covers the figures' own text, as tickets 33 and 34 tested it, so these lines stay.

**Earlier runs.** The first run stopped early because of a fault in the check script itself, not the app. The second ran in full and showed three things, none of them an app fault:
- the "official" check above applied to the whole page;
- at 360 px, the filter step waited for a status line that the phone layout keeps behind the Filters button, so it now compares the page's main content;
- a dropped network connection broke one browser's run, so the script now retries a page once after a network error.

The run above, after these fixes, needed no retry.

Production had no saved edits before the check, and was reset to the defaults after it (0 saved action rows, 40 parcels). Both temporary accounts were then disabled and their sessions ended, and the passwords were deleted. The check script is not committed, because it edits and resets production data.

---

## Ticket 32: Phase 3 design, accessibility and demonstration check

Record of the final check of Phase 3 (TICKETS.md, ticket 32), carried out on 6 Dec 2026.

### 1. Side-by-side comparison with the Phase 3 artboards

Each screen was screenshotted at 1280 px and 360 px, signed in as an administrator as the artboards are, next to its artboard on the [Phase 3 design canvas](https://claude.ai/artifact/1Ms4k4wwR8uqqPUpwq4DAy).

| Artboard | Screen | Result |
| --- | --- | --- |
| 0 · Design system | Colours, type and components on every screen | Matches |
| Component · Banner and top bar | Every page | Matches |
| Component · Side navigation | Every page from 1200 px | Matches |
| Component · Interactive state map | `/` | Matches |
| 1 · Overview, 1280 px | `/` | Matched after the filter fix below |
| 2 · Overview, 360 px | `/` | Matches |
| 3 · Navigation, desktop and mobile menu | Sidebar at 1280 px; drawer at 360 px | Matches |
| 4 · Land register | `/land` | Matched after the table fix below |
| 5 · By state | `/states` | Matches (checked again after the header change below) |
| 6 · Admin, land by ministry | `/admin/ministries` | Matches (checked again after the header change below) |

**Fixed in this ticket**
- **Overview filters beside the heading.** On artboard 1 the State, Ministry and Utilisation filters sit beside the heading. At 1280 px the app put them under it, because the three drop-downs and the "Showing N of M parcels" count were too wide to fit. The drop-downs now keep a compact width in one row, with the count below them. The page header's own column also gives way (its purpose line wraps) before an action drops below it.
- **Register table at 1280 px.** The table was 751 px wide in a 682 px box, so the "Suggested pathway" column was cut off and had to be scrolled sideways. Sortable column headers could not wrap. Now a long header wraps onto two lines, as on the artboard ("Area (ha)", "Suggested pathway"), with its arrow beside it, and the table fits at 1280 px. From 960 to 1199 px it still scrolls inside its own labelled box, as before.
- **The same header change on By state and Land by ministry.** Both tables use the same sortable headers, so both screens were checked again after the change, at 1280 px and 360 px, signed in as an administrator (Land by ministry in hectares and in parcels). At 1280 px each table fits its 982 px box, with no sideways page scroll, and still matches artboards 5 and 6. At 360 px there is no sideways page scroll; the headers stay on one line, and the tables (720 px and 760 px) scroll inside their own box, as approved in ticket 31.

**Intentional differences, left as they are** (each was recorded when its screen was built, in tickets 27–31)
- Every page has the same header, with a breadcrumb and the scoring-configuration line on the Overview. Artboard 1 has neither.
- The Overview's filters are labelled "All states" and "All ministries", and "Observed utilisation", as in the register, rather than the artboard's "All 16" and "All 13".
- The Overview shows "Utilisation by area" at 360 px as well (ticket 29).
- The register's search matches ID, district and ministry, not state. The parcel panel has no close button, and keeps the app's button labels (ticket 30).
- By state and Land by ministry have a total row, and a status line under their filters. "By utilisation" sorts by the idle plus underutilised share (ticket 31).
- The sidebar's note sits at the bottom of the sidebar, not straight under the links. The "pending" badge on Accounts shows only when accounts are waiting.
- The banner text is the one set in ticket 13.

### 2. Accessibility

Automated in `tests/e2e/accessibility.spec.ts`, at 1280 px and 360 px, on every screen and state:

- **axe-core** with the WCAG 2.0, 2.1 and 2.2 A and AA rules. Every violation fails, not only serious and critical ones; none are reported. Covered: the Overview (also filtered), the register (also empty, with a parcel selected, and filtered and sorted), both assessment cases, scenarios, By state (also empty, and filtered and sorted), the action tracker and its edit form, method, the not-found page, change password, the sign-in pages (also with errors), and, signed in as an administrator, Accounts and Land by ministry (also in parcels for one state, and empty).
- **The map:** a state selected from the keyboard, a parcel's summary card open, and the table view.
- **The drawer and the phone filters:** the menu drawer open at 360 px, and the panels behind the Overview's and the register's "Filters" buttons.
- **One `<h1>`** on every page.
- **Keyboard walk-through:** Tab, starting at the top of the page, reaches every link, button and form control in document order, and every stop has a focus ring of at least 3:1 against the background behind it. The map's states and markers are Tab stops too. With the drawer open, the page behind is inert, so the walk covers the top bar and the drawer.

The map's keyboard use (Tab to a state, Enter to select it, Enter on a marker to open its card, Esc to close it) is tested in `map.spec.ts`. The drawer's (focus starts on the search, stays inside, Esc returns it to the Menu button) is tested in `navigation.spec.ts`.

Colour is never the only cue. Utilisation has a marker shape as well as a colour, every pill carries its word, every bar has its figure in text, and the map's shading is also given in its panel, the tooltips and the table view.

### 3. Manual demonstration check (ARCHITECTURE.md §12.5) on production

Run on 6 Dec 2026 (09:33–09:40 UTC) on https://dland-sooty.vercel.app, serving `main` at commit `4c9cd6e` (ticket 31). The check used Playwright at 1280 px and 360 px, signed in through the login form as a temporary administrator and a temporary user (`@example.test`, created for the check) in two separate browser contexts. All items passed for the code then on production; see the repeat after the merge below.

- [x] Every route loads (200) for both accounts at both widths, with the banner and one `<h1>`: `/`, `/states`, `/land`, `/actions`, `/method`, `/account/password`, and `/assessment/[id]` and `/scenarios/[id]` for all 40 parcels (86 routes).
- [x] Unknown IDs and routes (`/assessment/DL-XXX-999`, `/scenarios/DL-XXX-999`, `/no-such-page`) show the not-found page (404), with the banner.
- [x] `/admin/users` and `/admin/ministries` load for the administrator and give the not-found page (404) to the user.
- [x] Filters work, appear in the URL (`/?state=Selangor`, `/land?q=Kuching`, `/land?utilisation=idle,underutilised&sort=area&dir=desc`, `/states?ministry=KPM`) and survive a reload. Choosing a ministry on the Overview writes `?ministry=KKM` to the URL. At 360 px the Overview's filters were opened through the Filters button.
- [x] An action tracker edit (as the user) shows at once, survives a reload, names its editor, and is visible from the administrator's separate browser.
- [x] Reset (as the administrator) restores the defaults (`40 parcels · none edited`), as seen from both browsers.
- [x] The banner is visible on every page, including the not-found pages.
- [x] There is no sideways page scroll at 360 px or 1280 px on any of these pages, admin pages included. Wide tables scroll inside their own box.

**Repeated after the merge: passed.** Run on 6 Dec 2026 (12:04–12:11 UTC) on https://dland-sooty.vercel.app, serving `main` at commit `26d5672` (this ticket, merged), in the same way, as the same two temporary accounts. All 16 checks passed: for each account at each width, the routes, the not-found pages and the admin pages (12); the filters at each width (2); and the action tracker edit and the reset at 1280 px (2).

- [x] Every route loads (200) with the banner and one `<h1>`, and with no sideways page scroll, for both accounts at 1280 px and 360 px (86 routes each).
- [x] Unknown IDs and routes show the not-found page (404), with the banner. The admin pages load for the administrator, with no sideways scroll, and give the not-found page to the user.
- [x] Filters work, appear in the URL and survive a reload, at both widths (at 360 px, through the Filters button).
- [x] An action tracker edit shows at once, survives a reload, names its editor, and is visible from the administrator's browser. Reset restores the defaults, as seen from both browsers.

So every item in §12.5 passes on production for the code this ticket ships.

Production had no saved edits before either run, and was reset to the defaults after each (0 saved action rows, 40 parcels). After each run, both temporary accounts were disabled and their sessions ended (they were re-enabled with new passwords for the repeat). The check script is not committed, because it edits and resets production data.

---

## Ticket 20: design, accessibility and demonstration check

Record of the final check before the demonstration (TICKETS.md, ticket 20), carried out on 3 Dec 2026. Repeat the §12.5 check before each demonstration.

### 1. Side-by-side comparison with the artboards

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

### 2. Accessibility

Automated in `tests/e2e/accessibility.spec.ts`, at 1280 px and 360 px, on every screen and state (overview, filtered overview, register, register empty state, both assessment cases, scenarios, action tracker, method, not-found) plus the open action editor:

- axe-core, with the WCAG 2.0, 2.1 and 2.2 A and AA rules: contrast, labelled controls, accessible names, landmarks and target size.
- Exactly one `<h1>` per page.
- Focus ring contrast. Every focus ring has at least 3:1 contrast against the background behind it (WCAG 1.4.11). On navy (the header and the decision summary), the teal ring measured only 2.7:1, so those areas now use a light ring (`teal-mist`, 9.8:1).
- Keyboard walk-through. Tab reaches every link, button and form control (so there is no keyboard trap), every stop shows a visible focus ring, and focus moves in document order. The assessment option tabs use a roving tab stop, and `tests/e2e/assessment.spec.ts` checks their arrow-key navigation.

Status colours are always paired with text: every pill carries its label (Pass, Idle, Blocked at Gate 1, …), and the map legend names each colour.

### 3. Manual demonstration check (ARCHITECTURE.md §12.5) on production

Run on https://dland-sooty.vercel.app, serving `main` at commit `6eabde8` (ticket 19; this ticket changes no behaviour that the check covers), with Playwright at 1280 px and 360 px, using two separate browser contexts. All items passed.

- [x] Every route loads (200): `/`, `/land`, `/actions`, `/method`, and `/assessment/[id]` and `/scenarios/[id]` for all 12 parcels.
- [x] An unknown ID or route (`/assessment/DL-XXX-999`, `/scenarios/DL-XXX-999`, `/no-such-page`) shows the not-found page (404).
- [x] Filters work, appear in the URL (`?state=Selangor`, `?q=Kuching`) and survive a reload.
- [x] An action tracker edit shows at once, survives a reload, and is visible from a second browser.
- [x] Reset restores the defaults (`12 parcels · none edited`), as seen from both browsers.
- [x] The banner is visible on every page, including the not-found pages.
- [x] There is no sideways page scroll at 360 px or 1280 px, and wide tables scroll inside their own box.

Production had no saved edits before the check, and was reset to the defaults after it. The check script is not committed, because it edits and resets production data.

### 4. Traceability (ARCHITECTURE.md §15)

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
