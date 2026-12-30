import type { Direction } from '../player/GridMovement';

/** Everything a HUD or game-over screen may show about the run. */
export interface RunStatsSnapshot {
  readonly score: number;
  readonly startRow: number;
  readonly furthestRow: number;
  readonly forwardMoves: number;
  readonly backwardMoves: number;
  readonly sidewaysMoves: number;
  /** Moves refused because an obstacle occupied the destination tile. */
  readonly obstaclesBlocked: number;
  /** Moves refused at the edge of the play area (sides, backward limit, world edge). */
  readonly boundsBlocked: number;
  /** Seconds of game time since the first successful move; stops at game over. */
  readonly timeSurvived: number;
  readonly difficultyLevel: number;
  readonly difficultyName: string;
  readonly frozen: boolean;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * Run statistics, updated in place (no per-frame allocation). Read it through
 * `view` (a live read-only object) or take an immutable `snapshot()`.
 */
export class RunStats {
  private readonly data: Mutable<RunStatsSnapshot>;
  private running = false;

  constructor(startRow: number, difficultyLevel: number, difficultyName: string) {
    this.data = RunStats.fresh(startRow, difficultyLevel, difficultyName);
  }

  private static fresh(startRow: number, difficultyLevel: number, difficultyName: string): Mutable<RunStatsSnapshot> {
    return {
      score: 0,
      startRow,
      furthestRow: startRow,
      forwardMoves: 0,
      backwardMoves: 0,
      sidewaysMoves: 0,
      obstaclesBlocked: 0,
      boundsBlocked: 0,
      timeSurvived: 0,
      difficultyLevel,
      difficultyName,
      frozen: false,
    };
  }

  /** A fresh run: every counter and the timer back to zero, unfrozen, timer stopped. */
  reset(startRow: number, difficultyLevel: number, difficultyName: string): void {
    Object.assign(this.data, RunStats.fresh(startRow, difficultyLevel, difficultyName));
    this.running = false;
  }

  /** Live, read-only: always current, never copied. */
  get view(): RunStatsSnapshot {
    return this.data;
  }

  snapshot(): RunStatsSnapshot {
    return Object.freeze({ ...this.data });
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Starts the timer (the first successful move). */
  start(): void {
    if (!this.data.frozen) this.running = true;
  }

  /** Advances the timer by `dt` seconds of game time while the run is on. */
  tick(dt: number): void {
    if (this.running && !this.data.frozen) this.data.timeSurvived += dt;
  }

  /** Returns true when something changed. */
  recordMove(direction: Direction, delta: 1 | -1): boolean {
    if (this.data.frozen) return false;
    if (direction === 'forward') this.data.forwardMoves += delta;
    else if (direction === 'backward') this.data.backwardMoves += delta;
    else this.data.sidewaysMoves += delta;
    return true;
  }

  recordBlocked(reason: 'obstacle' | 'bounds'): boolean {
    if (this.data.frozen) return false;
    if (reason === 'obstacle') this.data.obstaclesBlocked++;
    else this.data.boundsBlocked++;
    return true;
  }

  setProgress(score: number, furthestRow: number): void {
    if (this.data.frozen) return;
    this.data.score = score;
    this.data.furthestRow = furthestRow;
  }

  setDifficulty(level: number, name: string): void {
    if (this.data.frozen) return;
    this.data.difficultyLevel = level;
    this.data.difficultyName = name;
  }

  freeze(): void {
    this.running = false;
    this.data.frozen = true;
  }
}
