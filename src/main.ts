import './styles.css';
import { VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from './engine/constants';
import { AssetStore } from './engine/assets';
import { InputManager } from './engine/input';
import type { InputSnapshot } from './engine/types';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;

interface BootState {
  phase: 'loading' | 'title';
  promptPulse: number;
  time: number;
}

function bootstrap(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): void {
  const assets = new AssetStore();
  const input = new InputManager();
  const state: BootState = { phase: 'loading', promptPulse: 0, time: 0 };
  const overlay = document.getElementById('crt-overlay') as HTMLElement | null;
  overlay?.classList.remove('hidden');

  const secret = (): void => {
    state.promptPulse = 1.2;
  };
  input.attach(canvas, secret);

  let last = performance.now();
  let raf = 0;
  const loop = (now: number): void => {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    state.time += dt;
    if (state.promptPulse > 0) state.promptPulse = Math.max(0, state.promptPulse - dt);

    const snap: InputSnapshot = input.poll();

    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#07060f';
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    if (state.phase === 'loading') {
      ctx.fillStyle = '#ffcf56';
      ctx.font = '10px "Press Start 2P", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        assets.ready ? 'LOADING ASSETS…' : 'SOLSHARD · SUMMONING',
        VIRTUAL_WIDTH / 2,
        VIRTUAL_HEIGHT / 2
      );
      if (assets.ready) state.phase = 'title';
    } else {
      const bg = assets.get('bg_title');
      if (bg) ctx.drawImage(bg, 0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
      else {
        ctx.fillStyle = '#16112b';
        ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
      }

      ctx.fillStyle = 'rgba(7, 6, 15, 0.62)';
      ctx.fillRect(0, VIRTUAL_HEIGHT - 88, VIRTUAL_WIDTH, 88);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffcf56';
      ctx.font = '22px "Press Start 2P", monospace';
      ctx.fillText('SOLSHARD', VIRTUAL_WIDTH / 2, 74);
      ctx.fillStyle = '#3bf4fb';
      ctx.font = '8px "Press Start 2P", monospace';
      ctx.fillText('10 WAVES · 3 LIVES · CLOSED SHARD ECONOMY', VIRTUAL_WIDTH / 2, 94);
      ctx.fillStyle = '#f7f4e8';
      ctx.font = '8px "Press Start 2P", monospace';
      const pulse = 0.55 + 0.45 * Math.sin(state.time * 3.2) + state.promptPulse * 0.4;
      ctx.globalAlpha = Math.min(1, pulse);
      ctx.fillText('ARENA BOOTSTRAP READY — FULL BATTLE IN NEXT BUILD', VIRTUAL_WIDTH / 2, 206);
      ctx.globalAlpha = 1;
      if (snap.mutePressed || snap.confirmPressed) {
        ctx.fillStyle = snap.mutePressed ? '#f749a0' : '#5ce67e';
        ctx.fillRect(VIRTUAL_WIDTH / 2 - 3, 222, 6, 6);
      }
    }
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
