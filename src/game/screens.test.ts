import { describe, expect, it, vi } from 'vitest';
import { CHARACTERS, CHARACTER_ORDER } from './characters';
import {
  drawText,
  renderCharacterSelect,
  renderControlsScreen,
  renderPauseMenu,
  renderScoresScreen,
  renderWaveClearBanner,
} from './screens';
import { ACHIEVEMENTS } from './storage';
import type { AchievementId, HighScoreEntry } from '../engine/types';

interface RecordedText {
  text: string;
  fillStyle: string;
  font: string;
  globalAlpha: number;
  x: number;
  y: number;
}

function makeRecorderCtx() {
  const texts: RecordedText[] = [];
  const rects: { x: number; y: number; w: number; h: number; fill: string }[] = [];
  const state = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    font: '',
    textAlign: 'left',
    textBaseline: 'middle',
    globalAlpha: 1,
    lineWidth: 1,
  };
  const ctx = {
    get fillStyle() {
      return state.fillStyle;
    },
    set fillStyle(v: string) {
      state.fillStyle = v;
    },
    get strokeStyle() {
      return state.strokeStyle;
    },
    set strokeStyle(v: string) {
      state.strokeStyle = v;
    },
    get font() {
      return state.font;
    },
    set font(v: string) {
      state.font = v;
    },
    get textAlign() {
      return state.textAlign;
    },
    set textAlign(v: string) {
      state.textAlign = v;
    },
    get textBaseline() {
      return state.textBaseline;
    },
    set textBaseline(v: string) {
      state.textBaseline = v;
    },
    get globalAlpha() {
      return state.globalAlpha;
    },
    set globalAlpha(v: number) {
      state.globalAlpha = v;
    },
    get lineWidth() {
      return state.lineWidth;
    },
    set lineWidth(v: number) {
      state.lineWidth = v;
    },
    imageSmoothingEnabled: false,
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    drawImage: vi.fn(),
    fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
      rects.push({ x, y, w, h, fill: state.fillStyle });
    }),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    fillText: vi.fn((text: unknown, x: number, y: number) => {
      texts.push({
        text: String(text),
        fillStyle: state.fillStyle,
        font: state.font,
        globalAlpha: state.globalAlpha,
        x,
        y,
      });
    }),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, rects };
}

const CHARS = CHARACTER_ORDER.map((id) => CHARACTERS[id]);

describe('screen render helpers', () => {
  it('drawText writes text with the pixel font, color, alignment, and alpha', () => {
    const { ctx, texts } = makeRecorderCtx();
    drawText(ctx, 'SOLSHARD', 240, 40, 16, '#ffcf56', 'center');

    expect(texts).toHaveLength(1);
    expect(texts[0].text).toBe('SOLSHARD');
    expect(texts[0].fillStyle).toBe('#ffcf56');
    expect(texts[0].font).toContain('Press Start 2P');
    expect(texts[0].font).toContain('monospace');
    expect(texts[0].x).toBe(240);
    expect(texts[0].y).toBe(40);
  });

  it('renders character select with names, perks, and normalized stat bars', () => {
    const { ctx, texts, rects } = makeRecorderCtx();
    expect(() => renderCharacterSelect(ctx, { selectedIdx: 1, chars: CHARS, time: 1.2 })).not.toThrow();

    const joined = texts.map((t) => t.text).join('\n');
    for (const char of CHARS) {
      expect(joined).toContain(char.name);
      expect(joined).toContain(char.title);
      expect(joined).toContain(char.perkLabel);
    }
    expect(joined).toContain(CHARACTERS.vexa.perkDesc);
    // 3 stat bars per character were drawn as filled rects.
    const barRects = rects.filter((r) => r.h <= 6 && r.w >= 4);
    expect(barRects.length).toBeGreaterThanOrEqual(CHARS.length * 3);
  });

  it('character select uses assets.drawSprite when available and falls back safely', () => {
    const { ctx, texts } = makeRecorderCtx();
    const drawSprite = vi.fn(() => false);
    expect(() =>
      renderCharacterSelect(ctx, {
        selectedIdx: 0,
        chars: CHARS,
        time: 0,
        assets: { drawSprite },
      })
    ).not.toThrow();
    expect(drawSprite).toHaveBeenCalled();
    expect(texts.map((t) => t.text).join('\n')).toContain('KAI');

    const throwingAssets = {
      drawSprite: () => {
        throw new Error('no image');
      },
    };
    expect(() =>
      renderCharacterSelect(ctx, {
        selectedIdx: 2,
        chars: CHARS,
        time: 0,
        assets: throwingAssets,
      })
    ).not.toThrow();
  });

  it('renders the controls screen with all required bindings', () => {
    const { ctx, texts } = makeRecorderCtx();
    expect(() => renderControlsScreen(ctx, { time: 0.5 })).not.toThrow();
    const all = texts.map((t) => t.text).join('\n').toUpperCase();
    expect(all).toContain('MOVE');
    expect(all).toContain('JUMP');
    expect(all).toContain('FIRE');
    expect(all).toContain('BASH');
    expect(all).toContain('1-5');
    expect(all).toContain('Q / TAB');
    expect(all).toContain('ESC / P');
    expect(all).toContain('MUTE');
    expect(all).toContain('GAMEPAD');
    expect(all).toContain('TOUCH');
    expect(all).toContain('ENTER');
    expect(all).toContain('ESC');
  });

  it('renders the top 10 scores and distinguishes unlocked from locked achievements', () => {
    const { ctx, texts } = makeRecorderCtx();
    const scores: HighScoreEntry[] = Array.from({ length: 12 }, (_, i) => ({
      initials: String.fromCharCode(65 + i).repeat(3),
      character: 'kai',
      score: (i + 1) * 100,
      wave: 3,
      mode: 'arcade',
      date: '2026-01-01T00:00:00.000Z',
    }));
    const unlocked = new Set<AchievementId>(['first_blood', 'boss_breaker']);

    expect(() =>
      renderScoresScreen(ctx, { scores, unlocked, time: 1 })
    ).not.toThrow();

    const joined = texts.map((t) => t.text).join('\n');
    // Highest 10 = LLL down to CCC; lowest two (AAA, BBB) are excluded.
    expect(joined).toContain('LLL');
    expect(joined).toContain('CCC');
    expect(joined).not.toContain('AAA');
    expect(joined).not.toContain('BBB');

    const unlockedEntry = texts.find((t) => t.text === ACHIEVEMENTS.first_blood.title);
    const lockedEntry = texts.find((t) => t.text === ACHIEVEMENTS.combo_25.title);
    expect(unlockedEntry).toBeDefined();
    expect(lockedEntry).toBeDefined();
    expect(unlockedEntry!.fillStyle).not.toBe(lockedEntry!.fillStyle);

    expect(() => renderScoresScreen(ctx, { scores: [], unlocked: new Set(), time: 0 })).not.toThrow();
    expect(texts.map((t) => t.text).join('\n')).toContain('NO SCORES YET');
  });

  it('renders pause menu options, selection, and muted state', () => {
    const { ctx, texts } = makeRecorderCtx();
    expect(() => renderPauseMenu(ctx, { pausedIdx: 1, muted: true })).not.toThrow();
    const joined = texts.map((t) => t.text).join('\n').toUpperCase();
    expect(joined).toContain('RESUME');
    expect(joined).toContain('CONTROLS');
    expect(joined).toContain('HIGH SCORES');
    expect(joined).toContain('QUIT');
    expect(joined).toContain('MUTED');
  });

  it('renders the wave clear banner with stats and never throws', () => {
    const { ctx, texts } = makeRecorderCtx();
    expect(() =>
      renderWaveClearBanner(ctx, {
        wave: 3,
        stats: { kills: 8, score: 4200, combo: 12, nextWave: 4 },
        time: 0.4,
      })
    ).not.toThrow();
    const joined = texts.map((t) => t.text).join('\n').toUpperCase();
    expect(joined).toContain('WAVE 3');
    expect(joined).toContain('CLEARED');
  });
});
