import Link from "next/link";
import { Field, inputCls } from "@/components/ui";
import { MINISTRIES, STATES } from "@/lib/mock-data";

interface Props {
  idPrefix: string;
  withSearch?: boolean;
  values?: { q?: string; state?: string; ministry?: string; utilisation?: string };
  countText: string;
  extra?: React.ReactNode;
}

/**
 * Mockup filter bar, used only by /land until ticket 15 moves it to the real
 * `components/register/filter-bar.tsx`. Its controls do not filter yet.
 */
export function FilterBar({ idPrefix, withSearch, values = {}, countText, extra }: Props) {
  const active = (v?: string) => (v ? `${inputCls} border-teal` : inputCls);
  return (
    <form
      aria-label="Filter parcels"
      className="flex flex-wrap items-end gap-4 rounded-[10px] border border-line bg-white px-5 py-4"
    >
      {withSearch && (
        <Field id={`${idPrefix}-q`} label="Search by ID, district or ministry" className="flex-[2_1_260px]">
          <input id={`${idPrefix}-q`} type="search" defaultValue={values.q} placeholder="e.g. Petaling or DL-SEL" className={active(values.q)} />
        </Field>
      )}
      <Field id={`${idPrefix}-state`} label="State" className="flex-[1_1_180px]">
        <select id={`${idPrefix}-state`} defaultValue={values.state ?? ""} className={active(values.state)}>
          <option value="">All states</option>
          {STATES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </Field>
      <Field id={`${idPrefix}-ministry`} label="Ministry" className="flex-[1_1_180px]">
        <select id={`${idPrefix}-ministry`} defaultValue={values.ministry ?? ""} className={active(values.ministry)}>
          <option value="">All ministries</option>
          {MINISTRIES.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </Field>
      <Field id={`${idPrefix}-util`} label="Observed utilisation" className="flex-[1_1_180px]">
        <select id={`${idPrefix}-util`} defaultValue={values.utilisation ?? ""} className={active(values.utilisation)}>
          <option value="">All</option>
          <option>Idle</option>
          <option>Underutilised</option>
          <option>Utilised</option>
          <option>Unknown</option>
        </select>
      </Field>
      <div className="flex min-h-11 items-center gap-4">
        <span className="text-sm text-muted">{countText}</span>
        {extra}
      </div>
    </form>
  );
}

export function ClearFiltersLink({ href }: { href: string }) {
  return (
    <Link href={href} className="text-sm font-semibold">
      Clear filters
    </Link>
  );
}
