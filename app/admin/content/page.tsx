import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Main, PageHeader } from "@/components/layout";
import { Card, TableScroll } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { SITE_TEXT, SITE_TEXT_KEYS } from "@/lib/config/site-text";
import { getContentList, getFigureRows, getSiteText } from "@/lib/db/content-edits";
import { FIGURE_IDS, FIGURES, rowHectares } from "@/lib/figures";
import { formatHectares, formatTimestamp } from "@/lib/format";

export const metadata: Metadata = { title: "Content" };

// The editable content (ticket 40; ARCHITECTURE.md §10.8, D28): the five
// texts and the two learning figures, each with its current value, version
// and last change, linking to its form. Administrators only: a signed-in
// non-admin gets the not-found page (requireAdmin()). The banner's first
// sentence and everything about scoring are not listed: they stay in code.

/** The first `max` characters of a text, on one line. */
function preview(text: string, max = 140): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

interface Row {
  key: string;
  label: string;
  value: string;
  version: number;
  changed: string;
}

const td = "px-3 py-3";

export default async function AdminContentPage() {
  // Signed-in, active administrators only (§10.6). Always first.
  await requireAdmin();
  // Read the database per request, never at build time (§10.1).
  await connection();
  const [text, figureRows, meta] = await Promise.all([getSiteText(), getFigureRows(), getContentList()]);

  const changed = (key: keyof typeof meta) => {
    const m = meta[key];
    if (m.updatedAt === null) return "Not changed since the data was seeded";
    return `${m.updatedBy ?? "Editor not recorded"}, ${formatTimestamp(m.updatedAt, true)}`;
  };
  const rows: Row[] = [
    ...SITE_TEXT_KEYS.map((key) => ({
      key,
      label: SITE_TEXT[key].label,
      value: preview(text[key]),
      version: meta[key].version,
      changed: changed(key),
    })),
    ...FIGURE_IDS.map((figure) => {
      const figureRowsOf = figureRows[figure];
      const lots = figureRowsOf.reduce((sum, r) => sum + r.lots, 0);
      const ha = figureRowsOf.reduce((sum, r) => sum + rowHectares(figure, r.area), 0);
      return {
        key: figure,
        label: FIGURES[figure].label,
        value: `${figureRowsOf.length} rows: ${lots} lots, ${formatHectares(ha, 2)}`,
        version: meta[figure].version,
        changed: changed(figure),
      };
    }),
  ];

  return (
    <Main>
      <PageHeader
        breadcrumb={[{ label: "Administration" }, { label: "Content" }]}
        title="Content"
        intro="Change the banner's second sentence, the learning figures' notes and areas, and the Method page's points. Every save passes the wording checks, and every change can be undone from its page. The banner's first sentence and everything about scoring stay fixed in code."
      />
      <Card aria-label="Editable content" className="overflow-hidden">
        <TableScroll label="Content table, scrolls sideways on small screens">
          <table className="w-full min-w-[760px] border-collapse text-sm" data-testid="content-list">
            <caption className="px-4 py-3.5 text-left text-[13px] text-muted">
              {SITE_TEXT_KEYS.length} texts and {FIGURE_IDS.length} learning figures
            </caption>
            <thead>
              <tr className="bg-canvas text-left text-body">
                <th scope="col" className="px-4 py-2.5 font-semibold">
                  Content
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Current value
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                  Version
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Last changed
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className="border-t border-line-soft align-top" data-testid="content-row">
                  <th scope="row" className="px-4 py-3 text-left font-semibold">
                    <Link href={`/admin/content/${row.key}`}>{row.label}</Link>
                  </th>
                  <td className={`${td} text-body`}>{row.value}</td>
                  <td className={`${td} text-right tabular-nums`}>{row.version}</td>
                  <td className={`${td} text-body`}>{row.changed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Card>
    </Main>
  );
}
