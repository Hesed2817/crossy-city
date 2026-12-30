import { SCORING_CONFIG } from '../config/gameConfig';

/**
 * Score from forward progress: points for every row beyond the starting row that has
 * been reached at least once. Backward and sideways moves, and rows already reached,
 * change nothing. Once frozen (game over) it never changes again.
 */
export class ScoreManager {
  private start: number;
  private furthest: number;
  private frozen = false;

  constructor(startRow: number) {
    this.start = startRow;
    this.furthest = startRow;
  }

  get startRow(): number {
    return this.start;
  }

  /** A fresh run: score 0, unfrozen. */
  reset(startRow: number): void {
    this.start = startRow;
    this.furthest = startRow;
    this.frozen = false;
  }

  get score(): number {
    return (this.furthest - this.start) * SCORING_CONFIG.pointsPerRow;
  }

  get furthestRow(): number {
    return this.furthest;
  }

  get isFrozen(): boolean {
    return this.frozen;
  }

  /** Reports the player's furthest row. Returns true only when the score went up. */
  update(furthestRow: number): boolean {
    if (this.frozen || furthestRow <= this.furthest) return false;
    this.furthest = furthestRow;
    return true;
  }

  freeze(): void {
    this.frozen = true;
  }
}
