import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Main, PageHeader } from "@/components/layout";
import { KlIdleFigureCard } from "@/components/kl-figure/kl-idle-figure";
import { PtpIdleFigureCard } from "@/components/ptp-figure/ptp-idle-figure";
import { IdleByState, type StateSummaryParcel } from "@/components/states/idle-by-state";
import { requireUser } from "@/lib/auth/session";
import { getFigureRows, getSiteText } from "@/lib/db/content-edits";
import { getParcels } from "@/lib/db/parcels";
import { describeParcels } from "@/lib/estimates";
import { figuresFrom } from "@/lib/figures";
import { distinctValues } from "@/lib/overview";

export const metadata: Metadata = { title: "Idle and underutilised land by state" };

// Idle and underutilised land by state (tickets 25 and 31; artboard 5;
// ARCHITECTURE.md §10.2, D20). For every signed-in user. The server loads the
// parcels; the client filters them by ministry, summarises them with
// summariseStateTable, and searches, hides and sorts the states as the URL
// changes.

export default async function StatesPage() {
  // Signed-in, active accounts only (§10.6). Always first.
  await requireUser();
  // Read the database per request, never at build time (§10.1).
  await connection();
  const [parcels, figureRows, text] = await Promise.all([getParcels(), getFigureRows(), getSiteText()]);
  // The learning figures' rows and notes are edited in the app from ticket 40.
  const figures = figuresFrom(figureRows);
  // Only the fields the summary needs are sent to the browser.
  const rows: StateSummaryParcel[] = parcels.map(({ id, state, district, ministry, utilisation, areaHa }) => ({
    id,
    state,
    district,
    ministry,
    utilisation,
    areaHa,
  }));

  return (
    <Main>
      <PageHeader
        breadcrumb={[{ label: "Portfolio" }, { label: "By state" }]}
        title="Idle and underutilised land by state"
        intro={
          <>
            Compare the 13 states and 3 federal territories. Select a number to see those parcels in the register.
            Calculated from the {describeParcels(parcels)}; figures are indicative.
          </>
        }
      />
      <Suspense>
        <IdleByState parcels={rows} ministries={distinctValues(parcels, "ministry")} />
      </Suspense>
      {/* Ticket 33 (D24): outside the filtered island, so the filters never change it. */}
      <KlIdleFigureCard figure={figures.kl} note={text["figure.kl.note"]} />
      {/* Ticket 34 (D24): the PTP figure by state, also outside the filtered island. */}
      <PtpIdleFigureCard figure={figures.ptp} note={text["figure.ptp.note"]} />
    </Main>
  );
}
