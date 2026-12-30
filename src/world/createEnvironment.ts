import type { Scene } from '@babylonjs/core/scene';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { WORLD_CONFIG } from '../config/gameConfig';
import type { MaterialLibrary } from './materials';

export interface Environment {
  /** Keeps the backdrop centred under the camera's view. */
  follow(target: Vector3): void;
  dispose(): void;
}

/**
 * The parts of the scene that aren't procedural: a wide grass backdrop beneath the
 * generated slabs. It slides with the player, so even beyond the outermost row or the
 * slab ends the camera always sees ground, never sky.
 */
export function createEnvironment(scene: Scene, materials: MaterialLibrary): Environment {
  const size = 240;
  const backdrop = CreateGround('backdrop', { width: size, height: size }, scene);
  backdrop.material = materials.get('grass');
  backdrop.position.y = WORLD_CONFIG.slabBottom + 0.01;
  backdrop.isPickable = false;

  return {
    follow(target) {
      backdrop.position.z = target.z;
    },
    dispose() {
      backdrop.dispose();
    },
  };
}
