import { PARCELS, type Utilisation } from "@/lib/mock-data";

const FILL: Record<Utilisation, string> = {
  Idle: "#b45309",
  Underutilised: "#0f766e",
  Utilised: "#12284c",
  Unknown: "#6b7686",
};

/** Dependency-free schematic map: illustrative points, never parcel boundaries. */
export function SchematicMap() {
  const counts = PARCELS.reduce<Record<string, number>>((acc, p) => {
    acc[p.utilisation] = (acc[p.utilisation] ?? 0) + 1;
    return acc;
  }, {});
  return (
    <>
      <svg
        role="img"
        aria-label="Schematic map of Peninsular Malaysia, Sabah and Sarawak with 12 numbered illustrative parcel points"
        viewBox="0 0 600 300"
        className="h-auto w-full rounded-lg bg-[#f1f6fa]"
      >
        <polygon points="50,15 75,20 110,60 135,90 140,150 138,200 150,250 130,275 110,265 95,240 75,215 60,180 50,140 40,100 35,60" fill="#dde6ef" stroke="#a9b8c8" strokeWidth="1.5" />
        <polygon points="300,250 330,200 380,190 420,150 450,100 480,50 520,45 560,80 575,110 540,140 520,190 480,230 420,265 350,280" fill="#dde6ef" stroke="#a9b8c8" strokeWidth="1.5" />
        <text x="185" y="40" fontSize="12" fill="#556070">Peninsular Malaysia</text>
        <text x="430" y="290" fontSize="12" fill="#556070">Sabah and Sarawak</text>
        {PARCELS.map((p) => (
          <g key={p.id}>
            <title>{`${p.n}. ${p.id} · ${p.district}, ${p.state} · ${p.utilisation}`}</title>
            <circle cx={p.map.x} cy={p.map.y} r="9" fill={FILL[p.utilisation]} stroke="#fff" strokeWidth="1.5" />
            <text x={p.map.x} y={p.map.y + 3} fontSize="9" fontWeight="700" fill="#fff" textAnchor="middle">
              {p.n}
            </text>
          </g>
        ))}
      </svg>
      <ul aria-label="Map legend" className="flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-body">
        {(Object.keys(FILL) as Utilisation[]).map((u) => (
          <li key={u} className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ background: FILL[u] }} />
            {u} ({counts[u] ?? 0})
          </li>
        ))}
      </ul>
    </>
  );
}
