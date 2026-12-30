import { COLLISION_CONFIG } from '../config/gameConfig';
import type { ObstacleKind } from '../world/TerrainTypes';
import type { ObstacleWorld } from './CollisionTypes';

/**
 * Tile-based blocking from the generated row data, not from meshes: a tile is
 * occupied when its row records a blocking obstacle in that column. Flowers, lamps,
 * benches, hydrants and bins never enter the obstacle map (they're decoration on
 * open tiles or outside the playable band), so they never block.
 */
export class StaticObstacleCollision {
  private readonly world: ObstacleWorld;

  constructor(world: ObstacleWorld) {
    this.world = world;
  }

  /** The blocking obstacle on a tile, or null if the tile is free. */
  obstacleAt(col: number, row: number): ObstacleKind | null {
    // Rows outside the generated window can't be entered anyway (movement bounds).
    if (row < this.world.firstRow || row > this.world.lastRow) return null;
    const kind = this.world.getRow(row).obstacles.get(col);
    return kind !== undefined && COLLISION_CONFIG.blocking[kind] ? kind : null;
  }

  isBlocked(col: number, row: number): boolean {
    return this.obstacleAt(col, row) !== null;
  }
}
