import { isIsoDate } from "./validation";

// Display formatting (ARCHITECTURE.md §11). UK English throughout.
//
// A missing value always shows NOT_RECORDED, never `0` or a dash alone, so a
// gap in the data can never be read as a real zero.

export const NOT_RECORDED = "Not recorded";

const WHOLE = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const ONE_DECIMAL = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const TWO_DECIMALS = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function isMissing(value: number | null | undefined): value is null | undefined {
  return value === null || value === undefined || !Number.isFinite(value);
}

/** Avoids "-0" after rounding a small negative number. */
function signed(value: number, digits: number): { negative: boolean; abs: number } {
  const factor = 10 ** digits;
  const rounded = Math.round(Math.abs(value) * factor) / factor;
  return { negative: value < 0 && rounded !== 0, abs: rounded };
}

/**
 * Ringgit, rounded to whole ringgit: `RM 1,234,567`. Negative amounts (for
 * example a modelled net income) show as `-RM 12,000`.
 */
export function formatMyr(value: number | null | undefined): string {
  if (isMissing(value)) return NOT_RECORDED;
  const { negative, abs } = signed(value, 0);
  return `${negative ? "-" : ""}RM ${WHOLE.format(abs)}`;
}

/**
 * Hectares to one decimal place: `12.5 ha`, `22.0 ha`, `1,234.5 ha`. The
 * Kuala Lumpur idle-land figure (ticket 33) passes 2, because its source gives square metres.
 */
export function formatHectares(value: number | null | undefined, fractionDigits: 1 | 2 = 1): string {
  if (isMissing(value)) return NOT_RECORDED;
  const { negative, abs } = signed(value, fractionDigits);
  const number = fractionDigits === 1 ? ONE_DECIMAL.format(abs) : TWO_DECIMALS.format(abs);
  return `${negative ? "-" : ""}${number} ha`;
}

/** Hectares to one decimal place without the unit, for a column headed "(ha)": `12.5`, `1,234.5`. */
export function formatHectaresNumber(value: number | null | undefined): string {
  if (isMissing(value)) return NOT_RECORDED;
  const { negative, abs } = signed(value, 1);
  return `${negative ? "-" : ""}${ONE_DECIMAL.format(abs)}`;
}

/**
 * A value already expressed as a percentage (25 → `25%`), rounded to
 * `fractionDigits` places (default 0).
 */
export function formatPercent(value: number | null | undefined, fractionDigits = 0): string {
  if (isMissing(value)) return NOT_RECORDED;
  const { negative, abs } = signed(value, fractionDigits);
  const number = new Intl.NumberFormat("en-GB", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(abs);
  return `${negative ? "-" : ""}${number}%`;
}

// Fixed month names rather than Intl: current ICU data abbreviates September
// as "Sept" in en-GB, and the result must not depend on the runtime's ICU.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/**
 * An ISO calendar date (`YYYY-MM-DD`) as `2 Dec 2026`. The date is not
 * shifted by any time zone. Throws a RangeError for a string that is not a
 * real ISO date, because data reaching the screens has already been
 * validated and a bad date there is a bug, not a missing value.
 */
export function formatDate(value: string | null | undefined): string {
  if (value === null || value === undefined) return NOT_RECORDED;
  if (!isIsoDate(value)) throw new RangeError(`formatDate expects a YYYY-MM-DD date, got ${JSON.stringify(value)}`);
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/** Times are shown in Malaysian time, wherever the server runs. */
export const DISPLAY_TIME_ZONE = "Asia/Kuala_Lumpur";

const TIMESTAMP_PARTS = new Intl.DateTimeFormat("en-GB", {
  timeZone: DISPLAY_TIME_ZONE,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * A moment (an ISO timestamp) as a Malaysian date, `4 Dec 2026`, or with
 * `withTime`, `4 Dec 2026, 13:05`. `null` shows `fallback` (default
 * NOT_RECORDED). Used for account and change-log times (ticket 22).
 */
export function formatTimestamp(value: string | null | undefined, withTime = false, fallback = NOT_RECORDED): string {
  if (value === null || value === undefined) return fallback;
  const time = Date.parse(value);
  if (Number.isNaN(time)) throw new RangeError(`formatTimestamp expects an ISO timestamp, got ${JSON.stringify(value)}`);
  const parts = Object.fromEntries(TIMESTAMP_PARTS.formatToParts(time).map((p) => [p.type, p.value]));
  const date = `${Number(parts.day)} ${MONTHS[Number(parts.month) - 1]} ${parts.year}`;
  return withTime ? `${date}, ${parts.hour}:${parts.minute}` : date;
}
