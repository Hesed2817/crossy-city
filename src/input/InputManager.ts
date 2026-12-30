import type { Direction } from '../player/GridMovement';

export type DirectionListener = (direction: Direction) => void;

const KEY_DIRECTIONS: Record<string, Direction> = {
  ArrowUp: 'forward',
  KeyW: 'forward',
  ArrowDown: 'backward',
  KeyS: 'backward',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
};

/**
 * Turns keyboard presses into discrete directions. (On-screen arrow buttons are part
 * of the HUD and call the game directly; there are no swipe gestures.)
 * Keys use `event.code` (physical position), so WASD works on any keyboard layout.
 * Held keys auto-repeat in the browser; those repeats are ignored, so one press = one move.
 */
export class InputManager {
  private readonly target: HTMLElement;
  private readonly listener: DirectionListener;

  /** @param target the game canvas: touch drags on it must not scroll or zoom the page. */
  constructor(target: HTMLElement, listener: DirectionListener) {
    this.target = target;
    this.listener = listener;
    window.addEventListener('keydown', this.onKeyDown);
    // Belt and braces with CSS `touch-action: none`: stops scroll/zoom on older mobile browsers.
    target.addEventListener('touchmove', this.preventDefault, { passive: false });
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.target.removeEventListener('touchmove', this.preventDefault);
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const direction = KEY_DIRECTIONS[event.code];
    if (!direction) return;
    event.preventDefault(); // keep arrow keys from scrolling
    if (event.repeat) return;
    this.listener(direction);
  };

  private readonly preventDefault = (event: Event): void => {
    event.preventDefault();
  };
}
