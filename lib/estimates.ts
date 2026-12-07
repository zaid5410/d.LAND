import type { EstimateSource, Parcel } from "./types";

// Estimated lots (ticket 36, D25; ARCHITECTURE.md §9.1, §10.2).
//
// The 69 idle lots behind the two learning figures (tickets 33 and 34) are
// listed as parcels. Each is built from a figure's totals only: its area is an
// equal share of a figure row, and nothing else about it is known. Every
// screen that shows one marks it with ESTIMATE_LABEL, and the counts say how
// many parcels are synthetic and how many are estimated.

/** The pill on every estimated lot. */
export const ESTIMATE_LABEL = "Estimated, for learning only";

const FIGURE_NAMES: Readonly<Record<EstimateSource, string>> = {
  kl_idle_figure: "the Kuala Lumpur idle-land figure",
  ptp_idle_figure: "the PTP idle-land figure",
};

/** The note beside the pill on a parcel's own panel and page. */
export function estimateNote(source: EstimateSource): string {
  return (
    `An estimated lot from ${FIGURE_NAMES[source]}: its area is an equal share of the figure's total, ` +
    "and nothing else about it is known. For learning purposes only, not for official use."
  );
}

/** How many of the parcels are synthetic and how many estimated. */
export function countParcels(parcels: readonly Pick<Parcel, "estimateOf">[]): { synthetic: number; estimated: number } {
  const estimated = parcels.filter((p) => p.estimateOf !== undefined).length;
  return { synthetic: parcels.length - estimated, estimated };
}

/**
 * The parcels in words, for example "40 synthetic parcels and 69 estimated
 * lots", or "40 synthetic parcels" when there are no estimated lots.
 */
export function describeParcels(parcels: readonly Pick<Parcel, "estimateOf">[]): string {
  const { synthetic, estimated } = countParcels(parcels);
  const syntheticText = `${synthetic} synthetic ${synthetic === 1 ? "parcel" : "parcels"}`;
  if (estimated === 0) return syntheticText;
  return `${syntheticText} and ${estimated} estimated ${estimated === 1 ? "lot" : "lots"}`;
}
