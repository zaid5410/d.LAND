// The 16 states and federal territories of Malaysia (ticket 23, D19).
//
// Fixed order: the 13 states in alphabetical order, then the three federal
// territories. Summaries by state (ticket 25) list every entry in this order,
// including those with no parcels. Names are spelt exactly as data/parcels.json
// spells them, and validation (§9.4) accepts no other `state` value.
//
// `code` is the three-letter code used in synthetic parcel IDs (`DL-SEL-001`).
// `region` is the side of the schematic map the state is drawn on (§10.5).

export type StateRegion = "peninsular" | "borneo";

export interface StateInfo {
  /** Name as the data spells it, for example "W.P. Kuala Lumpur". */
  name: string;
  /** Three-letter code used in synthetic parcel IDs. */
  code: string;
  region: StateRegion;
  kind: "state" | "federal_territory";
}

export const STATES = [
  { name: "Johor", code: "JHR", region: "peninsular", kind: "state" },
  { name: "Kedah", code: "KDH", region: "peninsular", kind: "state" },
  { name: "Kelantan", code: "KTN", region: "peninsular", kind: "state" },
  { name: "Melaka", code: "MLK", region: "peninsular", kind: "state" },
  { name: "Negeri Sembilan", code: "NSN", region: "peninsular", kind: "state" },
  { name: "Pahang", code: "PHG", region: "peninsular", kind: "state" },
  { name: "Perak", code: "PRK", region: "peninsular", kind: "state" },
  { name: "Perlis", code: "PLS", region: "peninsular", kind: "state" },
  { name: "Pulau Pinang", code: "PNG", region: "peninsular", kind: "state" },
  { name: "Sabah", code: "SBH", region: "borneo", kind: "state" },
  { name: "Sarawak", code: "SWK", region: "borneo", kind: "state" },
  { name: "Selangor", code: "SEL", region: "peninsular", kind: "state" },
  { name: "Terengganu", code: "TRG", region: "peninsular", kind: "state" },
  { name: "W.P. Kuala Lumpur", code: "WPK", region: "peninsular", kind: "federal_territory" },
  { name: "W.P. Putrajaya", code: "PJY", region: "peninsular", kind: "federal_territory" },
  { name: "W.P. Labuan", code: "LBN", region: "borneo", kind: "federal_territory" },
] as const satisfies readonly StateInfo[];

export type StateName = (typeof STATES)[number]["name"];

/** State names in the fixed order. */
export const STATE_NAMES: readonly StateName[] = STATES.map((s) => s.name);

const BY_NAME: ReadonlyMap<string, StateInfo> = new Map(STATES.map((s) => [s.name, s]));

export function isStateName(value: string): value is StateName {
  return BY_NAME.has(value);
}

/** The entry for a state name, or undefined if it is not one of the 16. */
export function stateInfo(name: string): StateInfo | undefined {
  return BY_NAME.get(name);
}
