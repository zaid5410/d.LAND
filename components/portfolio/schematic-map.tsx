import { MAP_LAND, UTILISATION_COLOURS } from "@/lib/config/palette";
import { MAP_VIEWBOX, projectParcels, spreadPoints } from "@/lib/map";
import { UTILISATION_LABELS, type OverviewParcel } from "@/lib/overview";
import type { Utilisation } from "@/lib/types";

// Schematic map (ARCHITECTURE.md §10.5): a dependency-free SVG with markers
// placed by `projectParcels`. No tiles, no external requests, no boundaries.

export const MAP_CAPTION = "Schematic, illustrative locations — not parcel boundaries.";

/** Marker colours by utilisation. Each marker also carries a number, keyed below the map. */
export const UTILISATION_FILL: Readonly<Record<Utilisation, string>> = {
  idle: UTILISATION_COLOURS.idle.fill,
  underutilised: UTILISATION_COLOURS.underutilised.fill,
  utilised: UTILISATION_COLOURS.utilised.fill,
  unknown: UTILISATION_COLOURS.unknown.fill,
};

type MapParcel = Pick<OverviewParcel, "number" | "id" | "district" | "state" | "utilisation" | "location">;

export function SchematicMap({ parcels }: { parcels: readonly MapParcel[] }) {
  const { placed: projected, unplaced } = projectParcels(parcels);
  // Nearby parcels (for example Kuala Lumpur and Petaling) would hide each
  // other's numbers, so overlapping markers are moved apart.
  const spread = spreadPoints(projected.map((p) => p.point));
  const placed = projected.map((p, i) => ({ parcel: p.parcel, point: spread[i]! }));
  const counts = new Map<Utilisation, number>();
  for (const p of parcels) counts.set(p.utilisation, (counts.get(p.utilisation) ?? 0) + 1);

  return (
    <figure className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-4">
        <svg
          role="img"
          aria-labelledby="map-svg-title"
          viewBox={`0 0 ${MAP_VIEWBOX.width} ${MAP_VIEWBOX.height}`}
          className="h-auto min-w-0 flex-[4_1_320px] rounded-control bg-canvas"
        >
          <title id="map-svg-title">
            {`Schematic map of Peninsular Malaysia, Sabah and Sarawak with ${placed.length} numbered illustrative parcel ${placed.length === 1 ? "point" : "points"}. The key below lists each number.`}
          </title>
          <polygon
            points="50,15 75,20 110,60 135,90 140,150 138,200 150,250 130,275 110,265 95,240 75,215 60,180 50,140 40,100 35,60"
            fill={MAP_LAND.fill}
            stroke={MAP_LAND.stroke}
            strokeWidth="1.5"
          />
          <polygon
            points="300,250 330,200 380,190 420,150 450,100 480,50 520,45 560,80 575,110 540,140 520,190 480,230 420,265 350,280"
            fill={MAP_LAND.fill}
            stroke={MAP_LAND.stroke}
            strokeWidth="1.5"
          />
          <text x="185" y="40" fontSize="12" fill={MAP_LAND.label}>
            Peninsular Malaysia
          </text>
          <text x="430" y="290" fontSize="12" fill={MAP_LAND.label}>
            Sabah and Sarawak
          </text>
          {placed.map(({ parcel, point }) => (
            <g key={parcel.id} data-parcel-id={parcel.id}>
              <title>{`${parcel.number}. ${parcel.id} · ${parcel.district}, ${parcel.state} · ${UTILISATION_LABELS[parcel.utilisation]}`}</title>
              <circle cx={point.x} cy={point.y} r="9" fill={UTILISATION_FILL[parcel.utilisation]} stroke={MAP_LAND.markerText} strokeWidth="1.5" />
              <text x={point.x} y={point.y + 3} fontSize="9" fontWeight="700" fill={MAP_LAND.markerText} textAnchor="middle">
                {parcel.number}
              </text>
            </g>
          ))}
        </svg>

        <div className="flex min-w-[150px] flex-[1_1_150px] flex-col gap-2">
          <h3 className="text-sm font-bold text-navy">Location not recorded</h3>
          {unplaced.length === 0 ? (
            <p className="text-[13px] text-muted">Every parcel shown has a recorded location.</p>
          ) : (
            <ul aria-label="Parcels with location not recorded" className="flex flex-col gap-1.5 text-[13px] text-body">
              {unplaced.map((p) => (
                <li key={p.id}>
                  <span className="font-semibold">{p.id}</span> · {p.district}, {p.state} ·{" "}
                  {UTILISATION_LABELS[p.utilisation]} — location not recorded
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <figcaption className="text-xs text-muted">{MAP_CAPTION}</figcaption>

      <ul aria-label="Map legend" className="flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-body">
        {(Object.keys(UTILISATION_FILL) as Utilisation[]).map((u) => (
          <li key={u} className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ background: UTILISATION_FILL[u] }} />
            {UTILISATION_LABELS[u]} ({counts.get(u) ?? 0})
          </li>
        ))}
      </ul>

      {placed.length > 0 && (
        <ul aria-label="Map key" className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-x-4 gap-y-1 text-[13px] text-body">
          {placed.map(({ parcel }) => (
            <li key={parcel.id}>
              <span className="font-semibold">{parcel.number}</span> · {parcel.id} · {parcel.district},{" "}
              {parcel.state} · {UTILISATION_LABELS[parcel.utilisation]}
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}
