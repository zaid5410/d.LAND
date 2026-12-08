import { KL_IDLE_FIGURE, type IdleLandFigure } from "./config/kl-idle-figure";
import { MINISTRIES } from "./config/ministries";
import { PTP_IDLE_FIGURE, type PtpIdleFigure } from "./config/ptp-idle-figure";
import type { EstimateSource } from "./types";

// The two learning figures as stored rows, and the checks for editing them
// (ARCHITECTURE.md §9.2, §10.8; ticket 40, D24, D25, D28).
//
// From ticket 40 each figure's rows (lots and area per ministry or state)
// are held in `learning_figure_rows` and edited in the app; the source
// (publisher, title, dates) stays in code. A row's area may change; its
// number of lots may not, because the estimated lots are one parcel per lot
// (D25), so changing it would add or remove parcels: that needs a reviewed
// data change. Pure: used by the edit form, the write path and the seed.

/** A learning figure's ID: the same values as a parcel's `estimateOf`. */
export type FigureId = EstimateSource;

export const FIGURE_IDS: readonly FigureId[] = Object.freeze(["kl_idle_figure", "ptp_idle_figure"] as const);

/** One stored row: a ministry code (Kuala Lumpur) or a state name (PTP), its lots and its area in the figure's unit. */
export interface FigureRow {
  key: string;
  lots: number;
  area: number;
}

export interface FigureInfo {
  /** The form's title. */
  label: string;
  /** What a row is. */
  rowName: string;
  /** The unit of `area`. */
  unit: "m²" | "ha";
  /** Decimal places an area may have, as the source gives it. */
  places: number;
  /** Where the figure is shown in full. */
  href: string;
}

export const FIGURES: Readonly<Record<FigureId, FigureInfo>> = Object.freeze({
  kl_idle_figure: { label: "Kuala Lumpur idle-land figure", rowName: "Ministry", unit: "m²", places: 2, href: "/states#kl-idle" },
  ptp_idle_figure: { label: "PTP idle-land figure", rowName: "State", unit: "ha", places: 5, href: "/states#ptp-idle" },
});

/** Largest area a row may be given: about 10,000 ha, well above any idle-lot total, to catch a slip of the keyboard. */
export const FIGURE_AREA_MAX: Readonly<Record<FigureId, number>> = Object.freeze({
  kl_idle_figure: 100_000_000,
  ptp_idle_figure: 10_000,
});

export function isFigureId(value: unknown): value is FigureId {
  return typeof value === "string" && (FIGURE_IDS as readonly string[]).includes(value);
}

/** Square metres per hectare: the Kuala Lumpur figure's areas are in m². */
export const M2_PER_HECTARE = 10_000;

/** A row's area in hectares, the unit of a parcel's area. */
export function rowHectares(figure: FigureId, area: number): number {
  return figure === "kl_idle_figure" ? area / M2_PER_HECTARE : area;
}

/** The rows the code constants hold, which the seed writes. */
export function seedFigureRows(figure: FigureId): FigureRow[] {
  return figure === "kl_idle_figure"
    ? KL_IDLE_FIGURE.rows.map((r) => ({ key: r.ministry, lots: r.lots, area: r.areaM2 }))
    : PTP_IDLE_FIGURE.rows.map((r) => ({ key: r.state, lots: r.lots, area: r.areaHa }));
}

/** The Kuala Lumpur figure with its stored rows, in the shape the figure components take. */
export function klFigureFrom(rows: readonly FigureRow[]): IdleLandFigure {
  return { ...KL_IDLE_FIGURE, rows: rows.map((r) => ({ ministry: r.key, lots: r.lots, areaM2: r.area })) };
}

/** The PTP figure with its stored rows, in the shape the figure components take. */
export function ptpFigureFrom(rows: readonly FigureRow[]): PtpIdleFigure {
  return { ...PTP_IDLE_FIGURE, rows: rows.map((r) => ({ state: r.key, lots: r.lots, areaHa: r.area })) };
}

/** A row's name for people: the ministry's code and English name, or the state. */
export function rowLabel(figure: FigureId, key: string): string {
  if (figure === "ptp_idle_figure") return key;
  const ministry = MINISTRIES.find((m) => m.code === key);
  return ministry ? `${ministry.code} — ${ministry.nameEn}` : key;
}

// ---------------------------------------------------------------------------
// The edit form
// ---------------------------------------------------------------------------

/** The edit form, as sent: each row's key, its lots as the form showed them, and the area as typed. */
export interface FigureEditInput {
  rows: { key: string; lots: number; area: string }[];
}

/** Field-level messages: `area:<key>` for a row's area, or `form`. */
export type FigureEditErrors = Partial<Record<string, string>>;

export type FigureEditResult = { ok: true; rows: FigureRow[] } | { ok: false; errors: FigureEditErrors };

export const LOTS_FIXED_MESSAGE =
  "The number of lots cannot be changed here: it would add or remove estimated lots. That needs a reviewed data change.";
export const FIGURE_NOTHING_CHANGED = "Nothing to save: no area was changed.";

const DECIMAL = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;

/** The field name for a row's area. */
export const areaField = (key: string) => `area:${key}`;

function parseArea(raw: unknown, figure: FigureId): { ok: true; value: number } | { ok: false; error: string } {
  const info = FIGURES[figure];
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text === "") return { ok: false, error: "Enter an area." };
  if (!DECIMAL.test(text)) return { ok: false, error: `Enter the area in ${info.unit} using digits, such as 1,234.5. Leave out units and signs.` };
  const digits = text.replaceAll(",", "");
  const point = digits.indexOf(".");
  if (point !== -1 && digits.length - point - 1 > info.places) {
    return { ok: false, error: `Use at most ${info.places} decimal places, as the source figure does.` };
  }
  const value = Number(digits);
  if (!(value > 0)) return { ok: false, error: "Must be greater than 0." };
  if (value > FIGURE_AREA_MAX[figure]) return { ok: false, error: `Must be at most ${FIGURE_AREA_MAX[figure].toLocaleString("en-GB")} ${info.unit}.` };
  return { ok: true, value };
}

/**
 * Checks the figure edit form against the stored rows (`current`). Every row
 * must be sent exactly once, with no others, its lots as stored, and an area
 * greater than 0 with no more decimal places than the source gives. A form
 * that changes nothing is refused. `input` is untrusted.
 */
export function checkFigureEdit(figure: unknown, current: readonly FigureRow[], input: unknown): FigureEditResult {
  if (!isFigureId(figure)) return { ok: false, errors: { form: "There is no such figure to edit." } };
  const sent = (input as { rows?: unknown } | null)?.rows;
  if (typeof input !== "object" || input === null || !Array.isArray(sent)) {
    return { ok: false, errors: { form: "The form was not sent whole. Reload the page and try again." } };
  }
  const byKey = new Map(current.map((r) => [r.key, r]));
  const seen = new Set<string>();
  const errors: FigureEditErrors = {};
  const rows: FigureRow[] = [];
  for (const item of sent as unknown[]) {
    const key = (item as { key?: unknown } | null)?.key;
    if (typeof key !== "string" || !byKey.has(key)) {
      return { ok: false, errors: { form: "The form names a row this figure does not have. Reload the page and try again." } };
    }
    if (seen.has(key)) return { ok: false, errors: { form: `The form names ${key} twice. Reload the page and try again.` } };
    seen.add(key);
    const stored = byKey.get(key)!;
    if ((item as { lots?: unknown }).lots !== stored.lots) {
      errors[areaField(key)] = LOTS_FIXED_MESSAGE;
      continue;
    }
    const area = parseArea((item as { area?: unknown }).area, figure);
    if (!area.ok) errors[areaField(key)] = area.error;
    else rows.push({ key, lots: stored.lots, area: area.value });
  }
  if (seen.size !== byKey.size) {
    return { ok: false, errors: { form: "The form is missing some of this figure's rows. Reload the page and try again." } };
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  // Stored order, so the history compares like with like.
  const ordered = current.map((r) => rows.find((x) => x.key === r.key)!);
  if (ordered.every((r, i) => r.area === current[i]!.area)) return { ok: false, errors: { form: FIGURE_NOTHING_CHANGED } };
  return { ok: true, rows: ordered };
}

/** "KPM: 90,194 → 95,000 m²; JPM: …", for the change log. */
export function figureChangeSummary(figure: FigureId, before: readonly FigureRow[], after: readonly FigureRow[]): string {
  const unit = FIGURES[figure].unit;
  const fmt = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: FIGURES[figure].places });
  const changes = after
    .map((row) => ({ row, was: before.find((b) => b.key === row.key) }))
    .filter(({ row, was }) => was === undefined || was.area !== row.area)
    .map(({ row, was }) => `${row.key}: ${was === undefined ? "new" : fmt(was.area)} → ${fmt(row.area)} ${unit}`);
  return changes.length === 0 ? "nothing changed" : `Area ${changes.join("; ")}`;
}

/**
 * Both figures, from their stored rows, for the pages. A figure with no rows
 * (a database migrated but not yet seeded) shows the code constants, as the
 * seed would write them.
 */
export function figuresFrom(rows: Readonly<Record<FigureId, readonly FigureRow[]>>): { kl: IdleLandFigure; ptp: PtpIdleFigure } {
  return {
    kl: rows.kl_idle_figure.length > 0 ? klFigureFrom(rows.kl_idle_figure) : KL_IDLE_FIGURE,
    ptp: rows.ptp_idle_figure.length > 0 ? ptpFigureFrom(rows.ptp_idle_figure) : PTP_IDLE_FIGURE,
  };
}
