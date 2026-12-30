import './styles/main.css';
import './styles/ui.css';
import { Game } from './core/Game';
import { BestScoreStore } from './scoring/BestScoreStore';
import { UIManager } from './ui/UIManager';
import { AudioManager } from './audio/AudioManager';

const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');
if (!canvas) throw new Error('Missing #game-canvas element');

const uiRoot = document.querySelector<HTMLElement>('#ui');
if (!uiRoot) throw new Error('Missing #ui element');

const game = new Game(canvas);
const audio = new AudioManager(game);
const ui = new UIManager(uiRoot, game, new BestScoreStore(), audio);
game.start();

const shutdown = (): void => {
  ui.dispose();
  audio.dispose();
  game.dispose();
};
window.addEventListener('pagehide', shutdown, { once: true });

// Tear down the old engine during Vite HMR so WebGL contexts don't pile up.
if (import.meta.hot) {
  import.meta.hot.dispose(shutdown);
}
