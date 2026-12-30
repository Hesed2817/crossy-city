import type { TrafficLane } from '../traffic/TrafficLane';
import type { Vehicle } from '../traffic/Vehicle';
import type { ObstacleKind, RowData } from '../world/TerrainTypes';

/** What static-obstacle collision needs from the world. WorldManager satisfies this. */
export interface ObstacleWorld {
  readonly firstRow: number;
  readonly lastRow: number;
  getRow(row: number): RowData;
}

/** What vehicle collision needs from traffic. TrafficManager satisfies this. */
export interface TrafficQuery {
  laneAt(row: number): TrafficLane | undefined;
}

/** A point on the ground plane (the player's feet), in world units. */
export interface GroundPoint {
  x: number;
  z: number;
}

/**
 * How the player met the vehicle: `front` = the vehicle drove into them along X
 * (front or back bumper); `side` = they hopped into its flank along Z.
 */
export type HitKind = 'front' | 'side';

export interface VehicleHit {
  vehicle: Vehicle;
  lane: TrafficLane;
  kind: HitKind;
  /** When in this frame contact began: 0 = at the previous frame, 1 = now. */
  time: number;
  /** Player position at the moment of contact (may be earlier than this frame's end). */
  x: number;
  z: number;
  /** Unit direction the player is thrown: along X for `front`, along Z for `side`. */
  pushX: number;
  pushZ: number;
}

export interface BlockedTile {
  col: number;
  row: number;
  kind: ObstacleKind;
}
