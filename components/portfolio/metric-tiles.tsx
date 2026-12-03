import { metricTiles } from "@/lib/overview";
import type { PortfolioSummary } from "@/lib/portfolio";

export function MetricTiles({ summary, totalParcels }: { summary: PortfolioSummary; totalParcels: number }) {
  return (
    <section aria-label="Key figures" className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-4">
      {metricTiles(summary, totalParcels).map((t) => (
        <div key={t.label} className="flex flex-col gap-1.5 rounded-[10px] border border-line bg-white p-[18px]">
          <span className="text-[13px] font-semibold text-muted">{t.label}</span>
          <span className="text-2xl font-bold sm:whitespace-nowrap tracking-tight text-navy">{t.value}</span>
          <span className="text-xs text-subtle">{t.note}</span>
        </div>
      ))}
    </section>
  );
}
