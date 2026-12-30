import { LAVA_CONFIG } from '../config/gameConfig';

/**
 * Where the lava front is and how it moves: pure logic, no rendering.
 *
 * The front is a line across the street at z = `frontZ`; everything behind it is lava.
 * It waits until `start()`, then creeps forward at a speed set by the score, and never
 * falls more than `maxLag` rows behind the furthest row the player has reached.
 */
export class LavaChase {
  private front: number;
  private running = false;
  private elapsed = 0;

  constructor(startZ: number) {
    this.front = startZ;
  }

  get frontZ(): number {
    return this.front;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** A fresh run: back to `startZ`, waiting for the first hop. */
  reset(startZ: number): void {
    this.front = startZ;
    this.running = false;
    this.elapsed = 0;
  }

  /** The run has started (first hop). */
  start(): void {
    this.running = true;
  }

  /** Creep speed (rows/s) at a score, before the start ramp. */
  static speedFor(score: number): number {
    const { baseSpeed, speedPerPoint, maxSpeed } = LAVA_CONFIG;
    return Math.min(maxSpeed, baseSpeed + speedPerPoint * Math.max(0, score));
  }

  /**
   * Advances the front during play.
   * @param furthestZ centre of the furthest row the player has reached.
   */
  update(dt: number, furthestZ: number, score: number): void {
    if (!this.running || dt <= 0) return;
    const { startDelay, rampTime, maxLag, catchUpSpeed } = LAVA_CONFIG;
    this.elapsed += dt;
    const ramp = Math.min(1, Math.max(0, (this.elapsed - startDelay) / rampTime));
    if (ramp === 0) return;
    const floor = furthestZ - maxLag;
    if (this.front < floor) {
      // Far behind: rush to catch up, but never overshoot the lag limit this way.
      this.front = Math.min(floor, this.front + Math.max(catchUpSpeed * ramp, LavaChase.speedFor(score) * ramp) * dt);
    } else {
      this.front += LavaChase.speedFor(score) * ramp * dt;
    }
  }

  /** After the player is caught: roll on over them up to `targetZ`, then stop. */
  engulf(dt: number, targetZ: number): void {
    if (this.front < targetZ) this.front = Math.min(targetZ, this.front + LAVA_CONFIG.engulfSpeed * dt);
  }

  /** True when the front has reached a player standing (or hopping) at `z`. */
  catches(z: number): boolean {
    return this.front >= z - LAVA_CONFIG.reach;
  }

  /** 0 (safe) to 3 (about to burn) for a player at `z`. */
  dangerAt(z: number): number {
    const distance = z - this.front;
    const [one, two, three] = LAVA_CONFIG.danger;
    if (distance < three) return 3;
    if (distance < two) return 2;
    if (distance < one) return 1;
    return 0;
  }
}
