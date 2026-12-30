import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Material } from '@babylonjs/core/Materials/material';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Meshes/thinInstanceMesh';

/**
 * A dynamic thin-instance batch: every frame, `begin()`, push transforms, `end()`.
 * One mesh and one draw call however many vehicles share it. Transforms are written
 * straight into a Float32Array, so a frame allocates nothing unless the batch grows.
 */
export class InstanceBatch {
  readonly mesh: Mesh;
  private buffer = new Float32Array(16 * 32);
  private count = 0;
  private capacityChanged = true;

  constructor(mesh: Mesh, material: Material, shadows: ShadowGenerator) {
    this.mesh = mesh;
    mesh.material = material;
    mesh.isPickable = false;
    // Instances move every frame; skip bounding-box culling instead of recomputing it.
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.freezeWorldMatrix();
    shadows.addShadowCaster(mesh);
    mesh.setEnabled(false);
  }

  get instanceCount(): number {
    return this.count;
  }

  begin(): void {
    this.count = 0;
  }

  /** Axis-aligned box: scale then translate. */
  pushBox(x: number, y: number, z: number, sx: number, sy: number, sz: number): void {
    const m = this.reserve();
    const b = this.buffer;
    b[m] = sx; b[m + 1] = 0; b[m + 2] = 0; b[m + 3] = 0;
    b[m + 4] = 0; b[m + 5] = sy; b[m + 6] = 0; b[m + 7] = 0;
    b[m + 8] = 0; b[m + 9] = 0; b[m + 10] = sz; b[m + 11] = 0;
    b[m + 12] = x; b[m + 13] = y; b[m + 14] = z; b[m + 15] = 1;
  }

  /**
   * Unit cylinder (axis Y) scaled to `diameter` × `width` and laid on its side with the
   * axle along Z: scale, then a fixed 90° rotation about X, then translate.
   */
  pushWheel(x: number, y: number, z: number, diameter: number, width: number): void {
    const m = this.reserve();
    const b = this.buffer;
    b[m] = diameter; b[m + 1] = 0; b[m + 2] = 0; b[m + 3] = 0;
    b[m + 4] = 0; b[m + 5] = 0; b[m + 6] = width; b[m + 7] = 0;
    b[m + 8] = 0; b[m + 9] = -diameter; b[m + 10] = 0; b[m + 11] = 0;
    b[m + 12] = x; b[m + 13] = y; b[m + 14] = z; b[m + 15] = 1;
  }

  end(): void {
    if (this.count === 0) {
      this.mesh.setEnabled(false);
      return;
    }
    if (this.capacityChanged) {
      this.mesh.thinInstanceSetBuffer('matrix', this.buffer, 16, false);
      this.capacityChanged = false;
    } else {
      this.mesh.thinInstanceBufferUpdated('matrix');
    }
    this.mesh.thinInstanceCount = this.count;
    this.mesh.setEnabled(true);
  }

  dispose(): void {
    this.mesh.dispose();
  }

  /** Returns the float offset of the next matrix, growing the buffer if needed. */
  private reserve(): number {
    if ((this.count + 1) * 16 > this.buffer.length) {
      const grown = new Float32Array(this.buffer.length * 2);
      grown.set(this.buffer);
      this.buffer = grown;
      this.capacityChanged = true;
    }
    return this.count++ * 16;
  }
}
