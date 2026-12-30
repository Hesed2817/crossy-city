import type { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { PALETTE, type MaterialKey } from '../config/gameConfig';

export interface MaterialLibrary {
  get(key: MaterialKey): StandardMaterial;
  /** A flat material for an arbitrary colour (vehicle paint), created once per colour. */
  byHex(hex: string): StandardMaterial;
  /** One material per building colour in the palette. */
  readonly buildings: readonly StandardMaterial[];
}

function createFlatMaterial(name: string, hex: string, scene: Scene): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = Color3.FromHexString(hex);
  material.specularColor = Color3.Black();
  // A touch of self-tint keeps shaded faces colourful instead of muddy.
  material.ambientColor = Color3.FromHexString(hex).scale(0.12);
  return material;
}

/** Builds every scene material once from the central palette. */
export function createMaterials(scene: Scene): MaterialLibrary {
  const cache = new Map<MaterialKey, StandardMaterial>();
  const hexCache = new Map<string, StandardMaterial>();
  const buildings = PALETTE.buildings.map((hex, i) => createFlatMaterial(`building-${i}`, hex, scene));

  const lampLight = createFlatMaterial('lampLight', PALETTE.lampLight, scene);
  lampLight.emissiveColor = Color3.FromHexString(PALETTE.lampLight).scale(0.6);
  cache.set('lampLight', lampLight);

  const window = createFlatMaterial('window', PALETTE.window, scene);
  window.emissiveColor = Color3.FromHexString(PALETTE.window).scale(0.3);
  cache.set('window', window);

  // Soft contact shadow under the player: unlit and translucent.
  const blob = new StandardMaterial('playerBlobShadow', scene);
  blob.diffuseColor = Color3.Black();
  blob.specularColor = Color3.Black();
  blob.emissiveColor = Color3.FromHexString(PALETTE.playerBlobShadow);
  blob.disableLighting = true;
  blob.alpha = 0.28;
  cache.set('playerBlobShadow', blob);

  return {
    buildings,
    get(key) {
      let material = cache.get(key);
      if (!material) {
        material = createFlatMaterial(key, PALETTE[key], scene);
        cache.set(key, material);
      }
      return material;
    },
    byHex(hex) {
      let material = hexCache.get(hex);
      if (!material) {
        material = createFlatMaterial(`paint-${hex}`, hex, scene);
        hexCache.set(hex, material);
      }
      return material;
    },
  };
}

/** Freezes all materials once the static scene is built (skips per-frame uniform checks). */
export function freezeMaterials(scene: Scene): void {
  // Materials that animate (e.g. the lava's flowing texture) opt out with metadata.animated.
  for (const material of scene.materials) {
    if ((material.metadata as { animated?: boolean } | null)?.animated) continue;
    material.freeze();
  }
}
