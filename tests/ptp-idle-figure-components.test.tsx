import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BANNER_LEARNING_NOTE, SyntheticBanner } from "@/components/layout/synthetic-banner";
import { PtpIdleFigureCard, PtpIdleFigureSummary } from "@/components/ptp-figure/ptp-idle-figure";
import { PTP_IDLE_FIGURE, type PtpIdleFigure } from "@/lib/config/ptp-idle-figure";
import { buildMethodView } from "@/lib/method";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Ticket 34 (D24): the PTP idle-land figure's components, the banner and the
// Method page's source line, rendered to HTML.

/** The text with the one allowed use of the word, the disclaimer, taken out. */
const withoutDisclaimer = (t: string) => t.replace(/not for official use/g, "");
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

describe("PtpIdleFigureCard", () => {
  const html = renderToStaticMarkup(<PtpIdleFigureCard />);
  const plain = text(html);

  it("is a labelled section with the anchor the Overview links to", () => {
    expect(html).toMatch(/<section[^>]*id="ptp-idle"[^>]*aria-labelledby="ptp-figure-h"/);
    expect(plain).toContain("For learning only");
    expect(plain).toContain("Idle federal land held by Pesuruhjaya Tanah Persekutuan (PTP)");
  });

  it("shows the totals, one row per state, largest first, and a total row", () => {
    expect(plain).toContain("58 lots · 234.68 ha, in 13 states and federal territories.");
    expect(html).toContain("<caption");
    expect((html.match(/<tr /g) ?? []).length).toBe(1 + PTP_IDLE_FIGURE.rows.length + 1);
    expect(plain).toMatch(/W\.P\. Labuan1101\.30 ha43\.2%/);
    expect(plain).toMatch(/Johor20\.15 ha0\.1%/);
    expect(plain.indexOf("W.P. Labuan")).toBeLessThan(plain.indexOf("Selangor"));
    expect(plain).toMatch(/Total58234\.68 ha100\.0%/);
  });

  it("cites the source and the counting rule, and keeps it apart from the other figures", () => {
    expect(plain).toContain(
      "Source: MyLand, Senarai Tanah Milik Persekutuan Mengikut Kementerian, for Pesuruhjaya Tanah Persekutuan (PTP), status as at 24 Apr 2026.",
    );
    expect(plain).toContain("The latest title registration among the counted lots is 21 Apr 2021.");
    expect(plain).toContain("no federal development plan for it (“TIADA URUSAN”)");
    expect(plain).toContain("Of the 60 lots listed, the 2 rented lots are left out.");
    expect(plain).toContain("For learning purposes only, not for official use.");
    // Ticket 36: its lots are listed as estimated lots, and its Kuala Lumpur lots are different lots.
    expect(plain).toContain("Its lots are also listed in the land register as estimated lots");
    expect(plain).toContain("Its lots in W.P. Kuala Lumpur are different lots from the Kuala Lumpur figure's, so both are listed.");
    expect(withoutDisclaimer(plain)).not.toMatch(/official/i);
    expect(plain).not.toMatch(BANNED);
  });

  it("uses the singular for one lot and one state, and says when every listed lot counts", () => {
    const one: PtpIdleFigure = {
      ...PTP_IDLE_FIGURE,
      source: { ...PTP_IDLE_FIGURE.source, lotsListed: 1 },
      rows: [{ state: "Johor", lots: 1, areaHa: 1 }],
    };
    const plainOne = text(renderToStaticMarkup(<PtpIdleFigureCard figure={one} />));
    expect(plainOne).toContain("1 lot · 1.00 ha, in 1 state or federal territory.");
    expect(plainOne).toContain("All 1 lots listed are counted.");
  });
});

describe("PtpIdleFigureSummary", () => {
  const html = renderToStaticMarkup(<PtpIdleFigureSummary />);
  const plain = text(html);

  it("gives the totals in one line and links to the full figure", () => {
    expect(plain).toContain("For learning only");
    expect(plain).toContain("58 idle federal lots · 234.68 ha held by PTP in 13 states and federal territories");
    expect(html).toContain('href="/states#ptp-idle"');
    expect(plain).toContain(
      "For learning purposes only, not for official use. Its lots are listed in the land register as estimated lots, apart from the Kuala Lumpur figure's.",
    );
    expect(withoutDisclaimer(plain)).not.toMatch(/official/i);
    expect(plain).not.toMatch(BANNED);
  });
});

describe("SyntheticBanner", () => {
  it("says the idle-land figures are for learning only", () => {
    expect(text(renderToStaticMarkup(<SyntheticBanner />))).toContain(BANNER_LEARNING_NOTE);
    expect(BANNER_LEARNING_NOTE).toContain("idle-land figures");
  });
});

describe("Method page source line", () => {
  it("names the figure, its source, the counting rule, and that it is totals only and for learning", () => {
    const line = buildMethodView().dataSources.find((l) => l.includes("A second figure for learning only"));
    expect(line).toBe(
      "A second figure for learning only: 58 idle federal lots (234.68 ha) held by Pesuruhjaya Tanah Persekutuan (PTP) " +
        "in 13 states and federal territories, by state, from MyLand, “Senarai Tanah Milik Persekutuan Mengikut Kementerian” " +
        "(status as at 24 Apr 2026). A lot counts as idle when the list notes no federal development plan for it; " +
        "rented lots are left out. Totals by state only, and not for official use. Its lots are listed in the register " +
        "as estimated lots, apart from the Kuala Lumpur figure's, which are different lots.",
    );
    expect(withoutDisclaimer(line!)).not.toMatch(/official/i);
  });
});
