import Link from "next/link";
import { Button, ButtonLink, Card, Field, inputClass, Pill, Select, TableScroll } from "@/components/ui";
import { formatTimestamp } from "@/lib/format";
import {
  BY_NONE,
  CHANGE_KIND_LABELS,
  CHANGE_KIND_TAGS,
  CHANGE_KINDS,
  CHANGES_PATH,
  changeEventLabel,
  changesFilterHref,
  changeTarget,
  type ChangeEditors,
  type ChangesFilters,
  type RecentChange,
} from "@/lib/recent-changes";

// The parts of /admin/changes (ticket 41; ARCHITECTURE.md §10.7). Server
// components only: the filters are a plain GET form and the pages are links,
// so everything works without JavaScript and every view can be bookmarked (D3).

export const EDITOR_NOT_RECORDED = "Editor not recorded";

/** The filter form. Apply sends the filters in the URL and goes back to page 1. */
export function ChangesFilterForm({ filters, editors }: { filters: ChangesFilters; editors: ChangeEditors }) {
  const knownPerson = filters.by === null || filters.by === BY_NONE || editors.editors.some((e) => e.id === filters.by);
  return (
    <Card aria-labelledby="changes-filters-heading" className="p-4 sm:p-5">
      <form method="get" action={CHANGES_PATH} className="flex flex-col gap-3.5" data-testid="changes-filters">
        <h2 id="changes-filters-heading" className="text-h3 font-semibold text-navy">
          Filter the changes
        </h2>
        <div className="flex flex-col gap-3.5 sm:flex-row sm:flex-wrap sm:items-end">
          <Select id="changes-kind" name="kind" label="Kind" defaultValue={filters.kind ?? ""} active={filters.kind !== null} className="sm:flex-[1_1_170px]">
            <option value="">All kinds</option>
            {CHANGE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {CHANGE_KIND_LABELS[kind]}
              </option>
            ))}
          </Select>
          <Select id="changes-by" name="by" label="Person" defaultValue={filters.by ?? ""} active={filters.by !== null} className="sm:flex-[1_1_200px]">
            <option value="">Everyone</option>
            {editors.editors.map((editor) => (
              <option key={editor.id} value={editor.id}>
                {editor.label}
              </option>
            ))}
            {(editors.unrecorded || filters.by === BY_NONE) && <option value={BY_NONE}>{EDITOR_NOT_RECORDED}</option>}
            {!knownPerson && filters.by !== null && <option value={filters.by}>A person with no changes</option>}
          </Select>
          <Field id="changes-from" label="From" className="sm:flex-[1_1_150px]">
            <input id="changes-from" name="from" type="date" defaultValue={filters.from ?? ""} className={inputClass({ active: filters.from !== null })} />
          </Field>
          <Field id="changes-to" label="To" className="sm:flex-[1_1_150px]">
            <input id="changes-to" name="to" type="date" defaultValue={filters.to ?? ""} className={inputClass({ active: filters.to !== null })} />
          </Field>
        </div>
        <p className="text-[13px] text-muted">Dates are days in Malaysian time, and include both the From and the To day.</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit">Apply</Button>
          <ButtonLink href={CHANGES_PATH} variant="secondary">
            Clear filters
          </ButtonLink>
        </div>
      </form>
    </Card>
  );
}

function who(entry: RecentChange): string {
  return entry.changedBy ?? EDITOR_NOT_RECORDED;
}

function when(entry: RecentChange): string {
  return formatTimestamp(entry.changedAt, true);
}

function TargetLink({ entry }: { entry: RecentChange }) {
  const target = changeTarget(entry);
  return target.href === null ? (
    <span className="font-semibold text-ink">{target.label}</span>
  ) : (
    <Link href={target.href} className="font-semibold text-teal underline underline-offset-2 hover:text-teal-hover">
      {target.label}
    </Link>
  );
}

function KindTags({ entry }: { entry: RecentChange }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      <Pill tone="navy">{CHANGE_KIND_TAGS[entry.kind]}</Pill>
      <Pill tone="neutral">{changeEventLabel(entry.kind, entry.event)}</Pill>
    </span>
  );
}

/** "and 3 estimated lots re-shared", with each lot's change in a disclosure. */
function FoldedLots({ entry }: { entry: RecentChange }) {
  if (entry.lots.length === 0) return null;
  const n = entry.lots.length;
  return (
    <details className="mt-1.5" data-testid="folded-lots">
      <summary className="min-h-11 cursor-pointer py-2.5 text-[13px] font-semibold text-teal underline underline-offset-2">
        and {n} estimated {n === 1 ? "lot" : "lots"} re-shared
      </summary>
      <ul className="flex flex-col gap-1.5 border-l-2 border-line pl-3 text-[13px] text-body">
        {entry.lots.map((lot) => (
          <li key={lot.key} className="break-words">
            <TargetLink entry={lot} />: {lot.summary}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The entries as a table (from 640 px) and as cards (below). */
export function ChangesList({ entries, caption }: { entries: readonly RecentChange[]; caption: string }) {
  return (
    <>
      <Card aria-label="Changes table" className="hidden overflow-hidden sm:block">
        <TableScroll label="Changes table, scrolls sideways on small screens">
          <table className="w-full min-w-[860px] border-collapse text-sm" data-testid="changes-table">
            <caption className="px-4 py-3.5 text-left text-[13px] text-muted">{caption}</caption>
            <thead>
              <tr className="bg-canvas text-left text-body">
                <th scope="col" className="px-4 py-2.5 font-semibold">
                  When
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Who
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Kind
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  What
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Change
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.key} className="border-t border-line align-top" data-testid="change-row" data-kind={entry.kind}>
                  <td className="whitespace-nowrap px-4 py-3 text-body">{when(entry)}</td>
                  <td className="px-3 py-3 text-body">{who(entry)}</td>
                  <td className="px-3 py-3">
                    <KindTags entry={entry} />
                  </td>
                  <td className="px-3 py-3">
                    <TargetLink entry={entry} />
                  </td>
                  <td className="max-w-[420px] break-words px-3 py-3 text-body">
                    {entry.summary}
                    <FoldedLots entry={entry} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Card>
      <ol className="flex flex-col gap-3 sm:hidden" aria-label={caption} data-testid="changes-cards">
        {entries.map((entry) => (
          <li key={entry.key} data-testid="change-card" data-kind={entry.kind}>
            <Card className="flex flex-col gap-2 p-4">
              <KindTags entry={entry} />
              <p className="text-[15px]">
                <TargetLink entry={entry} />
              </p>
              <p className="break-words text-[15px] text-body">{entry.summary}</p>
              <FoldedLots entry={entry} />
              <p className="text-[13px] text-muted">
                {who(entry)}, {when(entry)}
              </p>
            </Card>
          </li>
        ))}
      </ol>
    </>
  );
}

/** Previous and Next, keeping the filters. */
export function ChangesPager({ filters, pages }: { filters: ChangesFilters; pages: number }) {
  if (pages <= 1 && filters.page <= 1) return null;
  const previous = filters.page > 1 ? changesFilterHref(filters, { page: Math.min(filters.page - 1, pages) }) : null;
  const next = filters.page < pages ? changesFilterHref(filters, { page: filters.page + 1 }) : null;
  return (
    <nav aria-label="Pages of changes" className="flex flex-wrap items-center justify-between gap-3" data-testid="changes-pager">
      {previous ? (
        <ButtonLink href={previous} variant="secondary" size="sm">
          Previous page
        </ButtonLink>
      ) : (
        <span />
      )}
      <span className="text-[13px] text-muted">
        Page {Math.min(filters.page, pages)} of {pages}
      </span>
      {next ? (
        <ButtonLink href={next} variant="secondary" size="sm">
          Next page
        </ButtonLink>
      ) : (
        <span />
      )}
    </nav>
  );
}
