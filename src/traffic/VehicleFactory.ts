import type { Scene } from '@babylonjs/core/scene';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { VEHICLE_CONFIG, VEHICLE_PALETTE } from '../config/gameConfig';
import type { MaterialLibrary } from '../world/materials';
import { InstanceBatch } from './InstanceBatch';
import type { Vehicle } from './Vehicle';
import type { PartShape, VehiclePart, VehicleType } from './VehicleTypes';

const P = VEHICLE_PALETTE;

/** Builds the part list for one vehicle type in one paint colour. Facing +X. */
function designVehicle(type: VehicleType, paint: string): VehiclePart[] {
  const c = VEHICLE_CONFIG[type];
  const L = c.length;
  const W = c.width;
  const r = c.wheelRadius;
  const parts: VehiclePart[] = [];
  const box = (color: string, x: number, y: number, z: number, sx: number, sy: number, sz: number) =>
    parts.push({ shape: 'box', color, x, y, z, sx, sy, sz });
  const wheel = (x: number) => {
    for (const side of [-1, 1]) {
      parts.push({ shape: 'wheel', color: P.tyre, x, y: r, z: side * (W / 2 - 0.04), sx: r * 2, sy: r * 2, sz: 0.12 });
    }
  };
  const lights = (bodyBottom: number, bodyTop: number) => {
    const y = bodyBottom + (bodyTop - bodyBottom) * 0.45;
    box(P.headlight, L / 2 + 0.01, y, 0, 0.04, 0.09, W * 0.8);
    box(P.taillight, -L / 2 - 0.01, y, 0, 0.04, 0.09, W * 0.8);
  };

  switch (type) {
    case 'car': {
      // Low body, glass cabin set back a little, painted roof.
      const bottom = r * 0.85;
      const bodyTop = bottom + 0.3;
      box(paint, 0, (bottom + bodyTop) / 2, 0, L, bodyTop - bottom, W);
      const cabinH = c.height - bodyTop - 0.06;
      box(P.glass, -0.08, bodyTop + cabinH / 2, 0, L * 0.52, cabinH, W * 0.9);
      box(paint, -0.08, c.height - 0.03, 0, L * 0.5, 0.06, W * 0.88);
      lights(bottom, bodyTop);
      wheel(L * 0.32);
      wheel(-L * 0.32);
      break;
    }
    case 'van': {
      // Tall, boxy, closed rear; glass only at the front.
      const bottom = r * 0.85;
      box(paint, -0.05, (bottom + c.height) / 2, 0, L - 0.1, c.height - bottom, W);
      // Sloped-looking nose: a lower bonnet block in front of the box.
      box(paint, L / 2 - 0.12, bottom + 0.2, 0, 0.24, 0.4, W * 0.98);
      box(P.glass, L * 0.3, c.height - 0.28, 0, L * 0.26, 0.3, W + 0.02);
      lights(bottom, bottom + 0.4);
      wheel(L * 0.32);
      wheel(-L * 0.32);
      break;
    }
    case 'bus': {
      // Long body, continuous window band, white roof, three axles' worth of wheels.
      const bottom = r * 0.9;
      box(paint, 0, (bottom + c.height) / 2, 0, L, c.height - bottom, W);
      box(P.glass, 0.05, c.height - 0.34, 0, L - 0.3, 0.3, W + 0.02);
      box(P.glass, L / 2 + 0.005, c.height - 0.42, 0, 0.02, 0.46, W * 0.85);
      box(P.roof, 0, c.height + 0.03, 0, L - 0.1, 0.06, W - 0.06);
      lights(bottom, bottom + 0.35);
      wheel(L * 0.34);
      wheel(-L * 0.3);
      wheel(-L * 0.16);
      break;
    }
    case 'truck': {
      // Painted cab at the front, white cargo box behind, dark chassis underneath.
      const bottom = r * 1.1;
      const cabL = 0.85;
      const cargoL = L - cabL - 0.08;
      box(P.chassis, 0, bottom + 0.05, 0, L - 0.1, 0.1, W * 0.7);
      const cabH = c.height * 0.72;
      box(paint, L / 2 - cabL / 2, bottom + cabH / 2, 0, cabL, cabH, W * 0.96);
      box(P.glass, L / 2 - 0.2, bottom + cabH - 0.2, 0, 0.32, 0.26, W * 0.98);
      box(P.cargo, -L / 2 + cargoL / 2, bottom + 0.1 + (c.height - bottom - 0.1) / 2, 0, cargoL, c.height - bottom - 0.1, W);
      lights(bottom, bottom + 0.35);
      wheel(L / 2 - 0.4);
      wheel(-L / 2 + 0.95);
      wheel(-L / 2 + 0.45);
      break;
    }
  }
  return parts;
}

/**
 * Owns the vehicle meshes. Each distinct (shape, colour) pair is one instanced batch,
 * so the whole fleet renders in roughly twenty draw calls. Part lists are designed once
 * per (type, colour) and shared by every vehicle that looks like that.
 */
export class VehicleFactory {
  private readonly scene: Scene;
  private readonly materials: MaterialLibrary;
  private readonly shadows: ShadowGenerator;
  private readonly designs = new Map<string, readonly VehiclePart[]>();
  private readonly batches = new Map<string, InstanceBatch>();
  /** Batches in creation order, for allocation-free iteration. */
  private readonly batchList: InstanceBatch[] = [];
  /** Per part list, the batch each part draws into (parallel arrays). */
  private readonly partBatches = new Map<readonly VehiclePart[], InstanceBatch[]>();

  constructor(scene: Scene, materials: MaterialLibrary, shadows: ShadowGenerator) {
    this.scene = scene;
    this.materials = materials;
    this.shadows = shadows;
  }

  /** Shared, immutable part list for a type in a paint colour. */
  design(type: VehicleType, paint: string): readonly VehiclePart[] {
    const key = `${type}|${paint}`;
    let parts = this.designs.get(key);
    if (!parts) {
      parts = designVehicle(type, paint);
      this.designs.set(key, parts);
      this.partBatches.set(parts, parts.map((part) => this.batchFor(part.shape, part.color)));
    }
    return parts;
  }

  get drawBatches(): number {
    return this.batchList.length;
  }

  begin(): void {
    for (const batch of this.batchList) batch.begin();
  }

  /** Writes one vehicle's parts at its current position. */
  draw(vehicle: Vehicle): void {
    const parts = vehicle.parts;
    const batches = this.partBatches.get(parts)!;
    const dir = vehicle.direction;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      // Facing −X mirrors the vehicle's local X and Z.
      const x = vehicle.x + p.x * dir;
      const y = vehicle.y + p.y;
      const z = vehicle.z + p.z * dir;
      if (p.shape === 'wheel') batches[i].pushWheel(x, y, z, p.sx, p.sz);
      else batches[i].pushBox(x, y, z, p.sx, p.sy, p.sz);
    }
  }

  end(): void {
    for (const batch of this.batchList) batch.end();
  }

  dispose(): void {
    for (const batch of this.batchList) batch.dispose();
    this.batchList.length = 0;
    this.batches.clear();
  }

  private batchFor(shape: PartShape, color: string): InstanceBatch {
    const key = `${shape}|${color}`;
    let batch = this.batches.get(key);
    if (!batch) {
      const name = `vehicle-${shape}-${color}`;
      const mesh =
        shape === 'wheel'
          ? CreateCylinder(name, { height: 1, diameter: 1, tessellation: 10 }, this.scene)
          : CreateBox(name, { size: 1 }, this.scene);
      batch = new InstanceBatch(mesh, this.materials.byHex(color), this.shadows);
      this.batches.set(key, batch);
      this.batchList.push(batch);
    }
    return batch;
  }
}
