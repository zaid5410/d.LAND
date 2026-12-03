import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumb, Main, Stepper } from "@/components/layout";
import { ButtonLink, Card, Pill, TableScroll } from "@/components/ui";
import { getParcel } from "@/lib/db/parcels";
import { ASSESSMENTS, CHECK_TONE, type Assessment } from "@/lib/mock-data";

export async function generateMetadata({ params }: PageProps<"/assessment/[id]">): Promise<Metadata> {
  const { id } = await params;
  return { title: `Decision matrix ${id}` };
}

export default async function AssessmentPage({ params }: PageProps<"/assessment/[id]">) {
  const { id } = await params;
  // Unknown parcel IDs show the not-found page (ARCHITECTURE.md §10.1).
  const parcel = await getParcel(id);
  if (!parcel) notFound();
  // Until ticket 16 builds this screen from the engine, the body is the
  // mockup's worked example, which exists for two parcels only.
  const a = ASSESSMENTS[parcel.id];
  if (!a) notFound();

  return (
    <>
      <Stepper
        states={a.blocked ? ["done", "done", "current", "hold", "todo", "todo"] : ["done", "done", "current", "current", "todo", "todo"]}
        holdLabel="on hold"
      />
      <Main>
        <Breadcrumb items={[{ label: "Land register", href: "/land" }, { label: a.id }, { label: "Decision matrix" }]} />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-3xl font-bold leading-tight tracking-tight text-navy">Decision matrix · {a.id}</h1>
            <p className="text-[15px] text-muted">{a.summary}</p>
          </div>
          {!a.blocked && <ButtonLink href={`/scenarios/${a.id}`} variant="secondary">Compare scenarios</ButtonLink>}
        </div>

        {a.blocked && (
          <div role="alert" className="flex items-start gap-3.5 rounded-[10px] border border-red-line bg-red-soft px-5 py-4 text-[#6e1414]">
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-px flex-none">
              <circle cx="12" cy="12" r="10" />
              <path d="m4.9 4.9 14.2 14.2" />
            </svg>
            <div className="flex flex-col gap-1 text-[15px]">
              <strong>The highest-rated option is blocked at Gate 1.</strong>
              <span>Affordable housing would total 85 on Gate 2, but the rights and encroachment check failed. A score cannot override Gate 1.</span>
            </div>
          </div>
        )}

        <Options a={a} />
        <Gate1 a={a} />
        {a.blocked ? <Gate2Blocked a={a} /> : <Gate2 a={a} />}
        <Gate3 a={a} />
        {a.blocked ? <SummaryBlocked /> : <SummaryFavourable id={a.id} />}
      </Main>
    </>
  );
}

function Options({ a }: { a: Assessment }) {
  return (
    <Card aria-labelledby="opt-h" className="flex flex-col gap-3.5 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="opt-h" className="text-lg font-bold text-navy">Candidate options</h2>
        <span className="text-[13px] text-subtle">Each option is assessed separately. Retain is the baseline.</span>
      </div>
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-3">
        {a.options.map((o) => (
          <li
            key={o.name}
            className={`flex flex-col gap-2.5 rounded-[10px] border p-3.5 ${
              o.highlight === "teal" ? "border-teal bg-[#f0f9f7]" : o.highlight === "red" ? "border-red-line bg-red-wash" : "border-line bg-white"
            }`}
          >
            <div className="flex flex-col gap-0.5">
              <span className="text-[15px] font-bold">{o.name}</span>
              <span className="text-[13px] text-muted">{o.detail}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Pill tone={o.gate1Tone}>Gate 1: {o.gate1}</Pill>
              <Pill tone={o.gate2Tone}>{o.gate2}</Pill>
            </div>
          </li>
        ))}
      </ul>
      <p className="text-[13px] text-subtle">
        Detail below is shown for <strong className="text-ink">{a.tabs[a.activeTab]}</strong>. Switching options is not functional in this mockup.
      </p>
    </Card>
  );
}

function Gate1({ a }: { a: Assessment }) {
  return (
    <Card aria-labelledby="g1-h" className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-5 pb-3 pt-5">
        <div className="flex flex-col gap-1">
          <h2 id="g1-h" className="text-lg font-bold text-navy">Gate 1 · Is the option permissible?</h2>
          <span className="text-[13px] text-subtle">{a.gate1.note}</span>
        </div>
        <Pill tone={a.gate1.tone} className="px-3.5 py-2 text-sm">{a.gate1.status}</Pill>
      </div>
      <TableScroll label="Gate 1 checks, scrolls sideways on small screens">
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <thead>
            <tr className="bg-canvas text-left text-body">
              <th scope="col" className="w-[22%] px-5 py-2.5 font-semibold">Check</th>
              <th scope="col" className="w-[16%] px-3 py-2.5 font-semibold">Status</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Reason</th>
              <th scope="col" className="w-[10%] px-5 py-2.5 font-semibold">Evidence</th>
            </tr>
          </thead>
          <tbody>
            {a.checks.map((c) => (
              <tr key={c.name} className={`border-t border-line-soft ${c.status === "Fail" ? "bg-red-wash" : ""}`}>
                <th scope="row" className="px-5 py-3 text-left font-semibold">{c.name}</th>
                <td className="px-3 py-3"><Pill tone={CHECK_TONE[c.status]}>{c.status}</Pill></td>
                <td className="px-3 py-3 text-body">{c.reason}</td>
                <td className="px-5 py-3">{c.ev}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </Card>
  );
}

function Gate2({ a }: { a: Assessment }) {
  return (
    <Card aria-labelledby="g2-h" className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-5 pb-3 pt-5">
        <div className="flex flex-col gap-1">
          <h2 id="g2-h" className="text-lg font-bold text-navy">Gate 2 · Is the option worthwhile and deliverable?</h2>
          <span className="text-[13px] text-subtle">Points = weight × rating ÷ 5. Weights are illustrative and unvalidated. Higher is always better.</span>
        </div>
        <div className="flex items-baseline gap-2.5">
          <span className="text-4xl font-bold text-navy">{a.score}</span>
          <span className="text-[15px] text-muted">/ 100</span>
          <Pill tone="navy" className="px-3 py-1 text-[13px]">High band</Pill>
        </div>
      </div>
      <TableScroll label="Gate 2 scorecard, scrolls sideways on small screens">
        <table className="w-full min-w-[820px] border-collapse text-sm">
          <thead>
            <tr className="bg-canvas text-left text-body">
              <th scope="col" className="w-[24%] px-5 py-2.5 font-semibold">Dimension</th>
              <th scope="col" className="w-[8%] px-3 py-2.5 text-right font-semibold">Weight</th>
              <th scope="col" className="w-[18%] px-3 py-2.5 font-semibold">Rating (0–5)</th>
              <th scope="col" className="w-[8%] px-3 py-2.5 text-right font-semibold">Points</th>
              <th scope="col" className="px-5 py-2.5 font-semibold">Rationale and evidence</th>
            </tr>
          </thead>
          <tbody>
            {a.ratings.map((r) => (
              <tr key={r.dim} className="border-t border-line-soft">
                <th scope="row" className="px-5 py-3 text-left font-semibold">{r.dim}</th>
                <td className="px-3 py-3 text-right tabular-nums">{r.weight}</td>
                <td className="px-3 py-3">
                  <div className="flex items-center gap-2">
                    <span className="min-w-[34px] font-bold">{r.rating} / 5</span>
                    <div aria-hidden="true" className="h-2 flex-1 overflow-hidden rounded bg-line-soft">
                      <div className="h-2 bg-teal" style={{ width: `${r.rating * 20}%` }} />
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3 text-right font-bold tabular-nums">{r.points}</td>
                <td className="px-5 py-3 text-body">{r.reason} <span className="text-teal">{r.ev}</span></td>
              </tr>
            ))}
            <tr className="border-t-2 border-line bg-[#f8fafc]">
              <th scope="row" className="px-5 py-3 text-left">Total</th>
              <td className="px-3 py-3 text-right">100%</td>
              <td className="px-3 py-3" />
              <td className="px-3 py-3 text-right font-bold">{a.score}</td>
              <td className="px-5 py-3 text-body">Bands: 75–100 high · 50–74 moderate · under 50 low (demonstration bands, not official thresholds)</td>
            </tr>
          </tbody>
        </table>
      </TableScroll>
      <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-line-soft px-5 py-4 text-sm text-body">
        <span>Compared with other options:</span>
        {a.comparison.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
    </Card>
  );
}

function Gate2Blocked({ a }: { a: Assessment }) {
  return (
    <Card aria-labelledby="g2-h" className="flex flex-col gap-3.5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-col gap-1">
          <h2 id="g2-h" className="text-lg font-bold text-navy">Gate 2 · Not assessed</h2>
          <span className="text-[13px] text-subtle">Ratings on file are shown for transparency only. No score is calculated for a restricted option.</span>
        </div>
        <Pill tone="neutral" className="px-3 py-1.5 text-[13px]">Blocked at Gate 1</Pill>
      </div>
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2.5">
        {a.ratings.map((r) => (
          <li key={r.dim} className="flex flex-col gap-1 rounded-lg border border-dashed border-field p-3 text-muted">
            <span className="text-[13px] font-semibold">{r.dim}</span>
            <span className="text-sm">Rating on file: {r.rating} / 5</span>
          </li>
        ))}
      </ul>
      <p className="rounded-lg bg-canvas px-3 py-2.5 text-sm text-body">
        These ratings would total <strong>85 (high)</strong>. That figure is withheld from ranking because Gate 1 failed.
      </p>
    </Card>
  );
}

function Gate3({ a }: { a: Assessment }) {
  const g = a.gate3;
  const item = "text-xs font-semibold text-subtle";
  return (
    <Card aria-labelledby="g3-h" className="flex flex-col gap-4 p-5">
      <div className="flex flex-col gap-1">
        <h2 id="g3-h" className="text-lg font-bold text-navy">{g.title}</h2>
        <span className="text-[13px] text-subtle">{g.note}</span>
      </div>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-x-6 gap-y-4 text-sm">
        <div><dt className={item}>Lead agency</dt><dd className="mt-1 font-semibold">{g.lead}</dd></div>
        <div><dt className={item}>Consulted agencies</dt><dd className="mt-1">{g.consulted}</dd></div>
        <div><dt className={item}>Approval status (simulated)</dt><dd className="mt-1"><Pill tone={g.statusTone}>{g.status}</Pill></dd></div>
        <div>
          <dt className={item}>{g.approvalsLabel}</dt>
          <dd className="mt-1">
            <ul className="flex list-disc flex-col gap-1 pl-[18px]">
              {g.approvals.map((x) => <li key={x}>{x}</li>)}
            </ul>
          </dd>
        </div>
        <div><dt className={item}>Next action</dt><dd className="mt-1">{g.next}</dd></div>
        <div><dt className={item}>Review date</dt><dd className="mt-1">{g.review}</dd></div>
      </dl>
    </Card>
  );
}

function List({ title, items, dark }: { title: string; items: string[]; dark?: boolean }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className={`text-[15px] font-bold ${dark ? "text-teal-mist" : "text-navy"}`}>{title}</h3>
      <ul className={`list-disc pl-[18px] ${dark ? "text-line-soft" : "text-body"}`}>
        {items.map((x) => <li key={x}>{x}</li>)}
      </ul>
    </div>
  );
}

function SummaryFavourable({ id }: { id: string }) {
  return (
    <section aria-labelledby="sum-h" className="flex flex-col gap-[18px] rounded-[10px] bg-navy p-6 text-white">
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-bold uppercase tracking-wider text-teal-mist">Decision summary</span>
        <h2 id="sum-h" className="text-2xl font-bold">Suggested for review: Repurpose as a community hub</h2>
        <p className="text-[15px] text-[#d5deeb]">Highest complete Gate 2 score among eligible options (79, high). Not an approval.</p>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-5 text-sm leading-relaxed">
        <List dark title="Rationale" items={["All six Gate 1 checks pass or do not apply, with evidence.", "Scores 30 points above retain (baseline) and 18 above lease / shared use.", "Consider disposal is restricted by a title condition.", "No tie, low-score or trade-off flags."]} />
        <List dark title="Uncertainties" items={["Running cost of RM 120,000 a year is modelled.", "Capital funding is unconfirmed.", "Demand study is a single synthetic survey."]} />
        <List dark title="Review triggers" items={["Funding not confirmed by 31 Mar 2027.", "Change in flood exposure.", "Change in local service demand."]} />
      </div>
      <p className="rounded-lg bg-navy-2 px-3 py-2.5 text-[13px] text-line-soft">
        Advisory only. This suggestion authorises nothing. Decisions rest with the agencies named in Gate 3.
      </p>
      <div className="flex flex-wrap gap-2.5">
        <ButtonLink href={`/scenarios/${id}`} variant="light">Compare scenarios</ButtonLink>
        <ButtonLink href="/actions">Record next action</ButtonLink>
      </div>
    </section>
  );
}

function SummaryBlocked() {
  return (
    <section aria-labelledby="sum-h" className="flex flex-col gap-[18px] rounded-[10px] border-2 border-navy bg-white p-6">
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-bold uppercase tracking-wider text-subtle">Decision summary</span>
        <h2 id="sum-h" className="text-2xl font-bold text-navy">Further review: no option can be suggested yet</h2>
        <div className="flex flex-wrap gap-1.5">
          <Pill tone="fail">Blocked at Gate 1</Pill>
          <Pill tone="warn">Verification required</Pill>
          <Pill tone="info">Low score</Pill>
        </div>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-5 text-sm leading-relaxed">
        <List title="Blocking checks" items={["Affordable housing: rights and encroachment failed.", "Affordable housing: environmental check unknown.", "Lease / shared use: encroachment on the garden plot unknown."]} />
        <List title="Why not retain?" items={["Retain is the only eligible option, but it scores 44 (low).", "Low scores go to further review, not automatic retention."]} />
        <List title="Review triggers" items={["Occupancy and rights study completed.", "Slope survey received.", "Review date 30 Jun 2027."]} />
      </div>
      <p className="rounded-lg bg-canvas px-3 py-2.5 text-[13px] text-body">
        Advisory only. No irreversible action may be based on scores. Occupants’ rights must be resolved through the proper legal process.
      </p>
      <div className="flex flex-wrap gap-2.5">
        <ButtonLink href="/actions">Record next action</ButtonLink>
        <ButtonLink href="/land" variant="secondary">Back to register</ButtonLink>
      </div>
    </section>
  );
}
