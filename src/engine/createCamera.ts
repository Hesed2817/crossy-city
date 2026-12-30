import type { Engine } from '@babylonjs/core/Engines/engine';
import type { Scene } from '@babylonjs/core/scene';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CAMERA_CONFIG } from '../config/gameConfig';

/** Frame-rate-independent exponential smoothing factor. */
function damp(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

/**
 * Elevated three-quarter orthographic camera that follows a ground point.
 *
 * - Forward (+Z) is followed smoothly but never backwards, so retreating doesn't drag the world.
 * - Sideways moves inside a dead zone don't pan the camera at all.
 * - The view is offset ahead of the player so they sit in the lower-middle of the screen.
 * The camera's orientation never changes: only its position slides with the focus.
 */
export class CameraRig {
  readonly camera: TargetCamera;
  private readonly engine: Engine;
  private readonly offset: Vector3;
  /** Unit vector along the ground in the direction the camera looks. */
  private readonly groundForward: Vector3;
  /** Screen units moved vertically per world unit moved along `groundForward`. */
  private readonly screenPerGroundUnit: number;

  /** Smoothed point the camera tracks (the player's ground position, filtered). */
  private readonly focus = Vector3.Zero();
  /** Where the focus is heading: lateral dead zone applied, Z only ratchets forward. */
  private readonly desired = Vector3.Zero();
  /** Shift from the focus to the look-at point, so the focus sits low on screen. */
  private readonly lookAhead = Vector3.Zero();
  private readonly lookAt = Vector3.Zero();

  constructor(scene: Scene, engine: Engine) {
    this.engine = engine;
    const { x, y, z } = CAMERA_CONFIG.offset;
    this.offset = new Vector3(x, y, z);
    this.groundForward = new Vector3(-x, 0, -z).normalize();
    this.screenPerGroundUnit = y / this.offset.length(); // sin(elevation)

    this.camera = new TargetCamera('mainCamera', this.offset.clone(), scene);
    this.camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
    this.camera.minZ = CAMERA_CONFIG.minZ;
    this.camera.maxZ = CAMERA_CONFIG.maxZ;
    this.camera.inputs?.clear();

    this.updateProjection();
  }

  /** The ground point at the centre of the view. */
  get viewCenter(): Vector3 {
    return this.lookAt;
  }

  /** Jumps straight to a target with no smoothing (spawn, respawn). */
  snapTo(target: Vector3): void {
    this.desired.set(target.x, 0, target.z);
    this.focus.copyFrom(this.desired);
    this.apply();
  }

  /** Eases the camera towards the player's ground position. Call once per frame. */
  follow(target: Vector3, dt: number): void {
    const { lateralDeadZone, forwardDamping, lateralDamping } = CAMERA_CONFIG;

    // Forward only: stepping back lets the player move down the screen instead.
    this.desired.z = Math.max(this.desired.z, target.z);

    const dx = target.x - this.desired.x;
    if (dx > lateralDeadZone) this.desired.x = target.x - lateralDeadZone;
    else if (dx < -lateralDeadZone) this.desired.x = target.x + lateralDeadZone;

    this.focus.z += (this.desired.z - this.focus.z) * damp(forwardDamping, dt);
    this.focus.x += (this.desired.x - this.focus.x) * damp(lateralDamping, dt);
    this.apply();
  }

  /**
   * Recomputes orthographic bounds from the current render size, and the look-ahead
   * that keeps the player at `playerScreenY` for that size.
   */
  updateProjection(): void {
    const width = this.engine.getRenderWidth();
    const height = this.engine.getRenderHeight();
    if (width === 0 || height === 0) return;

    const aspect = width / height;
    const viewWidth = Math.max(CAMERA_CONFIG.portraitViewWidth, CAMERA_CONFIG.landscapeViewHeight * aspect);
    const halfW = viewWidth / 2;
    const halfH = halfW / aspect;

    this.camera.orthoLeft = -halfW;
    this.camera.orthoRight = halfW;
    this.camera.orthoTop = halfH;
    this.camera.orthoBottom = -halfH;

    // Screen distance below centre → ground distance along the view direction.
    const screenDrop = (0.5 - CAMERA_CONFIG.playerScreenY) * halfH * 2;
    this.lookAhead.copyFrom(this.groundForward).scaleInPlace(screenDrop / this.screenPerGroundUnit);
    this.apply();
  }

  private apply(): void {
    this.lookAt.copyFrom(this.focus).addInPlace(this.lookAhead);
    this.camera.position.copyFrom(this.lookAt).addInPlace(this.offset);
    this.camera.setTarget(this.lookAt);
  }
}
