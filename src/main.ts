import './styles.css';
import { FIXED_DT, MAX_FRAME_DT, VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from './engine/constants';
import { AssetStore } from './engine/assets';
import { InputManager } from './engine/input';
import type { InputSnapshot } from './engine/types';
import { RetroAudio } from './game/audio';
import { Game } from './game/game';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;

function drawLoading(ctx: CanvasRenderingContext2D, assets: AssetStore, time: number): void {
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#07060f';
  ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#3bf4fb';
  ctx.font = '8px "Press Start 2P", monospace';
  ctx.fillText('SOLSHARD', VIRTUAL_WIDTH / 2, 72);

  ctx.fillStyle = '#ffcf56';
  ctx.font = '10px "Press Start 2P", monospace';
  ctx.fillText('LOADING ASSETS…', VIRTUAL_WIDTH / 2, VIRTUAL_HEIGHT / 2 - 6);

  const total = assets.totalCount;
  const loaded = assets.loadedCount;
  ctx.fillStyle = '#f7f4e8';
  ctx.font = '7px "Press Start 2P", monospace';
  ctx.fillText(total > 0 ? `${loaded}/${total}` : '…', VIRTUAL_WIDTH / 2, VIRTUAL_HEIGHT / 2 + 14);

  const pulse = 0.4 + 0.6 * Math.abs(Math.sin(time * 4));
  ctx.globalAlpha = pulse;
  ctx.fillStyle = '#5ce67e';
  ctx.fillRect(VIRTUAL_WIDTH / 2 - 24, VIRTUAL_HEIGHT / 2 + 28, Math.round(48 * pulse), 3);
  ctx.globalAlpha = 1;
}

function bootstrap(canvasEl: HTMLCanvasElement, ctx: CanvasRenderingContext2D): void {
  const assets = new AssetStore();
  const audio = new RetroAudio();
  const input = new InputManager();

  const overlay = document.getElementById('crt-overlay') as HTMLElement | null;
  overlay?.classList.remove('hidden');

  let game: Game | null = null;

  const secret = (): void => {
    if (game) game.triggerSecret();
    else audio.playSecret();
  };
  input.attach(canvasEl, secret);

  const unlockAudio = (): void => {
    audio.unlock();
  };
  window.addEventListener('keydown', unlockAudio, { once: true });
  window.addEventListener('pointerdown', unlockAudio, { once: true });

  const createGame = (): Game =>
    new Game({
      characterId: 'kai',
      mode: 'arcade',
      audio,
      assets,
    });

  void assets
    .load()
    .then(() => {
      game = createGame();
    })
    .catch(() => {
      game = createGame();
    });

  let last = performance.now();
  let accum = 0;
  let loadTime = 0;
  let raf = 0;
  let downHeld = false;
  let upHeld = false;
  window.addEventListener('keydown', (e) => {
    if (e.code === 'ArrowDown' || e.code === 'KeyS') downHeld = true;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') upHeld = true;
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowDown' || e.code === 'KeyS') downHeld = false;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') upHeld = false;
  });
  window.addEventListener('blur', () => {
    downHeld = false;
    upHeld = false;
  });

  const loop = (now: number): void => {
    const frameDt = Math.min(Math.max(0, (now - last) / 1000), MAX_FRAME_DT);
    last = now;

    if (!game) {
      loadTime += frameDt;
      drawLoading(ctx, assets, loadTime);
      // Drain one-shot input buffers while loading.
      input.poll();
      raf = requestAnimationFrame(loop);
      return;
    }

    accum += frameDt;
    let steps = 0;
    while (accum >= FIXED_DT && steps < 4) {
      const snap = { ...input.poll(), downHeld, moveY: (downHeld ? 1 : 0) - (upHeld ? 1 : 0) } as InputSnapshot & { downHeld: boolean; moveY: number };
      game.update(FIXED_DT, snap);
      accum -= FIXED_DT;
      steps += 1;
    }
    if (accum > FIXED_DT) accum = 0;

    ctx.imageSmoothingEnabled = false;
    game.render(ctx);
    raf = requestAnimationFrame(loop);
  };

  raf = requestAnimationFrame(loop);
  window.addEventListener('beforeunload', () => cancelAnimationFrame(raf));
}

if (canvas) {
  canvas.width = VIRTUAL_WIDTH;
  canvas.height = VIRTUAL_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (ctx) bootstrap(canvas, ctx);
}
