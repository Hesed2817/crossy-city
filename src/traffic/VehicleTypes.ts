import { VEHICLE_CONFIG } from '../config/gameConfig';

export type VehicleType = keyof typeof VEHICLE_CONFIG;

export const VEHICLE_TYPES = Object.keys(VEHICLE_CONFIG) as VehicleType[];

/** Spawn weights per type, for weighted picking. */
export const VEHICLE_WEIGHTS = Object.fromEntries(
  VEHICLE_TYPES.map((type) => [type, VEHICLE_CONFIG[type].weight]),
) as Record<VehicleType, number>;

export type PartShape = 'box' | 'wheel';

/**
 * One primitive of a vehicle, in vehicle space: origin on the road at the vehicle's
 * centre, facing +X, +Z to its left. Boxes are sized directly; wheels are cylinders
 * with diameter `sx`/`sy` and width `sz`, axle along Z.
 */
export interface VehiclePart {
  shape: PartShape;
  /** Paint colour (hex): parts with the same shape and colour share one draw call. */
  color: string;
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
}
