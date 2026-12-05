import { formatPoints, type BaselineDeltaView } from "@/lib/scenarios";

/**
 * One option's score against the retain baseline (§8.4). A difference is only
 * shown when both scores are complete; otherwise the cell says why not.
 */
export function BaselineDelta({ delta }: { delta: BaselineDeltaView }) {
  switch (delta.kind) {
    case "baseline":
      return <span className="text-muted">Baseline</span>;
    case "no_baseline":
      return <span className="text-muted">No baseline</span>;
    case "not_compared":
      return <span className="text-muted">{delta.reason}</span>;
    case "difference":
      return <span className="font-semibold">{formatPoints(delta.points)}</span>;
  }
}
