import type { Scene } from '@babylonjs/core/scene';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { LIGHT_CONFIG } from '../config/gameConfig';

export interface Lighting {
  ambient: HemisphericLight;
  sun: DirectionalLight;
  shadows: ShadowGenerator;
  /** Moves the sun (and its shadow frustum) to stay centred on `target`. */
  follow(target: Vector3): void;
}

/** Soft sky light + a single directional "sun" with filtered shadows. */
export function createLighting(scene: Scene): Lighting {
  const ambient = new HemisphericLight('ambient', new Vector3(0, 1, 0), scene);
  ambient.intensity = LIGHT_CONFIG.hemisphericIntensity;
  ambient.groundColor = Color3.FromHexString(LIGHT_CONFIG.hemisphericGround);
  ambient.specular = Color3.Black();

  const { x, y, z } = LIGHT_CONFIG.sunDirection;
  const sun = new DirectionalLight('sun', new Vector3(x, y, z).normalize(), scene);
  sun.position = sun.direction.scale(-LIGHT_CONFIG.sunDistance);
  // Fixed shadow frustum around the view instead of one fitted to every caster.
  sun.autoUpdateExtends = false;
  sun.orthoLeft = -LIGHT_CONFIG.shadowExtent;
  sun.orthoRight = LIGHT_CONFIG.shadowExtent;
  sun.orthoTop = LIGHT_CONFIG.shadowExtent;
  sun.orthoBottom = -LIGHT_CONFIG.shadowExtent;
  sun.shadowMinZ = 1;
  sun.shadowMaxZ = LIGHT_CONFIG.sunDistance * 2;
  sun.intensity = LIGHT_CONFIG.directionalIntensity;
  sun.specular = Color3.Black();

  const shadows = new ShadowGenerator(LIGHT_CONFIG.shadowMapSize, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
  shadows.bias = 0.002;
  shadows.normalBias = 0.01;
  shadows.setDarkness(LIGHT_CONFIG.shadowDarkness);

  const follow = (target: Vector3): void => {
    sun.position.copyFrom(sun.direction).scaleInPlace(-LIGHT_CONFIG.sunDistance).addInPlace(target);
  };

  return { ambient, sun, shadows, follow };
}
