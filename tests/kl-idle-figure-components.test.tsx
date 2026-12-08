import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BANNER_LEARNING_NOTE, BANNER_TEXT, SyntheticBanner } from "@/components/layout/synthetic-banner";
import { KlIdleFigureCard, KlIdleFigureSummary } from "@/components/kl-figure/kl-idle-figure";
import { KL_IDLE_FIGURE, type IdleLandFigure } from "@/lib/config/kl-idle-figure";
import { buildMethodView } from "@/lib/method";
// The one banned-word list (ARCHITECTURE.md §11, ticket 40).
import { BANNED_PATTERN as BANNED } from "@/lib/config/wording";

// Ticket 33 (D24): the Kuala Lumpur idle-land figure's components, the banner and the
// Method page's source line, rendered to HTML.

/** The text with the one allowed use of the word, the disclaimer, taken out. */
const withoutDisclaimer = (t: string) => t.replace(/not for official use/g, "");
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

describe("KlIdleFigureCard", () => {
  const html = renderToStaticMarkup(<KlIdleFigureCard />);
  const plain = text(html);

  it("is a labelled section with the anchor the Overview links to", () => {
    expect(html).toMatch(/<section[^>]*id="kl-idle"[^>]*aria-labelledby="kl-figure-h"/);
    expect(plain).toContain("For learning only");
    expect(plain).toContain("Idle federal land in W.P. Kuala Lumpur");
  });

  it("shows the totals, one row per ministry with its full name, and a total row", () => {
    expect(plain).toContain("11 lots · 41.65 ha, held by 5 ministries and departments.");
    expect(html).toContain("<caption");
    expect((html.match(/<tr /g) ?? []).length).toBe(1 + KL_IDLE_FIGURE.rows.length + 1);
    expect(plain).toContain("Ministry of Local Government Development (KPKT)");
    expect(plain).toContain("Prime Minister's Department (JPM)");
    expect(plain).toMatch(/KPKT\)114\.57 ha35\.0%/);
    expect(plain).toMatch(/Total1141\.65 ha100\.0%/);
  });

  it("cites the source, says it is undated, and keeps it apart from the synthetic figures", () => {
    expect(plain).toContain("Senarai Tanah Terbiar di Wilayah Persekutuan Kuala Lumpur");
    expect(plain).toContain("The list is undated; its latest title registration is 21 Jan 2025.");
    expect(plain).toContain("For learning purposes only, not for official use.");
    // Ticket 36: its lots are listed as estimated lots and counted in the totals.
    expect(plain).toContain("Its lots are also listed in the land register as estimated lots");
    expect(plain).toContain("This table does not change with the page's filters.");
    expect(withoutDisclaimer(plain)).not.toMatch(/official/i);
    expect(plain).not.toMatch(BANNED);
  });

  it("shows a date when the list has one, and a single lot in the singular", () => {
    const dated: IdleLandFigure = {
      ...KL_IDLE_FIGURE,
      source: { ...KL_IDLE_FIGURE.source, asOf: "2026-11-30" },
      rows: [{ ministry: "KPM", lots: 1, areaM2: 10_000 }],
    };
    const one = text(renderToStaticMarkup(<KlIdleFigureCard figure={dated} />));
    expect(one).toContain("List dated 30 Nov 2026; its latest title registration is 21 Jan 2025.");
    expect(one).toContain("1 lot · 1.00 ha, held by 1 ministry or department.");
  });
});

describe("KlIdleFigureSummary", () => {
  const html = renderToStaticMarkup(<KlIdleFigureSummary />);
  const plain = text(html);

  it("gives the totals in one line and links to the full figure", () => {
    expect(plain).toContain("For learning only");
    expect(plain).toContain("11 idle federal lots · 41.65 ha in W.P. Kuala Lumpur");
    expect(html).toContain('href="/states#kl-idle"');
    expect(plain).toContain("For learning purposes only, not for official use. Its lots are listed in the land register as estimated lots.");
    expect(withoutDisclaimer(plain)).not.toMatch(/official/i);
    expect(plain).not.toMatch(BANNED);
  });
});

describe("SyntheticBanner", () => {
  it("keeps its sentence and says the Kuala Lumpur figure is for learning only", () => {
    const plain = text(renderToStaticMarkup(<SyntheticBanner />));
    expect(plain).toContain(BANNER_TEXT);
    expect(plain).toContain(BANNER_LEARNING_NOTE);
    // Ticket 36 added the estimated lots to the same sentence.
    expect(BANNER_LEARNING_NOTE).toBe(
      "The idle-land figures and the 69 estimated lots built from them are for learning purposes only.",
    );
  });
});

describe("Method page source line", () => {
  it("names the figure, its source, and that it is totals only and for learning", () => {
    const line = buildMethodView().dataSources.find((l) => l.startsWith("One figure for learning only"));
    expect(line).toBe(
      "One figure for learning only: 11 idle federal lots (41.65 ha) in W.P. Kuala Lumpur, by ministry, " +
        "from Jabatan Ketua Pengarah Tanah dan Galian (JKPTG) W.P. Kuala Lumpur, " +
        "“Senarai Tanah Terbiar di Wilayah Persekutuan Kuala Lumpur” (undated). " +
        "Totals only, with no lot numbers or locations, and not for official use. Its lots are listed in the register as " +
        "estimated lots (ticket 36).",
    );
  });
});
