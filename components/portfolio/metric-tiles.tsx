import { MetricTile } from "@/components/ui";
import { metricTiles } from "@/lib/overview";
import type { PortfolioSummary } from "@/lib/portfolio";

export function MetricTiles({ summary, totalParcels }: { summary: PortfolioSummary; totalParcels: number }) {
  return (
    <section aria-label="Key figures" className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-4">
      {metricTiles(summary, totalParcels).map((t) => (
        <MetricTile key={t.label} label={t.label} value={t.value} note={t.note} />
      ))}
    </section>
  );
}
