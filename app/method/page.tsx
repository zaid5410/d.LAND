import type { Metadata } from "next";
import { connection } from "next/server";
import { Main, PageHeader } from "@/components/layout";
import { Card, Pill, TableScroll } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { SCORING_CONFIG } from "@/lib/config/scoring";
import { getFigureRows, getSiteText } from "@/lib/db/content-edits";
import { figuresFrom } from "@/lib/figures";
import { buildMethodView, type Term } from "@/lib/method";

export const metadata: Metadata = { title: "Method and limits" };

// No parcel data is read (ARCHITECTURE.md §10.1): every number about scoring
// comes from SCORING_CONFIG through buildMethodView, so the page follows the
// code and cannot be edited. From ticket 40 (D28) the "Data and provenance"
// and "Human oversight and limits" points, and the learning figures behind
// two of them, are read from the database per request, so the page checks the
// session first (§10.6). Every text is rendered as plain text.

const BAND_TONES = { high: "navy", moderate: "info", low: "neutral" } as const;

function Terms({ title, items }: { title: string; items: Term[] }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-[15px] font-bold">{title}</h3>
      <dl className="flex flex-col gap-2 text-sm">
        {items.map(({ term, description }) => (
          <div key={term}>
            <dt className="inline font-semibold">{term}</dt> <dd className="inline text-body">· {description}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Bullets({ items }: { items: readonly string[] }) {
  return (
    <ul className="list-disc pl-[18px] text-sm leading-relaxed text-body">
      {/* Points are edited in the app, so two may be the same: key by position. */}
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  );
}

export default async function MethodPage() {
  // Signed-in, active accounts only (§10.6).
  await requireUser();
  // Read the database per request, never at build time (§10.1).
  await connection();
  const [text, figureRows] = await Promise.all([getSiteText(), getFigureRows()]);
  const figures = figuresFrom(figureRows);
  const view = buildMethodView(SCORING_CONFIG, {
    sources: text["method.sources"],
    limits: text["method.limits"],
    klFigure: figures.kl,
    ptpFigure: figures.ptp,
  });
  return (
    <Main>
      <PageHeader
        breadcrumb={[{ label: "Reference" }, { label: "Method and limits" }]}
        title="Method and limitations"
        intro="How d.LAND assesses each option, where its data comes from, and what it cannot do."
      />
      <div className="flex max-w-[820px] flex-col gap-2">
        <p className="text-base leading-relaxed text-body">
          d.LAND tests a governance and decision-making concept for idle and underutilised federal land. It is not a land
          register, a valuation tool or an approval system. Every suggestion is advisory and needs human review.
        </p>
      </div>

      <Card aria-labelledby="tax-h" className="flex flex-col gap-4 p-5">
        <h2 id="tax-h" className="text-xl font-bold text-navy">Taxonomy</h2>
        <p className="text-sm text-muted">
          Proposed demonstration categories, not an official taxonomy. What a parcel is used for today is kept separate from what is suggested for it.
        </p>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] gap-5">
          <Terms title="Observed utilisation (fact)" items={view.utilisation} />
          <Terms title="Suggested pathway (advisory output)" items={view.pathways} />
        </div>
      </Card>

      <Card aria-labelledby="gates-h" className="flex flex-col gap-4 p-5">
        <h2 id="gates-h" className="text-xl font-bold text-navy">Three gates, applied to each option</h2>
        <ol className="flex flex-wrap items-stretch gap-3">
          {view.gates.map((g, i) => (
            <li key={g.name} className="contents">
              {i > 0 && (
                <span aria-hidden="true" className="flex items-center text-unknown">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg>
                </span>
              )}
              <div className="flex flex-[1_1_280px] flex-col gap-2 rounded-card border border-line p-4">
                <span className="text-xs font-bold uppercase tracking-wider text-teal-ink">{g.name}</span>
                <strong className="text-base">{g.question}</strong>
                <span className="text-sm leading-relaxed text-body">{g.description}</span>
              </div>
            </li>
          ))}
        </ol>
      </Card>

      <div className="flex flex-wrap items-start gap-6">
        <Card aria-labelledby="w-h" className="min-w-0 flex-[3_1_480px] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 pb-2.5 pt-5">
            <h2 id="w-h" className="text-xl font-bold text-navy">Gate 2 weights</h2>
            <Pill tone="unknown">
              Version <span data-testid="scoring-version">{view.version}</span> · {view.status}
            </Pill>
          </div>
          <table aria-labelledby="w-h" className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-canvas text-left text-body">
                <th scope="col" className="px-5 py-2.5 font-semibold">Dimension</th>
                <th scope="col" className="px-5 py-2.5 text-right font-semibold">Weight</th>
              </tr>
            </thead>
            <tbody>
              {view.weights.map((w) => (
                <tr key={w.dimension} className="border-t border-line-soft">
                  <th scope="row" className="px-5 py-[11px] text-left font-medium">{w.label}</th>
                  <td className="px-5 py-[11px] text-right font-bold">{w.weight}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line-soft px-5 py-3.5 text-[13px] text-body">
            {view.formula}
          </p>
        </Card>

        <Card aria-labelledby="b-h" className="flex min-w-0 flex-[2_1_320px] flex-col gap-3 p-5">
          <h2 id="b-h" className="text-xl font-bold text-navy">Bands and rules</h2>
          <ul className="flex flex-col gap-2 text-sm">
            {view.bands.map((b) => (
              <li key={b.band} className="flex items-center gap-2.5">
                <Pill tone={BAND_TONES[b.band]} className="min-w-[72px] text-center">{b.label}</Pill>
                {b.range}
              </li>
            ))}
          </ul>
          <Bullets items={view.rules} />
        </Card>
      </div>

      <Card aria-labelledby="scr-h" className="flex flex-col gap-4 p-5" data-testid="screening-method">
        <h2 id="scr-h" className="text-xl font-bold text-navy">Carbon and climate screening</h2>
        <p className="text-sm leading-relaxed text-body">{view.screening.intro}</p>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] gap-5">
          <Terms title="The seven conditions" items={view.screening.conditions} />
          <Terms title="Levels of concern" items={view.screening.levels} />
        </div>
        <Bullets items={view.screening.notes} />
        <h3 className="border-t border-line-soft pt-4 text-[17px] font-bold text-navy">Likely emissions by option</h3>
        <p className="text-sm leading-relaxed text-body">{view.emissions.intro}</p>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] gap-5">
          <Terms title="The four sources" items={view.emissions.sources} />
          <Terms title="Three kinds of result" items={view.emissions.kinds} />
        </div>
        <Bullets items={view.emissions.notes} />
        <h3 className="border-t border-line-soft pt-4 text-[17px] font-bold text-navy">Green and interim use labels</h3>
        <p className="text-sm leading-relaxed text-body">{view.greenUse.intro}</p>
        <Terms title="The five labels" items={view.greenUse.labels} />
        <Bullets items={view.greenUse.notes} />
      </Card>

      <div className="flex flex-wrap items-start gap-6">
        <Card aria-labelledby="src-h" className="flex min-w-0 flex-[1_1_420px] flex-col gap-2.5 p-5">
          <h2 id="src-h" className="text-xl font-bold text-navy">Data and provenance</h2>
          <Bullets items={view.dataSources} />
        </Card>
        <Card aria-labelledby="lim-h" className="flex min-w-0 flex-[1_1_420px] flex-col gap-2.5 p-5">
          <h2 id="lim-h" className="text-xl font-bold text-navy">Human oversight and limits</h2>
          <Bullets items={view.limitations} />
        </Card>
      </div>

      <Card aria-labelledby="les-h" className="overflow-hidden">
        <div className="flex flex-col gap-1 px-5 pb-2.5 pt-5">
          <h2 id="les-h" className="text-xl font-bold text-navy">How CPS-SC lessons shaped the design</h2>
          <span className="text-[13px] text-muted">{view.sdgNote}</span>
        </div>
        <TableScroll label="Lessons table, scrolls sideways on small screens">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead>
              <tr className="bg-canvas text-left text-body">
                <th scope="col" className="w-[45%] px-5 py-2.5 font-semibold">Lesson</th>
                <th scope="col" className="px-5 py-2.5 font-semibold">Where it appears in d.LAND</th>
              </tr>
            </thead>
            <tbody>
              {view.lessons.map((l) => (
                <tr key={l.lesson} className="border-t border-line-soft align-top">
                  <th scope="row" className="px-5 py-[11px] text-left font-medium">{l.lesson}</th>
                  <td className="px-5 py-[11px] text-body">{l.whereItAppears}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Card>
    </Main>
  );
}
