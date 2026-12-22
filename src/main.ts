import './styles.css';
import { VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from './engine/constants';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
if (canvas) {
  canvas.width = VIRTUAL_WIDTH;
  canvas.height = VIRTUAL_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#090713';
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
  }
}
