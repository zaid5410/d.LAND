import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { KlIdleFigureCard } from "@/components/kl-figure/kl-idle-figure";
import { BANNER_LEARNING_NOTE, BANNER_TEXT, SyntheticBanner } from "@/components/layout/synthetic-banner";
import { PtpIdleFigureCard } from "@/components/ptp-figure/ptp-idle-figure";
import { SITE_TEXT } from "@/lib/config/site-text";
import { klFigureFrom, ptpFigureFrom, seedFigureRows } from "@/lib/figures";
import { buildMethodView, DEFAULT_METHOD_CONTENT } from "@/lib/method";
import { SCORING_CONFIG } from "@/lib/config/scoring";

// Ticket 40 (ARCHITECTURE.md §10.8, D28): the pages show the stored wording
// and figures, always as plain text, and by default exactly what they showed
// before the wording moved into the database.

const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

describe("the defaults", () => {
  it("are the wording the pages showed before ticket 40", () => {
    expect(BANNER_LEARNING_NOTE).toBe("The idle-land figures and the 69 estimated lots built from them are for learning purposes only.");
    expect(text(renderToStaticMarkup(<KlIdleFigureCard />))).toContain(
      "For learning purposes only, not for official use. Totals only: no lot numbers, titles or locations are held in d.LAND. " +
        "Its lots are also listed in the land register as estimated lots, each an equal share of its ministry's area, and are " +
        "counted in the totals above. This table does not change with the page's filters.",
    );
    expect(text(renderToStaticMarkup(<PtpIdleFigureCard />))).toContain(
      "Its lots in W.P. Kuala Lumpur are different lots from the Kuala Lumpur figure's, so both are listed.",
    );
    const view = buildMethodView();
    expect(view.dataSources).toHaveLength(8);
    expect(view.dataSources[0]).toBe(
      "The demonstration parcels, their valuations and coordinates are synthetic, and are held in a demonstration database.",
    );
    expect(view.dataSources[6]).toMatch(/^One figure for learning only: 11 idle federal lots \(41\.65 ha\)/);
    expect(view.dataSources[7]).toMatch(/^A second figure for learning only: 58 idle federal lots/);
    expect(view.limitations).toHaveLength(5);
  });
});

describe("the banner", () => {
  it("shows the stored second sentence after the fixed first one, as plain text", () => {
    const html = renderToStaticMarkup(<SyntheticBanner learningNote="Edited <b>note</b>, for learning only." />);
    expect(text(html)).toContain(BANNER_TEXT);
    expect(html).toContain("Edited &lt;b&gt;note&lt;/b&gt;, for learning only.");
    expect(html).not.toContain("<b>note</b>");
  });
});

describe("the figure cards", () => {
  it("show the stored note as plain text, and the stored rows", () => {
    const rows = seedFigureRows("kl_idle_figure").map((r) => (r.key === "KPM" ? { ...r, area: 190_194 } : r));
    const html = renderToStaticMarkup(<KlIdleFigureCard figure={klFigureFrom(rows)} note="For learning only. <i>x</i>" />);
    expect(html).toContain("For learning only. &lt;i&gt;x&lt;/i&gt;");
    expect(text(html)).toContain("11 lots · 51.65 ha");
    const ptp = renderToStaticMarkup(<PtpIdleFigureCard figure={ptpFigureFrom(seedFigureRows("ptp_idle_figure"))} note="PTP note, for learning only." />);
    expect(text(ptp)).toContain("PTP note, for learning only.");
    expect(text(ptp)).not.toContain(SITE_TEXT["figure.ptp.note"].defaultValue);
  });
});

describe("the Method page", () => {
  it("shows the stored points, and figure source lines that follow the stored rows", () => {
    const rows = seedFigureRows("kl_idle_figure").map((r) => (r.key === "KPM" ? { ...r, area: 190_194 } : r));
    const view = buildMethodView(SCORING_CONFIG, {
      ...DEFAULT_METHOD_CONTENT,
      sources: "First point.\n\nSecond point.",
      limits: "Only limit.",
      klFigure: klFigureFrom(rows),
    });
    expect(view.dataSources.slice(0, 2)).toEqual(["First point.", "Second point."]);
    expect(view.dataSources[2]).toMatch(/11 idle federal lots \(51\.65 ha\)/);
    expect(view.limitations).toEqual(["Only limit."]);
    // The scoring is never edited: it still comes from SCORING_CONFIG.
    expect(view.weights).toEqual(buildMethodView().weights);
    expect(view.bands).toEqual(buildMethodView().bands);
  });
});
