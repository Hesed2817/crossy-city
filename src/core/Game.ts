import type { Engine } from '@babylonjs/core/Engines/engine';
import type { Scene } from '@babylonjs/core/scene';
import { applyPixelRatio, createEngine } from '../engine/createEngine';
import { createScene } from '../engine/createScene';
import { createLighting } from '../engine/createLighting';
import { CameraRig } from '../engine/createCamera';
import { createEnvironment, type Environment } from '../world/createEnvironment';
import { WorldManager } from '../world/WorldManager';
import { TrafficManager } from '../traffic/TrafficManager';
import { COLLISION_CONFIG, LAVA_CONFIG, PLAYER_CONFIG, UI_CONFIG } from '../config/gameConfig';
import { LavaChase } from '../hazard/LavaChase';
import { LavaView } from '../hazard/LavaView';
import { CollisionManager } from '../collision/CollisionManager';
import type { VehicleHit } from '../collision/CollisionTypes';
import { GameState, type GameStateListener, type GameStateName } from './GameState';
import type { Direction } from '../player/GridMovement';
import { Emitter } from './Emitter';
import { ScoreManager } from '../scoring/ScoreManager';
import { DifficultyManager, type DifficultyLevel } from '../scoring/DifficultyManager';
import { RunStats, type RunStatsSnapshot } from '../scoring/RunStats';
import type { ProtectedSpot } from '../traffic/TrafficManager';

/** What ended the run. */
export interface GameOverCause {
  readonly type: string;
  readonly kind: string;
  readonly x: number;
  readonly z: number;
}

export interface GameOverEvent {
  readonly stats: RunStatsSnapshot;
  readonly cause: GameOverCause;
}
import type { Lighting } from '../engine/createLighting';
import { createMaterials, freezeMaterials } from '../world/materials';
import { createPlayerModel } from '../player/createPlayerModel';
import { Player } from '../player/Player';
import { InputManager } from '../input/InputManager';

/** Where the lava front starts for a run: `startDistance` behind the spawn tile's centre. */
function lavaStartZ(): number {
  return PLAYER_CONFIG.spawn.row + 0.5 - LAVA_CONFIG.startDistance;
}

/** Longest frame step fed to gameplay, so a backgrounded tab doesn't jump on return. */
const MAX_FRAME_SECONDS = 0.1;

/** Owns the engine, scene and render loop for the lifetime of the page. */
export class Game {
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly cameraRig: CameraRig;
  private readonly lighting: Lighting;
  private readonly environment: Environment;
  private readonly world: WorldManager;
  private readonly traffic: TrafficManager;
  private readonly player: Player;
  private readonly collision: CollisionManager;
  private readonly gameState = new GameState();
  private lastHit: GameOverCause | null = null;
  private readonly scoreKeeper: ScoreManager;
  private readonly difficulty: DifficultyManager;
  private readonly runStats: RunStats;
  /** Set when a counter changed this frame; one stats event per frame at most. */
  private statsDirty = false;
  private readonly protectedSpot: ProtectedSpot = { row: 0, x: 0 };
  private readonly lava = new LavaChase(lavaStartZ());
  private readonly lavaView: LavaView;
  /** Current lava warning level (0–3), sent to listeners only when it changes. */
  private danger = 0;
  private readonly dangerChanged = new Emitter<number>();
  private readonly scoreChanged = new Emitter<number>();
  private readonly difficultyChanged = new Emitter<DifficultyLevel>();
  private readonly statsChanged = new Emitter<RunStatsSnapshot>();
  private readonly gameOver = new Emitter<GameOverEvent>();
  private readonly gameOverSettled = new Emitter<GameOverEvent>();
  /** The current run's game-over event, kept until the knockdown has played out. */
  private pendingGameOver: GameOverEvent | null = null;
  /** Game time since the hit reaction settled. */
  private settledTime = 0;
  private readonly input: InputManager;
  private readonly resizeObserver: ResizeObserver;
  private readonly canvas: HTMLCanvasElement;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.engine = createEngine(canvas);
    this.scene = createScene(this.engine);
    this.cameraRig = new CameraRig(this.scene, this.engine);

    this.lighting = createLighting(this.scene);
    const { shadows } = this.lighting;
    const materials = createMaterials(this.scene);
    this.environment = createEnvironment(this.scene, materials);
    this.world = new WorldManager(this.scene, materials, shadows, PLAYER_CONFIG.spawn.row);
    const startRow = PLAYER_CONFIG.spawn.row;
    this.scoreKeeper = new ScoreManager(startRow);
    this.difficulty = new DifficultyManager(startRow);
    this.runStats = new RunStats(startRow, this.difficulty.level.level, this.difficulty.level.name);
    // New lanes take their settings from the score at which the player reaches their row.
    this.traffic = new TrafficManager(this.scene, materials, shadows, (row) => this.difficulty.forRow(row));
    this.traffic.sync(this.world);

    this.player = new Player(
      this.scene,
      createPlayerModel(this.scene, materials),
      materials,
      shadows,
      this.world,
      this.world.lastRow,
    );
    this.lavaView = new LavaView(this.scene);
    this.collision = new CollisionManager(this.world, this.traffic);
    this.player.movement.setGate(this.collision.tileGate);
    this.player.movement.setListener({
      onMoveStart: (direction) => {
        // The run (and its timer) starts with the first hop that actually begins.
        if (this.gameState.current === 'READY') {
          this.gameState.set('PLAYING');
          this.runStats.start();
          this.lava.start();
        }
        if (this.runStats.recordMove(direction, 1)) this.statsDirty = true;
      },
      onMoveBlocked: (_direction, reason) => {
        if (this.runStats.recordBlocked(reason)) this.statsDirty = true;
      },
      onMoveUndone: (direction) => {
        if (this.runStats.recordMove(direction, -1)) this.statsDirty = true;
      },
    });
    this.cameraRig.snapTo(this.player.position);
    this.followView();
    this.input = new InputManager(canvas, this.handleMove);
    this.scene.onBeforeRenderObservable.add(this.update);

    // Static world: once shaders are compiled, stop re-checking materials every frame.
    this.scene.executeWhenReady(() => freezeMaterials(this.scene));

    // ResizeObserver also catches orientation changes and mobile URL-bar collapse.
    this.resizeObserver = new ResizeObserver(this.handleResize);
    this.resizeObserver.observe(this.canvas);
  }

  start(): void {
    this.engine.runRenderLoop(() => this.scene.render());
  }

  /** READY, PLAYING or GAME_OVER. */
  get state(): GameStateName {
    return this.gameState.current;
  }

  /** Subscribe to state changes (for the future HUD / game-over screen). */
  onStateChange(listener: GameStateListener): () => void {
    return this.gameState.onChange(listener);
  }

  /** The collision that ended the run, once there is one. */
  get gameOverCause(): GameOverCause | null {
    return this.lastHit;
  }

  /** Current score: rows reached beyond the starting row. */
  get score(): number {
    return this.scoreKeeper.score;
  }

  get difficultyLevel(): DifficultyLevel {
    return this.difficulty.level;
  }

  /** Live read-only run statistics (no copy). Use `statsSnapshot()` to keep a copy. */
  get stats(): RunStatsSnapshot {
    return this.runStats.view;
  }

  statsSnapshot(): RunStatsSnapshot {
    return this.runStats.snapshot();
  }

  /** Fires when the score goes up (never per frame, never after game over). */
  onScoreChange(listener: (score: number) => void): () => void {
    return this.scoreChanged.on(listener);
  }

  /** Fires when the difficulty level changes. */
  onDifficultyChange(listener: (level: DifficultyLevel) => void): () => void {
    return this.difficultyChanged.on(listener);
  }

  /**
   * Fires at most once per frame when a counted statistic changes (moves, blocks,
   * score, level). The timer alone does not fire it: read `stats.timeSurvived`.
   */
  onRunStatsChange(listener: (stats: RunStatsSnapshot) => void): () => void {
    return this.statsChanged.on(listener);
  }

  /** Fires once, with the frozen statistics and what hit the player. */
  onGameOver(listener: (event: GameOverEvent) => void): () => void {
    return this.gameOver.on(listener);
  }

  /** Lava warning level for the HUD: 0 safe … 3 about to burn. Fires only on change. */
  onLavaDangerChange(listener: (level: number) => void): () => void {
    return this.dangerChanged.on(listener);
  }

  /**
   * Fires once per run, after the hit reaction has finished and the player has been
   * shown lying down for `UI_CONFIG.gameOverDelay` seconds: the moment for a game-over screen.
   */
  onGameOverSettled(listener: (event: GameOverEvent) => void): () => void {
    return this.gameOverSettled.on(listener);
  }

  /**
   * Starts a genuinely fresh run, from any state, without creating anything new.
   *
   * Order matters: the world is rebuilt first (the old window has pruned the spawn
   * rows, and everything else reads rows from it), then traffic is dropped and
   * resynced against the new world, then player, collision, scoring, camera and
   * finally the state, so listeners see a complete fresh run when READY fires.
   */
  restart(): void {
    if (this.disposed) return;
    const spawn = PLAYER_CONFIG.spawn;

    // 1. World: new generator, safe opening restored, chunks refilled from the pool.
    this.world.reset(spawn.row);
    // 2. Traffic: every lane (halted ones too) back to the pool; clock back to 0.
    this.traffic.reset();
    // 3. Player and movement: spawn tile, upright idle pose, queue and halt cleared.
    this.player.reset(spawn);
    this.player.movement.setMaxRow(this.world.lastRow);
    // 4. Collision: hit latch and swept-test history cleared.
    this.collision.reset();
    // 5. Scoring, difficulty and statistics: level 1, zero, unfrozen, timer stopped.
    this.scoreKeeper.reset(spawn.row);
    this.difficulty.reset(spawn.row);
    const level = this.difficulty.level;
    this.runStats.reset(spawn.row, level.level, level.name);
    // 6. Run fields.
    this.lastHit = null;
    this.statsDirty = false;
    this.pendingGameOver = null;
    this.settledTime = 0;
    // Lava back behind the spawn, waiting for the first hop; no smoke left over.
    this.lava.reset(lavaStartZ());
    this.lavaView.reset();
    // 7. Camera: snap to spawn (clears the forward-only ratchet), then lights/backdrop.
    this.cameraRig.snapTo(this.player.position);
    this.followView();
    // 8. Traffic against the rebuilt world, keeping the spawn clear; drawn immediately.
    this.protectedSpot.row = spawn.row;
    this.protectedSpot.x = this.player.position.x;
    this.traffic.sync(this.world, this.protectedSpot);
    this.traffic.update(0, this.cameraRig.viewCenter.z, this.lava.frontZ);
    this.lavaView.update(0, this.lava.frontZ, this.cameraRig.viewCenter.x);
    // 9. State last, then fresh values so a HUD redraws at once.
    this.gameState.reset();
    this.setDanger(0);
    this.scoreChanged.emit(this.scoreKeeper.score);
    this.difficultyChanged.emit(level);
    if (this.statsChanged.hasListeners) this.statsChanged.emit(this.runStats.snapshot());
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.gameState.clear();
    this.lavaView.dispose();
    for (const emitter of [
      this.scoreChanged,
      this.difficultyChanged,
      this.statsChanged,
      this.gameOver,
      this.gameOverSettled,
      this.dangerChanged,
    ]) {
      emitter.clear();
    }
    this.resizeObserver.disconnect();
    this.input.dispose();
    this.player.dispose();
    this.traffic.dispose();
    this.world.dispose();
    this.environment.dispose();
    this.engine.stopRenderLoop();
    this.scene.dispose();
    this.engine.dispose();
  }

  private readonly update = (): void => {
    const dt = Math.min(this.engine.getDeltaTime() / 1000, MAX_FRAME_SECONDS);
    // Player first, then world (using the logical tile, which leads the animation),
    // then camera, so everything this frame frames the player's current pose.
    this.player.update(dt);
    this.world.update(this.player.movement.tile.row);
    this.player.movement.setMaxRow(this.world.lastRow);
    // Lanes follow chunk activation / recycling; one created on the player's row starts clear of them.
    this.protectedSpot.row = this.player.movement.tile.row;
    this.protectedSpot.x = this.player.position.x;
    this.traffic.sync(this.world, this.protectedSpot);
    this.cameraRig.follow(this.player.position, dt);
    this.followView();
    // Traffic runs on its own clock, independent of the player's hops.
    // Traffic wholly under the lava isn't drawn.
    this.traffic.update(dt, this.cameraRig.viewCenter.z, this.lava.frontZ);
    // After both have moved: sweep the player's path this frame against the traffic.
    const p = this.player.position;
    if (this.gameState.current !== 'GAME_OVER') {
      const playing = this.gameState.current === 'PLAYING';
      if (playing) this.runStats.tick(dt);
      const hit = this.collision.update(p.x, p.z, this.player.movement.facing);
      if (hit) this.onVehicleHit(hit, dt);
      else {
        this.syncProgress();
        // Then the lava: it chases the furthest row reached and burns whoever it reaches.
        if (playing) {
          this.lava.update(dt, this.player.movement.furthest + 0.5, this.scoreKeeper.score);
          if (this.lava.catches(p.z)) this.onLavaCaught();
        }
      }
    } else {
      // Burned: the lava rolls on over the player, then stops. Hit by a car: it stops.
      if (this.lastHit?.type === 'lava') this.lava.engulf(dt, this.lastHit.z + LAVA_CONFIG.engulfDistance);
      if (this.pendingGameOver && this.player.hitSettled) {
        this.settledTime += dt;
        if (this.settledTime >= UI_CONFIG.gameOverDelay) {
          const event = this.pendingGameOver;
          this.pendingGameOver = null; // once per run
          this.gameOverSettled.emit(event);
        }
      }
    }
    this.lavaView.update(dt, this.lava.frontZ, this.cameraRig.viewCenter.x);
    this.setDanger(this.gameState.current === 'PLAYING' ? this.lava.dangerAt(p.z) : 0);
    this.flushStats();
  };

  /**
   * Reads progress after this frame's collision check, so a hop a hit undid (see
   * GridMovement.halt) is never scored. Cheap no-op unless the furthest row moved.
   */
  private syncProgress(): void {
    if (!this.scoreKeeper.update(this.player.movement.furthest)) return;
    const score = this.scoreKeeper.score;
    this.runStats.setProgress(score, this.scoreKeeper.furthestRow);
    this.statsDirty = true;
    this.scoreChanged.emit(score);
    if (this.difficulty.update(score)) {
      const level = this.difficulty.level;
      this.runStats.setDifficulty(level.level, level.name);
      this.difficultyChanged.emit(level);
    }
  }

  private flushStats(): void {
    if (!this.statsDirty) return;
    this.statsDirty = false;
    if (this.statsChanged.hasListeners) this.statsChanged.emit(this.runStats.snapshot());
  }

  /**
   * A move from the on-screen arrow buttons. Goes through the same path as the
   * keyboard, so it is ignored after game over and starts the run from READY.
   */
  move(direction: Direction): void {
    this.handleMove(direction);
  }

  /** Keyboard and on-screen arrows both arrive here, so both respect the game state. */
  private readonly handleMove = (direction: Direction): void => {
    if (!this.gameState.acceptsInput) return;
    this.player.move(direction); // READY → PLAYING happens when a hop actually starts
  };

  private setDanger(level: number): void {
    if (level === this.danger) return;
    this.danger = level;
    this.dangerChanged.emit(level);
  }

  /** The lava reached the player: they leap, burn and sink where they stand. */
  private onLavaCaught(): void {
    const p = this.player.position;
    this.lastHit = { type: 'lava', kind: 'burn', x: p.x, z: p.z };
    const ground = this.world.getSurfaceHeight(0, Math.floor(p.z));
    this.player.burn(p.x, p.z, ground, LAVA_CONFIG.surfaceHeight);
    this.lavaView.burn(p.x, LAVA_CONFIG.surfaceHeight, p.z);
    this.endRun();
  }

  private onVehicleHit(hit: VehicleHit, dt: number): void {
    // Copy what a game-over screen may want; the hit object is reused by the collision code.
    this.lastHit = { type: hit.vehicle.type, kind: hit.kind, x: hit.x, z: hit.z };
    // Contact began at `hit.time` within this frame: show the vehicle where it touched.
    if (COLLISION_CONFIG.hit.haltLane) this.traffic.halt(hit.lane, (1 - hit.time) * dt);
    const ground = this.world.getSurfaceHeight(0, Math.floor(hit.z));
    this.player.hit(hit.x, hit.z, ground, hit.pushX, hit.pushZ, hit.kind);
    this.endRun();
  }

  /** Common end of a run, whatever caused it (`lastHit` is set and the player is reacting). */
  private endRun(): void {
    // Final progress (after the hit settled the logical tile), then freeze everything.
    this.syncProgress();
    this.scoreKeeper.freeze();
    this.runStats.freeze();
    this.statsDirty = true;
    this.gameState.set('GAME_OVER');
    const event: GameOverEvent = { stats: this.runStats.snapshot(), cause: this.lastHit! };
    this.pendingGameOver = event;
    this.settledTime = 0;
    this.gameOver.emit(event);
  }

  /** Keeps the backdrop and the shadow frustum centred on what the camera sees. */
  private followView(): void {
    this.environment.follow(this.cameraRig.viewCenter);
    this.lighting.follow(this.cameraRig.viewCenter);
  }

  private readonly handleResize = (): void => {
    // Re-reads the DPR (it changes across monitors / page zoom); this also resizes the engine.
    applyPixelRatio(this.engine);
    this.cameraRig.updateProjection();
  };
}
