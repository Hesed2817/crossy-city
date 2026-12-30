import { GRID_CONFIG } from '../config/gameConfig';

/** Converts tile coordinates to world X/Z (tile centre). Row r covers z ∈ [r, r + 1]. */
export function tileToWorld(col: number, row: number): { x: number; z: number } {
  return {
    x: GRID_CONFIG.origin.x + col * GRID_CONFIG.tileSize,
    z: GRID_CONFIG.origin.z + row * GRID_CONFIG.tileSize,
  };
}

/** Anything that can say how high the walkable surface is on a tile. */
export interface SurfaceQuery {
  getSurfaceHeight(col: number, row: number): number;
}
