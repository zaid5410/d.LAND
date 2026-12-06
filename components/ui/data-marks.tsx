import { markerPath } from "@/lib/markers";
import type { Outcome, Utilisation } from "@/lib/types";

// Small marks that go beside a label (tickets 29 and 30; D22): the utilisation
// marker shape and the suggested-pathway colour. Decorative: the label beside
// each one says the same in words, so colour is never the only cue.

/** The theme fill for each utilisation's shape. */
const UTILISATION_FILL: Readonly<Record<Utilisation, string>> = {
  idle: "fill-idle",
  underutilised: "fill-under",
  utilised: "fill-utilised",
  unknown: "fill-unknown",
};

/** The theme background for each outcome's bar or swatch. */
export const PATHWAY_BG: Readonly<Record<Outcome, string>> = {
  retain: "bg-path-retain",
  repurpose: "bg-path-repurpose",
  lease_shared: "bg-path-lease",
  consider_disposal: "bg-path-disposal",
  further_review: "bg-path-review",
};

/** The utilisation's marker shape (circle, diamond, square or triangle), as on the map. */
export function UtilisationIcon({ utilisation, size = 12 }: { utilisation: Utilisation; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 22 22" className="shrink-0">
      <path d={markerPath(utilisation, 11, 11, 7)} className={UTILISATION_FILL[utilisation]} />
    </svg>
  );
}

/** A small square in the outcome's colour. */
export function PathwaySwatch({ outcome }: { outcome: Outcome }) {
  return <span aria-hidden="true" className={`inline-block size-2 shrink-0 rounded-[2px] ${PATHWAY_BG[outcome]}`} />;
}
