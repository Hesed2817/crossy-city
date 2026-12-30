/**
 * READY: the world is live and waiting for the first move.
 * PLAYING: the player has moved at least once.
 * GAME_OVER: the player was hit; input is ignored until `reset` (restart).
 */
export type GameStateName = 'READY' | 'PLAYING' | 'GAME_OVER';

export type GameStateListener = (state: GameStateName, previous: GameStateName) => void;

/** A tiny state holder a future UI can subscribe to. */
export class GameState {
  private value: GameStateName = 'READY';
  private readonly listeners = new Set<GameStateListener>();

  get current(): GameStateName {
    return this.value;
  }

  get acceptsInput(): boolean {
    return this.value !== 'GAME_OVER';
  }

  /** Moves to `next`. Only forward transitions are allowed; returns false otherwise. */
  set(next: GameStateName): boolean {
    const order: Record<GameStateName, number> = { READY: 0, PLAYING: 1, GAME_OVER: 2 };
    if (order[next] <= order[this.value]) return false;
    const previous = this.value;
    this.value = next;
    for (const listener of this.listeners) listener(next, previous);
    return true;
  }

  /** Back to READY for a new run (the one allowed backward step). Listeners are kept. */
  reset(): void {
    if (this.value === 'READY') return;
    const previous = this.value;
    this.value = 'READY';
    for (const listener of this.listeners) listener('READY', previous);
  }

  /** Subscribes to changes; returns an unsubscribe function. */
  onChange(listener: GameStateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  clear(): void {
    this.listeners.clear();
  }
}
