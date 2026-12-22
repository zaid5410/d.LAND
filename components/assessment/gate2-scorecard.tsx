import { Callout, Card, Pill, TableScroll } from "@/components/ui";
import { BAND_LABELS, type ContributionRow, type OptionView } from "@/lib/assessment";
import { NOT_RECORDED } from "@/lib/format";
import { EvidenceLinks } from "./evidence-links";
import { BAND_TONE } from "./tones";

interface Props {
  parcelId: string;
  option: OptionView;
  /** The parcel's other options, for the "compared with" line. */
  others: readonly OptionView[];
  bandsText: string;
  /** The climate screening's coverage line (ticket 45), beside the sustainability rating it supports. */
  screeningCoverage: string;
}

/** Links the sustainability rating to the screening panel. It changes no rating, point or score. */
function ScreeningLink({ coverage }: { coverage: string }) {
  return (
    <span className="mt-1 block text-[13px] text-muted" data-testid="screening-link">
      <a href="#screening" className="inline-block min-h-6 leading-6 font-semibold text-teal-ink underline">
        Climate screening
      </a>
      : {coverage}
    </span>
  );
}

function Rating({ value }: { value: ContributionRow["rating"] }) {
  if (value === null) return <span className="font-semibold text-amber-ink">{NOT_RECORDED}</span>;
  return (
    <div className="flex items-center gap-2">
      <span className="min-w-[34px] font-bold">{value} / 5</span>
      <div aria-hidden="true" className="h-2 flex-1 overflow-hidden rounded bg-line-soft">
        <div className="h-2 bg-teal" style={{ width: `${value * 20}%` }} />
      </div>
    </div>
  );
}

/**
 * Gate 2 for one option (§8.3, D8): the scorecard with each dimension's
 * contribution, the missing dimensions of an incomplete option, or, for an
 * option blocked at Gate 1, its ratings on file with no score at all.
 */
export function Gate2Scorecard({ parcelId, option, others, bandsText, screeningCoverage }: Props) {
  const g = option.gate2;
  const headingId = `g2-h-${option.id}`;

  if (g.status === "not_assessed") {
    return (
      <Card aria-labelledby={headingId} className="flex flex-col gap-3.5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-col gap-1">
            <h2 id={headingId} className="text-lg font-bold text-navy">Gate 2 · Not assessed</h2>
            <span className="text-[13px] text-muted">
              Ratings on file are shown for transparency only. No score is calculated for an option blocked at Gate 1.
            </span>
          </div>
          <Pill tone="neutral" className="px-3 py-1.5 text-[13px]">Blocked at Gate 1</Pill>
        </div>
        <ul aria-label={`Ratings on file for ${option.label}`} className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2.5">
          {g.ratingsOnFile.map((r) => (
            <li key={r.dimension} className="flex flex-col gap-1 rounded-control border border-dashed border-field p-3 text-muted">
              <span className="text-[13px] font-semibold">{r.label}</span>
              <span className="text-sm">Rating on file: {r.rating === null ? NOT_RECORDED : `${r.rating} / 5`}</span>
              {r.dimension === "sustainability" && <ScreeningLink coverage={screeningCoverage} />}
            </li>
          ))}
        </ul>
      </Card>
    );
  }

  const complete = g.status === "complete";
  return (
    <Card aria-labelledby={headingId} className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-5 pb-3 pt-5">
        <div className="flex flex-col gap-1">
          <h2 id={headingId} className="text-lg font-bold text-navy">Gate 2 · Is the option worthwhile and deliverable?</h2>
          <span className="text-[13px] text-muted">
            Points = weight × rating ÷ 5. Weights are illustrative and unvalidated. Higher is always better.
          </span>
        </div>
        {complete ? (
          <div className="flex items-baseline gap-2.5">
            <span className="text-4xl font-bold text-navy">{g.score}</span>
            <span className="text-[15px] text-muted">/ 100</span>
            <Pill tone={BAND_TONE[g.band]} className="px-3 py-1 text-[13px]">{BAND_LABELS[g.band]} band</Pill>
          </div>
        ) : (
          <Pill tone="unknown" className="px-3 py-1.5 text-[13px]">Incomplete: not scored</Pill>
        )}
      </div>
      {!complete && (
        <Callout role={null} className="mx-5 mb-3">
          No rating recorded for {g.missing.join(", ")}. No partial total is shown until every dimension is rated.
        </Callout>
      )}
      <TableScroll label={`Gate 2 scorecard for ${option.label}, scrolls sideways on small screens`}>
        <table className="w-full min-w-[820px] border-collapse text-sm">
          <caption className="sr-only">Gate 2 scorecard for {option.label}: weight, rating, points and evidence per dimension</caption>
          <thead>
            <tr className="bg-canvas text-left text-body">
              <th scope="col" className="w-[20%] px-5 py-2.5 font-semibold">Dimension</th>
              <th scope="col" className="w-[8%] px-3 py-2.5 text-right font-semibold">Weight</th>
              <th scope="col" className="w-[18%] px-3 py-2.5 font-semibold">Rating (0–5)</th>
              <th scope="col" className="w-[10%] px-3 py-2.5 text-right font-semibold">Points</th>
              <th scope="col" className="px-5 py-2.5 font-semibold">Rationale and evidence</th>
            </tr>
          </thead>
          <tbody>
            {g.contributions.map((r) => (
              <tr key={r.dimension} className={`border-t border-line-soft ${r.rating === null ? "bg-amber-soft/40" : ""}`}>
                <th scope="row" className="px-5 py-3 text-left font-semibold">{r.label}</th>
                <td className="px-3 py-3 text-right tabular-nums">{r.weight}%</td>
                <td className="px-3 py-3">
                  <Rating value={r.rating} />
                </td>
                <td className="px-3 py-3 text-right font-bold tabular-nums">{r.points ?? "Not scored"}</td>
                <td className="px-5 py-3 text-body">
                  {r.reason} <EvidenceLinks parcelId={parcelId} evidence={r.evidence} />
                  {r.dimension === "sustainability" && <ScreeningLink coverage={screeningCoverage} />}
                </td>
              </tr>
            ))}
            <tr className="border-t-2 border-line bg-canvas">
              <th scope="row" className="px-5 py-3 text-left">Total</th>
              <td className="px-3 py-3 text-right">100%</td>
              <td className="px-3 py-3" />
              <td className="px-3 py-3 text-right font-bold">{complete ? g.score : "Not scored"}</td>
              <td className="px-5 py-3 text-body">Bands: {bandsText} (demonstration bands, not official thresholds)</td>
            </tr>
          </tbody>
        </table>
      </TableScroll>
      {others.length > 0 && (
        <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-line-soft px-5 py-4 text-sm text-body">
          <span>Compared with other options:</span>
          {others.map((o) => (
            <span key={o.id}>
              <strong>{o.label}</strong>{" "}
              {o.gate2.status === "not_assessed" ? "not assessed: blocked at Gate 1" : o.gate2.status === "incomplete" ? "incomplete: not scored" : o.gate2Summary}
            </span>
          ))}
        </div>
      )}
    </Card>
  );
}
