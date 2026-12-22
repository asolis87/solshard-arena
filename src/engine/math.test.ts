import { describe, expect, it } from 'vitest';
import {
  SeededRng,
  aabbOverlap,
  circleRectOverlap,
  clamp,
  normalize,
  segmentRectHit,
} from './math';

describe('engine/math', () => {
  it('clamps values within bounds', () => {
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
    expect(clamp(4, 0, 10)).toBe(4);
  });

  it('normalizes vectors and safely handles zero vectors', () => {
    const v = normalize(3, 4);
    expect(v.x).toBeCloseTo(0.6);
    expect(v.y).toBeCloseTo(0.8);
    expect(normalize(0, 0)).toEqual({ x: 1, y: 0 });
  });

  it('detects AABB and circle-rect overlaps accurately', () => {
    expect(aabbOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 5, h: 5 })).toBe(true);
    expect(aabbOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 5, h: 5 })).toBe(false);
    expect(circleRectOverlap(12, 5, 3, { x: 0, y: 0, w: 10, h: 10 })).toBe(true);
    expect(circleRectOverlap(14, 5, 3, { x: 0, y: 0, w: 10, h: 10 })).toBe(false);
  });

  it('detects line segment intersection against solid rects for piercing laser', () => {
    const pillar = { x: 100, y: 100, w: 20, h: 60 };
    expect(segmentRectHit(50, 120, 180, 120, pillar)).toBe(true);
    expect(segmentRectHit(50, 50, 180, 50, pillar)).toBe(false);
    expect(segmentRectHit(50, 120, 90, 120, pillar)).toBe(false);
  });

  it('produces deterministic sequences from SeededRng', () => {
    const a = new SeededRng(42);
    const b = new SeededRng(42);
    const seqA = [a.next(), a.int(1, 10), a.range(-5, 5)];
    const seqB = [b.next(), b.int(1, 10), b.range(-5, 5)];
    expect(seqA).toEqual(seqB);
  });
});
