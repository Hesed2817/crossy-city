import type { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Material } from '@babylonjs/core/Materials/material';
import { Constants } from '@babylonjs/core/Engines/constants';
import { GlowLayer } from '@babylonjs/core/Layers/glowLayer';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { LAVA_CONFIG, WORLD_CONFIG } from '../config/gameConfig';
import { createRandom } from '../world/random';

/** Lava extends this far back from its front: past the bottom of any camera view. */
const DEPTH = 80;
/** World units covered by one repeat of the molten pattern. */
const PATTERN_SIZE = 4;
/** World units covered by one repeat of the slower heat welling up under the crust. */
const UPWELL_SIZE = 9;
/** How far behind the front the fresh, hotter melt reaches. */
const HOT_BAND = 3.5;

/** Deterministic 0–1 noise from two integers: picks a fresh spot per bubble cycle. */
function hash01(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** Smooth, tileable value noise on a `freq` x `freq` lattice over the unit square. */
function tileNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const at = (cx: number, cy: number): number =>
    hash01((((cx % freq) + freq) % freq) + seed * 977, (((cy % freq) + freq) % freq) + seed * 131);
  const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sx;
  const bottom = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sx;
  return top + (bottom - top) * sy;
}

/** Fractal noise: a few octaves of tileNoise, 0–1. */
function fbm(u: number, v: number, freq: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += tileNoise(u, v, freq << o, seed + o) * amp;
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

/** The heat ramp from the config, unpacked once into 0–255 RGB stops. */
const RAMP = LAVA_CONFIG.colors.ramp.map(([at, hex]) => {
  const c = Color3.FromHexString(hex);
  return { at, r: c.r * 255, g: c.g * 255, b: c.b * 255 };
});

function heatColor(heat: number, out: Uint8ClampedArray, i: number): void {
  const h = Math.min(1, Math.max(0, heat));
  let k = 1;
  while (k < RAMP.length - 1 && RAMP[k].at < h) k++;
  const a = RAMP[k - 1];
  const b = RAMP[k];
  const t = b.at === a.at ? 0 : (h - a.at) / (b.at - a.at);
  out[i] = a.r + (b.r - a.r) * t;
  out[i + 1] = a.g + (b.g - a.g) * t;
  out[i + 2] = a.b + (b.b - a.b) * t;
  out[i + 3] = 255;
}

interface MoltenStyle {
  seed: number;
  /** Crust plates per side of the tile. */
  cells: number;
  /** Share of plates that have melted back into open pools of melt. */
  pools: number;
  /** Lifts the whole tile up the ramp: 0 for the crusted sheet, ~0.5 for the hot crest. */
  heat: number;
}

/**
 * Molten lava: plates of cooled black crust (a Voronoi pattern, its edges warped so they
 * read as torn rock), split by thin white-hot cracks that fade through yellow and orange
 * into a dull red skin, plus a few plates that have melted into open pools.
 * Every lookup wraps, so the texture tiles seamlessly.
 */
function createMoltenTexture(name: string, scene: Scene, size: number, style: MoltenStyle): DynamicTexture {
  const texture = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  const image = ctx.createImageData(size, size);
  const random = createRandom(style.seed);
  const n = style.cells;
  const ox = new Float32Array(n * n);
  const oy = new Float32Array(n * n);
  const crack = new Float32Array(n * n);
  const pool = new Float32Array(n * n);
  for (let c = 0; c < n * n; c++) {
    ox[c] = 0.12 + 0.76 * random();
    oy[c] = 0.12 + 0.76 * random();
    crack[c] = 0.7 + 0.7 * random();
    pool[c] = random() < style.pools ? 0.55 + 0.12 * random() : 0;
  }
  const seed = style.seed;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u0 = x / size;
      const v0 = y / size;
      // Warp the lookup so plate edges are ragged, not straight.
      const u = u0 + 0.09 * (fbm(u0, v0, 4, seed + 1, 2) - 0.5);
      const v = v0 + 0.09 * (fbm(u0, v0, 4, seed + 7, 2) - 0.5);
      const gx = u * n;
      const gy = v * n;
      const cx = Math.floor(gx);
      const cy = Math.floor(gy);
      let d1 = 9;
      let d2 = 9;
      let nearest = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const ix = cx + dx;
          const iy = cy + dy;
          const c = (((iy % n) + n) % n) * n + (((ix % n) + n) % n);
          const d = Math.hypot(gx - (ix + ox[c]), gy - (iy + oy[c]));
          if (d < d1) {
            d2 = d1;
            d1 = d;
            nearest = c;
          } else if (d < d2) {
            d2 = d;
          }
        }
      }
      const edge = d2 - d1; // 0 on a crack
      // Cracks vary in width along their length, so some flare into wide seams.
      const width = 0.03 * crack[nearest] * (0.5 + 1.0 * fbm(u0, v0, 8, seed + 3));
      const core = Math.exp(-edge / width);
      // A dull red glow just inside each plate's rim, where the rock is still hot.
      const rim = 0.42 * Math.exp(-edge / (width * 2.5));
      // Rough, mostly black rock on the plates.
      const rock = 0.02 + 0.2 * fbm(u0, v0, 16, seed + 5) ** 1.5;
      let heat = Math.max(core, rim + rock * (1 - rim));
      if (pool[nearest] > 0) {
        // An open pool: orange melt under a darker, wrinkled skin, hottest in the middle.
        const skin = fbm(u0, v0, 32, seed + 9);
        const middle = 1 - Math.min(1, d1 * 2.2);
        heat = Math.max(heat, pool[nearest] - 0.18 * skin + 0.12 * middle);
      }
      heat = style.heat + (1 - style.heat) * heat;
      heatColor(heat, image.data, (y * size + x) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  texture.update();
  texture.wrapU = texture.wrapV = 1; // WRAP
  return texture;
}

/**
 * Slow blotches of heat welling up under the crust. Black where cold, so on an additive
 * material only the warm patches show; scrolled against the surface, they make the
 * crust look like it is drifting on moving melt.
 */
function createUpwellingTexture(name: string, scene: Scene): DynamicTexture {
  const size = 128;
  const texture = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm(x / size, y / size, 3, 61, 3);
      const a = Math.max(0, (n - 0.5) / 0.35) ** 1.6;
      const i = (y * size + x) * 4;
      image.data[i] = 210 * a;
      image.data[i + 1] = 60 * a;
      image.data[i + 2] = 0;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  texture.update();
  texture.wrapU = texture.wrapV = 1;
  return texture;
}

/**
 * The fresh melt just behind the front is hotter than the crusted flood further back:
 * an additive band, bright at the leading edge and fading out behind it.
 */
function createFrontHeatTexture(name: string, scene: Scene): DynamicTexture {
  const texture = new DynamicTexture(name, { width: 4, height: 128 }, scene, false);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  // Canvas top is the ground's far (+Z) edge: the front.
  g.addColorStop(0, 'rgb(255, 140, 20)');
  g.addColorStop(0.2, 'rgb(190, 55, 0)');
  g.addColorStop(0.55, 'rgb(60, 12, 0)');
  g.addColorStop(1, 'rgb(0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 128);
  texture.update();
  texture.wrapU = texture.wrapV = 0; // CLAMP
  return texture;
}

/** An unlit material that adds its texture onto whatever is behind it. */
function additive(name: string, texture: DynamicTexture, scene: Scene): StandardMaterial {
  const material = unlit(name, '#000000', scene);
  material.emissiveTexture = texture;
  material.alphaMode = Constants.ALPHA_ADD;
  material.transparencyMode = Material.MATERIAL_ALPHABLEND;
  material.disableDepthWrite = true;
  // Fog would add the sky colour on top; the lava is always near the camera anyway.
  material.fogEnabled = false;
  material.metadata = { animated: true };
  return material;
}

function unlit(name: string, hex: string, scene: Scene): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.disableLighting = true;
  material.emissiveColor = Color3.FromHexString(hex);
  material.diffuseColor = Color3.Black();
  material.specularColor = Color3.Black();
  return material;
}

/** A fixed-capacity thin-instance batch of axis-aligned, scaled copies of one mesh. */
class Particles {
  readonly mesh: Mesh;
  private readonly buffer: Float32Array;
  private readonly capacity: number;
  private count = 0;

  constructor(mesh: Mesh, capacity: number) {
    this.mesh = mesh;
    this.capacity = capacity;
    this.buffer = new Float32Array(capacity * 16);
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.thinInstanceSetBuffer('matrix', this.buffer, 16, false);
    mesh.thinInstanceCount = 0;
    mesh.freezeWorldMatrix();
  }

  begin(): void {
    this.count = 0;
  }

  push(x: number, y: number, z: number, sx: number, sy: number, sz: number): void {
    if (this.count >= this.capacity || sx <= 0 || sy <= 0) return;
    const b = this.buffer;
    const m = this.count++ * 16;
    b.fill(0, m, m + 16);
    b[m] = sx;
    b[m + 5] = sy;
    b[m + 10] = sz;
    b[m + 12] = x;
    b[m + 13] = y;
    b[m + 14] = z;
    b[m + 15] = 1;
  }

  end(): void {
    this.mesh.thinInstanceBufferUpdated('matrix');
    this.mesh.thinInstanceCount = this.count;
    this.mesh.setEnabled(this.count > 0);
  }

  dispose(): void {
    this.mesh.dispose();
  }
}

/**
 * Everything the lava looks like. Driven once per frame with the front position;
 * every animation is a function of time, so it costs a few hundred multiplies a frame
 * and allocates nothing.
 *
 * - surface: a wide sheet of black crust plates and white-hot cracks behind the front,
 *   whose pattern flows forward and slowly pulses;
 * - upwelling: patches of heat drifting under the crust the other way, so it shimmers;
 * - hot band: the fresh melt right behind the front glows brighter than the crust behind;
 * - a glow layer, so the cracks, crest and embers bloom onto the street around them;
 * - crest: a rolling, swelling wave of melt along the leading edge;
 * - bubbles that swell and pop, and embers that rise and burn out, near the front;
 * - smoke (and a splash of melt) where the player was caught.
 */
export class LavaView {
  private readonly surface: Mesh;
  private readonly crest: Mesh;
  private readonly surfaceTexture: DynamicTexture;
  private readonly crestTexture: DynamicTexture;
  private readonly surfaceMaterial: StandardMaterial;
  private readonly upwell: Mesh;
  private readonly upwellTexture: DynamicTexture;
  private readonly hotBand: Mesh;
  private readonly hotBandTexture: DynamicTexture;
  private readonly glow: GlowLayer;
  private readonly crestMaterial: StandardMaterial;
  private readonly bubbles: Particles;
  private readonly embers: Particles;
  private readonly smoke: Particles;
  private readonly splash: Particles;
  private time = 0;
  private crestRoll = 0;
  private lastFront = Number.NaN;
  /** Where the player was burned, and how long ago; null until then. */
  private burnAt: { x: number; y: number; z: number; time: number } | null = null;

  constructor(scene: Scene) {
    const halfWidth = WORLD_CONFIG.halfWidth;
    const top = LAVA_CONFIG.surfaceHeight;

    const { colors } = LAVA_CONFIG;
    this.surfaceTexture = createMoltenTexture('lavaSurfaceTexture', scene, 256, { seed: 41, cells: 5, pools: 0.08, heat: 0 });
    this.surfaceTexture.uScale = (halfWidth * 2) / PATTERN_SIZE;
    this.surfaceTexture.vScale = DEPTH / PATTERN_SIZE;
    // Standard materials add the emissive texture to emissiveColor, so the base is black
    // and the glow pulse drives the texture's level instead.
    this.surfaceMaterial = unlit('lavaSurface', '#000000', scene);
    this.surfaceMaterial.emissiveTexture = this.surfaceTexture;
    // Texture offsets and glow change every frame: keep these out of material freezing.
    this.surfaceMaterial.metadata = { animated: true };

    this.surface = CreateGround('lavaSurface', { width: halfWidth * 2, height: DEPTH }, scene);
    this.surface.material = this.surfaceMaterial;
    this.surface.isPickable = false;
    this.surface.position.y = top;

    this.upwellTexture = createUpwellingTexture('lavaUpwellTexture', scene);
    this.upwellTexture.uScale = (halfWidth * 2) / UPWELL_SIZE;
    this.upwellTexture.vScale = DEPTH / UPWELL_SIZE;
    this.upwell = CreateGround('lavaUpwell', { width: halfWidth * 2, height: DEPTH }, scene);
    this.upwell.material = additive('lavaUpwell', this.upwellTexture, scene);
    this.upwell.isPickable = false;
    this.upwell.position.y = top + 0.005;

    this.hotBandTexture = createFrontHeatTexture('lavaHotBandTexture', scene);
    this.hotBand = CreateGround('lavaHotBand', { width: halfWidth * 2, height: HOT_BAND }, scene);
    this.hotBand.material = additive('lavaHotBand', this.hotBandTexture, scene);
    this.hotBand.isPickable = false;
    this.hotBand.position.y = top + 0.01;

    // The leading wave is the hottest melt: hardly any crust, a yellow-orange base.
    this.crestTexture = createMoltenTexture('lavaCrestTexture', scene, 128, { seed: 97, cells: 5, pools: 0.3, heat: 0.5 });
    this.crestTexture.uScale = 2;
    this.crestTexture.vScale = (halfWidth * 2) / PATTERN_SIZE;
    this.crestMaterial = unlit('lavaCrest', '#000000', scene);
    this.crestMaterial.emissiveTexture = this.crestTexture;
    this.crestMaterial.metadata = { animated: true };

    // Axis along X (roll first), so turning it about X rolls it forward like a wave.
    this.crest = CreateCylinder('lavaCrest', { height: halfWidth * 2, diameter: 0.62, tessellation: 14 }, scene);
    this.crest.material = this.crestMaterial;
    this.crest.isPickable = false;
    this.crest.rotation.z = Math.PI / 2;

    const bubble = CreateSphere('lavaBubbles', { diameter: 1, segments: 5 }, scene);
    bubble.material = unlit('lavaBubble', colors.bubble, scene);
    this.bubbles = new Particles(bubble, LAVA_CONFIG.bubbles);

    const ember = CreateBox('lavaEmbers', { size: 1 }, scene);
    ember.material = unlit('lavaEmber', colors.ember, scene);
    this.embers = new Particles(ember, LAVA_CONFIG.embers);

    const puff = CreateBox('lavaSmoke', { size: 1 }, scene);
    const smokeMaterial = new StandardMaterial('lavaSmoke', scene);
    smokeMaterial.diffuseColor = Color3.FromHexString(colors.smoke);
    smokeMaterial.specularColor = Color3.Black();
    smokeMaterial.emissiveColor = Color3.FromHexString(colors.smoke).scale(0.45);
    smokeMaterial.alpha = 0.55; // see-through, so the charred body shows under it
    puff.material = smokeMaterial;
    this.smoke = new Particles(puff, LAVA_CONFIG.smokePuffs);

    const drop = CreateSphere('lavaSplash', { diameter: 1, segments: 4 }, scene);
    drop.material = unlit('lavaSplash', colors.hot, scene);
    this.splash = new Particles(drop, 12);

    // Bloom on the bright parts only: the dark crust stays crisp, the cracks, crest and
    // embers glow. Smoke and the rest of the city are left out.
    this.glow = new GlowLayer('lavaGlow', scene, { mainTextureRatio: 0.5, blurKernelSize: 48 });
    this.glow.intensity = 0.85;
    for (const mesh of [this.surface, this.crest, this.hotBand, this.bubbles.mesh, this.embers.mesh, this.splash.mesh]) {
      this.glow.addIncludedOnlyMesh(mesh);
    }
  }

  /** The player was caught at (x, y, z): start the splash and the smoke there. */
  burn(x: number, y: number, z: number): void {
    this.burnAt = { x, y, z, time: 0 };
  }

  /** A fresh run: no smoke, no splash. */
  reset(): void {
    this.burnAt = null;
    this.lastFront = Number.NaN;
  }

  /** @param viewX the camera's horizontal centre, so particles are spent where they are seen. */
  update(dt: number, frontZ: number, viewX: number): void {
    this.time += dt;
    const t = this.time;
    const top = LAVA_CONFIG.surfaceHeight;
    const advance = Number.isNaN(this.lastFront) ? 0 : frontZ - this.lastFront;
    this.lastFront = frontZ;

    // Surface: the sheet sits behind the front; its pattern drifts forward a little
    // faster than the front itself, and the glow breathes.
    this.surface.position.z = frontZ - DEPTH / 2;
    this.surfaceTexture.vOffset = (-t * 0.06) % 1;
    this.surfaceTexture.uOffset = 0.02 * Math.sin(t * 0.4);
    this.surfaceTexture.level = 0.92 + 0.06 * Math.sin(t * 2.1) + 0.03 * Math.sin(t * 5.3);

    // Heat under the crust drifts slowly sideways and back against the flow.
    this.upwell.position.z = this.surface.position.z;
    this.upwellTexture.uOffset = (t * 0.011) % 1;
    this.upwellTexture.vOffset = (t * 0.018) % 1;
    this.upwellTexture.level = 0.75 + 0.2 * Math.sin(t * 1.3);

    // The band of fresh melt rides just behind the front and flares as the crest swells.
    this.hotBand.position.z = frontZ - HOT_BAND / 2;
    this.hotBandTexture.level = 0.85 + 0.12 * Math.sin(t * 3.2);

    // Crest: rolls forward (faster while the front advances) and swells.
    this.crestRoll += dt * 1.6 + advance / 0.31;
    const swell = 1 + 0.12 * Math.sin(t * 3.2) + 0.05 * Math.sin(t * 7.7);
    this.crest.rotation.x = this.crestRoll;
    this.crest.scaling.set(1, swell, swell); // local Y is the cylinder axis (along X here)
    this.crest.position.set(0, top + 0.03 + 0.05 * Math.sin(t * 2.4), frontZ - 0.12);
    // The crest is the hottest part: brighter than the sheet, flickering faster.
    this.crestTexture.level = 1 + 0.1 * Math.sin(t * 6.1);
    this.crestMaterial.emissiveColor.set(0.25, 0.1, 0);

    this.updateBubbles(frontZ, viewX);
    this.updateEmbers(frontZ, viewX);
    this.updateBurn(dt);
  }

  dispose(): void {
    for (const p of [this.bubbles, this.embers, this.smoke, this.splash]) p.dispose();
    this.glow.dispose();
    this.surface.dispose();
    this.upwell.dispose();
    this.hotBand.dispose();
    this.crest.dispose();
    this.surfaceTexture.dispose();
    this.upwellTexture.dispose();
    this.hotBandTexture.dispose();
    this.crestTexture.dispose();
  }

  /** Bubbles swell out of the melt, wobble, then pop and reappear somewhere new. */
  private updateBubbles(frontZ: number, viewX: number): void {
    const top = LAVA_CONFIG.surfaceHeight;
    const count = LAVA_CONFIG.bubbles;
    this.bubbles.begin();
    for (let i = 0; i < count; i++) {
      const period = 1.1 + hash01(i, 7) * 1.3;
      const age = this.time / period + hash01(i, 3);
      const cycle = Math.floor(age);
      const k = age - cycle;
      const x = viewX + (hash01(i, cycle) - 0.5) * 24;
      const back = 0.35 + 5 * hash01(i + 101, cycle) ** 2; // most of them near the front
      const size = 0.12 + 0.22 * hash01(i + 211, cycle);
      let s: number;
      let flatten = 1;
      if (k < 0.78) {
        const g = k / 0.78;
        s = size * (1 - (1 - g) ** 3);
      } else {
        // Pop: a quick swell while collapsing flat into the surface.
        const p = (k - 0.78) / 0.22;
        s = size * (1 + 0.5 * p);
        flatten = 1 - p;
      }
      const wobble = 1 + 0.08 * Math.sin(this.time * 9 + i);
      this.bubbles.push(x, top + s * 0.18 * flatten, frontZ - back, s * wobble, s * 0.7 * flatten, s / wobble);
    }
    this.bubbles.end();
  }

  /** Embers lift off the leading edge, drift, and burn out as they rise. */
  private updateEmbers(frontZ: number, viewX: number): void {
    const top = LAVA_CONFIG.surfaceHeight;
    const count = LAVA_CONFIG.embers;
    this.embers.begin();
    for (let i = 0; i < count; i++) {
      const period = 1.4 + hash01(i, 17) * 1.4;
      const age = this.time / period + hash01(i, 5);
      const cycle = Math.floor(age);
      const k = age - cycle;
      const x0 = viewX + (hash01(i + 31, cycle) - 0.5) * 22;
      const back = 3 * hash01(i + 59, cycle) ** 1.5;
      const rise = 2.2 * k * (0.7 + 0.6 * hash01(i + 83, cycle));
      const drift = 0.35 * Math.sin(k * 5 + i);
      const size = 0.075 * (1 - k) * (0.6 + 0.8 * hash01(i + 97, cycle));
      this.embers.push(x0 + drift, top + 0.1 + rise, frontZ - back + 0.25 * k, size, size, size);
    }
    this.embers.end();
  }

  /** At the burn point: a splash of melt thrown up at once, then smoke that keeps rising. */
  private updateBurn(dt: number): void {
    this.smoke.begin();
    this.splash.begin();
    const b = this.burnAt;
    if (b) {
      b.time += dt;
      const top = LAVA_CONFIG.surfaceHeight;
      // Splash: droplets on ballistic arcs, gone after ~0.7 s.
      for (let i = 0; i < 12; i++) {
        const k = b.time / 0.7;
        if (k >= 1) break;
        const angle = (i / 12) * Math.PI * 2 + hash01(i, 1);
        const speed = 0.9 + 0.8 * hash01(i, 2);
        const r = speed * k;
        const y = top + 0.1 + 1.6 * k - 2.2 * k * k;
        const s = 0.13 * (1 - k * 0.6);
        if (y > top - 0.05) this.splash.push(b.x + Math.cos(angle) * r, y, b.z + Math.sin(angle) * r, s, s, s);
      }
      // Smoke: puffs leave the body one after another and loop for as long as it smoulders.
      const count = LAVA_CONFIG.smokePuffs;
      for (let i = 0; i < count; i++) {
        const local = b.time - i * 0.09;
        if (local < 0) continue;
        const period = 1.5 + 0.5 * hash01(i, 9);
        const k = (local % period) / period;
        const cycle = Math.floor(local / period);
        const spread = 0.3 + 0.7 * k;
        const ang = hash01(i, cycle + 11) * Math.PI * 2;
        const grow = Math.sin(Math.PI * Math.min(1, k * 1.1));
        // The first wave is a thick burst; later loops are thinner wisps.
        const s = (cycle === 0 ? 0.26 : 0.16) * grow;
        this.smoke.push(
          b.x + Math.cos(ang) * spread * k,
          top + 0.55 + 2.2 * k,
          b.z + Math.sin(ang) * spread * k,
          s,
          s,
          s,
        );
      }
    }
    this.smoke.end();
    this.splash.end();
  }
}
