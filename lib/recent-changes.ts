import { isSiteTextKey, SITE_TEXT } from "./config/site-text";
import { FIGURES, isFigureId } from "./figures";
import { DISPLAY_TIME_ZONE, formatDate } from "./format";
import { CHANGE_EVENT_LABELS, type ChangeEventName } from "./parcel-edit";
import { APPROVAL_STATUS_LABELS, isIsoDate } from "./validation";

// The Recent changes page (ticket 41; ARCHITECTURE.md §10.7, D27).
//
// Pure and browser-safe. One list of every change made in the app, from the
// two logs: `change_log` (parcels, figures and wording, tickets 37–40) and
// `action_history` (the action tracker, tickets 18 and 22). The page only
// reads; undo stays on each parcel's or content item's own page.
//
// Filters come from the URL (D3), so they are untrusted: anything not
// understood is dropped and named, and the page says so. It never errors.

// ---------------------------------------------------------------------------
// Kinds and filters
// ---------------------------------------------------------------------------

/**
 * What an entry is about. `action` is the action tracker (`action_history`);
 * the rest are `change_log` entries. `document` is ticket 42's. `report` is
 * ticket 43's: a parcel entry with the event `report`, listed apart from the
 * parcel's other entries.
 */
export type ChangeKind = "parcel" | "report" | "figure" | "site_text" | "document" | "action";

export const CHANGE_KINDS: readonly ChangeKind[] = Object.freeze(["parcel", "report", "figure", "site_text", "document", "action"] as const);

export const CHANGE_KIND_LABELS: Readonly<Record<ChangeKind, string>> = Object.freeze({
  parcel: "Parcels",
  report: "Land reports",
  figure: "Figures",
  site_text: "Wording",
  document: "Documents",
  action: "Action tracker",
});

/** The kind as one entry's tag: "Parcel", "Land report", "Figure", "Wording", "Document", "Action tracker". */
export const CHANGE_KIND_TAGS: Readonly<Record<ChangeKind, string>> = Object.freeze({
  parcel: "Parcel",
  report: "Land report",
  figure: "Figure",
  site_text: "Wording",
  document: "Document",
  action: "Action tracker",
});

/** Days in the date filters are Malaysian days, as every time is shown (lib/format.ts). */
export const CHANGES_TIME_ZONE = DISPLAY_TIME_ZONE;

/** Entries per page. */
export const CHANGES_PAGE_SIZE = 50;

/** The highest page number the URL may name; far beyond any real log, and keeps the offset a safe integer. */
export const CHANGES_PAGE_MAX = 100_000;

/** The `by` value for entries whose editor is not recorded (a deleted account, or saved before ticket 22). */
export const BY_NONE = "none";

export interface ChangesFilters {
  /** One kind, or null for all. */
  kind: ChangeKind | null;
  /** A user ID, BY_NONE, or null for everyone. */
  by: string | null;
  /** First day, a Malaysian calendar date (YYYY-MM-DD), or null. */
  from: string | null;
  /** Last day, included, or null. */
  to: string | null;
  /** From 1. */
  page: number;
}

export const NO_FILTERS: ChangesFilters = Object.freeze({ kind: null, by: null, from: null, to: null, page: 1 });

/** A filter the URL gave that could not be used. */
export type IgnoredFilter = "kind" | "by" | "from" | "to" | "dates" | "page";

export const IGNORED_FILTER_LABELS: Readonly<Record<IgnoredFilter, string>> = Object.freeze({
  kind: "Kind",
  by: "Person",
  from: "From",
  to: "To",
  dates: "From and To (From was after To)",
  page: "Page",
});

export interface ParsedChangesFilters {
  filters: ChangesFilters;
  /** What was dropped, in a fixed order. Empty when everything was understood. */
  ignored: IgnoredFilter[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One URL parameter as a string; a repeated one is not understood. Absent or empty is null. */
function single(value: string | string[] | undefined): string | null | false {
  if (value === undefined) return null;
  if (Array.isArray(value)) return false;
  return value === "" ? null : value;
}

function isKind(value: string): value is ChangeKind {
  return (CHANGE_KINDS as readonly string[]).includes(value);
}

/**
 * The page's filters from its URL parameters. An empty or absent parameter
 * means no filter. A value that is not understood (an unknown kind, a person
 * that is not a user ID or "none", a date that is not a real YYYY-MM-DD date,
 * a page that is not a whole number from 1, or a repeated parameter) is
 * dropped and listed in `ignored`. A From after To drops both.
 */
export function parseChangesFilters(params: Readonly<Record<string, string | string[] | undefined>>): ParsedChangesFilters {
  const ignored: IgnoredFilter[] = [];
  const filters: ChangesFilters = { ...NO_FILTERS };

  const kind = single(params.kind);
  if (kind === false || (kind !== null && !isKind(kind))) ignored.push("kind");
  else filters.kind = kind;

  const by = single(params.by);
  if (by === false || (by !== null && by !== BY_NONE && !UUID.test(by))) ignored.push("by");
  else filters.by = by === null || by === BY_NONE ? by : by.toLowerCase();

  const from = single(params.from);
  if (from === false || (from !== null && !isIsoDate(from))) ignored.push("from");
  else filters.from = from;

  const to = single(params.to);
  if (to === false || (to !== null && !isIsoDate(to))) ignored.push("to");
  else filters.to = to;

  // ISO dates compare as text.
  if (filters.from !== null && filters.to !== null && filters.from > filters.to) {
    filters.from = null;
    filters.to = null;
    ignored.push("dates");
  }

  const page = single(params.page);
  if (page === false || (page !== null && (!/^[1-9]\d{0,5}$/.test(page) || Number(page) > CHANGES_PAGE_MAX))) ignored.push("page");
  else if (page !== null) filters.page = Number(page);

  return { filters, ignored };
}

/** Whether any filter other than the page is set. */
export function hasFilters(filters: ChangesFilters): boolean {
  return filters.kind !== null || filters.by !== null || filters.from !== null || filters.to !== null;
}

export const CHANGES_PATH = "/admin/changes";

/**
 * The page's URL with `change` applied to `filters`. Changing any filter but
 * the page goes back to page 1; page 1 and unset filters are left out.
 */
export function changesFilterHref(filters: ChangesFilters, change: Partial<ChangesFilters> = {}): string {
  const next: ChangesFilters = { ...filters, ...change };
  const filterChanged = (Object.keys(change) as (keyof ChangesFilters)[]).some((key) => key !== "page");
  if (filterChanged && change.page === undefined) next.page = 1;
  const params = new URLSearchParams();
  if (next.kind !== null) params.set("kind", next.kind);
  if (next.by !== null) params.set("by", next.by);
  if (next.from !== null) params.set("from", next.from);
  if (next.to !== null) params.set("to", next.to);
  if (next.page > 1) params.set("page", String(next.page));
  const query = params.toString();
  return query ? `${CHANGES_PATH}?${query}` : CHANGES_PATH;
}

/** "Showing 51–100 of 132", "Showing 1 of 1", or null when there is nothing on the page. */
export function showingLabel(page: number, onPage: number, total: number): string | null {
  if (onPage === 0) return null;
  const first = (page - 1) * CHANGES_PAGE_SIZE + 1;
  const last = first + onPage - 1;
  return first === last ? `Showing ${first} of ${total}` : `Showing ${first}–${last} of ${total}`;
}

/** The number of pages for `total` entries; at least 1. */
export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / CHANGES_PAGE_SIZE));
}

// ---------------------------------------------------------------------------
// Action tracker summaries (action_history has no summary column)
// ---------------------------------------------------------------------------

export type ActionEventName = "update" | "reset";

export const ACTION_RESET_SUMMARY = "Action tracker reset: every saved row back to its default";
export const NO_CHANGE_RECORDED = "No change recorded";

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function statusText(value: unknown): string {
  return typeof value === "string" && Object.hasOwn(APPROVAL_STATUS_LABELS, value)
    ? APPROVAL_STATUS_LABELS[value as keyof typeof APPROVAL_STATUS_LABELS]
    : "Not recorded";
}

function dueText(value: unknown): string {
  return isIsoDate(value) ? formatDate(value) : "Not recorded";
}

/** Free-text fields: named when they change, never quoted. */
const FREE_TEXT_FIELDS = [
  ["nextAction", "Next action"],
  ["responsibleAgency", "Responsible agency"],
  ["reviewTrigger", "Review trigger"],
] as const;

/**
 * A summary of one `action_history` entry, built from its `before` and
 * `after`. The status and due date are shown with their labels; the free-text
 * fields are named, not quoted. A first save (no `before`) names the status
 * and due date it saved. A reset has no parcel and no snapshots.
 */
export function describeActionChange(event: ActionEventName, before: unknown, after: unknown): string {
  if (event === "reset") return ACTION_RESET_SUMMARY;
  const next = record(after);
  if (next === null) return NO_CHANGE_RECORDED;
  const previous = record(before);
  if (previous === null) {
    return `First edit saved: Status: ${statusText(next.approvalStatus)}; Due date: ${dueText(next.dueDate)}`;
  }
  const parts: string[] = [];
  const status = [statusText(previous.approvalStatus), statusText(next.approvalStatus)];
  if (status[0] !== status[1]) parts.push(`Status: ${status[0]} → ${status[1]}`);
  const due = [dueText(previous.dueDate), dueText(next.dueDate)];
  if (due[0] !== due[1]) parts.push(`Due date: ${due[0]} → ${due[1]}`);
  for (const [field, label] of FREE_TEXT_FIELDS) {
    if (previous[field] !== next[field]) parts.push(`${label} changed`);
  }
  return parts.length === 0 ? NO_CHANGE_RECORDED : parts.join("; ");
}

// ---------------------------------------------------------------------------
// Entries
// ---------------------------------------------------------------------------

/** Where a parcel entry's parcel, or a document entry's parcel, is now. */
export type ParcelStatus = "active" | "archived" | "missing";

/** One entry, as the read path returns it. */
export interface RecentChange {
  /** Unique across both logs: "c<id>" for change_log, "a<id>" for action_history. */
  key: string;
  kind: ChangeKind;
  /** A change_log event, or "update" / "reset" for the tracker. */
  event: string;
  /** The parcel ID, figure, text key, or the tracker row's parcel; null for a tracker reset. */
  entityId: string | null;
  summary: string;
  /** The editor's user ID and name; null when not recorded. */
  changedById: string | null;
  changedBy: string | null;
  /** ISO timestamp (to the millisecond), for showing. */
  changedAt: string;
  /**
   * The exact time in microseconds since 1970, as text: Postgres keeps
   * microseconds, a JavaScript date does not. Entries of one transaction share it.
   */
  changedAtExact: string;
  /** For a parcel or document entry, where its parcel is now; null otherwise. */
  parcelStatus: ParcelStatus | null;
  /** For a document entry (ticket 42): its parcel and title, from the entry's `after`; null otherwise. */
  document: { parcelId: string | null; title: string | null } | null;
  /** A parcel entry for an estimated lot (D25), which a figure edit may have written. */
  estimatedLot: boolean;
  /** For a figure entry: the estimated-lot entries its save wrote, folded under it. */
  lots: RecentChange[];
}

const ACTION_EVENT_LABELS: Readonly<Record<ActionEventName, string>> = Object.freeze({ update: "Saved", reset: "Reset" });

/** A document's events (ticket 42). An upload is a new document or a new version of one. */
const DOCUMENT_EVENT_LABELS: Readonly<Record<string, string>> = Object.freeze({ upload: "Uploaded", archive: "Archived", restore: "Restored" });

/** "Edit", "Undo", "Added", "Uploaded", "Saved", "Reset" … */
export function changeEventLabel(kind: ChangeKind, event: string): string {
  if (kind === "action") return Object.hasOwn(ACTION_EVENT_LABELS, event) ? ACTION_EVENT_LABELS[event as ActionEventName] : event;
  if (kind === "document") return Object.hasOwn(DOCUMENT_EVENT_LABELS, event) ? DOCUMENT_EVENT_LABELS[event]! : event;
  // The tag already says "Land report" (ticket 43).
  if (kind === "report") return "Submitted";
  return Object.hasOwn(CHANGE_EVENT_LABELS, event) ? CHANGE_EVENT_LABELS[event as ChangeEventName] : event;
}

export interface ChangeTarget {
  /** What was changed, in words: a parcel ID, a figure's or text's name. */
  label: string;
  /** Where to see it, or null when it no longer exists. */
  href: string | null;
}

/**
 * What an entry changed and where to see it. A parcel opens its edit page,
 * where its own history is; an archived one, the Archived view; one that no
 * longer exists has no link. A figure or text opens its content form. A
 * document opens its parcel's Documents section (ticket 42), or the Archived
 * view, or nothing, by where its parcel is. A land report opens its parcel's
 * report page (ticket 43), or the Archived view, or nothing. A tracker entry
 * opens the action tracker.
 */
export function changeTarget(
  entry: Pick<RecentChange, "kind" | "entityId" | "parcelStatus"> & Partial<Pick<RecentChange, "document">>,
): ChangeTarget {
  const id = entry.entityId;
  switch (entry.kind) {
    case "parcel":
      if (id === null) return { label: "Parcel not recorded", href: null };
      if (entry.parcelStatus === "active") return { label: id, href: `/admin/parcels/${encodeURIComponent(id)}/edit` };
      if (entry.parcelStatus === "archived") return { label: `${id} (archived)`, href: "/admin/parcels?show=archived" };
      return { label: `${id} (no longer exists)`, href: null };
    case "report":
      if (id === null) return { label: "Parcel not recorded", href: null };
      if (entry.parcelStatus === "active") return { label: id, href: `/admin/parcels/${encodeURIComponent(id)}/report` };
      if (entry.parcelStatus === "archived") return { label: `${id} (archived)`, href: "/admin/parcels?show=archived" };
      return { label: `${id} (no longer exists)`, href: null };
    case "figure":
      return isFigureId(id)
        ? { label: FIGURES[id].label, href: `/admin/content/${id}` }
        : { label: id ?? "Figure not recorded", href: null };
    case "site_text":
      return isSiteTextKey(id) ? { label: SITE_TEXT[id].label, href: `/admin/content/${id}` } : { label: id ?? "Text not recorded", href: null };
    case "document": {
      const parcelId = entry.document?.parcelId ?? null;
      const title = entry.document?.title ?? null;
      const name = title === null ? "Document" : `“${title}”`;
      if (parcelId === null) return { label: name, href: null };
      const label = `${name} on ${parcelId}`;
      if (entry.parcelStatus === "active") return { label, href: `/assessment/${encodeURIComponent(parcelId)}#documents` };
      if (entry.parcelStatus === "archived") return { label: `${label} (archived)`, href: "/admin/parcels?show=archived" };
      return { label: `${label} (no longer exists)`, href: null };
    }
    case "action":
      return { label: id === null ? "Every saved row" : `${id}, action tracker row`, href: "/actions" };
  }
}

/**
 * Folds the estimated-lot entries a figure save wrote under that figure
 * entry. A figure save writes, in one transaction, one parcel entry per lot
 * it re-shares and then the figure entry (ticket 40), so they share
 * `changedAtExact` (Postgres's `now()` is fixed for a transaction) and the editor.
 * Only parcel entries for estimated lots that match a figure entry that way
 * are moved; every other entry stays where it was, in order. A lot entry's
 * order under its figure is kept.
 */
export function foldFigureLots(entries: readonly RecentChange[]): RecentChange[] {
  const figures = new Map<string, RecentChange>();
  const out: RecentChange[] = [];
  const matchKey = (e: RecentChange) => `${e.changedAtExact}\u0000${e.changedById ?? ""}`;
  for (const entry of entries) {
    if (entry.kind === "figure") {
      const copy: RecentChange = { ...entry, lots: [...entry.lots] };
      if (!figures.has(matchKey(entry))) figures.set(matchKey(entry), copy);
      out.push(copy);
    }
  }
  const result: RecentChange[] = [];
  let figureIndex = 0;
  for (const entry of entries) {
    if (entry.kind === "figure") {
      result.push(out[figureIndex++]!);
      continue;
    }
    const figure = entry.kind === "parcel" && entry.estimatedLot ? figures.get(matchKey(entry)) : undefined;
    if (figure) figure.lots.push(entry);
    else result.push(entry);
  }
  return result;
}

// ---------------------------------------------------------------------------
// The Person filter
// ---------------------------------------------------------------------------

/** One person for the Person filter. */
export interface ChangeEditor {
  id: string;
  /** Their name; with their email when another editor has the same name. */
  label: string;
}

export interface ChangeEditors {
  /** Everyone who appears in either log, by name. */
  editors: ChangeEditor[];
  /** Whether any entry has no editor recorded. */
  unrecorded: boolean;
}
