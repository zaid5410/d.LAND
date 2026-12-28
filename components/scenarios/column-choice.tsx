"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { HIDE_PARAM, assessmentQuery } from "@/lib/assessment";
import { parseHiddenColumns, type ScenarioColumn } from "@/lib/scenarios";

interface ColumnChoice {
  columns: readonly ScenarioColumn[];
  baselineId: string | null;
  hidden: ReadonlySet<string>;
  /** The columns shown now, baseline first. Never empty when there is any option. */
  visible: readonly ScenarioColumn[];
  toggle: (id: string, include: boolean) => void;
}

const Context = createContext<ColumnChoice | null>(null);

/** The options shown on the Scenarios page, shared by every section that lists them. */
export function useColumnChoice(): ColumnChoice {
  const choice = useContext(Context);
  if (choice === null) throw new Error("useColumnChoice must be used inside a ColumnChoiceProvider");
  return choice;
}

/**
 * Holds which options the Scenarios page shows (ticket 17), so the comparison,
 * the likely emissions and the reductions and benefits (ticket 46) always show
 * the same ones. Hidden options are written to the URL (`?hide=…`), so the view
 * survives a reload and can be linked to; it must sit inside a `<Suspense>`
 * boundary. The baseline is always shown, and at least one column always stays.
 */
export function ColumnChoiceProvider({
  columns,
  baselineId,
  children,
}: {
  columns: readonly ScenarioColumn[];
  baselineId: string | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const ids = useMemo(() => columns.map((c) => c.id), [columns]);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => parseHiddenColumns(searchParams.get(HIDE_PARAM), ids, baselineId));
  const visible = columns.filter((c) => !hidden.has(c.id));

  function toggle(id: string, include: boolean) {
    const next = new Set(hidden);
    if (include) next.delete(id);
    else next.add(id);
    setHidden(next);
    const query = assessmentQuery(null, next, ids);
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  return <Context value={{ columns, baselineId, hidden, visible, toggle }}>{children}</Context>;
}
