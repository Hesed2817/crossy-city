import type { Game, GameOverEvent } from '../core/Game';
import type { GameStateName } from '../core/GameState';
import type { BestScoreStore } from '../scoring/BestScoreStore';
import type { Direction } from '../player/GridMovement';
import type { DifficultyLevel } from '../scoring/DifficultyManager';

/** The sound settings the interface can show and change (implemented by AudioManager). */
export interface SoundControls {
  readonly current: Readonly<{ music: boolean; effects: boolean; muted: boolean }>;
  setMusic(on: boolean): void;
  setEffects(on: boolean): void;
  setMuted(muted: boolean): void;
  onChange(listener: (settings: Readonly<{ music: boolean; effects: boolean; muted: boolean }>) => void): () => void;
}

/** Which overlay is up. Presentation only: the game's own state stays authoritative. */
export type Screen = 'menu' | 'playing' | 'over';

const DIRECTIONS: readonly string[] = ['forward', 'backward', 'left', 'right'];
/** How long an arrow button shows as pressed after a tap (ms). */
const PRESS_FLASH_MS = 140;

const VEHICLE_NAMES: Record<string, string> = { car: 'car', van: 'van', bus: 'bus', truck: 'truck' };

/** 83.4 s → "1:23.4"; 9.04 s → "0:09.0". */
export function formatTime(seconds: number): string {
  const tenths = Math.floor(Math.max(0, seconds) * 10);
  const minutes = Math.floor(tenths / 600);
  const rest = (tenths % 600) / 10;
  return `${minutes}:${rest.toFixed(1).padStart(4, '0')}`;
}

function describeCause(event: GameOverEvent): string {
  if (event.cause.type === 'lava') return 'Burned by the lava';
  const name = VEHICLE_NAMES[event.cause.type] ?? 'vehicle';
  return event.cause.kind === 'side' ? `You hopped into a ${name}` : `Hit by a ${name}`;
}

/**
 * The HTML overlay: main menu, HUD and game-over screen (markup in index.html, styles
 * in ui.css). It reacts to game events only; it never polls the game per frame.
 * Screens are switched with `data-screen` on the root; CSS does the rest.
 */
export class UIManager {
  private readonly root: HTMLElement;
  private readonly game: Game;
  private readonly best: BestScoreStore;
  private readonly sound: SoundControls | null;
  private readonly unsubscribe: Array<() => void> = [];
  private screen: Screen = 'menu';
  /** Best score when the current run began, to tell whether this run set a new one. */
  private bestAtRunStart: number;

  constructor(root: HTMLElement, game: Game, best: BestScoreStore, sound: SoundControls | null = null) {
    this.root = root;
    this.game = game;
    this.best = best;
    this.sound = sound;
    this.bestAtRunStart = best.value;

    this.unsubscribe.push(
      game.onScoreChange(this.handleScore),
      game.onDifficultyChange(this.handleDifficulty),
      game.onStateChange(this.handleState),
      game.onGameOver(this.handleGameOver),
      game.onGameOverSettled(this.handleGameOverSettled),
      game.onLavaDangerChange(this.handleDanger),
    );
    root.addEventListener('click', this.handleClick);
    if (sound) {
      this.unsubscribe.push(sound.onChange(this.renderSound));
      this.renderSound(sound.current);
    }
    root.addEventListener('pointerdown', this.handleArrow);
    // Remember how the player last played, so focus rings only show for the keyboard.
    window.addEventListener('pointerdown', this.handlePointerInput, true);
    window.addEventListener('keydown', this.handleKeyInput, true);

    this.setText('best', String(best.value));
    this.handleScore(game.score);
    this.renderDifficulty(game.difficultyLevel, false);
    this.root.dataset.state = game.state;
    this.show('menu');
  }

  get currentScreen(): Screen {
    return this.screen;
  }

  dispose(): void {
    for (const off of this.unsubscribe) off();
    this.unsubscribe.length = 0;
    this.root.removeEventListener('click', this.handleClick);
    this.root.removeEventListener('pointerdown', this.handleArrow);
    window.removeEventListener('pointerdown', this.handlePointerInput, true);
    window.removeEventListener('keydown', this.handleKeyInput, true);
  }

  private readonly handlePointerInput = (): void => {
    this.root.dataset.input = 'pointer';
  };

  private readonly handleKeyInput = (): void => {
    this.root.dataset.input = 'keyboard';
  };

  private show(screen: Screen): void {
    this.screen = screen;
    this.root.dataset.screen = screen;
    // Hidden screens are inert: out of the tab order and the accessibility tree.
    for (const section of this.root.querySelectorAll<HTMLElement>('[data-screen-for]')) {
      section.inert = !section.dataset.screenFor!.split(' ').includes(screen);
    }
    // Never leave focus on a button that just disappeared (Space/Enter would hit it).
    const active = document.activeElement;
    if (active instanceof HTMLElement && this.root.contains(active) && active.closest('[inert]')) active.blur();
    const focusTarget = this.root.querySelector<HTMLElement>(`[data-screen-for~="${screen}"] [data-autofocus]`);
    focusTarget?.focus({ preventScroll: true });
  }

  private readonly handleClick = (event: MouseEvent): void => {
    const button = (event.target as Element).closest<HTMLElement>('[data-action]');
    if (!button || !this.root.contains(button)) return;
    switch (button.dataset.action) {
      case 'play':
        this.show('playing');
        break;
      case 'restart':
        this.newRun();
        this.show('playing');
        break;
      case 'menu':
        this.newRun();
        this.show('menu');
        break;
      case 'toggle-music':
        this.sound?.setMusic(!this.sound.current.music);
        break;
      case 'toggle-effects':
        this.sound?.setEffects(!this.sound.current.effects);
        break;
      case 'toggle-sound':
        this.sound?.setMuted(!this.sound.current.muted);
        break;
    }
    button.blur();
  };

  /**
   * On-screen arrows act on pointerdown, so a tap hops at once (no wait for release
   * or the click delay). One press = one hop, like a key press.
   */
  private readonly handleArrow = (event: PointerEvent): void => {
    const button = (event.target as Element).closest<HTMLElement>('[data-move]');
    if (!button || !this.root.contains(button)) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // Keep focus where it was (no focus ring, no Space/Enter re-trigger) and stop
    // touch from turning the tap into a selection or a double-tap zoom.
    event.preventDefault();
    const direction = button.dataset.move!;
    if (!DIRECTIONS.includes(direction)) return;
    this.game.move(direction as Direction);
    button.classList.add('is-pressed');
    window.setTimeout(() => button.classList.remove('is-pressed'), PRESS_FLASH_MS);
  };

  private readonly renderSound = (s: Readonly<{ music: boolean; effects: boolean; muted: boolean }>): void => {
    const set = (action: string, on: boolean): void => {
      for (const el of this.root.querySelectorAll(`[data-action="${action}"]`)) el.setAttribute('aria-pressed', String(on));
    };
    set('toggle-music', s.music);
    set('toggle-effects', s.effects);
    set('toggle-sound', s.muted);
    const mute = this.root.querySelector('[data-action="toggle-sound"]');
    mute?.setAttribute('aria-label', s.muted ? 'Turn sound on' : 'Mute sound');
    this.root.dataset.muted = String(s.muted);
  };

  private newRun(): void {
    this.bestAtRunStart = this.best.value;
    this.root.dataset.newBest = 'false';
    this.game.restart();
  }

  private readonly handleScore = (score: number): void => {
    this.setText('score', String(score));
    if (this.best.submit(score)) {
      this.setText('best', String(this.best.value));
      this.root.dataset.newBest = String(score > this.bestAtRunStart && score > 0);
    }
  };

  private readonly handleDifficulty = (level: DifficultyLevel): void => {
    this.renderDifficulty(level, this.game.state === 'PLAYING');
  };

  private renderDifficulty(level: DifficultyLevel, announce: boolean): void {
    this.setText('level', String(level.level));
    this.setText('levelName', level.name);
    const sign = this.root.querySelector<HTMLElement>('[data-ui="level-sign"]');
    if (!sign) return;
    sign.dataset.level = String(level.level);
    if (announce) {
      // Restart the CSS pulse: remove, force a style flush, add back.
      sign.classList.remove('is-changed');
      void sign.offsetWidth;
      sign.classList.add('is-changed');
    }
  }

  private readonly handleState = (state: GameStateName): void => {
    this.root.dataset.state = state;
    // Starting with the arrow keys from the menu is a valid way to play.
    if (state === 'PLAYING' && this.screen === 'menu') this.show('playing');
  };

  private readonly handleDanger = (level: number): void => {
    this.root.dataset.danger = String(level);
  };

  private readonly handleGameOver = (): void => {
    this.root.dataset.state = 'GAME_OVER';
  };

  /** After the knockdown has played out: fill and show the game-over screen. */
  private readonly handleGameOverSettled = (event: GameOverEvent): void => {
    const { stats } = event;
    this.setText('finalScore', String(stats.score));
    this.setText('best', String(this.best.value));
    this.setText('cause', describeCause(event));
    this.setText('finalLevel', String(stats.difficultyLevel));
    this.setText('finalLevelName', stats.difficultyName);
    this.setText('time', formatTime(stats.timeSurvived));
    this.setText('forward', String(stats.forwardMoves));
    this.setText('backward', String(stats.backwardMoves));
    this.setText('sideways', String(stats.sidewaysMoves));
    this.root.dataset.newBest = String(stats.score > this.bestAtRunStart && stats.score > 0);
    this.show('over');
  };

  /** Writes text into every element bound to `name` (e.g. the best score appears twice). */
  private setText(name: string, text: string): void {
    for (const el of this.root.querySelectorAll(`[data-bind="${name}"]`)) el.textContent = text;
  }
}
