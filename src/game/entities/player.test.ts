import { describe, expect, it, vi } from 'vitest';
import {
  BASH_COOLDOWN,
  DEFAULT_GRAVITY,
  FLOOR_Y,
  MAX_FALL_SPEED,
  STARTING_LIVES,
  VIRTUAL_WIDTH,
} from '../../engine/constants';
import type { InputSnapshot, Player } from '../../engine/types';
import { getArenaForWave } from '../arenas';
import { CHARACTERS } from '../characters';
import { createPlayer, setGrounded, updatePlayer } from './player';

const DT = 1 / 60;

function input(over: Partial<InputSnapshot> = {}): InputSnapshot {
  return {
    moveX: 0,
    jumpPressed: false,
    jumpHeld: false,
    fireHeld: false,
    firePressed: false,
    bashPressed: false,
    pausePressed: false,
    mutePressed: false,
    confirmPressed: false,
    backPressed: false,
    weaponSelect: null,
    weaponCycle: 0,
    aimPointer: null,
    aimDir: null,
    usingPointer: false,
    ...over,
  };
}

function callbacks() {
  return { onJump: vi.fn(), onBash: vi.fn() };
}

function run(
  p: Player,
  frames: number,
  inp: InputSnapshot,
  arena = getArenaForWave(1),
  cb = callbacks()
) {
  for (let i = 0; i < frames; i++) updatePlayer(p, inp, DT, arena, cb);
  return cb;
}

describe('createPlayer', () => {
  it('builds the player from the character config', () => {
    const cfg = CHARACTERS.vexa;
    const p = createPlayer('vexa');

    expect(p.characterId).toBe('vexa');
    expect(p.x).toBe(VIRTUAL_WIDTH / 2 - 14);
    expect(p.y).toBe(FLOOR_Y - 48);
    expect(p.w).toBe(28);
    expect(p.h).toBe(48);
    expect(p.lives).toBe(STARTING_LIVES);
    expect(p.ammo).toBe(cfg.startAmmo);
    expect(p.maxAmmo).toBe(cfg.maxAmmo);
    expect(p.weapon).toBe('sunbolt');
    expect(p.grounded).toBe(true);
    expect(p.facing).toBe(1);
    expect(p.alive).toBe(true);
    expect(p.animState).toBe('idle');
    expect(p.shield).toBe(cfg.startShield);
    expect(p.shield).toBe(false);

    // bram starts with a shield
    expect(createPlayer('bram').shield).toBe(true);

    const timerKeys = [
      'fireCooldown',
      'bashCooldown',
      'bashFlashTimer',
      'invulnTimer',
      'hurtTimer',
      'shootTimer',
      'collectTimer',
      'speedBoostTimer',
      'magnetTimer',
      'collectSurgeTimer',
      'overchargeTimer',
      'emergencySparkTimer',
      'coyoteTimer',
      'jumpBuffer',
    ] as const;
    for (const key of timerKeys) {
      expect(p[key]).toBe(0);
    }
  });
});

describe('updatePlayer movement', () => {
  it('moveX sets velocity and facing, and speed boost + collect surge stack', () => {
    const arena = getArenaForWave(1);
    const p = createPlayer('kai');
    const cb = callbacks();
    const base = CHARACTERS.kai.moveSpeed;

    updatePlayer(p, input({ moveX: 1 }), DT, arena, cb);
    expect(p.vx).toBeCloseTo(base, 5);
    expect(p.facing).toBe(1);

    updatePlayer(p, input({ moveX: -1 }), DT, arena, cb);
    expect(p.vx).toBeCloseTo(-base, 5);
    expect(p.facing).toBe(-1);

    p.speedBoostTimer = 1;
    updatePlayer(p, input({ moveX: 1 }), DT, arena, cb);
    expect(p.vx).toBeCloseTo(base * 1.35, 5);

    p.collectSurgeTimer = 1;
    updatePlayer(p, input({ moveX: 1 }), DT, arena, cb);
    expect(p.vx).toBeCloseTo(base * 1.35 * 1.25, 5);
  });

  it('normalizes aimDir and falls back to aim for facing when standing still', () => {
    const arena = getArenaForWave(1);
    const p = createPlayer('kai');
    const cb = callbacks();

    updatePlayer(p, input({ aimDir: { x: 3, y: 4 } }), DT, arena, cb);
    expect(p.aimX).toBeCloseTo(0.6, 5);
    expect(p.aimY).toBeCloseTo(0.8, 5);
    expect(p.facing).toBe(1);

    updatePlayer(p, input({ aimDir: { x: -2, y: 0 } }), DT, arena, cb);
    expect(p.aimX).toBeCloseTo(-1, 5);
    expect(p.aimY).toBeCloseTo(0, 5);
    expect(p.facing).toBe(-1);
  });

  it('applies icy friction only when there is no move input', () => {
    const ice = getArenaForWave(6);
    expect(ice.friction).toBeLessThan(1);
    const p = createPlayer('kai');
    const cb = callbacks();
    p.vx = 100;

    updatePlayer(p, input({ moveX: 0 }), DT, ice, cb);
    expect(p.vx).toBeCloseTo(100 * Math.pow(ice.friction, DT * 10), 5);
    expect(p.vx).toBeLessThan(100);
    expect(p.vx).toBeGreaterThan(0);

    // Still sliding after a few frames (geometric decay, not an instant stop).
    run(p, 5, input({ moveX: 0 }), ice, cb);
    expect(p.vx).toBeCloseTo(100 * Math.pow(ice.friction, 6 * DT * 10), 5);
    expect(p.vx).toBeGreaterThan(0);

    // Normal arena: friction 1 -> velocity untouched.
    const normal = getArenaForWave(1);
    expect(normal.friction).toBe(1);
    const p2 = createPlayer('kai');
    p2.vx = 100;
    updatePlayer(p2, input({ moveX: 0 }), DT, normal, cb);
    expect(p2.vx).toBe(100);
  });

  it('decays all timers and clamps them at zero', () => {
    const arena = getArenaForWave(1);
    const p = createPlayer('kai');
    const cb = callbacks();
    const timerKeys = [
      'fireCooldown',
      'bashCooldown',
      'invulnTimer',
      'hurtTimer',
      'shootTimer',
      'collectTimer',
      'speedBoostTimer',
      'magnetTimer',
      'collectSurgeTimer',
      'overchargeTimer',
      'emergencySparkTimer',
      'bashFlashTimer',
    ] as const;
    for (const key of timerKeys) p[key] = 0.5;

    updatePlayer(p, input(), DT, arena, cb);
    for (const key of timerKeys) {
      expect(p[key]).toBeCloseTo(0.5 - DT, 6);
    }

    const p2 = createPlayer('kai');
    p2.hurtTimer = 0.01;
    updatePlayer(p2, input(), DT, arena, cb);
    expect(p2.hurtTimer).toBe(0);
  });

  it('recovers squash back toward 1', () => {
    const p = createPlayer('kai');
    p.squashX = 0.5;
    p.squashY = 1.5;
    updatePlayer(p, input(), DT, getArenaForWave(1), callbacks());
    expect(p.squashX).toBeGreaterThan(0.5);
    expect(p.squashX).toBeLessThan(1);
    expect(p.squashY).toBeLessThan(1.5);
    expect(p.squashY).toBeGreaterThan(1);
  });
});

describe('updatePlayer jumping', () => {
  it('jumps from the ground and fires onJump', () => {
    const arena = getArenaForWave(1);
    const p = createPlayer('kai');
    const cb = callbacks();

    updatePlayer(p, input({ jumpPressed: true, jumpHeld: true }), DT, arena, cb);

    expect(cb.onJump).toHaveBeenCalledTimes(1);
    expect(p.vy).toBe(CHARACTERS.kai.jumpVel);
    expect(p.grounded).toBe(false);
    expect(p.coyoteTimer).toBe(0);
    expect(p.jumpBuffer).toBe(0);
  });

  it('keeps a coyote window after leaving the ground: jump allowed at 0.05s, refused after 0.1s', () => {
    const arena = getArenaForWave(1);

    const p = createPlayer('kai');
    const cb = callbacks();
    updatePlayer(p, input(), DT, arena, cb);
    setGrounded(p, false);
    run(p, 3, input(), arena, cb); // 0.05s airborne
    updatePlayer(p, input({ jumpPressed: true, jumpHeld: true }), DT, arena, cb);
    expect(cb.onJump).toHaveBeenCalledTimes(1);
    expect(p.vy).toBe(CHARACTERS.kai.jumpVel);

    const p2 = createPlayer('kai');
    const cb2 = callbacks();
    updatePlayer(p2, input(), DT, arena, cb2);
    setGrounded(p2, false);
    run(p2, 7, input(), arena, cb2); // 0.1167s airborne
    updatePlayer(p2, input({ jumpPressed: true, jumpHeld: true }), DT, arena, cb2);
    expect(cb2.onJump).not.toHaveBeenCalled();
    expect(p2.vy).toBeGreaterThan(0);
  });

  it('cuts vertical velocity when jump is released early', () => {
    const arena = getArenaForWave(1);
    const gravityStep = DEFAULT_GRAVITY * arena.gravityScale * DT;

    const held = createPlayer('kai');
    const cbHeld = callbacks();
    updatePlayer(held, input({ jumpPressed: true, jumpHeld: true }), DT, arena, cbHeld);
    updatePlayer(held, input({ jumpHeld: true }), DT, arena, cbHeld);
    const fullVy = CHARACTERS.kai.jumpVel + gravityStep;
    expect(held.vy).toBeCloseTo(fullVy, 5);

    const cut = createPlayer('kai');
    const cbCut = callbacks();
    updatePlayer(cut, input({ jumpPressed: true, jumpHeld: true }), DT, arena, cbCut);
    updatePlayer(cut, input({ jumpHeld: false }), DT, arena, cbCut);

    expect(cut.vy).toBeCloseTo(fullVy * 0.45, 5);
    expect(cut.vy).toBeGreaterThan(fullVy);
  });

  it('caps falling speed at MAX_FALL_SPEED', () => {
    const arena = getArenaForWave(1);
    const p = createPlayer('kai');
    setGrounded(p, false);
    p.vy = 0;
    run(p, 120, input(), arena, callbacks());
    expect(p.vy).toBe(MAX_FALL_SPEED);
  });
});

describe('updatePlayer bashing', () => {
  it('sets the bash cooldown, flash timer and calls onBash while grounded', () => {
    const arena = getArenaForWave(1);
    const p = createPlayer('kai');
    const cb = callbacks();

    updatePlayer(p, input({ bashPressed: true }), DT, arena, cb);
    expect(cb.onBash).toHaveBeenCalledTimes(1);
    expect(p.bashCooldown).toBe(BASH_COOLDOWN);
    expect(p.bashFlashTimer).toBeCloseTo(0.18, 6);

    // Still on cooldown: a second press does nothing.
    updatePlayer(p, input({ bashPressed: true }), DT, arena, cb);
    expect(cb.onBash).toHaveBeenCalledTimes(1);

    // Airborne bash is refused.
    const p2 = createPlayer('kai');
    const cb2 = callbacks();
    setGrounded(p2, false);
    updatePlayer(p2, input({ bashPressed: true }), DT, arena, cb2);
    expect(cb2.onBash).not.toHaveBeenCalled();
    expect(p2.bashCooldown).toBe(0);
  });
});

describe('updatePlayer animState', () => {
  it('follows the dead > hurt > shoot > jump > run > idle precedence', () => {
    const arena = getArenaForWave(1);
    const p = createPlayer('kai');
    const cb = callbacks();

    updatePlayer(p, input(), DT, arena, cb);
    expect(p.animState).toBe('idle');

    updatePlayer(p, input({ moveX: 1 }), DT, arena, cb);
    expect(p.animState).toBe('run');

    p.shootTimer = 0.2;
    updatePlayer(p, input({ moveX: 1 }), DT, arena, cb);
    expect(p.animState).toBe('shoot');

    p.hurtTimer = 0.2;
    updatePlayer(p, input({ moveX: 1 }), DT, arena, cb);
    expect(p.animState).toBe('hurt');

    p.alive = false;
    updatePlayer(p, input({ moveX: 1 }), DT, arena, cb);
    expect(p.animState).toBe('dead');

    const airborne = createPlayer('kai');
    setGrounded(airborne, false);
    updatePlayer(airborne, input(), DT, arena, cb);
    expect(airborne.animState).toBe('jump');
  });
});
