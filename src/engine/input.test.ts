import { describe, expect, it } from 'vitest';
import { detectSecretCode } from './input';

describe('engine/input secret codes', () => {
  it('triggers on Konami code sequence', () => {
    const seq = [
      'KeyX',
      'ArrowUp',
      'ArrowUp',
      'ArrowDown',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'ArrowLeft',
      'ArrowRight',
      'KeyB',
      'KeyA',
    ];
    expect(detectSecretCode(seq, '')).toBe(true);
    expect(detectSecretCode(seq.slice(0, -1), '')).toBe(false);
  });

  it('triggers on typing GENTLEMAN', () => {
    expect(detectSecretCode([], 'abcGENTLEMAN')).toBe(true);
    expect(detectSecretCode([], 'gentleman')).toBe(true);
    expect(detectSecretCode([], 'GENTLE')).toBe(false);
  });
});
