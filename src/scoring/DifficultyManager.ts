import { DIFFICULTY_CONFIG } from '../config/gameConfig';

export interface DifficultyLevel {
  readonly level: number;
  readonly name: string;
  readonly minScore: number;
  readonly speedMultiplier: number;
  readonly densityMultiplier: number;
}

/** The traffic settings for one point in the run (one lane). */
export interface TrafficDifficulty {
  readonly level: number;
  readonly speedMultiplier: number;
  readonly densityMultiplier: number;
}

const LEVELS: readonly DifficultyLevel[] = DIFFICULTY_CONFIG.levels;

/**
 * Maps score to difficulty. Two uses:
 * - `update(score)` tracks the current level for the run (and reports when it changes);
 * - `forRow(row)` gives the traffic settings for a lane, from the score at which the
 *   player would first reach that row. That is fixed per row, so lanes don't depend on
 *   when they happened to be generated, and they never change once created.
 */
export class DifficultyManager {
  private startRow: number;
  private current: DifficultyLevel = LEVELS[0];

  constructor(startRow: number) {
    this.startRow = startRow;
  }

  get level(): DifficultyLevel {
    return this.current;
  }

  /** Back to level 1 for a run starting at `startRow`. */
  reset(startRow: number): void {
    this.startRow = startRow;
    this.current = LEVELS[0];
  }

  /** Sets the level for `score`. Returns true only when the level changed. */
  update(score: number): boolean {
    const next = DifficultyManager.levelFor(score);
    if (next === this.current) return false;
    this.current = next;
    return true;
  }

  /** Traffic settings for a lane on `row`. */
  forRow(row: number): TrafficDifficulty {
    return DifficultyManager.settingsFor(Math.max(0, row - this.startRow));
  }

  static levelFor(score: number): DifficultyLevel {
    let level = LEVELS[0];
    for (const candidate of LEVELS) if (score >= candidate.minScore) level = candidate;
    return level;
  }

  /** Multipliers at `score`, interpolated towards the next level when `smooth` is on. */
  static settingsFor(score: number): TrafficDifficulty {
    const level = DifficultyManager.levelFor(score);
    const next = LEVELS[LEVELS.indexOf(level) + 1];
    if (!DIFFICULTY_CONFIG.smooth || !next) return level;
    const k = (score - level.minScore) / (next.minScore - level.minScore);
    return {
      level: level.level,
      speedMultiplier: level.speedMultiplier + (next.speedMultiplier - level.speedMultiplier) * k,
      densityMultiplier: level.densityMultiplier + (next.densityMultiplier - level.densityMultiplier) * k,
    };
  }
}
