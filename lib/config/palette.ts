// The Phase 3 design system's colours as data (ticket 26, D22; ARCHITECTURE.md §11).
//
// Values come from board "0 · Design system" on the Phase 3 design canvas, with
// the two changes the product owner approved on 4 Dec 2026: input borders use
// #64748B, not the canvas's #94A3B8, and the map's selection outline passes
// when either of its two lines reaches 3:1 against a shade.
//
// This file and the `@theme` block in app/globals.css are the only places a
// hex colour may be written (tests/palette.test.ts). Every `--color-*` token in
// the theme must equal its entry in THEME_COLOURS, so the two cannot drift.
// Charts and the map, which draw with SVG attributes rather than classes, use
// the named sets below.

import type { Outcome, Utilisation } from "@/lib/types";

/** A colour as `#RRGGBB`, upper case. */
export type Hex = `#${string}`;

// Brand and neutrals (canvas "Colour · brand and neutrals").
const NAVY_900: Hex = "#0B1F3F";
const NAVY_700: Hex = "#12284C";
const NAVY_600: Hex = "#1D3A66";
const TEAL_700: Hex = "#0F766E";
const TEAL_800: Hex = "#0B5A54";
const TEAL_50: Hex = "#E6F4F1";
const AMBER_500: Hex = "#F59E0B";
const INK: Hex = "#1B2430";
const BODY: Hex = "#3E4856";
const MUTED: Hex = "#556070";
const INPUT_BORDER: Hex = "#64748B";
const LINE: Hex = "#E2E8F0";
const LINE_SOFT: Hex = "#EEF2F7";
const CANVAS: Hex = "#F5F7FA";
const WHITE: Hex = "#FFFFFF";

/** Observed utilisation: a fill for markers and bars, and a soft/ink pair for pills. */
export const UTILISATION_COLOURS: Readonly<Record<Utilisation, { fill: Hex; soft: Hex; ink: Hex }>> = {
  idle: { fill: "#B45309", soft: "#FDECD8", ink: "#7A3A00" },
  underutilised: { fill: "#6D4AA8", soft: "#EDE7F6", ink: "#4C2E85" },
  utilised: { fill: TEAL_700, soft: "#DCEFEA", ink: "#0B4F49" },
  unknown: { fill: "#5F6B7A", soft: "#ECEFF3", ink: BODY },
};

/** Suggested pathway, for bars and pills, always shown with its label. Further review is neutral grey, never red. */
export const PATHWAY_COLOURS: Readonly<Record<Outcome, Hex>> = {
  retain: NAVY_600,
  repurpose: "#0E7C72",
  lease_shared: "#2F6FA8",
  consider_disposal: "#B45309",
  further_review: "#5F6B7A",
};

/** The five-class sequential map scale, light to dark, for idle plus underutilised hectares. */
export const MAP_SCALE: readonly Hex[] = ["#F1F4F8", "#CDEBE4", "#8CCFC2", "#3E9E92", "#0F5C63"];

/** The selected state's outline on the map: an amber line over a navy halo. */
export const MAP_SELECTION = { line: AMBER_500, halo: NAVY_900 } as const;

/** Land and labels on the schematic map (replaced by the state map in ticket 28). */
export const MAP_LAND = { fill: "#DDE6EF", stroke: "#A9B8C8", label: MUTED, markerText: WHITE } as const;

/**
 * Every `--color-*` token in app/globals.css, by token name. Tailwind turns
 * `--color-teal` into `bg-teal`, `text-teal` and so on.
 */
export const THEME_COLOURS = {
  // Brand
  navy: NAVY_900,
  "navy-700": NAVY_700,
  "navy-600": NAVY_600,
  teal: TEAL_700,
  "teal-hover": TEAL_800,
  "teal-ink": UTILISATION_COLOURS.utilised.ink,
  "teal-soft": UTILISATION_COLOURS.utilised.soft,
  "teal-wash": TEAL_50,
  /** The focus ring on navy, where teal is too dark to see. */
  "teal-mist": "#9FE0D4",
  amber: AMBER_500,
  // Text and surfaces
  ink: INK,
  body: BODY,
  muted: MUTED,
  field: INPUT_BORDER,
  line: LINE,
  "line-soft": LINE_SOFT,
  canvas: CANVAS,
  // Text on navy
  /** The "Find a parcel" search field in the top bar (ticket 27). */
  "navy-field": "#16305A",
  "on-dark": "#DCE4F0",
  "on-dark-muted": "#C3CFE2",
  "on-dark-error": "#FFD7D2",
  // Synthetic-data banner and the "unknown" status
  "amber-soft": "#FFF4D6",
  "amber-line": "#E9C46A",
  "amber-ink": "#5C3B00",
  // Advisory callout
  "callout-soft": "#FFF8E8",
  "callout-line": "#F3D9A4",
  // Fail and errors
  red: "#B42318",
  "red-soft": "#FBE4E1",
  "red-wash": "#FDF3F2",
  "red-line": "#E8A39B",
  "red-ink": "#8E1B1B",
  // "Suggested for review" and other information
  "info-soft": "#E8EEF7",
  "info-ink": "#1F3A66",
  "grey-soft": UTILISATION_COLOURS.unknown.soft,
  // Utilisation
  idle: UTILISATION_COLOURS.idle.fill,
  "idle-soft": UTILISATION_COLOURS.idle.soft,
  "idle-ink": UTILISATION_COLOURS.idle.ink,
  under: UTILISATION_COLOURS.underutilised.fill,
  "under-soft": UTILISATION_COLOURS.underutilised.soft,
  "under-ink": UTILISATION_COLOURS.underutilised.ink,
  utilised: UTILISATION_COLOURS.utilised.fill,
  unknown: UTILISATION_COLOURS.unknown.fill,
  // Pathways
  "path-retain": PATHWAY_COLOURS.retain,
  "path-repurpose": PATHWAY_COLOURS.repurpose,
  "path-lease": PATHWAY_COLOURS.lease_shared,
  "path-disposal": PATHWAY_COLOURS.consider_disposal,
  "path-review": PATHWAY_COLOURS.further_review,
} as const satisfies Record<string, Hex>;

export type ThemeColour = keyof typeof THEME_COLOURS;

/** WCAG relative luminance of a `#RRGGBB` colour. */
function luminance(hex: string): number {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG 2.2 contrast ratio between two `#RRGGBB` colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** A foreground/background pair the design uses, with the ratio WCAG 2.2 AA asks of it. */
export interface ContrastPair {
  name: string;
  fg: Hex;
  bg: Hex;
  /** 4.5 for text, 3 for graphics and control borders. */
  min: 4.5 | 3;
}

const T = THEME_COLOURS;
const text = (name: string, fg: Hex, bg: Hex): ContrastPair => ({ name, fg, bg, min: 4.5 });
const graphic = (name: string, fg: Hex, bg: Hex): ContrastPair => ({ name, fg, bg, min: 3 });

/**
 * Every text/background and graphic/background pair on the design-system
 * board, plus the pairs the app adds (errors, text on navy). Checked by
 * tests/palette.test.ts. Map shades are not paired with white: each value is
 * always also given as text, so the shade is not the only way to read it.
 */
export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  // Text on white
  ...(["navy", "navy-700", "navy-600", "teal", "teal-hover", "teal-ink", "ink", "body", "muted", "red", "red-ink", "info-ink", "amber-ink"] as const).map(
    (k) => text(`${k} on white`, T[k], WHITE),
  ),
  // Text on the page background
  ...(["navy", "ink", "body", "muted", "teal"] as const).map((k) => text(`${k} on canvas`, T[k], CANVAS)),
  // Utilisation and pathway colours used as text on white
  ...Object.entries(UTILISATION_COLOURS).map(([k, c]) => text(`${k} text on white`, c.fill, WHITE)),
  ...Object.entries(PATHWAY_COLOURS).map(([k, c]) => text(`${k} text on white`, c, WHITE)),
  // Pills: utilisation, status and "suggested for review"
  ...Object.entries(UTILISATION_COLOURS).map(([k, c]) => text(`${k} pill`, c.ink, c.soft)),
  text("pass pill", T["teal-ink"], T["teal-soft"]),
  text("fail pill", T["red-ink"], T["red-soft"]),
  text("unknown pill", T["amber-ink"], T["amber-soft"]),
  text("not applicable pill", T.body, T["grey-soft"]),
  text("suggested pill", T["info-ink"], T["info-soft"]),
  text("navy pill", WHITE, T.navy),
  // Chips, selected rows, callouts, the banner and errors
  text("filter chip", T["teal-ink"], T["teal-wash"]),
  text("body on selected row", T.body, T["teal-wash"]),
  text("advisory callout", T["amber-ink"], T["callout-soft"]),
  text("synthetic banner", T["amber-ink"], T["amber-soft"]),
  text("error text", T["red-ink"], T["red-wash"]),
  text("muted on stripe", T.muted, T["line-soft"]),
  text("muted on blocked column", T.muted, T["red-wash"]),
  text("map label on land", MAP_LAND.label, MAP_LAND.fill),
  text("map label on sea", MAP_LAND.label, CANVAS),
  // Buttons
  text("primary button", WHITE, T.teal),
  text("primary button hover", WHITE, T["teal-hover"]),
  text("secondary button", T["navy-700"], WHITE),
  text("danger button", WHITE, T.red),
  text("danger button hover", WHITE, T["red-ink"]),
  text("danger secondary button hover", T.red, T["red-wash"]),
  text("secondary button hover", T["navy-700"], T["line-soft"]),
  text("filter chip hover", T.body, T["line-soft"]),
  // Text on navy (header, decision summary)
  text("white on navy", WHITE, T.navy),
  text("on-dark on navy", T["on-dark"], T.navy),
  text("on-dark-muted on navy", T["on-dark-muted"], T.navy),
  text("on-dark-error on navy", T["on-dark-error"], T.navy),
  text("teal-mist on navy", T["teal-mist"], T.navy),
  text("white on navy 600", WHITE, T["navy-600"]),
  text("line-soft on navy 600", T["line-soft"], T["navy-600"]),
  // The top bar's search field (ticket 27): typed text, placeholder and icon
  text("white on navy field", WHITE, T["navy-field"]),
  text("on-dark-muted on navy field", T["on-dark-muted"], T["navy-field"]),
  // Side navigation (ticket 27): the current page, counts, the "Admins only" tag and hover
  text("current nav item", T["teal-ink"], T["teal-wash"]),
  text("nav count", T.body, T["line-soft"]),
  text("ink on nav hover", T.ink, T["line-soft"]),
  text("nav tooltip", WHITE, T.navy),
  // Graphics: markers with white numbers, bars, control borders and focus rings
  ...Object.entries(UTILISATION_COLOURS).map(([k, c]) => text(`white number on ${k} marker`, WHITE, c.fill)),
  ...Object.entries(PATHWAY_COLOURS).map(([k, c]) => graphic(`${k} bar on white`, c, WHITE)),
  graphic("input border on white", T.field, WHITE),
  graphic("focus ring on white", T.teal, WHITE),
  graphic("focus ring on canvas", T.teal, CANVAS),
  graphic("focus ring on navy", T["teal-mist"], T.navy),
  graphic("focus ring on navy field", T["teal-mist"], T["navy-field"]),
  // The search field's border and the Menu and Sign out buttons' borders on navy (ticket 27)
  graphic("control border on navy", T["on-dark-muted"], T.navy),
  graphic("current nav item bar", T.teal, T["teal-wash"]),
  graphic("focus ring on current nav item", T.teal, T["teal-wash"]),
  graphic("selected chip border", T.teal, T["teal-wash"]),
];

/**
 * The selected-state outline passes against a shade when either of its lines
 * reaches 3:1 against it: amber on the dark shades, the navy halo on the light ones.
 */
export function selectionOutlineContrast(shade: Hex): number {
  return Math.max(contrastRatio(MAP_SELECTION.line, shade), contrastRatio(MAP_SELECTION.halo, shade));
}
