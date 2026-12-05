import Link from "next/link";
import { Callout, Card } from "@/components/ui";
import { formatDate, NOT_RECORDED } from "@/lib/format";
import type { OptionView } from "@/lib/assessment";

function List({ items, empty }: { items: readonly string[]; empty: string }) {
  if (items.length === 0) return <>{empty}</>;
  return (
    <ul className="flex list-disc flex-col gap-1 pl-[18px]">
      {items.map((x, i) => (
        <li key={`${x}-${i}`}>{x}</li>
      ))}
    </ul>
  );
}

/** Gate 3 for one option: responsibilities and the advisory notice (§8.6). */
export function Gate3Panel({ option }: { option: OptionView }) {
  const g = option.gate3;
  const item = "text-xs font-semibold text-muted";
  return (
    <Card aria-labelledby={`g3-h-${option.id}`} className="flex flex-col gap-4 p-5">
      <div className="flex flex-col gap-1">
        <h2 id={`g3-h-${option.id}`} className="text-lg font-bold text-navy">{g.heading}</h2>
        <span className="text-[13px] text-muted">{g.note}</span>
      </div>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-x-6 gap-y-4 text-sm">
        <div>
          <dt className={item}>Lead agency</dt>
          <dd className="mt-1 font-semibold">{g.leadAgency ?? NOT_RECORDED}</dd>
        </div>
        <div>
          <dt className={item}>Consulted agencies</dt>
          <dd className="mt-1">{g.consultedAgencies.length > 0 ? g.consultedAgencies.join(" · ") : "None recorded"}</dd>
        </div>
        <div>
          <dt className={item}>Approval status (simulated)</dt>
          <dd className="mt-1">
            Tracked in the <Link href="/actions">action tracker</Link>
          </dd>
        </div>
        {g.toResolve.length > 0 && (
          <div>
            <dt className={item}>To resolve first</dt>
            <dd className="mt-1">
              <List items={g.toResolve} empty="" />
            </dd>
          </div>
        )}
        <div>
          <dt className={item}>Required approvals</dt>
          <dd className="mt-1">
            <List items={g.requiredApprovals} empty="None recorded" />
          </dd>
        </div>
        <div>
          <dt className={item}>Next action</dt>
          <dd className="mt-1">{g.nextAction}</dd>
        </div>
        <div>
          <dt className={item}>Review date</dt>
          <dd className="mt-1">{formatDate(g.reviewDate)}</dd>
        </div>
      </dl>
      <Callout role={null} className="text-[13px]">
        {g.advisoryNotice}
      </Callout>
    </Card>
  );
}
