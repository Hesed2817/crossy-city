/** A minimal typed event: subscribe with `on` (returns an unsubscribe), fire with `emit`. */
export class Emitter<T> {
  private readonly listeners = new Set<(value: T) => void>();

  on(listener: (value: T) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Lets callers skip building a payload nobody will receive. */
  get hasListeners(): boolean {
    return this.listeners.size > 0;
  }

  emit(value: T): void {
    for (const listener of this.listeners) listener(value);
  }

  clear(): void {
    this.listeners.clear();
  }
}
