import '../styles/host.css';
import { Game } from './game/Game';

const canvas = document.getElementById('view') as HTMLCanvasElement;
new Game().start(canvas).then(() => {
  document.getElementById('loading')?.remove();
}).catch(err => {
  console.error(err);
  const el = document.getElementById('loading');
  if (el) el.textContent = 'Could not start the game: ' + (err?.message || err);
});
