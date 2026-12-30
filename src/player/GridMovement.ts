/**
 * Pure grid-movement logic (no Babylon.js): tracks the player's tile, validates
 * and queues moves, and reports hop progress for the visual layer to render.
 */

export type Direction = 'forward' | 'backward' | 'left' | 'right';

export interface GridPosition {
  col: number;
  row: number;
}

export interface GridBounds {
  minCol: number;
  maxCol: number;
  /** Furthest row that exists. In an endless world this moves forward via `setMaxRow`. */
  maxRow: number;
  /** Rows the player may retreat behind the furthest row reached. */
  maxBackwardSteps: number;
}

export interface GridMovementOptions {
  start: GridPosition;
  bounds: GridBounds;
  /** Seconds one hop takes. */
  hopDuration: number;
  maxQueuedMoves: number;
}

/** Returns false for tiles the player may not enter (e.g. occupied by an obstacle). */
export type TileGate = (col: number, row: number) => boolean;

export type BlockReason = 'bounds' | 'obstacle';

/** Optional callbacks for whoever keeps statistics about movement. */
export interface MovementListener {
  /** A hop actually began (it passed every check). */
  onMoveStart?(direction: Direction, from: Readonly<GridPosition>, to: Readonly<GridPosition>): void;
  /** A move was refused, and why. Requests ignored after `halt` are not reported. */
  onMoveBlocked?(direction: Direction, reason: BlockReason): void;
  /** `halt(at)` cancelled a hop that had started, so it never happened. */
  onMoveUndone?(direction: Direction): void;
}

const STEPS: Record<Direction, GridPosition> = {
  forward: { col: 0, row: 1 },
  backward: { col: 0, row: -1 },
  left: { col: -1, row: 0 },
  right: { col: 1, row: 0 },
};

export class GridMovement {
  private readonly bounds: GridBounds;
  private readonly hopDuration: number;
  private readonly maxQueuedMoves: number;
  private readonly queue: Direction[] = [];

  private fromTile: GridPosition;
  private toTile: GridPosition;
  /** 0 → 1 while hopping; 1 when at rest. */
  private progress = 1;
  private furthestRow: number;
  /** `furthestRow` before the most recent hop started, so `halt` can undo that hop. */
  private furthestBeforeHop: number;
  private facingDirection: Direction = 'forward';
  private moveCounter = 0;
  private gate: TileGate | null = null;
  private halted = false;
  private listener: MovementListener | null = null;
  private lastDirection: Direction = 'forward';

  constructor(options: GridMovementOptions) {
    this.bounds = { ...options.bounds };
    this.hopDuration = options.hopDuration;
    this.maxQueuedMoves = options.maxQueuedMoves;
    this.fromTile = { ...options.start };
    this.toTile = { ...options.start };
    this.furthestRow = options.start.row;
    this.furthestBeforeHop = options.start.row;
  }

  get from(): Readonly<GridPosition> {
    return this.fromTile;
  }

  /** The tile the player is on, or is hopping to. */
  get tile(): Readonly<GridPosition> {
    return this.toTile;
  }

  get hopProgress(): number {
    return this.progress;
  }

  get isMoving(): boolean {
    return this.progress < 1;
  }

  get facing(): Direction {
    return this.facingDirection;
  }

  /** Changes whenever a new hop starts or the position is reset. */
  get moveId(): number {
    return this.moveCounter;
  }

  /**
   * Requests a one-tile move. Starts immediately when idle; otherwise it is queued
   * (up to `maxQueuedMoves`). Returns false when the request is dropped.
   */
  requestMove(direction: Direction): boolean {
    if (this.halted) return false;
    if (!this.isMoving && this.queue.length === 0) return this.tryStart(direction);
    if (this.queue.length >= this.maxQueuedMoves) return false;
    this.queue.push(direction);
    return true;
  }

  /** Advances the current hop by `dt` seconds and starts the next queued move. */
  update(dt: number): void {
    if (this.halted) return;
    if (this.isMoving) {
      this.progress = Math.min(1, this.progress + dt / this.hopDuration);
      if (this.progress >= 1) this.fromTile = { ...this.toTile };
    }
    while (!this.isMoving && this.queue.length > 0) {
      this.tryStart(this.queue.shift()!);
    }
  }

  /** Moves the forward limit (the edge of the generated world). */
  setMaxRow(row: number): void {
    this.bounds.maxRow = row;
  }

  /** Furthest row reached (by hop start). Undone hops are taken back by `halt(at)`. */
  get furthest(): number {
    return this.furthestRow;
  }

  setListener(listener: MovementListener | null): void {
    this.listener = listener;
  }

  /** Sets the check that decides whether a destination tile can be entered. */
  setGate(gate: TileGate | null): void {
    this.gate = gate;
  }

  /**
   * Freezes movement where it is (mid-hop included) and drops queued input; every
   * later request is refused. Used when the player is hit. `reset` clears it.
   *
   * `at` settles the logical position on the tile where the hit happened. In a long
   * frame a hop can finish and a queued hop start before the collision is found; this
   * undoes that hop so the queued input has no effect.
   */
  halt(at?: GridPosition): void {
    this.halted = true;
    this.queue.length = 0;
    if (!at) return;
    if (at.col !== this.toTile.col || at.row !== this.toTile.row) {
      this.furthestRow = Math.max(this.furthestBeforeHop, at.row);
      this.listener?.onMoveUndone?.(this.lastDirection);
    }
    this.fromTile = { ...at };
    this.toTile = { ...at };
    this.progress = 1;
  }

  get isHalted(): boolean {
    return this.halted;
  }

  /** Teleports to a tile, clearing any hop or queued input. */
  reset(tile: GridPosition): void {
    this.queue.length = 0;
    this.halted = false;
    this.fromTile = { ...tile };
    this.toTile = { ...tile };
    this.progress = 1;
    this.furthestRow = tile.row;
    this.furthestBeforeHop = tile.row;
    this.facingDirection = 'forward';
    this.moveCounter++;
  }

  canMove(direction: Direction): boolean {
    return this.blockReason(direction) === null;
  }

  /** Why a move from the current tile would be refused, or null if it is allowed. */
  blockReason(direction: Direction): BlockReason | null {
    const next = this.step(this.toTile, direction);
    const { minCol, maxCol, maxRow, maxBackwardSteps } = this.bounds;
    const inBounds =
      next.col >= minCol &&
      next.col <= maxCol &&
      next.row <= maxRow &&
      next.row >= this.furthestRow - maxBackwardSteps;
    if (!inBounds) return 'bounds';
    if (this.gate !== null && !this.gate(next.col, next.row)) return 'obstacle';
    return null;
  }

  private tryStart(direction: Direction): boolean {
    // Turn to face the input even when the move is blocked, as arcade hoppers do.
    this.facingDirection = direction;
    const blocked = this.blockReason(direction);
    if (blocked) {
      this.listener?.onMoveBlocked?.(direction, blocked);
      return false;
    }

    this.fromTile = { ...this.toTile };
    this.toTile = this.step(this.toTile, direction);
    this.furthestBeforeHop = this.furthestRow;
    this.furthestRow = Math.max(this.furthestRow, this.toTile.row);
    this.progress = 0;
    this.moveCounter++;
    this.lastDirection = direction;
    this.listener?.onMoveStart?.(direction, this.fromTile, this.toTile);
    return true;
  }

  private step(tile: GridPosition, direction: Direction): GridPosition {
    const delta = STEPS[direction];
    return { col: tile.col + delta.col, row: tile.row + delta.row };
  }
}
