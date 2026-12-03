import { SCORING_CONFIG, type ScoringConfig } from "./config/scoring";
import { recommendParcel } from "./decision-engine";
import type { ActionRow, Outcome, Parcel, ParcelRecommendation, ReviewFlag } from "./types";

// Action tracker defaults (ARCHITECTURE.md §10.4). Pure: no database access.
//
// Default rows are computed on every request from Gate 3 and never stored.
// A saved row replaces the default for its parcel (`mergeActions`).

/** Review trigger for a parcel with a suggested option, by outcome. */
export const PATHWAY_REVIEW_TRIGGERS: Readonly<Record<Exclude<Outcome, "further_review">, string>> = {
  retain: "Change in the current use or strategic requirement",
  repurpose: "Change in funding, required consents or evidence",
  lease_shared: "Change in operator interest, required consents or evidence",
  consider_disposal: "Change in valuation advice, required consents or evidence",
};

/** Review trigger for a `further_review` parcel, by its first review flag. */
export const FLAG_REVIEW_TRIGGERS: Readonly<Record<ReviewFlag, string>> = {
  no_eligible_options: "Gate 1 checks resolved",
  missing_evidence: "Missing ratings recorded",
  tie: "Panel view on the tied options recorded",
  low_score: "New evidence changes the score",
  material_trade_off: "Trade-off against retain (baseline) considered",
  no_baseline: "Retain (baseline) option recorded",
};

/** Used only for a parcel with no options at all, which validation should prevent. */
export const NO_OPTIONS_NEXT_ACTION = "Record the options for this parcel";
export const FALLBACK_REVIEW_TRIGGER = "New evidence recorded";

/** Shown when the option has no lead agency recorded. */
export function agencyToBeConfirmed(ministry: string): string {
  return `${ministry} (to be confirmed)`;
}

/**
 * The option a parcel's next step is about:
 * 1. the first suggested option (a single suggestion, or the first of a tie,
 *    a low score, a trade-off or a missing baseline);
 * 2. otherwise the first option whose ratings are missing;
 * 3. otherwise the first option blocked at Gate 1, preferring one that needs
 *    verification over one that is restricted;
 * 4. otherwise the first option.
 */
function focusOptionId(parcel: Parcel, rec: ParcelRecommendation): string | null {
  const blocked = (status: "verification_required" | "restricted") =>
    rec.assessments.find((a) => a.gate1.status === status)?.optionId;
  return (
    rec.suggestedOptionIds[0] ??
    rec.missingEvidence[0]?.optionId ??
    blocked("verification_required") ??
    blocked("restricted") ??
    parcel.options[0]?.id ??
    null
  );
}

/**
 * The default action row for one parcel, from the Gate 3 details of the
 * option its next step is about. Every default starts as `not_started`,
 * version 0, never saved. There is no "approved" status (D7).
 */
export function buildDefaultAction(parcel: Parcel, rec: ParcelRecommendation): ActionRow {
  const optionId = focusOptionId(parcel, rec);
  const gate3 = rec.assessments.find((a) => a.optionId === optionId)?.gate3 ?? null;
  const firstFlag = rec.flags[0];
  const reviewTrigger =
    rec.outcome === "further_review"
      ? firstFlag !== undefined
        ? FLAG_REVIEW_TRIGGERS[firstFlag]
        : FALLBACK_REVIEW_TRIGGER
      : PATHWAY_REVIEW_TRIGGERS[rec.outcome];

  return {
    parcelId: parcel.id,
    responsibleAgency: gate3?.leadAgency?.trim() || agencyToBeConfirmed(parcel.ministry),
    nextAction: gate3?.nextAction.trim() || NO_OPTIONS_NEXT_ACTION,
    approvalStatus: "not_started",
    dueDate: gate3?.reviewDate ?? null,
    reviewTrigger,
    version: 0,
    updatedAt: null,
  };
}

/** One default action row per parcel, in parcel order. Pure and deterministic. */
export function buildDefaultActions(parcels: readonly Parcel[], config: ScoringConfig = SCORING_CONFIG): ActionRow[] {
  return parcels.map((p) => buildDefaultAction(p, recommendParcel(p, config)));
}

/**
 * The rows the tracker shows: each parcel's saved row if it has one,
 * otherwise its default. Keeps the order of `defaults`. Saved rows for
 * parcels that are not in `defaults` are ignored. Inputs are not changed.
 */
export function mergeActions(defaults: readonly ActionRow[], savedRows: readonly ActionRow[]): ActionRow[] {
  const saved = new Map(savedRows.map((row) => [row.parcelId, row]));
  return defaults.map((row) => saved.get(row.parcelId) ?? row);
}
