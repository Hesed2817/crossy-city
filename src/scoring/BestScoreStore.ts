import { UI_CONFIG } from '../config/gameConfig';

/** The parts of Storage this needs, so tests can pass a stand-in. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** localStorage if the browser lets us use it (private modes and sandboxes may throw). */
function browserStorage(): KeyValueStorage | null {
  try {
    const storage = window.localStorage;
    const probe = `${UI_CONFIG.bestScoreKey}:probe`;
    storage.setItem(probe, '1');
    storage.getItem(probe);
    return storage;
  } catch {
    return null;
  }
}

/** A stored best score must be a non-negative whole number; anything else counts as none. */
function parseScore(raw: string | null): number {
  if (raw === null || !/^\d{1,9}$/.test(raw.trim())) return 0;
  return Number(raw.trim());
}

/**
 * The best score across runs, kept in localStorage. It only ever goes up: every write
 * re-reads the stored value first, so another tab's higher score is never overwritten.
 * Without storage it still works for the session, in memory.
 */
export class BestScoreStore {
  private readonly storage: KeyValueStorage | null;
  /** False once storage has thrown: scores then live in memory only. */
  private usable: boolean;
  private readonly key: string;
  private best = 0;

  constructor(storage: KeyValueStorage | null = browserStorage(), key: string = UI_CONFIG.bestScoreKey) {
    this.storage = storage;
    this.key = key;
    this.usable = storage !== null;
    this.best = this.read();
  }

  get value(): number {
    return this.best;
  }

  /** Whether scores survive a page refresh (false when storage is unavailable). */
  get persistent(): boolean {
    return this.usable;
  }

  /** Offers a score. Returns true only when this score is the new best (and was saved). */
  submit(score: number): boolean {
    if (!Number.isFinite(score) || score <= this.best) return false;
    this.best = this.read(); // another tab may have stored a higher one meanwhile
    const value = Math.floor(score);
    if (value <= this.best) return false;
    this.best = value;
    this.write(value);
    return true;
  }

  private read(): number {
    if (!this.storage || !this.usable) return this.best;
    try {
      return Math.max(this.best, parseScore(this.storage.getItem(this.key)));
    } catch {
      this.usable = false;
      return this.best;
    }
  }

  private write(value: number): void {
    if (!this.storage || !this.usable) return;
    try {
      this.storage.setItem(this.key, String(value));
    } catch {
      this.usable = false;
      // Quota or permission errors: keep the in-memory value for this session.
    }
  }
}
