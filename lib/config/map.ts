// Shading classes for the interactive state map (ticket 28; ARCHITECTURE.md §10.5).
//
// The map shades each state in five classes, using the five colours of
// MAP_SCALE (lib/config/palette.ts), light to dark. Class 0 is a state with
// none. Classes 1 to 4 start at zero and at each limit below, so with the
// hectare limits [5, 10, 20]: more than 0 and under 5 ha, 5 to under 10 ha,
// 10 to under 20 ha, and 20 ha or more.

export type MapShadeMode = "hectares" | "parcels";

/** The three limits between classes 1–2, 2–3 and 3–4, ascending, for each mode. */
export const MAP_CLASS_LIMITS: Readonly<Record<MapShadeMode, readonly [number, number, number]>> = {
  /** Idle plus underutilised hectares. */
  hectares: [5, 10, 20],
  /** Idle plus underutilised parcels: 1, 2, 3, then 4 or more. */
  parcels: [2, 3, 4],
};
