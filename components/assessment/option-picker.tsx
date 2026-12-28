"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { GreenUsePill } from "@/components/green-use-pill";
import { Card, Pill } from "@/components/ui";
import {
  HIDE_PARAM,
  OPTION_PARAM,
  assessmentQuery,
  parseHidden,
  selectOption,
  type OptionView,
} from "@/lib/assessment";
import { BAND_TONE, GATE1_TONE } from "./tones";

export type PickerOption = Pick<OptionView, "id" | "label" | "greenUse" | "detail" | "isSuggested" | "gate2Summary"> & {
  gate1Status: OptionView["gate1"]["status"];
  gate1Label: string;
  band: "high" | "moderate" | "low" | null;
};

interface Props {
  options: readonly PickerOption[];
  defaultOptionId: string | null;
  /** Each option's server-rendered Gate 1–3 detail, keyed by option ID. */
  panels: Readonly<Record<string, ReactNode>>;
}

/**
 * Chooses which options to include and which one is shown in detail (ticket
 * 16). Both are written to the URL (`?option=…&hide=…`), so the view survives
 * a reload and can be linked to; it must sit inside a `<Suspense>` boundary. At
 * least one option always stays included.
 */
export function OptionPicker({ options, defaultOptionId, panels }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const ids = useMemo(() => options.map((o) => o.id), [options]);
  // Read from the URL once; afterwards the picker holds its own state, so a
  // control responds at once, and each change is written back to the URL.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => parseHidden(searchParams.get(HIDE_PARAM), ids));
  const [requestedId, setRequestedId] = useState<string | null>(() => searchParams.get(OPTION_PARAM));
  const selectedId = selectOption(ids, hidden, requestedId, defaultOptionId);
  const visible = options.filter((o) => !hidden.has(o.id));
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  function navigate(optionId: string | null, nextHidden: ReadonlySet<string>) {
    setHidden(nextHidden);
    setRequestedId(optionId);
    const query = assessmentQuery(optionId, nextHidden, ids);
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  function toggle(id: string, include: boolean) {
    const next = new Set(hidden);
    if (include) next.delete(id);
    else next.add(id);
    navigate(selectOption(ids, next, selectedId, defaultOptionId), next);
  }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number | null = null;
    if (event.key === "ArrowRight") next = (index + 1) % visible.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + visible.length) % visible.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = visible.length - 1;
    if (next === null) return;
    event.preventDefault();
    const target = visible[next]!;
    tabRefs.current[target.id]?.focus();
    navigate(target.id, hidden);
  }

  const selected = options.find((o) => o.id === selectedId) ?? null;

  return (
    <>
      <Card aria-labelledby="opt-h" className="flex flex-col gap-3.5 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="opt-h" className="text-lg font-bold text-navy">Candidate options</h2>
          <span className="text-[13px] text-muted">Each option is assessed separately. Retain is the baseline.</span>
        </div>
        <fieldset className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-3">
          <legend className="sr-only">Select options to include</legend>
          {options.map((o) => {
            const included = !hidden.has(o.id);
            const onlyOne = included && visible.length === 1;
            const highlight = o.isSuggested
              ? "border-teal bg-teal-wash"
              : o.gate1Status === "restricted"
                ? "border-red-line bg-red-wash"
                : "border-line bg-white";
            return (
              <label key={o.id} className={`flex cursor-pointer flex-col gap-2.5 rounded-card border p-3.5 ${highlight}`}>
                <span className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={included}
                    disabled={onlyOne}
                    onChange={(e) => toggle(o.id, e.target.checked)}
                    aria-describedby={onlyOne ? "opt-last" : undefined}
                    className="mt-0.5 h-5 w-5 flex-none accent-teal"
                  />
                  <span className="flex flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-[15px] font-bold">{o.label}</span>
                      <GreenUsePill label={o.greenUse} />
                    </span>
                    <span className="text-[13px] text-muted">{o.detail}</span>
                  </span>
                </span>
                <span className="flex flex-wrap gap-1.5">
                  {o.isSuggested && <Pill tone="pass">Suggested for review</Pill>}
                  <Pill tone={GATE1_TONE[o.gate1Status]}>Gate 1: {o.gate1Label}</Pill>
                  <Pill tone={o.band ? BAND_TONE[o.band] : "neutral"}>{o.gate2Summary}</Pill>
                </span>
              </label>
            );
          })}
        </fieldset>
        <p id="opt-last" className="text-[13px] text-muted">
          {visible.length} of {options.length} options included. At least one option stays included.
        </p>
      </Card>

      {selected && (
        <>
          <div role="tablist" aria-label="Option shown in detail" className="flex flex-wrap gap-1.5 border-b border-line">
            {visible.map((o, i) => {
              const active = o.id === selected.id;
              const accent = o.gate1Status === "restricted" ? "border-red" : "border-teal";
              return (
                <button
                  key={o.id}
                  ref={(el) => {
                    tabRefs.current[o.id] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`tab-${o.id}`}
                  aria-selected={active}
                  aria-controls={`panel-${o.id}`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => navigate(o.id, hidden)}
                  onKeyDown={(e) => onTabKey(e, i)}
                  className={`-mb-px flex flex-wrap items-center gap-x-2 gap-y-1 border-b-[3px] px-4 py-3 text-sm ${
                    active ? `${accent} font-bold text-navy` : "border-transparent font-medium text-body hover:text-navy"
                  }`}
                >
                  {o.label}
                  <GreenUsePill label={o.greenUse} />
                </button>
              );
            })}
          </div>
          <div role="tabpanel" id={`panel-${selected.id}`} aria-labelledby={`tab-${selected.id}`} className="flex flex-col gap-6">
            {panels[selected.id]}
          </div>
        </>
      )}
    </>
  );
}
