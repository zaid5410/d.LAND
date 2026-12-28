import { GREEN_USES, type GreenUse, type LandOption, type Pathway } from "./types";

// Green and interim use labels on options (ticket 47; ARCHITECTURE.md §10.11,
// D33). Pure and browser-safe. A label says what an option is mainly for. It is
// not a pathway, and the decision engine never reads it: it earns no points and
// passes no check.

export const GREEN_USE_FIELD_LABEL = "Green or interim use";

export const GREEN_USE_LABELS: Readonly<Record<GreenUse, string>> = {
  green_space: "Green space",
  flood_retention: "Flood retention",
  green_corridor: "Green corridor",
  habitat: "Habitat",
  temporary_community: "Temporary community use",
};

/** What each label means, for the Method page. */
export const GREEN_USE_GUIDANCE: Readonly<Record<GreenUse, string>> = {
  green_space: "open or planted land kept for people to use",
  flood_retention: "land left free to hold water after heavy rain",
  green_corridor: "a planted strip that links other green areas",
  habitat: "land kept for plants and wildlife",
  temporary_community: "a community use for a limited time, with a review date",
};

/** The form's and the history's word for an option without a label. The read-only screens show nothing. */
export const NO_GREEN_USE = "None";

/** "Habitat", or null when the option has no label. */
export function greenUseLabel(option: Pick<LandOption, "greenUse">): string | null {
  return option.greenUse === undefined ? null : GREEN_USE_LABELS[option.greenUse];
}

export function isGreenUse(value: unknown): value is GreenUse {
  return (GREEN_USES as readonly unknown[]).includes(value);
}

/** A buyer's use is not controlled, so a disposal option carries no label. */
export function pathwayTakesGreenUse(pathway: Pathway): boolean {
  return pathway !== "consider_disposal";
}

/** An interim use always has a date on which it is looked at again. */
export function greenUseNeedsReviewDate(greenUse: GreenUse): boolean {
  return greenUse === "temporary_community";
}

/** The history line for a label set, changed or removed: "Green or interim use: None → Habitat". */
export function describeGreenUseChange(before: Pick<LandOption, "greenUse">, after: Pick<LandOption, "greenUse">): string[] {
  if (before.greenUse === after.greenUse) return [];
  return [`${GREEN_USE_FIELD_LABEL}: ${greenUseLabel(before) ?? NO_GREEN_USE} → ${greenUseLabel(after) ?? NO_GREEN_USE}`];
}
