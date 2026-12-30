import type { Scene } from '@babylonjs/core/scene';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { DIFFICULTY_CONFIG, TRAFFIC_CONFIG } from '../config/gameConfig';
import type { TrafficDifficulty } from '../scoring/DifficultyManager';
import type { MaterialLibrary } from '../world/materials';
import type { RowData } from '../world/TerrainTypes';
import { TrafficLane } from './TrafficLane';
import { VehicleFactory } from './VehicleFactory';
import { VehiclePool } from './VehiclePool';

/** What traffic needs to know about the world. WorldManager satisfies this. */
export interface TrafficWorld {
  readonly version: number;
  readonly firstRow: number;
  readonly lastRow: number;
  getRow(row: number): RowData;
}

/** Where the player stands, so a lane created there doesn't start on top of them. */
export interface ProtectedSpot {
  row: number;
  x: number;
}

export interface TrafficStats {
  lanes: number;
  vehicles: number;
  renderedVehicles: number;
  pooledVehicles: number;
  createdVehicles: number;
  drawBatches: number;
}

/**
 * Keeps one TrafficLane per road row inside the world's active window, updates them,
 * and draws the visible ones. Lanes are created when their chunk becomes active and
 * released (vehicles back to the pool) when it is recycled.
 */
export class TrafficManager {
  private readonly factory: VehicleFactory;
  private readonly pool = new VehiclePool();
  private readonly lanes = new Map<number, TrafficLane>();
  /** Same lanes as an array, for allocation-free per-frame iteration. */
  private laneList: TrafficLane[] = [];
  private syncedVersion = -1;
  private clock = 0;
  private rendered = 0;

  private readonly difficultyForRow: (row: number) => TrafficDifficulty;

  /** @param difficultyForRow traffic settings for a new lane on a row (DifficultyManager.forRow). */
  constructor(
    scene: Scene,
    materials: MaterialLibrary,
    shadows: ShadowGenerator,
    difficultyForRow: (row: number) => TrafficDifficulty,
  ) {
    this.difficultyForRow = difficultyForRow;
    this.factory = new VehicleFactory(scene, materials, shadows);
  }

  /** Matches lanes to the world's active rows. Cheap no-op unless the window changed. */
  sync(world: TrafficWorld, protect?: ProtectedSpot): void {
    if (world.version === this.syncedVersion) return;
    this.syncedVersion = world.version;

    for (const [row, lane] of this.lanes) {
      if (row < world.firstRow || row > world.lastRow) {
        lane.release(this.pool);
        this.lanes.delete(row);
      }
    }
    for (let row = world.firstRow; row <= world.lastRow; row++) {
      if (this.lanes.has(row)) continue;
      const data = world.getRow(row);
      if (data.kind !== 'road' || data.safe) continue;
      const lane = new TrafficLane(data, this.pool, this.factory, this.difficultyForRow(row));
      lane.update(this.clock);
      if (protect && protect.row === row) lane.clearAround(protect.x, DIFFICULTY_CONFIG.fairness.spawnClearance, this.clock);
      this.lanes.set(row, lane);
    }
    this.laneList = [...this.lanes.values()];
    // Place newly created lanes immediately so nothing renders at a stale position.
    for (const lane of this.laneList) lane.update(this.clock);
  }

  /**
   * Advances traffic by `dt` seconds and redraws vehicles in rows near `viewZ`.
   * Off-screen lanes still advance (one multiply-add per vehicle) but aren't drawn.
   */
  /** @param submergedZ lanes wholly behind this z (under the lava) are not drawn. */
  update(dt: number, viewZ: number, submergedZ = -Infinity): void {
    this.clock += dt;
    const minRow = viewZ - TRAFFIC_CONFIG.renderRowsBehind;
    const maxRow = viewZ + TRAFFIC_CONFIG.renderRowsAhead;
    let rendered = 0;

    this.factory.begin();
    for (let i = 0; i < this.laneList.length; i++) {
      const lane = this.laneList[i];
      lane.update(this.clock);
      if (lane.row < minRow || lane.row > maxRow || lane.row + 1 <= submergedZ) continue;
      for (let v = 0; v < lane.vehicles.length; v++) this.factory.draw(lane.vehicles[v]);
      rendered += lane.vehicles.length;
    }
    this.factory.end();
    this.rendered = rendered;
  }

  /**
   * Drops every lane (halted ones included), returning all vehicles to the pool, and
   * restarts the traffic clock so a new run replays the same traffic as a fresh load.
   * Call `sync` afterwards against the rebuilt world.
   */
  reset(): void {
    for (const lane of this.laneList) lane.release(this.pool);
    this.lanes.clear();
    this.laneList = [];
    this.syncedVersion = -1;
    this.clock = 0;
    this.rendered = 0;
  }

  /** The lane on a row, if that row is an active road lane. */
  laneAt(row: number): TrafficLane | undefined {
    return this.lanes.get(row);
  }

  /**
   * Stops one lane. `rewind` seconds wind it back first, so a vehicle that hit the
   * player part-way through a frame is shown where contact happened, not past it.
   */
  halt(lane: TrafficLane, rewind = 0): void {
    lane.halt(this.clock - Math.max(0, rewind));
  }

  /** Active lanes, for inspection and collision queries. */
  get activeLanes(): ReadonlyMap<number, TrafficLane> {
    return this.lanes;
  }

  stats(): TrafficStats {
    let vehicles = 0;
    for (const lane of this.laneList) vehicles += lane.vehicles.length;
    return {
      lanes: this.laneList.length,
      vehicles,
      renderedVehicles: this.rendered,
      pooledVehicles: this.pool.freeCount,
      createdVehicles: this.pool.createdCount,
      drawBatches: this.factory.drawBatches,
    };
  }

  dispose(): void {
    for (const lane of this.laneList) lane.release(this.pool);
    this.lanes.clear();
    this.laneList = [];
    this.factory.dispose();
  }
}
