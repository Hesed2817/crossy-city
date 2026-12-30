import type { ChunkBatches } from './RowGenerator';

/** A block of consecutive rows rendered with one set of batches. */
export interface Chunk {
  /** Chunk index: covers rows [index * rowsPerChunk, (index + 1) * rowsPerChunk). */
  index: number;
  readonly batches: ChunkBatches;
}

export interface ChunkManagerOptions {
  /** Creates a new, empty chunk. Only called when the pool has nothing to reuse. */
  create: () => ChunkBatches;
  /** Fills a chunk's batches for its current index. */
  fill: (chunk: Chunk) => void;
}

/**
 * Keeps exactly the chunks in a requested index range alive. Chunks leaving the range
 * are hidden and returned to a pool; chunks entering it are taken from the pool and
 * refilled. Meshes are therefore created only until the pool covers the window size,
 * and never disposed during play.
 */
export class ChunkManager {
  private readonly active = new Map<number, Chunk>();
  private readonly pool: Chunk[] = [];
  private readonly options: ChunkManagerOptions;
  private created = 0;

  constructor(options: ChunkManagerOptions) {
    this.options = options;
  }

  get activeCount(): number {
    return this.active.size;
  }

  get pooledCount(): number {
    return this.pool.length;
  }

  /** Total chunks ever created (active + pooled). Stays constant once the window is full. */
  get createdCount(): number {
    return this.created;
  }

  /** Makes chunks [first, last] active and recycles every other chunk. */
  sync(first: number, last: number): void {
    for (const [index, chunk] of this.active) {
      if (index < first || index > last) {
        for (const batch of chunk.batches.all) batch.hide();
        this.active.delete(index);
        this.pool.push(chunk);
      }
    }
    for (let index = first; index <= last; index++) {
      if (this.active.has(index)) continue;
      const chunk = this.pool.pop() ?? this.createChunk();
      chunk.index = index;
      this.options.fill(chunk);
      this.active.set(index, chunk);
    }
  }

  /** Hides every active chunk and returns it to the pool (meshes are kept for reuse). */
  releaseAll(): void {
    for (const chunk of this.active.values()) {
      for (const batch of chunk.batches.all) batch.hide();
      this.pool.push(chunk);
    }
    this.active.clear();
  }

  dispose(): void {
    for (const chunk of [...this.active.values(), ...this.pool]) {
      for (const batch of chunk.batches.all) batch.dispose();
    }
    this.active.clear();
    this.pool.length = 0;
  }

  private createChunk(): Chunk {
    this.created++;
    return { index: 0, batches: this.options.create() };
  }
}
