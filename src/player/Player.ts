import type { Scene } from '@babylonjs/core/scene';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import '@babylonjs/core/Rendering/outlineRenderer'; // mesh.renderOverlay (the charred tint)
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { COLLISION_CONFIG, LAVA_CONFIG, PLAYER_ANIMATION, PLAYER_CONFIG } from '../config/gameConfig';
import type { MaterialLibrary } from '../world/materials';
import { tileToWorld, type SurfaceQuery } from '../world/grid';
import { GridMovement, type Direction, type GridPosition } from './GridMovement';
import type { PlayerModel, PlayerRig } from './createPlayerModel';

const FACING_YAW: Record<Direction, number> = {
  forward: 0,
  right: Math.PI / 2,
  backward: Math.PI,
  left: -Math.PI / 2,
};

/** Burn: fraction of the post-leap time spent falling before the feet hit the melt. */
const SPLASH_AT = 0.35;

interface HopEnd {
  x: number;
  z: number;
  ground: number;
}

/** What happens once the run ends: a vehicle's knock-back, or burning in the lava. */
interface HitReaction {
  type: 'vehicle' | 'burn';
  time: number;
  duration: number;
  startX: number;
  startY: number;
  startZ: number;
  ground: number;
  pushX: number;
  pushZ: number;
  distance: number;
  /** Burn only: the lava surface height. */
  lavaTop: number;
}

/** The pose for one frame, written in place to avoid per-frame allocations. */
interface Pose {
  /** 0 → 1 horizontal travel between tiles. */
  travel: number;
  /** 0 → 1 → 0 height factor of the jump arc. */
  lift: number;
  /** Negative = squash, positive = stretch. */
  squash: number;
  /** Forward (+) / backward (−) body lean, radians. */
  lean: number;
  armL: number;
  armR: number;
  legL: number;
  legR: number;
}

/**
 * The player: owns the grid movement state and presents it on screen.
 *
 * Node hierarchy: root (position) → tilt (world-space fall when hit) → body (facing yaw)
 * → pose (squash + lean, pivots at the feet) → model.
 * Every animation curve is a function of the movement's hop progress, so the hop always
 * lands exactly when GridMovement says the move is complete. The landing squash plays
 * after the hop and is cancelled by the next hop, so it never delays input.
 */
export class Player {
  readonly movement: GridMovement;
  private readonly root: TransformNode;
  private readonly tilt: TransformNode;
  private readonly body: TransformNode;
  private readonly pose: TransformNode;
  private readonly rig: PlayerRig | undefined;
  private readonly blob: Mesh;
  private readonly meshes: readonly Mesh[];
  private readonly charColor = Color3.FromHexString(LAVA_CONFIG.colors.char);
  private readonly surface: SurfaceQuery;

  private readonly from: HopEnd = { x: 0, z: 0, ground: 0 };
  private readonly to: HopEnd = { x: 0, z: 0, ground: 0 };
  private readonly frame: Pose = { travel: 0, lift: 0, squash: 0, lean: 0, armL: 0, armR: 0, legL: 0, legR: 0 };
  private lastMoveId = -1;
  private wasMoving = false;
  /** Alternates which leg leads, hop to hop. */
  private stride = 1;
  private yaw = 0;
  private landTimer = 0;
  private idleTime = 0;
  private hitReaction: HitReaction | null = null;

  /**
   * @param surface walkable heights (the world).
   * @param maxRow initial forward limit: the last row the world has generated.
   */
  constructor(
    scene: Scene,
    model: PlayerModel,
    materials: MaterialLibrary,
    shadows: ShadowGenerator,
    surface: SurfaceQuery,
    maxRow: number,
  ) {
    const { spawn, minCol, maxCol, maxBackwardSteps, hopDuration, maxQueuedMoves } = PLAYER_CONFIG;
    this.surface = surface;
    this.movement = new GridMovement({
      start: spawn,
      bounds: { minCol, maxCol, maxRow, maxBackwardSteps },
      hopDuration,
      maxQueuedMoves,
    });

    this.root = new TransformNode('player', scene);
    this.tilt = new TransformNode('playerTilt', scene);
    this.tilt.parent = this.root;
    this.body = new TransformNode('playerBody', scene);
    this.body.parent = this.tilt;
    this.pose = new TransformNode('playerPose', scene);
    this.pose.parent = this.body;
    model.root.parent = this.pose;
    this.rig = model.rig;
    this.meshes = model.meshes;
    for (const mesh of model.meshes) shadows.addShadowCaster(mesh);

    // Contact shadow: stays on the ground and shrinks as the player rises, which
    // makes the hop height readable and keeps the character visually grounded.
    this.blob = CreateDisc('playerBlob', { radius: PLAYER_ANIMATION.blobRadius, tessellation: 20 }, scene);
    this.blob.rotation.x = Math.PI / 2;
    this.blob.material = materials.get('playerBlobShadow');
    this.blob.isPickable = false;
    this.blob.parent = this.root;

    this.update(0);
  }

  /** Animated world position of the player's feet. */
  get position(): Vector3 {
    return this.root.position;
  }

  move(direction: Direction): void {
    this.movement.requestMove(direction);
  }

  /** True once the run has ended for the player (hit or burned); the end pose then holds. */
  get isHit(): boolean {
    return this.hitReaction !== null;
  }

  /** True when the hit reaction has played out and the pose is at rest. */
  get hitSettled(): boolean {
    return this.hitReaction !== null && this.hitReaction.time >= this.hitReaction.duration;
  }

  /**
   * Freezes movement and plays the knock-back: thrown from (x, z) along (pushX, pushZ),
   * tipping over in that direction onto the ground at height `ground`. Ignored if
   * already hit, so a second report can't restart it.
   */
  hit(x: number, z: number, ground: number, pushX: number, pushZ: number, kind: 'front' | 'side'): void {
    if (this.hitReaction) return;
    // Logical tile = the one the contact point is on (tile centres are at col + 0.5, row + 0.5).
    this.movement.halt({ col: Math.round(x - 0.5), row: Math.floor(z) });
    const c = COLLISION_CONFIG.hit;
    this.hitReaction = {
      type: 'vehicle',
      time: 0,
      duration: c.duration,
      lavaTop: 0,
      startX: x,
      startY: this.root.position.y,
      startZ: z,
      ground,
      pushX,
      pushZ,
      distance: kind === 'front' ? c.knockback : c.bounce,
    };
    if (this.rig) {
      // Arms flung up, legs splayed: reads as "hit" at a glance.
      this.rig.armL.rotation.set(-2.6, 0, -0.4);
      this.rig.armR.rotation.set(-2.6, 0, 0.4);
      this.rig.legL.rotation.set(0.5, 0, -0.2);
      this.rig.legR.rotation.set(-0.4, 0, 0.2);
    }
  }

  /**
   * Caught by the lava at (x, z): a startled leap with flailing limbs, then the body
   * drops into the melt, chars black and sinks. Ignored if the run has already ended.
   */
  burn(x: number, z: number, ground: number, lavaTop: number): void {
    if (this.hitReaction) return;
    this.movement.halt({ col: Math.round(x - 0.5), row: Math.floor(z) });
    this.hitReaction = {
      type: 'burn',
      time: 0,
      duration: LAVA_CONFIG.burn.duration,
      startX: x,
      startY: this.root.position.y,
      startZ: z,
      ground,
      pushX: 0,
      pushZ: 0,
      distance: 0,
      lavaTop,
    };
    for (const mesh of this.meshes) {
      mesh.overlayColor.copyFrom(this.charColor);
      mesh.overlayAlpha = 0;
      mesh.renderOverlay = true;
    }
  }

  /**
   * A fresh run on `tile`: movement reset (queue, halt, furthest row), hit reaction
   * cleared, and every animated transform back to the upright idle pose facing forward.
   * The movement's gate and listener are kept.
   */
  reset(tile: GridPosition): void {
    this.hitReaction = null;
    this.movement.reset(tile);
    this.tilt.rotation.set(0, 0, 0);
    this.yaw = FACING_YAW.forward;
    this.body.rotation.set(0, this.yaw, 0);
    this.pose.scaling.set(1, 1, 1);
    this.pose.rotation.set(0, 0, 0);
    if (this.rig) {
      for (const joint of [this.rig.armL, this.rig.armR, this.rig.legL, this.rig.legR]) joint.rotation.set(0, 0, 0);
    }
    this.blob.scaling.set(1, 1, 1);
    for (const mesh of this.meshes) {
      mesh.renderOverlay = false;
      mesh.overlayAlpha = 0;
    }
    this.lastMoveId = -1;
    this.wasMoving = false;
    this.stride = 1;
    this.landTimer = 0;
    this.idleTime = 0;
    this.update(0);
  }

  update(dt: number): void {
    if (this.hitReaction) {
      if (this.hitReaction.type === 'burn') this.updateBurn(dt);
      else this.updateHit(dt);
      return;
    }
    this.movement.update(dt);
    this.trackHops();
    this.updateYaw(dt);
    this.computePose(dt);
    this.applyPose();
  }

  dispose(): void {
    this.root.dispose(false, true);
  }

  private updateHit(dt: number): void {
    const h = this.hitReaction!;
    const c = COLLISION_CONFIG.hit;
    h.time = Math.min(c.duration, h.time + dt);
    const k = h.time / c.duration;
    const ease = 1 - (1 - k) * (1 - k); // fast out, settles
    const y = h.startY + (h.ground - h.startY) * k + c.lift * Math.sin(Math.PI * k) + c.lieHeight * ease;
    this.root.position.set(h.startX + h.pushX * h.distance * ease, y, h.startZ + h.pushZ * h.distance * ease);

    // Tip over in the push direction (rotation about Z tips along X; about X along Z).
    const angle = c.fallAngle * ease;
    this.tilt.rotation.set(h.pushZ * angle, 0, -h.pushX * angle);

    // A quick impact squash that springs back.
    const squash = -c.squash * Math.sin(Math.PI * Math.min(1, k * 3)) * (1 - k);
    this.pose.scaling.set(1 - squash * 0.5, 1 + squash, 1 - squash * 0.5);
    this.pose.rotation.x = 0;

    this.blob.position.y = h.ground - y + 0.012;
    this.blob.scaling.set(1 - 0.5 * ease, 1 - 0.5 * ease, 1);
  }

  private updateBurn(dt: number): void {
    const h = this.hitReaction!;
    const b = LAVA_CONFIG.burn;
    h.time = Math.min(h.duration, h.time + dt);
    const t = h.time;
    const peak = Math.max(h.startY, h.ground) + b.jumpHeight;
    const sunk = h.lavaTop - b.sinkDepth;
    let y: number;
    let stretch: number;
    if (t < b.jumpTime) {
      // The leap: shoots up, decelerating, stretched tall.
      const s = t / b.jumpTime;
      y = h.startY + (peak - h.startY) * Math.sin((s * Math.PI) / 2);
      stretch = 0.18 * Math.sin(Math.PI * s);
    } else {
      const u = (t - b.jumpTime) / (h.duration - b.jumpTime);
      if (u < SPLASH_AT) {
        // Drops back, accelerating, until the feet hit the surface.
        const f = u / SPLASH_AT;
        y = peak + (h.lavaTop - peak) * f * f;
        stretch = 0.06 * f;
      } else {
        // Then sinks ever more slowly through the thick melt, squashed by the splash.
        const v = (u - SPLASH_AT) / (1 - SPLASH_AT);
        y = h.lavaTop + (sunk - h.lavaTop) * (1 - (1 - v) ** 2);
        stretch = -0.14 * Math.sin(Math.PI * Math.min(1, v * 2.5)) * (1 - v);
      }
    }
    this.root.position.set(h.startX, y, h.startZ);

    // Panic: arms straight up and waving, legs kicking, body shaking; it fades as it sinks.
    const panic = 1 - Math.max(0, (t - b.jumpTime) / (h.duration - b.jumpTime)) * 0.8;
    if (this.rig) {
      const wave = Math.sin(t * 30) * 0.45 * panic;
      const kick = Math.sin(t * 26) * 0.8 * panic;
      this.rig.armL.rotation.set(-2.9 + wave, 0, -0.25);
      this.rig.armR.rotation.set(-2.9 - wave, 0, 0.25);
      this.rig.legL.rotation.set(kick, 0, 0);
      this.rig.legR.rotation.set(-kick, 0, 0);
    }
    this.body.rotation.y = this.yaw + 0.3 * Math.sin(t * 21) * panic;
    this.pose.scaling.set(1 - stretch * 0.5, 1 + stretch, 1 - stretch * 0.5);
    this.pose.rotation.x = 0;
    this.tilt.rotation.set(0.15 * (1 - panic), 0, 0.08 * Math.sin(t * 13) * panic);

    // Charring creeps in from the moment the body touches the melt.
    const u = Math.max(0, (t - b.jumpTime) / (h.duration - b.jumpTime));
    const alpha = b.char * Math.min(1, Math.max(0, (u - SPLASH_AT) / 0.4));
    for (const mesh of this.meshes) mesh.overlayAlpha = alpha;

    // No contact shadow on molten rock.
    this.blob.scaling.set(0, 0, 0);
  }

  /** Caches hop endpoints once per hop and starts the landing squash when a hop ends. */
  private trackHops(): void {
    const { movement } = this;
    if (movement.moveId !== this.lastMoveId) {
      this.lastMoveId = movement.moveId;
      this.setHopEnd(this.from, movement.from.col, movement.from.row);
      this.setHopEnd(this.to, movement.tile.col, movement.tile.row);
      this.stride = -this.stride;
      this.landTimer = 0; // a new hop cancels any landing in progress
    }
    if (this.wasMoving && !movement.isMoving) this.landTimer = PLAYER_ANIMATION.landDuration;
    this.wasMoving = movement.isMoving;
  }

  private setHopEnd(end: HopEnd, col: number, row: number): void {
    const { x, z } = tileToWorld(col, row);
    end.x = x;
    end.z = z;
    end.ground = this.surface.getSurfaceHeight(col, row);
  }

  private updateYaw(dt: number): void {
    const target = FACING_YAW[this.movement.facing];
    // Shortest signed angle, eased exponentially: fast start, soft settle.
    const delta = Math.atan2(Math.sin(target - this.yaw), Math.cos(target - this.yaw));
    this.yaw += delta * (1 - Math.exp(-PLAYER_ANIMATION.turnDamping * dt));
    if (Math.abs(delta) < 1e-3) this.yaw = target;
    this.body.rotation.y = this.yaw;
  }

  private computePose(dt: number): void {
    const a = PLAYER_ANIMATION;
    const p = this.frame;
    // At rest the player stands on the destination tile (from === to once a hop ends).
    p.travel = 1;
    p.lift = 0;
    p.squash = 0;
    p.lean = 0;
    p.armL = p.armR = p.legL = p.legR = 0;

    if (this.movement.isMoving) {
      this.idleTime = 0;
      const t = this.movement.hopProgress;

      if (t < a.anticipation) {
        // Anticipation: crouch, lean in, pull the arms back. No travel yet.
        const c = Math.sin((t / a.anticipation) * (Math.PI / 2));
        p.travel = 0;
        p.squash = -a.crouch * c;
        p.lean = a.lean * 0.6 * c;
        p.armL = p.armR = -0.4 * a.armSwing * c;
        return;
      }

      // Airborne: s runs 0 → 1 from take-off to touch-down.
      const s = (t - a.anticipation) / (1 - a.anticipation);
      const arc = Math.sin(Math.PI * s);
      p.travel = s;
      p.lift = 4 * s * (1 - s); // parabola: decelerates up, accelerates down
      // Crouch releases into a stretch on the way up, back to neutral for touch-down.
      p.squash = -a.crouch * (1 - s) ** 6 + a.stretch * arc * (1 - 0.6 * s);
      // Leans into the jump, rocks back slightly to brace for landing.
      p.lean = a.lean * (0.6 - 0.9 * s);
      // Arms swing up out of the wind-up, limbs scissor in alternating strides.
      const base = -0.4 * a.armSwing * (1 - s) ** 3 + 0.35 * a.armSwing * arc;
      const swing = this.stride * arc;
      p.armL = base - a.armSwing * swing;
      p.armR = base + a.armSwing * swing;
      p.legL = a.legSwing * swing;
      p.legR = -a.legSwing * swing;
      return;
    }

    if (this.landTimer > 0) {
      // Landing: a quick squash that settles, and the backward lean recovers.
      this.landTimer = Math.max(0, this.landTimer - dt);
      const k = 1 - this.landTimer / a.landDuration;
      p.squash = -a.landSquash * Math.sin(Math.PI * k);
      p.lean = -0.3 * a.lean * (1 - k) ** 2;
      return;
    }

    // Idle: gentle breathing so the character never looks frozen.
    this.idleTime += dt;
    p.squash = a.idleBreath * Math.sin(this.idleTime * a.idleSpeed);
  }

  private applyPose(): void {
    const { frame: p, from, to } = this;
    const ground = from.ground + (to.ground - from.ground) * p.travel;
    this.root.position.set(
      from.x + (to.x - from.x) * p.travel,
      ground + PLAYER_CONFIG.hopHeight * p.lift,
      from.z + (to.z - from.z) * p.travel,
    );

    // Volume-preserving squash and stretch, pivoting at the feet.
    this.pose.scaling.set(1 - p.squash * 0.5, 1 + p.squash, 1 - p.squash * 0.5);
    this.pose.rotation.x = p.lean;

    if (this.rig) {
      this.rig.armL.rotation.x = -p.armL;
      this.rig.armR.rotation.x = -p.armR;
      this.rig.legL.rotation.x = -p.legL;
      this.rig.legR.rotation.x = -p.legR;
    }

    // The blob is parented to the root, so cancel the lift to keep it on the ground.
    const blobScale = 1 - PLAYER_ANIMATION.blobShrink * p.lift;
    this.blob.position.y = ground - this.root.position.y + 0.012;
    this.blob.scaling.set(blobScale, blobScale, 1);
  }
}
