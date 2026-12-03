import { isIsoDate } from "./validation";

// Display formatting (ARCHITECTURE.md §11). UK English throughout.
//
// A missing value always shows NOT_RECORDED, never `0` or a dash alone, so a
// gap in the data can never be read as a real zero.

export const NOT_RECORDED = "Not recorded";

const WHOLE = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const ONE_DECIMAL = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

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

/** Hectares to one decimal place: `12.5 ha`, `22.0 ha`, `1,234.5 ha`. */
export function formatHectares(value: number | null | undefined): string {
  if (isMissing(value)) return NOT_RECORDED;
  const { negative, abs } = signed(value, 1);
  return `${negative ? "-" : ""}${ONE_DECIMAL.format(abs)} ha`;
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
