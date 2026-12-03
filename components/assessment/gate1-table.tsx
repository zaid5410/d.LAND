import { Card, Pill, TableScroll } from "@/components/ui";
import { CHECK_STATUS_LABELS, type OptionView } from "@/lib/assessment";
import { EvidenceLinks } from "./evidence-links";
import { CHECK_TONE, GATE1_TONE } from "./tones";

/** Gate 1 for one option: its status and every check with its evidence (§8.2). */
export function Gate1Table({ parcelId, option }: { parcelId: string; option: OptionView }) {
  const g = option.gate1;
  return (
    <Card aria-labelledby={`g1-h-${option.id}`} className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-5 pb-3 pt-5">
        <div className="flex flex-col gap-1">
          <h2 id={`g1-h-${option.id}`} className="text-lg font-bold text-navy">
            Gate 1 · Is the option permissible?
          </h2>
          <span className="text-[13px] text-subtle">{g.note}</span>
        </div>
        <Pill tone={GATE1_TONE[g.status]} className="whitespace-normal px-3.5 py-2 text-sm">
          {g.label}
        </Pill>
      </div>
      {g.checks.length === 0 ? (
        <p className="border-t border-line-soft px-5 py-4 text-sm text-body">No Gate 1 checks recorded for this option.</p>
      ) : (
        <TableScroll label={`Gate 1 checks for ${option.label}, scrolls sideways on small screens`}>
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <caption className="sr-only">Gate 1 checks for {option.label}, with status, reason and evidence</caption>
            <thead>
              <tr className="bg-canvas text-left text-body">
                <th scope="col" className="w-[22%] px-5 py-2.5 font-semibold">Check</th>
                <th scope="col" className="w-[16%] px-3 py-2.5 font-semibold">Status</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">Reason</th>
                <th scope="col" className="w-[12%] px-5 py-2.5 font-semibold">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {g.checks.map((c, i) => (
                <tr key={`${c.criterion}-${i}`} className={`border-t border-line-soft ${c.status === "fail" ? "bg-red-wash" : ""}`}>
                  <th scope="row" className="px-5 py-3 text-left font-semibold">{c.criterion}</th>
                  <td className="px-3 py-3">
                    <Pill tone={CHECK_TONE[c.status]}>{CHECK_STATUS_LABELS[c.status]}</Pill>
                  </td>
                  <td className="px-3 py-3 text-body">{c.reason}</td>
                  <td className="px-5 py-3">
                    <EvidenceLinks parcelId={parcelId} evidence={c.evidence} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </Card>
  );
}
