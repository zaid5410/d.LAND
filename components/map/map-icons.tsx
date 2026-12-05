// Stroke icons for the map's zoom and pan buttons (ticket 28). Decorative: each
// button has its own aria-label.

const PATHS = {
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  left: "M15 6l-6 6 6 6",
  right: "M9 6l6 6-6 6",
  reset: "M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4",
} as const;

export type MapIconName = keyof typeof PATHS;

export function MapIcon({ name }: { name: MapIconName }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}
