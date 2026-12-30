import type { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { MaterialKey } from '../config/gameConfig';
import type { MaterialLibrary } from '../world/materials';

/** Joints the hop animation drives. Rotation about X swings a limb forward/back. */
export interface PlayerRig {
  armL: TransformNode;
  armR: TransformNode;
  legL: TransformNode;
  legR: TransformNode;
}

/**
 * The visual half of the player. Any model (primitive or, later, GLB) works with
 * Player as long as its root sits at the feet (y = 0) and it faces +Z.
 * `rig` is optional: without it the body still hops, squashes and leans.
 */
export interface PlayerModel {
  root: TransformNode;
  meshes: Mesh[];
  rig?: PlayerRig;
}

type Joint = keyof PlayerRig;

/** Joint pivots (shoulders, hips) relative to the feet. */
const JOINTS: Record<Joint, [x: number, y: number, z: number]> = {
  armL: [-0.215, 0.57, 0],
  armR: [0.215, 0.57, 0],
  legL: [-0.08, 0.3, 0],
  legR: [0.08, 0.3, 0],
};

interface Part {
  name: string;
  size: [width: number, height: number, depth: number];
  /** Centre of the box, relative to its joint if it has one, else to the feet. */
  position: [x: number, y: number, z: number];
  material: MaterialKey;
  joint?: Joint;
}

// Blocky cartoon proportions: big head, short legs. Total height ≈ 0.95 tiles.
const PARTS: readonly Part[] = [
  { name: 'legL', joint: 'legL', size: [0.11, 0.24, 0.12], position: [0, -0.12, 0], material: 'playerPants' },
  { name: 'legR', joint: 'legR', size: [0.11, 0.24, 0.12], position: [0, -0.12, 0], material: 'playerPants' },
  { name: 'shoeL', joint: 'legL', size: [0.13, 0.06, 0.18], position: [0, -0.27, 0.02], material: 'playerShoes' },
  { name: 'shoeR', joint: 'legR', size: [0.13, 0.06, 0.18], position: [0, -0.27, 0.02], material: 'playerShoes' },
  { name: 'torso', size: [0.34, 0.28, 0.2], position: [0, 0.44, 0], material: 'playerShirt' },
  { name: 'armL', joint: 'armL', size: [0.09, 0.24, 0.1], position: [0, -0.11, 0], material: 'playerShirt' },
  { name: 'armR', joint: 'armR', size: [0.09, 0.24, 0.1], position: [0, -0.11, 0], material: 'playerShirt' },
  { name: 'handL', joint: 'armL', size: [0.08, 0.07, 0.08], position: [0, -0.26, 0], material: 'playerSkin' },
  { name: 'handR', joint: 'armR', size: [0.08, 0.07, 0.08], position: [0, -0.26, 0], material: 'playerSkin' },
  { name: 'head', size: [0.3, 0.3, 0.3], position: [0, 0.73, 0], material: 'playerSkin' },
  { name: 'hairBack', size: [0.32, 0.2, 0.06], position: [0, 0.79, -0.14], material: 'playerHair' },
  { name: 'cap', size: [0.33, 0.08, 0.33], position: [0, 0.91, 0], material: 'playerCap' },
  { name: 'capBrim', size: [0.3, 0.03, 0.14], position: [0, 0.885, 0.22], material: 'playerCap' },
  { name: 'eyeL', size: [0.05, 0.06, 0.02], position: [-0.07, 0.75, 0.155], material: 'playerEyes' },
  { name: 'eyeR', size: [0.05, 0.06, 0.02], position: [0.07, 0.75, 0.155], material: 'playerEyes' },
];

/** Builds the primitive placeholder character: one root, four limb joints. */
export function createPlayerModel(scene: Scene, materials: MaterialLibrary): PlayerModel {
  const root = new TransformNode('playerModel', scene);

  const joint = (name: Joint) => {
    const node = new TransformNode(`player-${name}Joint`, scene);
    node.position.set(...JOINTS[name]);
    node.parent = root;
    return node;
  };
  const rig: PlayerRig = { armL: joint('armL'), armR: joint('armR'), legL: joint('legL'), legR: joint('legR') };

  const meshes = PARTS.map(({ name, size: [width, height, depth], position: [x, y, z], material, joint: j }) => {
    const mesh = CreateBox(`player-${name}`, { width, height, depth }, scene);
    mesh.position.set(x, y, z);
    mesh.material = materials.get(material);
    mesh.isPickable = false;
    mesh.parent = j ? rig[j] : root;
    return mesh;
  });

  return { root, meshes, rig };
}
