import './style.css';
import { Game } from './core/Game';
import { GameLoop } from './core/GameLoop';
import { loadPlayerModel } from './animation/PlayerModel';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const boot = document.getElementById('boot')!;

loadPlayerModel('./models/player.glb').then(() => {
try {
  const game = new Game(canvas);
  (window as any).__game = game;
  if (new URLSearchParams(location.search).has('audit')) {
    import('./dev/AuditMode').then((m) => {
      (window as any).__audit = (save = true) => m.runAudit(game, save);
      if (new URLSearchParams(location.search).get('audit') === '1') setTimeout(() => m.runAudit(game, true), 1500);
    });
  }
  if (new URLSearchParams(location.search).has('perf')) {
    import('./dev/PerfProbe').then((m) => {
      (window as any).__perf = () => m.runPerf(game);
      if (new URLSearchParams(location.search).get('perf') === '1') setTimeout(() => m.runPerf(game), 2500);
    });
  }
  const loop = new GameLoop((dt) => game.frame(dt));
  loop.start();
  requestAnimationFrame(() => requestAnimationFrame(() => boot.classList.add('gone')));
  setTimeout(() => boot.remove(), 900);
} catch (err) {
  console.error(err);
  boot.querySelector('span')!.textContent = 'This device could not start WebGL. Try another browser.';
}
});

// offline support (PWA). Only in production builds so dev hot-reload is never cached.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
