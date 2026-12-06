import { MetricTile } from "@/components/ui";
import { keyFigures } from "@/lib/overview";
import type { PortfolioSummary } from "@/lib/portfolio";

/**
 * The Overview's four key figures (ticket 29), from the summary of the parcels
 * shown. Two columns on a phone, up to four side by side from 640 px.
 */
export function MetricTiles({ summary }: { summary: PortfolioSummary }) {
  return (
    <section aria-label="Key figures" className="grid grid-cols-2 gap-2.5 sm:grid-cols-[repeat(auto-fit,minmax(200px,1fr))] sm:gap-4">
      {keyFigures(summary).map((t) => (
        <MetricTile
          key={t.label}
          label={t.label}
          value={
            <>
              {/* A long figure ("RM 2,046,000") steps down a size on a phone so it stays on one line. */}
              <span className={t.value.length > 9 ? "whitespace-nowrap max-sm:text-xl" : undefined}>{t.value}</span>
              {t.valueSuffix && <span className="text-lg font-semibold text-muted"> {t.valueSuffix}</span>}
            </>
          }
          note={t.note}
          className="min-w-0 max-sm:p-3.5"
        >
          {t.bar && (
            // The note gives the same figures as text; the bar is decoration.
            <div aria-hidden="true" className="flex h-2 overflow-hidden rounded-full bg-line-soft">
              <span className="bg-idle" style={{ width: `${t.bar.idlePct}%` }} />
              <span className="bg-under" style={{ width: `${t.bar.underutilisedPct}%` }} />
            </div>
          )}
        </MetricTile>
      ))}
    </section>
  );
}
