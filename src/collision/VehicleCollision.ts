import { COLLISION_CONFIG } from '../config/gameConfig';
import type { TrafficLane } from '../traffic/TrafficLane';
import type { Vehicle } from '../traffic/Vehicle';
import type { GroundPoint, TrafficQuery, VehicleHit } from './CollisionTypes';

/**
 * Player-versus-vehicle contact on the ground plane.
 *
 * Both bodies are axis-aligned boxes (vehicles only ever travel along X). Each frame the
 * test is swept: in the vehicle's own frame, the player moves from (last player position
 * − last vehicle position) to (this player position − this vehicle position). That
 * segment is tested against the vehicle box grown by the player's half-extents, so a
 * hop or a fast vehicle can't tunnel through between two frames, at any frame rate.
 *
 * Only lanes on the rows the player's footprint crosses this frame are examined.
 */
export class VehicleCollision {
  private readonly traffic: TrafficQuery;
  private readonly hit: VehicleHit = {
    vehicle: null as unknown as Vehicle,
    lane: null as unknown as TrafficLane,
    kind: 'front',
    time: 0,
    x: 0,
    z: 0,
    pushX: 0,
    pushZ: 0,
  };
  /** Vehicles examined in the last test (diagnostics). */
  tested = 0;

  constructor(traffic: TrafficQuery) {
    this.traffic = traffic;
  }

  /**
   * Tests the player's movement from `from` to `to` this frame against nearby vehicles.
   * Returns the earliest contact, or null. The result object is reused between calls.
   */
  test(from: GroundPoint, to: GroundPoint, halfX: number, halfZ: number): VehicleHit | null {
    const minRow = Math.floor(Math.min(from.z, to.z) - halfZ);
    const maxRow = Math.floor(Math.max(from.z, to.z) + halfZ);
    let bestT = Infinity;
    this.tested = 0;

    for (let row = minRow; row <= maxRow; row++) {
      const lane = this.traffic.laneAt(row);
      if (!lane) continue;
      const vehicles = lane.vehicles;
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        this.tested++;
        const t = this.sweep(v, from, to, halfX, halfZ, bestT);
        if (t >= 0 && t < bestT) {
          bestT = t;
          this.hit.vehicle = v;
          this.hit.lane = lane;
        }
      }
    }
    if (bestT === Infinity) return null;

    const h = this.hit;
    h.time = bestT;
    h.x = from.x + (to.x - from.x) * bestT;
    h.z = from.z + (to.z - from.z) * bestT;
    h.pushX = 0;
    h.pushZ = 0;
    if (h.kind === 'front') h.pushX = h.vehicle.direction;
    else h.pushZ = h.z < h.vehicle.z ? -1 : 1; // bounce back to the side they came from
    return h;
  }

  /**
   * Slab test of the relative segment against the expanded vehicle box. Returns the
   * entry time in [0, 1] (0 = already overlapping), or −1 for no contact. Records the
   * axis of entry in `this.hit.kind` when it beats `bestT`.
   */
  private sweep(v: Vehicle, from: GroundPoint, to: GroundPoint, halfX: number, halfZ: number, bestT: number): number {
    const margin = COLLISION_CONFIG.vehicleMargin;
    const ex = v.length / 2 - margin.length + halfX;
    const ez = v.width / 2 - margin.width + halfZ;

    let prevX = v.prevX;
    if (Math.abs(v.x - prevX) > COLLISION_CONFIG.maxSweepDistance) prevX = v.x; // wrapped or just placed
    const x0 = from.x - prevX;
    const z0 = from.z - v.z;
    const dx = to.x - v.x - x0;
    const dz = to.z - v.z - z0;

    // Cheap reject: the segment's X span misses the box entirely.
    if (Math.max(x0, x0 + dx) < -ex || Math.min(x0, x0 + dx) > ex) return -1;
    if (Math.max(z0, z0 + dz) < -ez || Math.min(z0, z0 + dz) > ez) return -1;

    let tEnter = 0;
    let tExit = 1;
    let axis: 'front' | 'side' = 'front';
    // X slab
    if (Math.abs(dx) < 1e-9) {
      if (x0 < -ex || x0 > ex) return -1;
    } else {
      let t1 = (-ex - x0) / dx;
      let t2 = (ex - x0) / dx;
      if (t1 > t2) [t1, t2] = [t2, t1];
      if (t1 > tEnter) tEnter = t1;
      if (t2 < tExit) tExit = t2;
    }
    // Z slab
    if (Math.abs(dz) < 1e-9) {
      if (z0 < -ez || z0 > ez) return -1;
    } else {
      let t1 = (-ez - z0) / dz;
      let t2 = (ez - z0) / dz;
      if (t1 > t2) [t1, t2] = [t2, t1];
      if (t1 > tEnter) {
        tEnter = t1;
        axis = 'side';
      }
      if (t2 < tExit) tExit = t2;
    }
    if (tEnter > tExit) return -1;
    // Already overlapping at the start of the frame (no entry to classify): treat as
    // being run into, which is the only way that can happen to a standing player.
    if (tEnter === 0) axis = 'front';
    if (tEnter < bestT) this.hit.kind = axis;
    return tEnter;
  }
}
