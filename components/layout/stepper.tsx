export type StepState = "done" | "current" | "todo" | "hold";
const STEPS = ["Identify", "Validate", "Assess", "Recommend", "Authorise", "Monitor"] as const;

export function Stepper({ states, holdLabel }: { states: StepState[]; holdLabel?: string }) {
  return (
    <div className="border-b border-line bg-white">
      <ol aria-label="Decision process" className="mx-auto flex max-w-[1100px] flex-wrap gap-1 px-4 sm:px-6 py-2.5 text-[13px]">
        {STEPS.map((name, i) => {
          const s = states[i] ?? "todo";
          const cls =
            s === "done"
              ? "bg-teal-soft text-teal-ink"
              : s === "current"
                ? "bg-navy font-semibold text-white"
                : s === "hold"
                  ? "bg-red-soft font-semibold text-red-ink"
                  : "bg-line-soft text-body";
          return (
            <li key={name} className={`rounded-full px-3 py-1.5 ${cls}`} aria-current={s === "current" ? "step" : undefined}>
              {i + 1} {name}
              {s === "done" ? " ✓" : ""}
              {s === "hold" && holdLabel ? `: ${holdLabel}` : ""}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
