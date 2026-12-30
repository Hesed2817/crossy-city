import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Material } from '@babylonjs/core/Materials/material';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import '@babylonjs/core/Meshes/thinInstanceMesh';

export interface PropBatchOptions {
  castShadows: boolean;
  receiveShadows: boolean;
}

// Scratch objects shared by every batch: composing a placement allocates nothing.
const scratchScale = new Vector3();
const scratchPosition = new Vector3();
const scratchRotation = new Quaternion();
const scratchMatrix = new Matrix();
const UP = Vector3.Up();

/**
 * Renders many copies of one static primitive as thin instances: one draw call per
 * batch. Batches are reusable: `clear()`, `add()` new placements, then `commit()`
 * uploads them. The mesh itself is created once and kept for the batch's lifetime.
 */
export class PropBatch {
  readonly mesh: Mesh;
  private buffer = new Float32Array(16 * 16);
  private count = 0;

  constructor(mesh: Mesh, material: Material, shadows: ShadowGenerator, options: PropBatchOptions) {
    this.mesh = mesh;
    mesh.material = material;
    mesh.isPickable = false;
    mesh.receiveShadows = options.receiveShadows;
    if (options.castShadows) shadows.addShadowCaster(mesh);
    // Instances are placed in world space, so the mesh itself never moves.
    mesh.freezeWorldMatrix();
    mesh.setEnabled(false);
  }

  get instanceCount(): number {
    return this.count;
  }

  clear(): void {
    this.count = 0;
  }

  add(x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rotationY = 0): void {
    if ((this.count + 1) * 16 > this.buffer.length) {
      const grown = new Float32Array(this.buffer.length * 2);
      grown.set(this.buffer);
      this.buffer = grown;
    }
    scratchScale.set(sx, sy, sz);
    scratchPosition.set(x, y, z);
    Quaternion.RotationAxisToRef(UP, rotationY, scratchRotation);
    Matrix.ComposeToRef(scratchScale, scratchRotation, scratchPosition, scratchMatrix);
    scratchMatrix.copyToArray(this.buffer, this.count * 16);
    this.count++;
  }

  /** Uploads the current placements (or hides the mesh if there are none). */
  commit(): void {
    if (this.count === 0) {
      this.mesh.setEnabled(false);
      return;
    }
    // A view of exactly `count` matrices; Babylon replaces the previous GPU buffer.
    this.mesh.thinInstanceSetBuffer('matrix', this.buffer.subarray(0, this.count * 16), 16, true);
    this.mesh.thinInstanceRefreshBoundingInfo(false);
    this.mesh.setEnabled(true);
  }

  hide(): void {
    this.mesh.setEnabled(false);
  }

  dispose(): void {
    this.mesh.dispose();
  }
}
