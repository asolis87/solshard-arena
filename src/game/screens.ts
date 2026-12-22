import { VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from '../engine/constants';
import type {
  AchievementId,
  CharacterConfig,
  GameMode,
  HighScoreEntry,
} from '../engine/types';
import { ACHIEVEMENTS } from './storage';

export const PIXEL_FONT = '"Press Start 2P", monospace';

export interface SpriteDrawing {
  drawSprite(
    ctx: CanvasRenderingContext2D,
    key: string,
    cx: number,
    cy: number,
    w: number,
    h: number,
    flipX?: boolean,
    alpha?: number
  ): boolean;
}

export interface CharacterSelectOptions {
  selectedIdx: number;
  chars: readonly CharacterConfig[];
  time: number;
  assets?: SpriteDrawing;
}

export interface ControlsScreenOptions {
  time: number;
}

export interface InitialsEntryState {
  slots: readonly string[];
  index: number;
}

export interface ScoresScreenOptions {
  scores: readonly HighScoreEntry[];
  unlocked: ReadonlySet<AchievementId>;
  time: number;
  initials?: InitialsEntryState;
}

export interface PauseMenuOptions {
  pausedIdx: number;
  muted: boolean;
}

export interface WaveClearStats {
  kills?: number;
  score?: number;
  combo?: number;
  nextWave?: number;
  mode?: GameMode;
}

export interface WaveClearBannerOptions {
  wave: number;
  stats?: WaveClearStats;
  time: number;
}

export function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  color: string,
  align: CanvasTextAlign = 'left',
  alpha = 1
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.font = `${size}px ${PIXEL_FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
  ctx.restore();
}

function drawBackdrop(ctx: CanvasRenderingContext2D, time: number, tint = 0.4): void {
  ctx.fillStyle = '#0d0a1a';
  ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
  for (let i = 0; i < 28; i++) {
    const x = (i * 71 + 13) % VIRTUAL_WIDTH;
    const y = (i * 37 + 9) % 150;
    const twinkle = 0.25 + 0.55 * Math.abs(Math.sin(time * 1.4 + i));
    ctx.globalAlpha = twinkle * tint;
    ctx.fillStyle = '#f7f4e8';
    ctx.fillRect(x, y, 1, 1);
  }
  ctx.globalAlpha = 1;
}

function tryDrawSprite(
  ctx: CanvasRenderingContext2D,
  assets: SpriteDrawing | undefined,
  key: string,
  cx: number,
  cy: number,
  w: number,
  h: number
): boolean {
  if (!assets) return false;
  try {
    return assets.drawSprite(ctx, key, cx, cy, w, h) === true;
  } catch {
    return false;
  }
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function renderCharacterSelect(
  ctx: CanvasRenderingContext2D,
  opts: CharacterSelectOptions
): void {
  const { selectedIdx, chars, time, assets } = opts;
  drawBackdrop(ctx, time, 0.6);
  drawText(ctx, 'CHOOSE YOUR RELIC BEARER', VIRTUAL_WIDTH / 2, 20, 10, '#ffcf56', 'center');

  if (chars.length === 0) return;

  const maxSpeed = Math.max(...chars.map((c) => c.moveSpeed), 1);
  const maxAmmo = Math.max(...chars.map((c) => c.maxAmmo), 1);
  const maxMagnet = Math.max(...chars.map((c) => c.magnetRadius), 1);
  const count = chars.length;
  const cardW = Math.min(146, Math.floor((VIRTUAL_WIDTH - 24) / count));
  const gap = count > 1 ? Math.floor((VIRTUAL_WIDTH - 24 - cardW * count) / (count - 1)) : 0;
  const startX = 12 + Math.max(0, Math.floor((VIRTUAL_WIDTH - 24 - (cardW * count + gap * (count - 1))) / 2));

  for (let i = 0; i < count; i++) {
    const char = chars[i];
    const selected = i === selectedIdx;
    const x = startX + i * (cardW + gap);
    const y = 36;
    const h = 176;

    ctx.fillStyle = selected ? 'rgba(255, 207, 86, 0.14)' : 'rgba(20, 16, 38, 0.88)';
    ctx.fillRect(x, y, cardW, h);
    ctx.strokeStyle = selected ? char.accent : 'rgba(120, 110, 150, 0.5)';
    ctx.lineWidth = selected ? 2 : 1;
    ctx.strokeRect(x + 0.5, y + 0.5, cardW - 1, h - 1);

    const spriteDrawn = tryDrawSprite(
      ctx,
      assets,
      `player_${char.id}_idle`,
      x + cardW / 2,
      y + 34,
      34,
      42
    );
    if (!spriteDrawn) {
      ctx.fillStyle = char.accent;
      ctx.globalAlpha = selected ? 1 : 0.7;
      ctx.fillRect(x + cardW / 2 - 14, y + 14, 28, 40);
      ctx.fillStyle = '#0d0a1a';
      ctx.fillRect(x + cardW / 2 + 2, y + 28, 6, 6);
      ctx.globalAlpha = 1;
    }

    drawText(ctx, char.name, x + cardW / 2, y + 64, 10, char.accent, 'center');
    drawText(ctx, char.title, x + cardW / 2, y + 79, 6, '#f7f4e8', 'center');
    drawText(ctx, char.perkLabel, x + cardW / 2, y + 94, 6, '#ffcf56', 'center');

    const bars: { label: string; ratio: number; color: string }[] = [
      { label: 'SPD', ratio: clamp01(char.moveSpeed / maxSpeed), color: '#5ce67e' },
      { label: 'AMMO', ratio: clamp01(char.maxAmmo / maxAmmo), color: '#ffcf56' },
      { label: 'MAG', ratio: clamp01(char.magnetRadius / maxMagnet), color: '#3bf4fb' },
    ];
    const barX = x + 30;
    const barW = cardW - 42;
    for (let b = 0; b < bars.length; b++) {
      const by = y + 110 + b * 12;
      drawText(ctx, bars[b].label, x + 10, by, 5, '#8f88a3');
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fillRect(barX, by - 3, barW, 6);
      ctx.fillStyle = selected ? char.accent : bars[b].color;
      ctx.fillRect(barX, by - 3, Math.max(1, Math.round(barW * bars[b].ratio)), 6);
    }

    drawText(ctx, char.perkDesc, x + cardW / 2, y + h - 14, 4, '#b8b0cc', 'center');
    if (selected) {
      const pulse = 0.7 + 0.3 * Math.sin(time * 6);
      drawText(ctx, 'SELECTED', x + cardW / 2, y + h - 3, 4, '#ffcf56', 'center', pulse);
    }
  }

  drawText(
    ctx,
    'A/D OR UP/DOWN SELECT  ·  ENTER START  ·  ESC BACK',
    VIRTUAL_WIDTH / 2,
    232,
    6,
    '#3bf4fb',
    'center'
  );
  drawText(
    ctx,
    'SHARDS ARE YOUR ONLY AMMO — COLLECT THEM TO RELOAD',
    VIRTUAL_WIDTH / 2,
    246,
    5,
    '#8f88a3',
    'center'
  );
}

export function renderControlsScreen(
  ctx: CanvasRenderingContext2D,
  opts: ControlsScreenOptions
): void {
  drawBackdrop(ctx, opts.time, 0.35);
  drawText(ctx, 'CONTROLS', VIRTUAL_WIDTH / 2, 20, 12, '#ffcf56', 'center');

  const lines: [string, string][] = [
    ['MOVE', 'A / D  OR  LEFT / RIGHT'],
    ['JUMP', 'W / SPACE / UP'],
    ['AIM', 'MOUSE  OR  I / L  OR  GAMEPAD'],
    ['FIRE', 'LEFT MOUSE  OR  J / Z'],
    ['SOLAR BASH', 'RIGHT MOUSE  OR  SHIFT / X / K / E'],
    ['WEAPONS', '1-5 SELECT  ·  Q / TAB / WHEEL CYCLE'],
    ['PAUSE', 'ESC / P'],
    ['MUTE', 'M'],
    ['GAMEPAD', 'A JUMP · X/RB FIRE · B BASH · START PAUSE'],
    ['TOUCH', 'ON-SCREEN PAD · TOUCH TO AIM · FIRE BUTTON'],
  ];
  for (let i = 0; i < lines.length; i++) {
    const y = 44 + i * 15;
    drawText(ctx, lines[i][0], 36, y, 6, '#3bf4fb');
    drawText(ctx, lines[i][1], 148, y, 6, '#f7f4e8');
  }

  drawText(
    ctx,
    'SHARDS ARE YOUR ONLY AMMO. COLLECT THEM TO RELOAD',
    30,
    206,
    5,
    '#5ce67e'
  );
  drawText(
    ctx,
    'AND KEEP YOUR COMBO ALIVE. NO SHARDS = EMERGENCY SPARK.',
    30,
    218,
    5,
    '#5ce67e'
  );
  drawText(ctx, 'CONFIRM / BACK: ENTER  ·  ESC', VIRTUAL_WIDTH / 2, 248, 6, '#ffcf56', 'center');
}

export function renderScoresScreen(
  ctx: CanvasRenderingContext2D,
  opts: ScoresScreenOptions
): void {
  const { scores, unlocked, time, initials } = opts;
  drawBackdrop(ctx, time, 0.45);
  drawText(ctx, 'HIGH SCORES', VIRTUAL_WIDTH / 2, 16, 11, '#ffcf56', 'center');

  const topTen = [...scores].sort((a, b) => b.score - a.score).slice(0, 10);
  if (topTen.length === 0) {
    drawText(ctx, 'NO SCORES YET', 20, 52, 6, '#b8b0cc');
    drawText(ctx, 'BE THE FIRST RELIC BEARER', 20, 64, 5, '#8f88a3');
  } else {
    for (let i = 0; i < topTen.length; i++) {
      const entry = topTen[i];
      const y = 36 + i * 12;
      const color = i === 0 ? '#ffcf56' : i < 3 ? '#3bf4fb' : '#f7f4e8';
      drawText(ctx, `${i + 1}. ${entry.initials}`, 16, y, 6, color);
      drawText(ctx, String(entry.score), 136, y, 6, '#ffcf56', 'right');
      drawText(
        ctx,
        `W${entry.wave} ${entry.character.toUpperCase()} ${entry.mode === 'endless' ? 'END' : 'ARC'}`,
        142,
        y,
        4,
        '#b8b0cc'
      );
    }
  }

  drawText(ctx, 'ACHIEVEMENTS', 256, 28, 6, '#ffcf56');
  const ids = Object.keys(ACHIEVEMENTS) as AchievementId[];
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const def = ACHIEVEMENTS[id];
    const isUnlocked = unlocked.has(id);
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 256 + col * 108;
    const y = 44 + row * 24;
    ctx.save();
    ctx.globalAlpha = isUnlocked ? 1 : 0.45;
    ctx.fillStyle = isUnlocked ? 'rgba(255, 207, 86, 0.14)' : 'rgba(40, 34, 60, 0.65)';
    ctx.fillRect(x, y - 8, 104, 18);
    ctx.strokeStyle = isUnlocked ? '#ffcf56' : '#4a4460';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y - 7.5, 103, 17);
    ctx.restore();
    drawText(
      ctx,
      def.title,
      x + 52,
      y + 1,
      4,
      isUnlocked ? '#ffcf56' : '#5a5470',
      'center',
      isUnlocked ? 1 : 0.55
    );
  }

  if (initials) {
    ctx.fillStyle = 'rgba(20, 16, 38, 0.95)';
    ctx.fillRect(130, 196, 220, 66);
    ctx.strokeStyle = '#3bf4fb';
    ctx.lineWidth = 1;
    ctx.strokeRect(130.5, 196.5, 219, 65);
    drawText(ctx, 'NEW HIGH SCORE — ENTER INITIALS', VIRTUAL_WIDTH / 2, 208, 5, '#ffcf56', 'center');
    for (let i = 0; i < 3; i++) {
      const selected = i === initials.index;
      const x = VIRTUAL_WIDTH / 2 - 42 + i * 42;
      const letter = initials.slots[i] ?? 'A';
      if (selected) {
        ctx.fillStyle = 'rgba(255, 207, 86, 0.2)';
        ctx.fillRect(x - 15, 222, 30, 26);
      }
      drawText(ctx, letter, x, 235, 14, selected ? '#ffcf56' : '#f7f4e8', 'center');
      ctx.fillStyle = selected ? '#ffcf56' : '#4a4460';
      ctx.fillRect(x - 12, 249, 24, 2);
    }
    drawText(
      ctx,
      'UP/DOWN LETTER  ·  LEFT/RIGHT SLOT  ·  ENTER NEXT/SAVE',
      VIRTUAL_WIDTH / 2,
      256,
      4,
      '#b8b0cc',
      'center'
    );
  } else {
    drawText(ctx, 'ENTER / ESC BACK', VIRTUAL_WIDTH / 2, 246, 6, '#3bf4fb', 'center');
  }
}

export function renderPauseMenu(
  ctx: CanvasRenderingContext2D,
  opts: PauseMenuOptions
): void {
  const { pausedIdx, muted } = opts;
  ctx.fillStyle = 'rgba(7, 6, 15, 0.78)';
  ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
  ctx.fillStyle = 'rgba(20, 16, 38, 0.94)';
  ctx.fillRect(110, 66, VIRTUAL_WIDTH - 220, 138);
  ctx.strokeStyle = '#ffcf56';
  ctx.lineWidth = 1;
  ctx.strokeRect(110.5, 66.5, VIRTUAL_WIDTH - 221, 137);

  drawText(ctx, 'PAUSED', VIRTUAL_WIDTH / 2, 86, 13, '#ffcf56', 'center');
  const options = ['RESUME', 'CONTROLS', 'HIGH SCORES', 'QUIT TO TITLE'];
  for (let i = 0; i < options.length; i++) {
    const selected = i === pausedIdx;
    drawText(
      ctx,
      `${selected ? '> ' : '  '}${options[i]}`,
      VIRTUAL_WIDTH / 2,
      114 + i * 18,
      selected ? 8 : 7,
      selected ? '#ffcf56' : '#c9c2d6',
      'center',
      selected ? 1 : 0.85
    );
  }
  drawText(
    ctx,
    muted ? 'SOUND: MUTED [M]' : 'SOUND: ON [M]',
    VIRTUAL_WIDTH / 2,
    194,
    5,
    muted ? '#f749a0' : '#8f88a3',
    'center'
  );
}

export function renderWaveClearBanner(
  ctx: CanvasRenderingContext2D,
  opts: WaveClearBannerOptions
): void {
  const { wave, stats } = opts;
  ctx.fillStyle = 'rgba(7, 6, 15, 0.35)';
  ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
  drawText(ctx, `WAVE ${wave} CLEARED`, VIRTUAL_WIDTH / 2, 100, 12, '#5ce67e', 'center');

  if (stats) {
    if (stats.kills !== undefined) {
      drawText(ctx, `KILLS ${stats.kills}`, VIRTUAL_WIDTH / 2 - 60, 122, 6, '#f7f4e8', 'center');
    }
    if (stats.score !== undefined) {
      drawText(ctx, `SCORE ${stats.score}`, VIRTUAL_WIDTH / 2 + 60, 122, 6, '#ffcf56', 'center');
    }
    if (stats.combo !== undefined) {
      drawText(ctx, `COMBO x${stats.combo}`, VIRTUAL_WIDTH / 2, 134, 6, '#f749a0', 'center');
    }
    if (stats.mode === 'arcade' && stats.nextWave !== undefined && stats.nextWave <= 10) {
      drawText(ctx, `NEXT: WAVE ${stats.nextWave}`, VIRTUAL_WIDTH / 2, 152, 7, '#ffcf56', 'center');
    } else if (stats.mode === 'endless' && stats.nextWave !== undefined) {
      drawText(ctx, `NEXT: WAVE ${stats.nextWave}`, VIRTUAL_WIDTH / 2, 152, 7, '#ffcf56', 'center');
    }
  }
}
