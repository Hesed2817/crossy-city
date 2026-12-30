import { COLLISION_CONFIG } from '../config/gameConfig';
import type { Direction, TileGate } from '../player/GridMovement';
import { StaticObstacleCollision } from './StaticObstacleCollision';
import { VehicleCollision } from './VehicleCollision';
import type { GroundPoint, ObstacleWorld, TrafficQuery, VehicleHit } from './CollisionTypes';

/**
 * Coordinates collision for the game. Static obstacles act before a move (through
 * `tileGate`, which GridMovement consults when a hop would start); vehicles are tested
 * every frame against the player's animated position. A vehicle hit is reported once.
 */
export class CollisionManager {
  readonly obstacles: StaticObstacleCollision;
  readonly vehicles: VehicleCollision;
  private readonly last: GroundPoint = { x: 0, z: 0 };
  private readonly current: GroundPoint = { x: 0, z: 0 };
  private hasLast = false;
  private hitReported = false;

  constructor(world: ObstacleWorld, traffic: TrafficQuery) {
    this.obstacles = new StaticObstacleCollision(world);
    this.vehicles = new VehicleCollision(traffic);
  }

  /** Pass to `GridMovement.setGate`: a tile is enterable when no obstacle occupies it. */
  readonly tileGate: TileGate = (col, row) => !this.obstacles.isBlocked(col, row);

  get hasHit(): boolean {
    return this.hitReported;
  }

  /**
   * Tests this frame's player movement against traffic. Call after both the player and
   * the traffic have been updated for the frame. Returns a hit the first time one
   * happens; null on every other call, including all calls after a hit.
   */
  update(playerX: number, playerZ: number, facing: Direction): VehicleHit | null {
    this.current.x = playerX;
    this.current.z = playerZ;
    if (!this.hasLast) {
      this.last.x = playerX;
      this.last.z = playerZ;
      this.hasLast = true;
    }
    let hit: VehicleHit | null = null;
    if (!this.hitReported) {
      const { halfWidth, halfDepth } = COLLISION_CONFIG.player;
      const sideways = facing === 'left' || facing === 'right';
      hit = this.vehicles.test(this.last, this.current, sideways ? halfDepth : halfWidth, sideways ? halfWidth : halfDepth);
      if (hit) this.hitReported = true;
    }
    this.last.x = playerX;
    this.last.z = playerZ;
    return hit;
  }

  /** Clears the one-shot hit latch (for a future restart). */
  reset(): void {
    this.hitReported = false;
    this.hasLast = false;
  }
}
