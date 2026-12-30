import { PLAYER_CONFIG, WORLD_CONFIG } from '../config/gameConfig';
import { createRandom, hashSeed, pickWeighted, randomInt, type Random } from './random';
import type { ObstacleKind, RowData, RowKind, Segment, SegmentKind } from './TerrainTypes';
import { laneDirection } from './roads';

/**
 * Decides the layout of the city, row by row, from a seed.
 *
 * Rows are generated strictly in order by stringing together segments (park, road,
 * plaza) picked by weight. Each segment and row gets its own derived seed, so the
 * result is identical for a given world seed no matter when rows are requested.
 */
export class WorldGenerator {
  private readonly seed: number;
  private readonly random: Random;
  private readonly rows = new Map<number, RowData>();
  private nextRow: number;
  private segmentCount = 0;
  private lastKind: SegmentKind | null = null;
  private repeatCount = 0;

  constructor(firstRow: number, seed: number = WORLD_CONFIG.seed) {
    this.seed = seed;
    this.random = createRandom(hashSeed(seed, 1));
    this.nextRow = firstRow;

    // Safe start: one open park segment from the first row to a few rows past spawn.
    const safeEnd = PLAYER_CONFIG.spawn.row + WORLD_CONFIG.safeRowsAhead;
    this.emitSegment('park', safeEnd - firstRow + 1, true);
  }

  /** Lowest row still held in memory. */
  get firstCachedRow(): number {
    let min = this.nextRow;
    for (const row of this.rows.keys()) min = Math.min(min, row);
    return min;
  }

  get cachedRowCount(): number {
    return this.rows.size;
  }

  /** Returns the row, generating forward as needed. Rows before the pruned range are gone. */
  getRow(row: number): RowData {
    while (row >= this.nextRow) this.emitSegment(this.pickKind(), 0, false);
    const data = this.rows.get(row);
    if (!data) throw new Error(`Row ${row} is behind the generated window`);
    return data;
  }

  /** Forgets rows below `minRow` so memory stays bounded. */
  prune(minRow: number): void {
    for (const row of this.rows.keys()) if (row < minRow) this.rows.delete(row);
  }

  private pickKind(): SegmentKind {
    const { segmentWeights, maxConsecutive } = WORLD_CONFIG;
    return pickWeighted(
      this.random,
      segmentWeights,
      (kind) => kind === this.lastKind && this.repeatCount >= maxConsecutive[kind],
    );
  }

  /** Generates a whole segment of rows. `length` 0 means "pick one for this kind". */
  private emitSegment(kind: SegmentKind, length: number, safe: boolean): void {
    const id = this.segmentCount++;
    const random = createRandom(hashSeed(this.seed, 2, id));
    const lanes = kind === 'road' ? Number(pickWeighted(random, WORLD_CONFIG.laneWeights)) : 0;
    const rowsFor = (): number => {
      if (length > 0) return length;
      if (kind === 'road') return lanes + 2; // sidewalk + lanes + sidewalk
      const [min, max] = kind === 'park' ? WORLD_CONFIG.parkLength : WORLD_CONFIG.plazaLength;
      return randomInt(random, min, max);
    };

    const segment: Segment = {
      id,
      kind,
      start: this.nextRow,
      length: rowsFor(),
      seed: hashSeed(this.seed, 3, id),
      sideDecor: kind === 'plaza' || (kind === 'park' && random() < WORLD_CONFIG.parkBuildingChance) ? 'buildings' : 'park',
      lanes,
      crossingCol:
        kind === 'road' && random() < WORLD_CONFIG.crossingChance
          ? randomInt(random, PLAYER_CONFIG.minCol + 2, PLAYER_CONFIG.maxCol - 2)
          : null,
    };
    // Plazas get at most one fountain, placed in a random interior row.
    const fountainRow =
      kind === 'plaza' && !safe && random() < WORLD_CONFIG.plazaFountainChance
        ? segment.start + randomInt(random, 0, segment.length - 1)
        : null;

    for (let i = 0; i < segment.length; i++) {
      const row = segment.start + i;
      let rowKind: RowKind = kind;
      let lane = 0;
      let direction: RowData['direction'] = 0;
      let roadSide: RowData['roadSide'] = null;
      if (kind === 'road') {
        if (i === 0 || i === segment.length - 1) {
          rowKind = 'sidewalk';
          roadSide = i === 0 ? 'near' : 'far';
        } else {
          rowKind = 'road';
          lane = i - 1;
          direction = laneDirection(lane, segment.lanes, segment.seed);
        }
      }
      const rowSeed = hashSeed(this.seed, 4, row);
      this.rows.set(row, {
        row,
        kind: rowKind,
        segment,
        surface: WORLD_CONFIG.heights[rowKind],
        lane,
        direction,
        roadSide,
        obstacles: safe ? new Map() : this.placeObstacles(rowKind, rowSeed, row === fountainRow),
        safe,
        seed: rowSeed,
      });
    }

    this.nextRow += segment.length;
    this.repeatCount = kind === this.lastKind ? this.repeatCount + 1 : 1;
    this.lastKind = kind;
  }

  private placeObstacles(kind: RowKind, rowSeed: number, fountain: boolean): Map<number, ObstacleKind> {
    const obstacles = new Map<number, ObstacleKind>();
    const random = createRandom(hashSeed(rowSeed, 5));
    const { minCol, maxCol } = PLAYER_CONFIG;

    if (fountain) obstacles.set(randomInt(random, minCol + 2, maxCol - 2), 'fountain');
    if (kind !== 'park' && kind !== 'plaza') return obstacles;

    for (let col = minCol; col <= maxCol; col++) {
      if (obstacles.size >= WORLD_CONFIG.maxObstaclesPerRow) break;
      if (obstacles.has(col) || obstacles.has(col - 1)) continue; // keep props apart
      const roll = random();
      if (kind === 'park') {
        if (roll < WORLD_CONFIG.parkTreeDensity) obstacles.set(col, 'tree');
        else if (roll < WORLD_CONFIG.parkTreeDensity + WORLD_CONFIG.parkBushDensity) obstacles.set(col, 'bush');
      } else if (roll < WORLD_CONFIG.plazaPlanterDensity) {
        obstacles.set(col, 'planter');
      }
    }
    return obstacles;
  }
}
