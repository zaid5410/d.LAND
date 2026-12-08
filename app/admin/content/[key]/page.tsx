import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ContentEditor, type ContentHistoryRow, type FigureFormRow } from "@/components/admin/content-editor";
import { Main, PageHeader } from "@/components/layout";
import { ButtonLink, Callout } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { isSiteTextKey, SITE_TEXT } from "@/lib/config/site-text";
import { getContentForEdit, type ContentChange } from "@/lib/db/content-edits";
import { FIGURES, isFigureId, rowLabel } from "@/lib/figures";
import { formatTimestamp } from "@/lib/format";

// Edit one text or learning figure (ticket 40; ARCHITECTURE.md §10.8, D28):
// its form, version, last editor, history and Undo for the latest change.
// Administrators only: a signed-in non-admin gets the not-found page
// (requireAdmin()), and so does a key that is not on the fixed list. Changes
// go through the Server Actions in ./actions.ts, which check again, write in
// one transaction with the version check, and refresh this page.

/** The key from the URL. Keys are plain ASCII, so a malformed escape cannot be one: it is left as it is and then not found. */
function keyFrom(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function labelOf(key: string): string | null {
  if (isSiteTextKey(key)) return SITE_TEXT[key].label;
  if (isFigureId(key)) return FIGURES[key].label;
  return null;
}

export async function generateMetadata({ params }: PageProps<"/admin/content/[key]">): Promise<Metadata> {
  const { key } = await params;
  return { title: `Edit: ${labelOf(keyFrom(key)) ?? "content"}` };
}

const EVENT_LABELS = { update: "Edit", undo: "Undo" } as const;

function historyRow(change: ContentChange): ContentHistoryRow {
  const when = formatTimestamp(change.changedAt, true);
  return {
    id: change.id,
    label: EVENT_LABELS[change.event],
    summary: change.summary,
    meta: change.changedBy === null ? `Changed ${when}, editor not recorded` : `Changed by ${change.changedBy}, ${when}`,
  };
}

export default async function EditContentPage({ params }: PageProps<"/admin/content/[key]">) {
  // Signed-in, active administrators only (§10.6). Always first.
  await requireAdmin();
  // Read the database per request, never at build time (§10.1).
  await connection();
  const key = keyFrom((await params).key);
  const label = labelOf(key);
  if (label === null) notFound();
  const data = await getContentForEdit(key);
  if (!data) notFound();

  const lastChange =
    data.updatedAt === null
      ? "Not changed since the data was seeded."
      : `Last changed ${data.updatedBy === null ? "" : `by ${data.updatedBy}, `}${formatTimestamp(data.updatedAt, true)}${data.updatedBy === null ? ", editor not recorded" : ""}.`;

  let target;
  let where: { text: string; href: string };
  if (isSiteTextKey(key)) {
    const rule = SITE_TEXT[key];
    const shape =
      rule.shape.kind === "sentence"
        ? `One paragraph, at most ${rule.shape.maxChars} characters.`
        : `One point per line: at most ${rule.shape.maxLines} points of at most ${rule.shape.maxChars} characters each.`;
    const learning = rule.learningOnly
      ? " It must say “for learning purposes only” or “for learning only”, and may use “official” only in “not for official use”."
      : "";
    target = {
      kind: "text" as const,
      key,
      label,
      value: data.text ?? rule.defaultValue,
      multiline: rule.shape.kind === "lines",
      hint: `Shown on ${rule.shownOn}. Plain text only, without HTML or Markdown, and without the words d.LAND never uses (§11): the check names any it finds.${learning}`,
      limit: shape,
    };
    where = { text: rule.shownOn, href: rule.href };
  } else if (isFigureId(key)) {
    const info = FIGURES[key];
    const rows: FigureFormRow[] = (data.rows ?? []).map((r) => ({
      ...r,
      label: rowLabel(key, r.key),
      areaText: r.area.toFixed(info.places).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""),
    }));
    target = { kind: "figure" as const, key, label, rows, unit: info.unit, rowName: info.rowName };
    where = { text: `the ${info.label}, on By state and the Overview`, href: info.href };
  } else {
    notFound();
  }

  return (
    <Main>
      <PageHeader
        breadcrumb={[{ label: "Administration" }, { label: "Content", href: "/admin/content" }, { label }]}
        title={`Edit · ${label}`}
        intro={`Shown on ${where.text}. Every save passes the wording checks first; every change is kept in the history below with who made it, and the latest change can be undone.`}
        meta={
          <>
            Version <span data-testid="content-version">{data.version}</span> · {lastChange}
          </>
        }
        action={
          <ButtonLink href={where.href} variant="secondary">
            See it on its page
          </ButtonLink>
        }
      />
      <Callout tone="advisory" title="Synthetic, estimated or invented content only">
        Until the owner decides how real data may be held (decision D26), never enter real land records, lot details or figures from a
        source that is not already shown. Everyone sees a saved change straight away.
      </Callout>
      <ContentEditor target={target} version={data.version} history={data.history.map(historyRow)} moreHistory={data.moreHistory} />
    </Main>
  );
}
