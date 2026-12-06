import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BANNER_OFFICIAL_NOTE, BANNER_TEXT, SyntheticBanner } from "@/components/layout/synthetic-banner";
import { OfficialFigureCard, OfficialFigureSummary } from "@/components/official/official-figure";
import { OFFICIAL_KL_IDLE, type OfficialFigure } from "@/lib/config/official-figures";
import { buildMethodView } from "@/lib/method";

// Ticket 33 (D24): the official figure's components, the banner and the
// Method page's source line, rendered to HTML.

const BANNED = /\b(approved|recommended action|savings|live)\b/i;
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

describe("OfficialFigureCard", () => {
  const html = renderToStaticMarkup(<OfficialFigureCard />);
  const plain = text(html);

  it("is a labelled section with the anchor the Overview links to", () => {
    expect(html).toMatch(/<section[^>]*id="official-kl"[^>]*aria-labelledby="official-h"/);
    expect(plain).toContain("Official figure");
    expect(plain).toContain("Idle federal land in W.P. Kuala Lumpur");
  });

  it("shows the totals, one row per ministry with its full name, and a total row", () => {
    expect(plain).toContain("11 lots · 41.65 ha, held by 5 ministries and departments.");
    expect(html).toContain("<caption");
    expect((html.match(/<tr /g) ?? []).length).toBe(1 + OFFICIAL_KL_IDLE.rows.length + 1);
    expect(plain).toContain("Ministry of Local Government Development (KPKT)");
    expect(plain).toContain("Prime Minister's Department (JPM)");
    expect(plain).toMatch(/KPKT\)114\.57 ha35\.0%/);
    expect(plain).toMatch(/Total1141\.65 ha100\.0%/);
  });

  it("cites the source, says it is undated, and keeps it apart from the synthetic figures", () => {
    expect(plain).toContain("Senarai Tanah Terbiar di Wilayah Persekutuan Kuala Lumpur");
    expect(plain).toContain("The list is undated; its latest title registration is 21 Jan 2025.");
    expect(plain).toContain("not added to the synthetic figures");
    expect(plain).not.toMatch(BANNED);
  });

  it("shows a date when the list has one, and a single lot in the singular", () => {
    const dated: OfficialFigure = {
      ...OFFICIAL_KL_IDLE,
      source: { ...OFFICIAL_KL_IDLE.source, asOf: "2026-11-30" },
      rows: [{ ministry: "KPM", lots: 1, areaM2: 10_000 }],
    };
    const one = text(renderToStaticMarkup(<OfficialFigureCard figure={dated} />));
    expect(one).toContain("List dated 30 Nov 2026; its latest title registration is 21 Jan 2025.");
    expect(one).toContain("1 lot · 1.00 ha, held by 1 ministry or department.");
  });
});

describe("OfficialFigureSummary", () => {
  const html = renderToStaticMarkup(<OfficialFigureSummary />);
  const plain = text(html);

  it("gives the totals in one line and links to the full figure", () => {
    expect(plain).toContain("Official figure");
    expect(plain).toContain("11 idle federal lots · 41.65 ha in W.P. Kuala Lumpur");
    expect(html).toContain('href="/states#official-kl"');
    expect(plain).toContain("Not added to the synthetic figures");
    expect(plain).not.toMatch(BANNED);
  });
});

describe("SyntheticBanner", () => {
  it("keeps its sentence and names the official figure", () => {
    const plain = text(renderToStaticMarkup(<SyntheticBanner />));
    expect(plain).toContain(BANNER_TEXT);
    expect(plain).toContain(BANNER_OFFICIAL_NOTE);
    expect(BANNER_OFFICIAL_NOTE).toBe("Figures marked Official are totals from JKPTG WPKL.");
  });
});

describe("Method page source line", () => {
  it("names the official figure, its source and that it is totals only", () => {
    const line = buildMethodView().dataSources.find((l) => l.includes("Official"));
    expect(line).toBe(
      "One official figure, marked “Official”: 11 idle federal lots (41.65 ha) in W.P. Kuala Lumpur, by ministry, " +
        "from Jabatan Ketua Pengarah Tanah dan Galian (JKPTG) W.P. Kuala Lumpur, " +
        "“Senarai Tanah Terbiar di Wilayah Persekutuan Kuala Lumpur” (undated). " +
        "Totals only, with no lot numbers or locations, and never added to the synthetic figures.",
    );
  });
});
