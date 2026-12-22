import { describe, expect, it, vi } from 'vitest';
import { ARENA_TOP, FLOOR_Y } from '../../engine/constants';
import { SeededRng } from '../../engine/math';
import type { ArenaConfig, Enemy, Player, Shard } from '../../engine/types';
import { ENEMY_SPECS, createEnemy } from '../enemies';
import { getArenaForWave } from '../arenas';
import { updateEnemy } from './enemyAI';

const DT = 1 / 60;

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    characterId: 'kai',
    x: 300,
    y: FLOOR_Y - 28,
    w: 20,
    h: 28,
    vx: 0,
    vy: 0,
    facing: -1,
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

function makeShard(overrides: Partial<Shard> = {}): Shard {
  return {
    id: 1,
    x: 0,
    y: FLOOR_Y - 8,
    vx: 0,
    vy: 0,
    value: 1,
    superShard: false,
    life: 8,
    maxLife: 8.5,
    grounded: true,
    bobPhase: 0,
    ...overrides,
  };
}

interface Harness {
  spawnProjectile: ReturnType<typeof vi.fn>;
  stealShard: ReturnType<typeof vi.fn>;
  dropStolen: ReturnType<typeof vi.fn>;
}

function makeHarness(): Harness {
  return {
    spawnProjectile: vi.fn(),
    stealShard: vi.fn(),
    dropStolen: vi.fn(),
  };
}

interface StepOptions {
  shards?: Shard[];
  frozen?: boolean;
  arena?: ArenaConfig;
  onFrame?: (frame: number) => void;
}

function stepFrames(
  e: Enemy,
  p: Player,
  h: Harness,
  seconds: number,
  opts: StepOptions = {}
): void {
  const arena = opts.arena ?? getArenaForWave(1);
  const shards = opts.shards ?? [];
  const rng = new SeededRng(0xabcdef);
  const frames = Math.round(seconds / DT);
  for (let i = 0; i < frames; i++) {
    updateEnemy(
      e,
      p,
      DT,
      arena,
      shards,
      opts.frozen ?? false,
      rng,
      h.spawnProjectile,
      h.stealShard,
      h.dropStolen
    );
    opts.onFrame?.(i);
  }
}

describe('updateEnemy', () => {
  it('skitter hops (vy = -180) while patrolling the ground', () => {
    const p = makePlayer();
    const h = makeHarness();
    const skitter = createEnemy(1, 'skitter', new SeededRng(7), 1, {
      x: 100,
      y: FLOOR_Y - ENEMY_SPECS.skitter.h,
    });

    let minVy = 0;
    stepFrames(skitter, p, h, 1.8, {
      onFrame: () => {
        minVy = Math.min(minVy, skitter.vy);
      },
    });

    expect(minVy).toBeCloseTo(-180, 5);
  });

  it('brute telegraphs (vx = 0) then charges at speed * 2.2', () => {
    const p = makePlayer({ x: 300 });
    const h = makeHarness();
    const brute = createEnemy(2, 'brute', new SeededRng(7), 1, {
      x: 120,
      y: FLOOR_Y - ENEMY_SPECS.brute.h,
    });
    const chargeSpeed = ENEMY_SPECS.brute.speed * 2.2;

    let sawTelegraph = false;
    let chargeFrames = 0;

    for (let i = 0; i < Math.round(6 / DT); i++) {
      updateEnemy(
        brute,
        p,
        DT,
        getArenaForWave(1),
        [],
        false,
        new SeededRng(1),
        h.spawnProjectile,
        h.stealShard,
        h.dropStolen
      );
      if ((brute.chargeTelegraph ?? 0) > 0 && brute.vx === 0) sawTelegraph = true;
      if (Math.abs(brute.vx) > 0) {
        chargeFrames += 1;
        expect(Math.abs(brute.vx)).toBeCloseTo(chargeSpeed, 5);
      }
    }

    expect(sawTelegraph).toBe(true);
    expect(chargeFrames).toBeGreaterThan(0);
  });

  it('spire fires an enemy_orb at the player every 2.2s', () => {
    const p = makePlayer();
    const h = makeHarness();
    const spire = createEnemy(3, 'spire', new SeededRng(7), 1, {
      x: 200,
      y: ARENA_TOP + 20,
    });
    spire.fireTimer = 2.2;

    // Drive frame by frame and stop on the firing frame so positions are not stale.
    let centerBefore = { x: spire.x + spire.w / 2, y: spire.y + spire.h / 2 };
    let frames = 0;
    while (h.spawnProjectile.mock.calls.length === 0 && frames < 200) {
      centerBefore = { x: spire.x + spire.w / 2, y: spire.y + spire.h / 2 };
      stepFrames(spire, p, h, DT);
      frames += 1;
    }

    expect(h.spawnProjectile.mock.calls.length).toBe(1);
    expect(frames).toBeGreaterThanOrEqual(130);
    const [kind, from, to] = h.spawnProjectile.mock.calls[0] as [
      string,
      { x: number; y: number },
      { x: number; y: number },
    ];
    expect(kind).toBe('enemy_orb');
    expect(from.x).toBeCloseTo(centerBefore.x, 5);
    expect(from.y).toBeCloseTo(centerBefore.y, 5);
    expect(to.x).toBeCloseTo(p.x + p.w / 2, 5);
    expect(to.y).toBeCloseTo(p.y + p.h / 2, 5);
    expect(spire.fireTimer).toBeCloseTo(2.2, 5);
  });

  it('bomber drops an enemy_mine 40px below its center every 2.6s', () => {
    const p = makePlayer();
    const h = makeHarness();
    const bomber = createEnemy(4, 'bomber', new SeededRng(7), 1, {
      x: 180,
      y: ARENA_TOP + 30,
    });
    bomber.fireTimer = 2.6;

    let centerBefore = { x: bomber.x + bomber.w / 2, y: bomber.y + bomber.h / 2 };
    let frames = 0;
    while (h.spawnProjectile.mock.calls.length === 0 && frames < 200) {
      centerBefore = { x: bomber.x + bomber.w / 2, y: bomber.y + bomber.h / 2 };
      stepFrames(bomber, p, h, DT);
      frames += 1;
    }

    expect(h.spawnProjectile.mock.calls.length).toBe(1);
    expect(frames).toBeGreaterThanOrEqual(154);
    const [kind, from, to] = h.spawnProjectile.mock.calls[0] as [
      string,
      { x: number; y: number },
      { x: number; y: number },
    ];
    expect(kind).toBe('enemy_mine');
    expect(from.x).toBeCloseTo(centerBefore.x, 5);
    expect(from.y).toBeCloseTo(centerBefore.y, 5);
    expect(to.x).toBeCloseTo(from.x, 5);
    expect(to.y).toBeCloseTo(from.y + 40, 5);
    expect(bomber.fireTimer).toBeCloseTo(2.6, 5);
  });

  it('geode flees away from the player', () => {
    const p = makePlayer({ x: 100 });
    const h = makeHarness();
    const geode = createEnemy(5, 'geode', new SeededRng(7), 1, { x: 200, y: ARENA_TOP + 40 });
    const startGap = Math.abs(geode.x - p.x);

    stepFrames(geode, p, h, 0.5);

    expect(geode.vx).toBeGreaterThan(0);
    expect(Math.abs(geode.x - p.x)).toBeGreaterThan(startGap);
  });

  it('leech runs to the nearest grounded shard and steals it', () => {
    const p = makePlayer({ x: 400 });
    const h = makeHarness();
    const leech = createEnemy(6, 'leech', new SeededRng(7), 1, {
      x: 100,
      y: FLOOR_Y - ENEMY_SPECS.leech.h,
    });
    const near = makeShard({ id: 11, x: 150, y: FLOOR_Y - 8 });
    const far = makeShard({ id: 12, x: 400, y: FLOOR_Y - 8 });
    const airborne = makeShard({ id: 13, x: 104, y: FLOOR_Y - 8, grounded: false });

    stepFrames(leech, p, h, 1.5, { shards: [far, airborne, near] });

    expect(h.stealShard).toHaveBeenCalled();
    expect(h.stealShard.mock.calls[0][0].id).toBe(11);
    expect(leech.stolenShards).toBeGreaterThanOrEqual(1);
    expect(h.dropStolen).not.toHaveBeenCalled();
  });

  it('leech flees the player when no grounded shard is in range', () => {
    const p = makePlayer({ x: 100 });
    const h = makeHarness();
    const leech = createEnemy(7, 'leech', new SeededRng(7), 1, {
      x: 200,
      y: FLOOR_Y - ENEMY_SPECS.leech.h,
    });
    const outOfRange = makeShard({ id: 21, x: 420, y: FLOOR_Y - 8 });

    stepFrames(leech, p, h, 0.5, { shards: [outOfRange] });

    expect(h.stealShard).not.toHaveBeenCalled();
    expect(leech.vx).toBeGreaterThan(0);
    expect(leech.stolenShards).toBe(0);
  });

  it('frozen enemies neither move nor fire nor advance timers', () => {
    const p = makePlayer();
    const h = makeHarness();
    const spire = createEnemy(8, 'spire', new SeededRng(7), 1, { x: 210, y: ARENA_TOP + 24 });
    spire.fireTimer = 0.2;
    const skitter = createEnemy(9, 'skitter', new SeededRng(7), 1, {
      x: 140,
      y: FLOOR_Y - ENEMY_SPECS.skitter.h,
    });
    skitter.aiTimer = 0.2;

    const spireSnap = { x: spire.x, y: spire.y, fireTimer: spire.fireTimer };
    const skitterSnap = { x: skitter.x, y: skitter.y, aiTimer: skitter.aiTimer };

    stepFrames(spire, p, h, 3, { frozen: true });
    stepFrames(skitter, p, h, 3, { frozen: true });

    expect(h.spawnProjectile).not.toHaveBeenCalled();
    expect(spire.x).toBe(spireSnap.x);
    expect(spire.y).toBe(spireSnap.y);
    expect(spire.fireTimer).toBe(spireSnap.fireTimer);
    expect(skitter.x).toBe(skitterSnap.x);
    expect(skitter.y).toBe(skitterSnap.y);
    expect(skitter.aiTimer).toBe(skitterSnap.aiTimer);
    expect(skitter.vy).toBe(0);
  });
});
