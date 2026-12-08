// Editable wording (ARCHITECTURE.md §9.2, §10.8; ticket 40, D28).
//
// The fixed list of texts an administrator may change in the app, each with
// its default (what the pages showed before ticket 40) and its rules. A key
// with no row in `site_text` shows its default. The list itself is not
// editable: the database refuses any other key (0010_content_edits.sql).
//
// Not here, and so not editable: the banner's first sentence, the figure
// source lines and Overview notes (built from the figures, so they follow
// their numbers), the Method page's lessons and SDG note, and everything the
// Method page renders from SCORING_CONFIG.

export const SITE_TEXT_KEYS = ["banner.learning", "figure.kl.note", "figure.ptp.note", "method.sources", "method.limits"] as const;

export type SiteTextKey = (typeof SITE_TEXT_KEYS)[number];

export interface SiteTextRule {
  /** The form's label. */
  label: string;
  /** Where it is shown, in words. */
  shownOn: string;
  /** The path of the page that shows it, for a link. */
  href: string;
  /** The text the pages show when no one has changed it. */
  defaultValue: string;
  /**
   * `sentence`: one paragraph, at most `maxChars`. `lines`: one point per
   * line, at most `maxLines` lines of at most `maxChars` each.
   */
  shape: { kind: "sentence"; maxChars: number } | { kind: "lines"; maxLines: number; maxChars: number };
  /**
   * The Phase 4 rule (D24): must say it is for learning only, and may use
   * "official" only in "not for official use".
   */
  learningOnly: boolean;
}

/** Each key's rules and default. */
export const SITE_TEXT: Readonly<Record<SiteTextKey, SiteTextRule>> = Object.freeze({
  "banner.learning": {
    label: "Banner: second sentence",
    shownOn: "the banner at the top of every page, after “Synthetic demonstration data — not for official decisions.”",
    href: "/",
    defaultValue: "The idle-land figures and the 69 estimated lots built from them are for learning purposes only.",
    shape: { kind: "sentence", maxChars: 300 },
    learningOnly: true,
  },
  "figure.kl.note": {
    label: "Kuala Lumpur figure: note",
    shownOn: "the note under the Kuala Lumpur idle-land figure's table, on By state",
    href: "/states#kl-idle",
    defaultValue:
      "For learning purposes only, not for official use. Totals only: no lot numbers, titles or locations are held in " +
      "d.LAND. Its lots are also listed in the land register as estimated lots, each an equal share of its " +
      "ministry's area, and are counted in the totals above. This table does not change with the page's filters.",
    shape: { kind: "sentence", maxChars: 800 },
    learningOnly: true,
  },
  "figure.ptp.note": {
    label: "PTP figure: note",
    shownOn: "the note under the PTP idle-land figure's table, on By state",
    href: "/states#ptp-idle",
    defaultValue:
      "For learning purposes only, not for official use. Totals by state only: no lot numbers, titles, file numbers " +
      "or locations are held in d.LAND. Its lots are also listed in the land register as estimated lots, each an " +
      "equal share of its state's area, and are counted in the totals above. This table does not change with the " +
      "page's filters. Its lots in W.P. Kuala Lumpur are different lots from the Kuala Lumpur figure's, so both are listed.",
    shape: { kind: "sentence", maxChars: 800 },
    learningOnly: true,
  },
  "method.sources": {
    label: "Method: data and provenance",
    shownOn: "the points under “Data and provenance” on Method and limits, before the two figure source lines",
    href: "/method",
    defaultValue: [
      "The demonstration parcels, their valuations and coordinates are synthetic, and are held in a demonstration database.",
      "The estimated lots are the idle lots behind the two figures below, one parcel per lot, for learning only. Each " +
        "area is an equal share of a figure's total for its ministry or state; district, title, costs and location are " +
        "not recorded, and every check is unknown, so each lot is suggested for further review.",
      "Every check and rating links to an evidence record with source and date.",
      "Missing facts show as “not recorded”, never as zero.",
      "Possible future official sources: JKPTG and JUPEM land records, satellite land-use layers, JPPH valuation benchmarks. Access is not assumed.",
      "The 3,483.05 ha figure from a 2025 parliamentary reply is context only and is not shown as a statistic.",
    ].join("\n"),
    shape: { kind: "lines", maxLines: 12, maxChars: 400 },
    learningOnly: false,
  },
  "method.limits": {
    label: "Method: human oversight and limits",
    shownOn: "the points under “Human oversight and limits” on Method and limits",
    href: "/method",
    defaultValue: [
      "Coded rules represent a proposed process; they are not legal authority.",
      "Roles shown are indicative, not a delegation of legal powers.",
      "Action tracker edits are shared with everyone signed in and show who last changed each row; they are not audited, and the change log is not an official record.",
      "No real cadastre, boundaries, AI, sign-in or real authorisations.",
      "Jurisdiction and approvals must be confirmed for each real case.",
    ].join("\n"),
    shape: { kind: "lines", maxLines: 12, maxChars: 400 },
    learningOnly: false,
  },
});

/** Whether `value` is one of the editable keys. */
export function isSiteTextKey(value: unknown): value is SiteTextKey {
  return typeof value === "string" && (SITE_TEXT_KEYS as readonly string[]).includes(value);
}

/** Every key's value: the stored ones, and the default for any key with no row. */
export type SiteTextValues = Readonly<Record<SiteTextKey, string>>;

/** The defaults for every key. */
export function defaultSiteText(): SiteTextValues {
  return Object.fromEntries(SITE_TEXT_KEYS.map((k) => [k, SITE_TEXT[k].defaultValue])) as Record<SiteTextKey, string>;
}

/** A lines text as its points: one per line, blank lines left out. */
export function textLines(value: string): string[] {
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}
