import type { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { PALETTE } from '../config/gameConfig';

/** Creates an empty scene with the sky colour and a little fog for depth. */
export function createScene(engine: Engine): Scene {
  const scene = new Scene(engine);
  const sky = Color3.FromHexString(PALETTE.sky);
  scene.clearColor = Color4.FromColor3(sky, 1);
  scene.ambientColor = new Color3(1, 1, 1);

  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = sky;
  scene.fogStart = 35;
  scene.fogEnd = 70;

  // Nothing in this phase needs pointer picking on move.
  scene.skipPointerMovePicking = true;

  return scene;
}
