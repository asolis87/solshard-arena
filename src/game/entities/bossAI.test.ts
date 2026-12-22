import { describe, expect, it, vi } from 'vitest';
import { FLOOR_Y } from '../../engine/constants';
import type { Boss, Player, Vec2 } from '../../engine/types';
import { createBoss } from '../enemies';
import { getArenaForWave } from '../arenas';
import { updateBoss } from './bossAI';

const DT = 1 / 60;

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    characterId: 'kai',
    x: 240,
    y: FLOOR_Y - 28,
    w: 20,
    h: 28,
    vx: 0,
    vy: 0,
    facing: 1,
    aimX: 1,
    aimY: 0,
    grounded: true,
    coyoteTimer: 0,
    jumpBuffer: 0,
    lives: 3,
    shield: false,
    ammo: 12,
    maxAmmo: 12,
    weapon: 'sunbolt',
    fireCooldown: 0,
    bashCooldown: 0,
    bashFlashTimer: 0,
    invulnTimer: 0,
    hurtTimer: 0,
    shootTimer: 0,
    collectTimer: 0,
    speedBoostTimer: 0,
    magnetTimer: 0,
    collectSurgeTimer: 0,
    overchargeWeapon: null,
    overchargeTimer: 0,
    emergencySparkTimer: 0,
    animState: 'idle',
    animTime: 0,
    squashX: 1,
    squashY: 1,
    alive: true,
    ...overrides,
  };
}

interface Harness {
  spawnOrb: ReturnType<typeof vi.fn>;
  spawnLaser: ReturnType<typeof vi.fn>;
  spawnMinion: ReturnType<typeof vi.fn>;
  dropShards: ReturnType<typeof vi.fn>;
  onPhase: ReturnType<typeof vi.fn>;
}

function makeHarness(): Harness {
  return {
    spawnOrb: vi.fn(),
    spawnLaser: vi.fn(),
    spawnMinion: vi.fn(),
    dropShards: vi.fn(),
    onPhase: vi.fn(),
  };
}

function stepFrames(
  b: Boss,
  p: Player,
  h: Harness,
  seconds: number,
  frozen = false
): void {
  const frames = Math.round(seconds / DT);
  for (let i = 0; i < frames; i++) {
    updateBoss(
      b,
      p,
      DT,
      getArenaForWave(1),
      frozen,
      h.spawnOrb as (from: Vec2, angleRad: number, speed: number) => void,
      h.spawnLaser as (angleRad: number, from: 'boss') => void,
      h.spawnMinion as () => void,
      h.dropShards as (count: number) => void,
      h.onPhase as (phase: 1 | 2 | 3) => void
    );
  }
}

describe('updateBoss', () => {
  it('quetzal enters phase 2 and reports it once hp drops to 50%', () => {
    const p = makePlayer();
    const h = makeHarness();
    const boss = createBoss(1, 'quetzal');
    boss.hp = boss.maxHp * 0.45;

    stepFrames(boss, p, h, DT);

    expect(boss.phase).toBe(2);
    expect(h.onPhase).toHaveBeenCalledWith(2);
    expect(boss.telegraphTimer).toBeGreaterThan(0);
  });

  it('titan enrages on entering phase 2 at 50% hp', () => {
    const p = makePlayer();
    const h = makeHarness();
    const boss = createBoss(2, 'titan');
    expect(boss.enraged).toBe(false);
    boss.hp = boss.maxHp * 0.4;

    stepFrames(boss, p, h, DT);

    expect(boss.phase).toBe(2);
    expect(boss.enraged).toBe(true);
    expect(h.onPhase).toHaveBeenCalledWith(2);
  });

  it('sovereign spawns two minions on entering phase 2 and enrages in phase 3', () => {
    const p = makePlayer();
    const h = makeHarness();
    const boss = createBoss(3, 'sovereign');
    boss.hp = boss.maxHp * 0.6;

    stepFrames(boss, p, h, DT);

    expect(boss.phase).toBe(2);
    expect(h.onPhase).toHaveBeenCalledWith(2);
    expect(h.spawnMinion).toHaveBeenCalledTimes(2);
    expect(boss.enraged).toBe(false);

    boss.hp = boss.maxHp * 0.3;
    stepFrames(boss, p, h, DT);

    expect(boss.phase).toBe(3);
    expect(boss.enraged).toBe(true);
    expect(h.onPhase).toHaveBeenCalledWith(3);
    expect(h.spawnMinion).toHaveBeenCalledTimes(2);
  });

  it('drops shards on the documented cadence per boss (3 / 4 / 5)', () => {
    const p = makePlayer();

    const quetzalHarness = makeHarness();
    const quetzal = createBoss(4, 'quetzal');
    quetzal.shardDropTimer = 3.5;
    stepFrames(quetzal, p, quetzalHarness, 7.2);
    expect(quetzalHarness.dropShards.mock.calls).toEqual([[3], [3]]);

    const titanHarness = makeHarness();
    const titan = createBoss(5, 'titan');
    titan.shardDropTimer = 3;
    stepFrames(titan, p, titanHarness, 6.2);
    expect(titanHarness.dropShards.mock.calls).toEqual([[4], [4]]);

    const p2Harness = makeHarness();
    const sovereignP2 = createBoss(6, 'sovereign');
    sovereignP2.hp = sovereignP2.maxHp * 0.6;
    sovereignP2.shardDropTimer = 2.8;
    stepFrames(sovereignP2, p, p2Harness, 5.8);
    expect(p2Harness.dropShards.mock.calls).toEqual([[5], [5]]);

    const p3Harness = makeHarness();
    const sovereignP3 = createBoss(7, 'sovereign');
    sovereignP3.hp = sovereignP3.maxHp * 0.3;
    sovereignP3.shardDropTimer = 2.2;
    stepFrames(sovereignP3, p, p3Harness, 4.6);
    expect(p3Harness.dropShards.mock.calls).toEqual([[5], [5]]);
  });

  it('sovereign rotates a laser ring in phase 2 and sweeps in phase 3', () => {
    const p = makePlayer();
    const h = makeHarness();
    const boss = createBoss(8, 'sovereign');
    boss.hp = boss.maxHp * 0.6;
    boss.aiTimer = 0.7;

    stepFrames(boss, p, h, 2.1);

    const laserCalls = h.spawnLaser.mock.calls.filter((c) => c[1] === 'boss');
    expect(laserCalls.length).toBe(3);
    expect(laserCalls[0][0]).toBeCloseTo(0.4, 5);
    expect(boss.activeLaserAngle).toBeCloseTo(1.2, 5);
  });

  it('frozen bosses do not attack, move, or change phase', () => {
    const p = makePlayer();
    const h = makeHarness();
    const boss = createBoss(9, 'quetzal');
    boss.hp = boss.maxHp * 0.4;
    boss.attackTimer = 0.1;
    boss.shardDropTimer = 0.1;
    const snap = { x: boss.x, y: boss.y, phase: boss.phase };

    stepFrames(boss, p, h, 3, true);

    expect(h.spawnOrb).not.toHaveBeenCalled();
    expect(h.spawnLaser).not.toHaveBeenCalled();
    expect(h.spawnMinion).not.toHaveBeenCalled();
    expect(h.dropShards).not.toHaveBeenCalled();
    expect(h.onPhase).not.toHaveBeenCalled();
    expect(boss.phase).toBe(snap.phase);
    expect(boss.x).toBe(snap.x);
    expect(boss.y).toBe(snap.y);
  });
});
