import type { Tone } from "@/components/ui";
import type { CheckStatus, Gate1Status, ScoreBand } from "@/lib/types";

// Pill tones for the assessment screen (ARCHITECTURE.md §11). Colour is never
// the only cue: every pill also carries its status in words.

export const CHECK_TONE: Readonly<Record<CheckStatus, Tone>> = {
  pass: "pass",
  fail: "fail",
  unknown: "warn",
  not_applicable: "neutral",
};

export const GATE1_TONE: Readonly<Record<Gate1Status, Tone>> = {
  eligible: "pass",
  restricted: "fail",
  verification_required: "warn",
};

export const BAND_TONE: Readonly<Record<ScoreBand, Tone>> = {
  high: "navy",
  moderate: "navySoft",
  low: "neutral",
};
