import { describe, expect, it } from "vitest";
import { formatDate, formatHectares, formatHectaresNumber, formatMyr, formatPercent, formatTimestamp, NOT_RECORDED } from "@/lib/format";

// Ticket 7: display formatting (ARCHITECTURE.md §11).

const formatters = { formatMyr, formatHectares, formatHectaresNumber, formatPercent, formatDate } as const;

describe("missing values", () => {
  it.each(Object.entries(formatters))("%s shows 'Not recorded' for null and undefined", (_name, format) => {
    expect(format(null)).toBe(NOT_RECORDED);
    expect(format(undefined)).toBe(NOT_RECORDED);
  });

  it.each([formatMyr, formatHectares, formatHectaresNumber, formatPercent])("%o shows 'Not recorded' for NaN and Infinity", (format) => {
    expect(format(Number.NaN)).toBe(NOT_RECORDED);
    expect(format(Number.POSITIVE_INFINITY)).toBe(NOT_RECORDED);
  });

  it.each(Object.entries(formatters))("%s never renders 0 or a bare dash for a missing value", (_name, format) => {
    for (const value of [null, undefined]) {
      const text = format(value);
      expect(text).not.toMatch(/^\s*[-–—]?\s*$/);
      expect(text).not.toMatch(/\d/);
    }
  });

  it("still shows a real zero as zero", () => {
    expect(formatMyr(0)).toBe("RM 0");
    expect(formatHectares(0)).toBe("0.0 ha");
    expect(formatPercent(0)).toBe("0%");
  });
});

describe("formatHectares with two decimals (ticket 33)", () => {
  it("rounds to two places and keeps the unit", () => {
    expect(formatHectares(41.654121, 2)).toBe("41.65 ha");
    expect(formatHectares(9.08, 2)).toBe("9.08 ha");
    expect(formatHectares(1234.5, 2)).toBe("1,234.50 ha");
    expect(formatHectares(41.654121)).toBe("41.7 ha");
    expect(formatHectares(null, 2)).toBe(NOT_RECORDED);
  });
});

describe("formatMyr", () => {
  it("formats whole ringgit with thousands separators", () => {
    expect(formatMyr(1_234_567)).toBe("RM 1,234,567");
    expect(formatMyr(86_000)).toBe("RM 86,000");
    expect(formatMyr(999)).toBe("RM 999");
  });

  it("rounds to whole ringgit", () => {
    expect(formatMyr(1234.5)).toBe("RM 1,235");
    expect(formatMyr(1234.4)).toBe("RM 1,234");
  });

  it("puts the sign before RM for negative amounts, and never shows -RM 0", () => {
    expect(formatMyr(-12_000)).toBe("-RM 12,000");
    expect(formatMyr(-0.4)).toBe("RM 0");
  });
});

describe("formatHectares", () => {
  it("shows one decimal place", () => {
    expect(formatHectares(12.5)).toBe("12.5 ha");
    expect(formatHectares(22)).toBe("22.0 ha");
    expect(formatHectares(0.94)).toBe("0.9 ha");
    expect(formatHectares(1234.56)).toBe("1,234.6 ha");
    expect(formatHectares(66.50000000000001)).toBe("66.5 ha");
  });
});

describe("formatPercent", () => {
  it("formats a percentage value", () => {
    expect(formatPercent(25)).toBe("25%");
    expect(formatPercent(12.5)).toBe("13%");
    expect(formatPercent(12.5, 1)).toBe("12.5%");
    expect(formatPercent(100)).toBe("100%");
    expect(formatPercent(-5)).toBe("-5%");
  });
});

describe("formatDate", () => {
  it("formats ISO dates as en-GB day, short month and year", () => {
    expect(formatDate("2026-12-02")).toBe("2 Dec 2026");
    expect(formatDate("2027-01-15")).toBe("15 Jan 2027");
    expect(formatDate("2028-02-29")).toBe("29 Feb 2028");
  });

  it("uses three-letter months on every runtime, including Sep", () => {
    expect(formatDate("2026-09-04")).toBe("4 Sep 2026");
    const months = Array.from({ length: 12 }, (_, i) => formatDate(`2027-${String(i + 1).padStart(2, "0")}-01`));
    expect(months.map((d) => d.split(" ")[1])).toEqual([
      "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ]);
  });

  it("is not shifted by the time zone at the start or end of a year", () => {
    expect(formatDate("2027-01-01")).toBe("1 Jan 2027");
    expect(formatDate("2027-12-31")).toBe("31 Dec 2027");
  });

  it.each(["2026-02-30", "02/12/2026", "2026-12-02T00:00:00Z", ""])("rejects %j", (value) => {
    expect(() => formatDate(value)).toThrow(RangeError);
  });
});

describe("formatHectaresNumber", () => {
  it("shows one decimal place without the unit", () => {
    expect(formatHectaresNumber(4.2)).toBe("4.2");
    expect(formatHectaresNumber(22)).toBe("22.0");
    expect(formatHectaresNumber(1234.56)).toBe("1,234.6");
    expect(formatHectaresNumber(0)).toBe("0.0");
  });
});

describe("formatTimestamp (ticket 22)", () => {
  it("shows a moment as a Malaysian date, with the time if asked", () => {
    expect(formatTimestamp("2026-12-04T05:07:00.000Z")).toBe("4 Dec 2026");
    expect(formatTimestamp("2026-12-04T05:07:00.000Z", true)).toBe("4 Dec 2026, 13:07");
    // 16:30 UTC is 00:30 the next day in Kuala Lumpur (UTC+8).
    expect(formatTimestamp("2026-12-31T16:30:00Z", true)).toBe("1 Jan 2027, 00:30");
  });

  it("shows a missing moment as not recorded, or the fallback given", () => {
    expect(formatTimestamp(null)).toBe(NOT_RECORDED);
    expect(formatTimestamp(undefined, true, "Never")).toBe("Never");
  });

  it("refuses a value that is not a timestamp", () => {
    expect(() => formatTimestamp("not a date")).toThrow(RangeError);
  });
});
