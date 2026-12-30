import type { Scene } from '@babylonjs/core/scene';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { WORLD_CONFIG } from '../config/gameConfig';
import type { MaterialLibrary } from './materials';
import { ChunkManager } from './ChunkManager';
import { RowGenerator } from './RowGenerator';
import { WorldGenerator } from './WorldGenerator';
import type { RowData } from './TerrainTypes';

export interface WorldStats {
  furthestRow: number;
  firstRow: number;
  lastRow: number;
  activeChunks: number;
  pooledChunks: number;
  createdChunks: number;
  cachedRows: number;
}

/**
 * Owns the rolling window of world around the player.
 *
 * It tracks the furthest logical row the player has reached and keeps every chunk
 * between `rowsBehind` rows behind that and `rowsAhead` rows ahead of it built.
 * Work happens only when the furthest row changes, i.e. at most once per forward hop,
 * and rebuilding happens only when a chunk boundary is crossed.
 */
export class WorldManager {
  private generator: WorldGenerator;
  private readonly rows: RowGenerator;
  private readonly chunks: ChunkManager;
  private furthestRow = -Infinity;
  private firstChunk = 0;
  private lastChunk = -1;
  private windowVersion = 0;

  constructor(scene: Scene, materials: MaterialLibrary, shadows: ShadowGenerator, startRow: number) {
    const { rowsPerChunk } = WORLD_CONFIG;
    this.generator = new WorldGenerator(WorldManager.firstRowFor(startRow));
    this.rows = new RowGenerator(scene, materials, shadows);
    this.chunks = new ChunkManager({
      create: () => this.rows.create(),
      fill: (chunk) => {
        const first = chunk.index * rowsPerChunk;
        const data: RowData[] = [];
        for (let row = first; row < first + rowsPerChunk; row++) data.push(this.generator.getRow(row));
        this.rows.fill(chunk.batches, data);
      },
    });
    this.update(startRow);
  }

  /** First generated row for a run starting at `startRow` (chunk-aligned, `rowsBehind` back). */
  private static firstRowFor(startRow: number): number {
    const { rowsPerChunk, rowsBehind } = WORLD_CONFIG;
    return Math.floor((startRow - rowsBehind) / rowsPerChunk) * rowsPerChunk;
  }

  /**
   * Rebuilds the world for a fresh run starting at `startRow`: a new generator (so the
   * safe opening and every row come back exactly as on first load), forgotten layout
   * caches, and every chunk refilled from the pool. Nothing from the old window is
   * referenced afterwards; no meshes are created or destroyed.
   */
  reset(startRow: number): void {
    this.generator = new WorldGenerator(WorldManager.firstRowFor(startRow));
    this.rows.forgetBefore(Infinity);
    this.chunks.releaseAll();
    this.furthestRow = -Infinity;
    this.firstChunk = 0;
    this.lastChunk = -1;
    this.update(startRow); // bumps `version`, so traffic resyncs
  }

  /** Last row that exists: the player may never be allowed past this. */
  get lastRow(): number {
    return (this.lastChunk + 1) * WORLD_CONFIG.rowsPerChunk - 1;
  }

  /** Increments whenever the active row window changes (chunks were recycled or added). */
  get version(): number {
    return this.windowVersion;
  }

  get firstRow(): number {
    return this.firstChunk * WORLD_CONFIG.rowsPerChunk;
  }

  /** Call with the player's logical row (the tile they are on or hopping to). */
  update(playerRow: number): void {
    if (playerRow <= this.furthestRow) return;
    this.furthestRow = playerRow;

    const { rowsPerChunk, rowsAhead, rowsBehind } = WORLD_CONFIG;
    const first = Math.floor((playerRow - rowsBehind) / rowsPerChunk);
    const last = Math.floor((playerRow + rowsAhead) / rowsPerChunk);
    if (first === this.firstChunk && last === this.lastChunk) return;

    this.firstChunk = first;
    this.lastChunk = last;
    this.chunks.sync(first, last);
    this.windowVersion++;
    this.generator.prune(this.firstRow);
    this.rows.forgetBefore(this.firstRow);
  }

  getRow(row: number): RowData {
    return this.generator.getRow(row);
  }

  /** Walkable surface height of a tile (columns don't vary within a row). */
  getSurfaceHeight(_col: number, row: number): number {
    return this.generator.getRow(row).surface;
  }

  stats(): WorldStats {
    return {
      furthestRow: this.furthestRow,
      firstRow: this.firstRow,
      lastRow: this.lastRow,
      activeChunks: this.chunks.activeCount,
      pooledChunks: this.chunks.pooledCount,
      createdChunks: this.chunks.createdCount,
      cachedRows: this.generator.cachedRowCount,
    };
  }

  dispose(): void {
    this.chunks.dispose();
  }
}
