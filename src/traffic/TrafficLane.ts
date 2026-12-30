import { DIFFICULTY_CONFIG, TRAFFIC_CONFIG, VEHICLE_CONFIG } from '../config/gameConfig';
import type { TrafficDifficulty } from '../scoring/DifficultyManager';
import { createRandom, hashSeed, pickWeighted } from '../world/random';
import type { RowData } from '../world/TerrainTypes';
import type { Vehicle } from './Vehicle';
import type { VehicleFactory } from './VehicleFactory';
import type { VehiclePool } from './VehiclePool';
import { VEHICLE_WEIGHTS, type VehicleType } from './VehicleTypes';

export type LaneType = keyof typeof TRAFFIC_CONFIG.gaps;

/**
 * One road lane's traffic. Vehicles sit on a closed loop (wider than any view) and the
 * whole lane moves at one speed, so the spacing set at creation is preserved forever:
 * vehicles can never catch up with or overlap each other.
 *
 * Positions are a function of the global traffic clock, not of when the lane was
 * created, so the same world seed shows the same traffic at the same moment.
 */
export class TrafficLane {
  readonly row: number;
  readonly z: number;
  readonly direction: 1 | -1;
  readonly speed: number;
  readonly laneType: LaneType;
  readonly vehicles: Vehicle[] = [];
  /** Settings the lane was generated with (fixed for its lifetime). */
  readonly difficulty: TrafficDifficulty;
  /** Density actually applied after the fairness caps. */
  readonly density: number;
  /** Smallest gap any two vehicles in this lane can have. */
  readonly minGap: number;
  /** Traffic clock at which the lane stopped, or null while it is running. */
  private haltedAt: number | null = null;

  constructor(data: RowData, pool: VehiclePool, factory: VehicleFactory, difficulty: TrafficDifficulty) {
    if (data.kind !== 'road' || data.direction === 0) throw new Error(`Row ${data.row} is not a road lane`);
    this.row = data.row;
    this.z = data.row + 0.5; // tile centre: vehicles are centred in the lane
    this.direction = data.direction;
    const { lanes } = data.segment;
    this.laneType = lanes === 1 ? 'single' : data.lane === 0 || data.lane === lanes - 1 ? 'outer' : 'inner';

    // Traffic randomness derives from the row seed: reproducible, different per lane.
    const random = createRandom(hashSeed(data.seed, 0x7a11c));
    // Difficulty scales the lane's base speed and divides its gaps. The draws from
    // `random` are the same at every level, so a lane keeps its character (its type mix,
    // relative speed) as it gets harder; only the scale changes.
    const fair = DIFFICULTY_CONFIG.fairness;
    this.difficulty = difficulty;
    const [minSpeed, maxSpeed] = TRAFFIC_CONFIG.speedRange;
    const baseSpeed = Math.min(
      fair.maxLaneSpeed,
      (minSpeed + random() * (maxSpeed - minSpeed)) * Math.max(1, difficulty.speedMultiplier),
    );
    // Wide roads get only part of the extra density: each lane must be crossed in turn.
    const share = lanes > fair.wideRoadLanes ? fair.wideRoadDensityShare : 1;
    this.density = Math.min(fair.maxDensityMultiplier, 1 + (Math.max(1, difficulty.densityMultiplier) - 1) * share);
    const [gapMin, gapMax] = TRAFFIC_CONFIG.gaps[this.laneType];
    // Fairness floor: an absolute minimum, and long enough to take `minGapSeconds` to pass.
    const floor = Math.max(fair.minGap, baseSpeed * fair.minGapSeconds);
    const minGap = Math.max(gapMin / this.density, floor);
    const maxGap = Math.max(gapMax / this.density, minGap + 1);
    this.minGap = minGap;

    const half = TRAFFIC_CONFIG.trackHalfLength;
    const track = half * 2;
    const start = random() * track;
    let used = 0;
    let slowest = 1;
    // Vehicle, then gap, then vehicle…: whatever is left over joins the last gap, so the
    // wrap-around gap is never smaller than `minGap`.
    for (;;) {
      const type: VehicleType = pickWeighted(random, VEHICLE_WEIGHTS);
      const spec = VEHICLE_CONFIG[type];
      const gap = minGap + random() * (maxGap - minGap);
      if (used + spec.length + gap > track) break;
      const paint = spec.colors[Math.floor(random() * spec.colors.length)];
      const vehicle = pool.acquire();
      vehicle.setup(type, factory.design(type, paint), spec.length, spec.width, this.direction, (start + used + spec.length / 2) % track, data.surface, this.z);
      this.vehicles.push(vehicle);
      slowest = Math.min(slowest, spec.speedFactor);
      used += spec.length + gap;
    }
    // Heavy vehicles set the pace for their lane.
    this.speed = baseSpeed * slowest;
  }

  /** Stops every vehicle in the lane where it is (they move rigidly, so none overlap). */
  halt(clock: number): void {
    if (this.haltedAt === null) this.haltedAt = clock;
  }

  get isHalted(): boolean {
    return this.haltedAt !== null;
  }

  /**
   * If a vehicle is within `clearance / 2` of `x` at `clock`, re-phases the whole lane
   * (spacing unchanged) so `x` sits in the middle of the lane's widest gap. Used only
   * when a lane is created on the player's row. Returns true if the lane moved.
   */
  clearAround(x: number, clearance: number, clock: number): boolean {
    const half = TRAFFIC_CONFIG.trackHalfLength;
    const track = half * 2;
    const distance = this.speed * (this.haltedAt ?? clock);
    const alongOf = (v: Vehicle) => (((v.trackPos + distance) % track) + track) % track;
    // Player's position in the lane's travel coordinate (same mapping as Vehicle.update).
    const target = this.direction > 0 ? x + half : half - x;
    const sorted = [...this.vehicles].sort((a, b) => alongOf(a) - alongOf(b));
    if (sorted.length === 0) return false;
    const wrapDist = (a: number, b: number) => (((b - a) % track) + track) % track;

    // Gaps run from one vehicle's end to the next one's start (circularly;
    // with one vehicle, the single gap is the rest of the track).
    let bestStart = 0;
    let bestSize = -1;
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      const b = sorted[(i + 1) % sorted.length];
      const start = alongOf(a) + a.length / 2;
      const size = wrapDist(start, alongOf(b) - b.length / 2);
      // Already clear: the player's clearance interval lies inside this gap.
      if (wrapDist(start, target - clearance / 2) + clearance <= size) return false;
      if (size > bestSize) {
        bestSize = size;
        bestStart = start;
      }
    }
    if (bestSize < clearance) return false;
    const shift = target - (bestStart + bestSize / 2);
    for (const v of this.vehicles) v.shiftTrack(shift, track);
    this.update(clock);
    return true;
  }

  update(clock: number): void {
    const distance = this.speed * (this.haltedAt ?? clock);
    const half = TRAFFIC_CONFIG.trackHalfLength;
    for (let i = 0; i < this.vehicles.length; i++) this.vehicles[i].update(distance, half);
  }

  release(pool: VehiclePool): void {
    for (const vehicle of this.vehicles) pool.release(vehicle);
    this.vehicles.length = 0;
  }
}
