import type { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { Material } from '@babylonjs/core/Materials/material';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { PLAYER_CONFIG, WORLD_CONFIG, type MaterialKey } from '../config/gameConfig';
import type { MaterialLibrary } from './materials';
import { PropBatch } from './PropBatch';
import { createRandom, hashSeed, randomInt, type Random } from './random';
import type { RowData, Segment } from './TerrainTypes';
import { tileToWorld } from './grid';
import { centreDividerAfter } from './roads';

// ---------------------------------------------------------------------------
// Prop catalogue: every kind of thing the city is built from. Each chunk owns one
// batch (one mesh, one draw call) per kind.
// ---------------------------------------------------------------------------

type MeshFactory = (name: string, scene: Scene) => Mesh;

interface PropDef {
  material: MaterialKey;
  create: MeshFactory;
  cast?: boolean;
  receive?: boolean;
}

const unitBox: MeshFactory = (name, scene) => CreateBox(name, { size: 1 }, scene);
const flatBox =
  (width: number, depth: number): MeshFactory =>
  (name, scene) =>
    CreateBox(name, { width, height: 0.012, depth }, scene);
const cylinder =
  (height: number, diameter: number, tessellation: number): MeshFactory =>
  (name, scene) =>
    CreateCylinder(name, { height, diameter, tessellation }, scene);

const PROPS = {
  // Surfaces
  grassSlab: { material: 'grass', create: unitBox, receive: true },
  grassTile: { material: 'grassDark', create: flatBox(1, 1), receive: true },
  roadSlab: { material: 'road', create: unitBox, receive: true },
  sidewalkSlab: { material: 'sidewalk', create: unitBox, receive: true },
  sidewalkJoint: { material: 'curb', create: flatBox(0.05, 1), receive: true },
  curb: { material: 'curb', create: unitBox, receive: true },
  plazaSlab: { material: 'plazaGrout', create: unitBox, receive: true },
  plazaTile: { material: 'plaza', create: flatBox(0.9, 0.9), receive: true },
  plazaTileDark: { material: 'plazaDark', create: flatBox(0.9, 0.9), receive: true },
  // Road markings
  laneDash: { material: 'roadMarking', create: flatBox(1, 0.1), receive: true },
  whiteLine: { material: 'roadMarking', create: flatBox(1, 0.07), receive: true },
  yellowLine: { material: 'roadMarkingYellow', create: flatBox(1, 0.07), receive: true },
  zebra: { material: 'roadMarking', create: flatBox(0.42, 0.84), receive: true },
  // Nature
  trunk: { material: 'treeTrunk', create: cylinder(0.8, 0.25, 6), cast: true },
  leaves: { material: 'treeLeaves', create: unitBox, cast: true, receive: true },
  leavesTop: { material: 'treeLeavesLight', create: unitBox, cast: true, receive: true },
  bush: { material: 'bush', create: unitBox, cast: true, receive: true },
  flowerRed: { material: 'flowerRed', create: unitBox },
  flowerYellow: { material: 'flowerYellow', create: unitBox },
  flowerWhite: { material: 'flowerWhite', create: unitBox },
  // Street furniture
  lampPost: { material: 'lampPost', create: cylinder(2.4, 0.12, 6), cast: true },
  lampHead: { material: 'lampLight', create: (n, s) => CreateBox(n, { width: 0.35, height: 0.2, depth: 0.35 }, s) },
  benchSeat: { material: 'bench', create: (n, s) => CreateBox(n, { width: 1.1, height: 0.1, depth: 0.4 }, s), cast: true },
  benchLeg: { material: 'lampPost', create: (n, s) => CreateBox(n, { width: 0.1, height: 0.35, depth: 0.35 }, s), cast: true },
  hydrant: { material: 'hydrant', create: cylinder(0.38, 0.2, 8), cast: true },
  bin: { material: 'bin', create: cylinder(0.45, 0.32, 8), cast: true },
  planter: { material: 'planter', create: unitBox, cast: true, receive: true },
  fountainBasin: { material: 'fountainStone', create: cylinder(0.3, 1.5, 14), cast: true, receive: true },
  fountainWater: { material: 'water', create: cylinder(0.04, 1.28, 14) },
  fountainSpout: { material: 'fountainStone', create: cylinder(0.7, 0.18, 8), cast: true },
  // Buildings (body colours come from the building palette)
  roof: { material: 'buildingRoof', create: unitBox, cast: true, receive: true },
  window: { material: 'window', create: unitBox },
} as const satisfies Record<string, PropDef>;

export type PropKey = keyof typeof PROPS;

/** One chunk's batches: a fixed set of meshes reused every time the chunk is rebuilt. */
export interface ChunkBatches {
  props: Record<PropKey, PropBatch>;
  buildings: PropBatch[];
  all: PropBatch[];
}

interface Building {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  floors: number;
  color: number;
}

const { minCol, maxCol } = PLAYER_CONFIG;
const BAND_MIN_X = tileToWorld(minCol, 0).x - 0.5;
const BAND_MAX_X = tileToWorld(maxCol, 0).x + 0.5;
const DECOR = WORLD_CONFIG.decorHalfWidth;
const MARK = 0.006; // markings sit just above their surface
const TREE_COLOR_JITTER = 0.5;

/**
 * Turns row data into geometry: slabs, markings, props and buildings, written into a
 * chunk's batches. Purely presentational: every random choice here comes from the
 * row's or segment's own seed, so rebuilding a chunk always gives the same result.
 */
export class RowGenerator {
  private readonly scene: Scene;
  private readonly materials: MaterialLibrary;
  private readonly shadows: ShadowGenerator;
  /** Building layouts are per segment (buildings span rows and chunks). */
  private readonly buildingCache = new Map<number, Building[]>();
  private chunkSerial = 0;

  constructor(scene: Scene, materials: MaterialLibrary, shadows: ShadowGenerator) {
    this.scene = scene;
    this.materials = materials;
    this.shadows = shadows;
  }

  /** Creates the meshes for one chunk. Called only when the chunk pool is empty. */
  create(): ChunkBatches {
    const id = this.chunkSerial++;
    const all: PropBatch[] = [];
    const make = (mesh: Mesh, material: Material, cast = false, receive = false) => {
      const batch = new PropBatch(mesh, material, this.shadows, { castShadows: cast, receiveShadows: receive });
      all.push(batch);
      return batch;
    };

    const props = {} as Record<PropKey, PropBatch>;
    for (const key of Object.keys(PROPS) as PropKey[]) {
      const def: PropDef = PROPS[key];
      const name = `chunk${id}-${key}`;
      props[key] = make(def.create(name, this.scene), this.materials.get(def.material), def.cast, def.receive);
    }
    const buildings = this.materials.buildings.map((material, i) =>
      make(unitBox(`chunk${id}-building${i}`, this.scene), material, true, true),
    );
    return { props, buildings, all };
  }

  /** Writes `rows` into the batches (replacing whatever they held) and uploads them. */
  fill(batches: ChunkBatches, rows: readonly RowData[]): void {
    for (const batch of batches.all) batch.clear();
    for (const row of rows) this.buildRow(batches, row);
    for (const batch of batches.all) batch.commit();
  }

  /** Drops cached building layouts for segments that ended before `row`. */
  forgetBefore(row: number): void {
    for (const [id, buildings] of this.buildingCache) {
      if (buildings.length === 0 || buildings.every((b) => b.z1 < row)) this.buildingCache.delete(id);
    }
  }

  private buildRow(b: ChunkBatches, data: RowData): void {
    const random = createRandom(data.seed);
    switch (data.kind) {
      case 'park':
        return this.buildPark(b, data, random);
      case 'sidewalk':
        return this.buildSidewalk(b, data, random);
      case 'road':
        return this.buildRoad(b, data);
      case 'plaza':
        return this.buildPlaza(b, data, random);
    }
  }

  // --- Row kinds -------------------------------------------------------------

  private buildPark(b: ChunkBatches, data: RowData, random: Random): void {
    const { row, surface: top } = data;
    const z = row + 0.5;
    this.slab(b.props.grassSlab, row, top);

    // Two-tone checker grass, aligned with the tile grid.
    for (let col = -DECOR; col < DECOR; col++) {
      if ((((col + row) % 2) + 2) % 2 === 0) b.props.grassTile.add(col + 0.5, top + MARK, z);
    }

    this.buildBandObstacles(b, data, random);
    // Flowers on open grass in the band: flat, so they never read as obstacles.
    for (let col = minCol; col <= maxCol; col++) {
      if (!data.obstacles.has(col) && random() < 0.07) this.addFlowers(b, tileToWorld(col, row).x, z, top, random);
    }

    if (data.segment.sideDecor === 'buildings') {
      this.buildBuildings(b, data);
      return;
    }
    // Side parks: denser trees, bushes and flowers; benches on the verge facing the band.
    this.forSideColumns((x, side, inner) => {
      const roll = random();
      if (inner && roll < 0.12) this.addBench(b, x - side * 0.2, z, top);
      else if (!inner && roll < 0.3) this.addTree(b, x + (random() - 0.5) * 0.4, z + (random() - 0.5) * 0.4, top, random);
      else if (roll < 0.38) this.addBush(b, x, z, top, 0.5 + random() * 0.25);
      else if (roll < 0.5) this.addFlowers(b, x, z, top, random);
    });
  }

  private buildSidewalk(b: ChunkBatches, data: RowData, random: Random): void {
    const { row, surface: top } = data;
    const z = row + 0.5;
    const { slabBottom } = WORLD_CONFIG;
    this.slab(b.props.sidewalkSlab, row, top);

    // Curb on the road-facing edge.
    const curbZ = data.roadSide === 'near' ? row + 1 - 0.08 : row + 0.08;
    const curbH = top + 0.02 - slabBottom;
    b.props.curb.add(0, slabBottom + curbH / 2, curbZ, WORLD_CONFIG.halfWidth * 2, curbH, 0.16);

    // Paving joints every two tiles.
    for (let x = -DECOR; x <= DECOR; x += 2) b.props.sidewalkJoint.add(x, top + MARK, z);

    // Streetlights at tile corners near the curb, so they never stand on a tile centre.
    const lampZ = data.roadSide === 'near' ? row + 0.78 : row + 0.22;
    const offset = data.segment.seed % 6;
    for (let x = -DECOR + offset; x <= DECOR; x += 6) this.addLamp(b, x, lampZ, top);

    // Bins, hydrants and street trees outside the band.
    this.forSideColumns((x, _side, inner) => {
      const roll = random();
      if (inner) return;
      if (roll < 0.08) b.props.hydrant.add(x, top + 0.19, z - 0.2);
      else if (roll < 0.15) b.props.bin.add(x, top + 0.225, z + 0.15);
      else if (roll < 0.32) this.addTree(b, x, z, top + 0.02, random, 0.85);
    });
  }

  private buildRoad(b: ChunkBatches, data: RowData): void {
    const { row, surface: top, lane } = data;
    const { lanes, crossingCol } = data.segment;
    const z = row + 0.5;
    this.slab(b.props.roadSlab, row, top);

    const crossX = crossingCol === null ? null : tileToWorld(crossingCol, row).x;
    const y = top + MARK;
    // Two-way roads get a double yellow centre line; same-direction lanes get white dashes.
    const yellowAfter = centreDividerAfter(lanes);
    if (lane < lanes - 1) {
      if (lane === yellowAfter) {
        this.line(b.props.yellowLine, row + 1 - 0.07, y, crossX);
        this.line(b.props.yellowLine, row + 1 + 0.07, y, crossX);
      } else {
        for (let x = -DECOR + 0.5; x < DECOR; x += 2) {
          if (crossX === null || Math.abs(x - crossX) > 3) b.props.laneDash.add(x, y, row + 1);
        }
      }
    }
    // Solid edge lines next to the curbs.
    if (lane === 0) this.line(b.props.whiteLine, row + 0.16, y, crossX);
    if (lane === lanes - 1) this.line(b.props.whiteLine, row + 0.84, y, crossX);

    if (crossX !== null) {
      for (let i = -3; i <= 3; i++) b.props.zebra.add(crossX + i * 0.8, y + 0.001, z);
    }
  }

  private buildPlaza(b: ChunkBatches, data: RowData, random: Random): void {
    const { row, surface: top, segment } = data;
    const z = row + 0.5;
    this.slab(b.props.plazaSlab, row, top);

    // Paving slabs in a 2×2 two-tone pattern with grout lines between.
    for (let col = -DECOR; col < DECOR; col++) {
      const dark = (((col >> 1) + (row >> 1)) & 1) === 1;
      (dark ? b.props.plazaTileDark : b.props.plazaTile).add(col + 0.5, top + MARK, z);
    }

    this.buildBandObstacles(b, data, random);

    // Streetlights at tile corners on every other row.
    if ((row - segment.start) % 2 === 0) {
      const offset = segment.seed % 5;
      for (let x = -DECOR + offset; x <= DECOR; x += 5) this.addLamp(b, x, row, top);
    }
    // Benches on the edge of the band, facing in.
    this.forSideColumns((x, side, inner) => {
      if (inner && random() < 0.35) this.addBench(b, x - side * 0.2, z, top);
    });
    this.buildBuildings(b, data);
  }

  // --- Shared pieces ---------------------------------------------------------

  /** A full-width ground slab whose top is the walkable surface. */
  private slab(batch: PropBatch, row: number, top: number): void {
    const bottom = WORLD_CONFIG.slabBottom;
    batch.add(0, (top + bottom) / 2, row + 0.5, WORLD_CONFIG.halfWidth * 2, top - bottom, 1);
  }

  /** A solid road line across the visible width, broken around a crossing. */
  private line(batch: PropBatch, z: number, y: number, crossX: number | null): void {
    if (crossX === null) {
      batch.add(0, y, z, DECOR * 2, 1, 1);
      return;
    }
    const gap = 3;
    const leftLen = crossX - gap + DECOR;
    const rightLen = DECOR - (crossX + gap);
    batch.add(-DECOR + leftLen / 2, y, z, leftLen, 1, 1);
    batch.add(crossX + gap + rightLen / 2, y, z, rightLen, 1, 1);
  }

  private buildBandObstacles(b: ChunkBatches, data: RowData, random: Random): void {
    const { row, surface: top } = data;
    const z = row + 0.5;
    for (const [col, kind] of data.obstacles) {
      const { x } = tileToWorld(col, row);
      switch (kind) {
        case 'tree':
          this.addTree(b, x, z, top, random);
          break;
        case 'bush':
          this.addBush(b, x, z, top, 0.6 + random() * 0.2);
          break;
        case 'planter':
          b.props.planter.add(x, top + 0.22, z, 0.8, 0.44, 0.8);
          this.addBush(b, x, z, top + 0.44, 0.62);
          break;
        case 'fountain':
          b.props.fountainBasin.add(x, top + 0.15, z);
          b.props.fountainWater.add(x, top + 0.29, z);
          b.props.fountainSpout.add(x, top + 0.35, z);
          break;
      }
    }
  }

  private addTree(b: ChunkBatches, x: number, z: number, base: number, random: Random, scale = 1): void {
    const size = (0.9 + random() * TREE_COLOR_JITTER) * scale;
    const rotationY = random() * Math.PI;
    const trunk = 0.8 * scale;
    b.props.trunk.add(x, base + trunk / 2, z, scale, scale, scale);
    b.props.leaves.add(x, base + trunk + size / 2, z, size, size, size, rotationY);
    const top = size * 0.6;
    b.props.leavesTop.add(x, base + trunk + size + top / 2, z, top, top, top, rotationY + 0.4);
  }

  private addBush(b: ChunkBatches, x: number, z: number, base: number, size: number): void {
    b.props.bush.add(x, base + size * 0.4, z, size, size * 0.8, size, size * 3);
  }

  private addFlowers(b: ChunkBatches, x: number, z: number, base: number, random: Random): void {
    const colors = [b.props.flowerRed, b.props.flowerYellow, b.props.flowerWhite];
    for (let i = 0; i < 3; i++) {
      const s = 0.1 + random() * 0.05;
      colors[Math.floor(random() * colors.length)].add(
        x + (random() - 0.5) * 0.6,
        base + s / 2,
        z + (random() - 0.5) * 0.6,
        s,
        s,
        s,
      );
    }
  }

  private addLamp(b: ChunkBatches, x: number, z: number, base: number): void {
    b.props.lampPost.add(x, base + 1.2, z);
    b.props.lampHead.add(x, base + 2.4, z);
  }

  /** A bench running along Z, beside the band. */
  private addBench(b: ChunkBatches, x: number, z: number, base: number): void {
    b.props.benchSeat.add(x, base + 0.4, z, 1, 1, 1, Math.PI / 2);
    b.props.benchLeg.add(x, base + 0.17, z - 0.45, 1, 1, 1, Math.PI / 2);
    b.props.benchLeg.add(x, base + 0.17, z + 0.45, 1, 1, 1, Math.PI / 2);
  }

  /**
   * Visits tile centres outside the playable band (both sides, out to the decorated width).
   * `inner` is true for the first column beside the band (the verge).
   */
  private forSideColumns(visit: (x: number, side: -1 | 1, inner: boolean) => void): void {
    const margin = WORLD_CONFIG.sideMargin;
    for (let x = BAND_MAX_X + 0.5; x < DECOR; x++) visit(x, 1, x < BAND_MAX_X + margin);
    for (let x = BAND_MIN_X - 0.5; x > -DECOR; x--) visit(x, -1, x > BAND_MIN_X - margin);
  }

  // --- Buildings -------------------------------------------------------------

  /** Emits this row's slice of every building in the segment's layout. */
  private buildBuildings(b: ChunkBatches, data: RowData): void {
    const { row, surface: top } = data;
    const { floorHeight } = WORLD_CONFIG;
    for (const building of this.layoutFor(data.segment)) {
      const z0 = Math.max(building.z0, row);
      const z1 = Math.min(building.z1, row + 1);
      if (z1 - z0 <= 0.01) continue;

      const w = building.x1 - building.x0;
      const cx = (building.x0 + building.x1) / 2;
      const h = building.floors * floorHeight + 0.4;
      const depth = z1 - z0;
      const cz = (z0 + z1) / 2;
      b.buildings[building.color].add(cx, top + h / 2, cz, w, h, depth);

      // Roof overhangs at the building's own ends only, so slices join seamlessly.
      const rz0 = z0 - (z0 === building.z0 ? 0.1 : 0);
      const rz1 = z1 + (z1 === building.z1 ? 0.1 : 0);
      b.props.roof.add(cx, top + h + 0.1, (rz0 + rz1) / 2, w + 0.2, 0.2, rz1 - rz0);

      for (let floor = 0; floor < building.floors; floor++) {
        const y = top + 0.9 + floor * floorHeight;
        // Side facade (+X, the face the camera sees): one window per row slice.
        if (depth > 0.6) b.props.window.add(building.x1 + 0.025, y, cz, 0.05, 0.6, 0.5);
        // Front facade (−Z) on the building's first slice.
        if (z0 === building.z0) {
          const columns = Math.max(1, Math.floor(w / 0.9));
          const spacing = w / columns;
          for (let c = 0; c < columns; c++) {
            b.props.window.add(building.x0 + spacing * (c + 0.5), y, z0 - 0.025, 0.5, 0.6, 0.05);
          }
        }
      }
    }
  }

  /** Lays out city blocks along both sides of a segment: deterministic from its seed. */
  private layoutFor(segment: Segment): Building[] {
    const cached = this.buildingCache.get(segment.id);
    if (cached) return cached;

    const random = createRandom(hashSeed(segment.seed, 7));
    const buildings: Building[] = [];
    const start = segment.start + 0.4;
    const end = segment.start + segment.length - 0.4;
    let z = start;
    while (end - z >= 1.2) {
      const length = Math.min(randomInt(random, 3, 5), end - z);
      for (const side of [-1, 1] as const) {
        const [minFloors, maxFloors] = side < 0 ? WORLD_CONFIG.buildingFloors.left : WORLD_CONFIG.buildingFloors.right;
        let edge = side > 0 ? BAND_MAX_X + WORLD_CONFIG.sideMargin : BAND_MIN_X - WORLD_CONFIG.sideMargin;
        while (Math.abs(edge) < DECOR + 2) {
          const w = randomInt(random, 4, 8) / 2;
          const x0 = side > 0 ? edge : edge - w;
          buildings.push({
            x0,
            x1: x0 + w,
            z0: z,
            z1: z + length,
            floors: randomInt(random, minFloors, maxFloors),
            color: Math.floor(random() * this.materials.buildings.length),
          });
          edge += side * (w + 0.3 + random() * 0.6);
        }
      }
      z += length + 0.8;
    }
    this.buildingCache.set(segment.id, buildings);
    return buildings;
  }
}
