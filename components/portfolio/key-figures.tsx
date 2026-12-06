import { MetricTile } from "@/components/ui";
import { keyFigures, type OverviewFigures } from "@/lib/overview";

/** Short text below 640 px and the full text from 640 px (artboards 2 and 1). */
function Responsive({ short, full }: { short: string; full: string }) {
  if (short === full) return <>{full}</>;
  return (
    <>
      <span className="sm:hidden">{short}</span>
      <span className="hidden sm:inline">{full}</span>
    </>
  );
}

/**
 * The Overview's four key figures (ticket 29): parcels and hectares; idle and
 * underutilised land, with the two split in a bar and in text; parcels with an
 * option suggested for review; and the holding cost with its denominator.
 */
export function KeyFigures({ figures }: { figures: OverviewFigures }) {
  const { idle } = figures;
  const area = idle.combined.ha;
  return (
    <section
      aria-label="Key figures"
      className="grid grid-cols-2 gap-2.5 sm:grid-cols-[repeat(auto-fit,minmax(200px,1fr))] sm:gap-4"
    >
      {keyFigures(figures).map((f) => (
        <MetricTile
          key={f.id}
          data-testid={`figure-${f.id}`}
          className="min-w-0 max-sm:p-3.5"
          label={<Responsive short={f.shortLabel} full={f.label} />}
          value={
            <>
              {/* Artboard 2 sets the long ringgit figure smaller, so it stays on one line at 360 px. */}
              <span className={f.id === "cost" ? "max-sm:whitespace-nowrap max-sm:text-lg" : undefined}>{f.value}</span>
              {f.valueSuffix && (
                <>
                  {" "}
                  <span className="text-lg font-semibold text-muted">{f.valueSuffix}</span>
                </>
              )}
            </>
          }
          note={<Responsive short={f.shortNote} full={f.note} />}
        >
          {f.id === "idle" && area > 0 && (
            <div aria-hidden="true" className="flex h-2 overflow-hidden rounded-full bg-line-soft max-sm:hidden">
              <span className="bg-idle" style={{ width: `${(idle.idle.ha / area) * 100}%` }} />
              <span className="bg-under" style={{ width: `${(idle.underutilised.ha / area) * 100}%` }} />
            </div>
          )}
        </MetricTile>
      ))}
    </section>
  );
}
