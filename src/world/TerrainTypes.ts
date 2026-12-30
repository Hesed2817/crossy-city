/** Data describing the generated world. No Babylon.js types: this is pure layout. */

/** What a whole run of rows is: the unit of city layout. */
export type SegmentKind = 'park' | 'road' | 'plaza';

/** What a single row is. Road segments produce sidewalk + road rows. */
export type RowKind = 'park' | 'sidewalk' | 'road' | 'plaza';

export type SideDecor = 'park' | 'buildings';

/** Something occupying a tile inside the playable band. Decorative for now; a later phase can block on it. */
export type ObstacleKind = 'tree' | 'bush' | 'planter' | 'fountain';

export interface Segment {
  id: number;
  kind: SegmentKind;
  /** First row of the segment. */
  start: number;
  /** Number of rows. */
  length: number;
  /** Seed for everything decorated across the whole segment (buildings span rows). */
  seed: number;
  sideDecor: SideDecor;
  /** Road segments only. */
  lanes: number;
  /** Road segments only: column at the centre of a zebra crossing, or null. */
  crossingCol: number | null;
}

export interface RowData {
  row: number;
  kind: RowKind;
  segment: Segment;
  /** Height of the walkable surface. */
  surface: number;
  /** Road rows: lane index from the near side (0) and lane count. */
  lane: number;
  /** Road rows: travel direction along X (+1 or −1); 0 for every other row. */
  direction: 1 | -1 | 0;
  /** Sidewalk rows: which side of the road they are on. */
  roadSide: 'near' | 'far' | null;
  /** Playable-band tiles occupied by props, keyed by column. */
  obstacles: ReadonlyMap<number, ObstacleKind>;
  /** True for the protected spawn area. */
  safe: boolean;
  /** Seed for this row's purely cosmetic randomness. */
  seed: number;
}
