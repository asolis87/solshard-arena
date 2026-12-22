import { describe, expect, it, vi } from 'vitest';
import { AssetStore } from '../engine/assets';
import {
  ARENA_LEFT,
  ARENA_RIGHT,
  BASH_RADIUS,
  COMBO_DECAY_TIME,
  EMERGENCY_SPARK_DELAY,
  FLOOR_Y,
  MAX_LIVES,
  POWERUP_DURATION,
  STOMP_BOUNCE_VY,
  VIRTUAL_HEIGHT,
  VIRTUAL_WIDTH,
} from '../engine/constants';
import { SeededRng } from '../engine/math';
import type { InputSnapshot, PowerUpDrop, Shard } from '../engine/types';
import { RetroAudio } from './audio';
import { Game } from './game';
import { CHARACTERS } from './characters';
import { ACHIEVEMENTS, loadHighScores } from './storage';
import { WEAPONS } from './weapons';
import { ENEMY_SPECS, createBoss } from './enemies';
import { spawnShard } from './shards';
import { setGrounded } from './entities/player';
import { createEnemy as spawnEnemy } from './enemies';

const DT = 1 / 60;

function inp(over: Partial<InputSnapshot> & { downHeld?: boolean; moveY?: number } = {}): InputSnapshot {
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
  } as InputSnapshot;
}

function step(game: Game, frames: number, input: InputSnapshot = inp()): void {
  for (let i = 0; i < frames; i++) game.update(DT, input);
}

function makeGame(opts: { characterId?: 'kai' | 'vexa' | 'bram'; mode?: 'arcade' | 'endless'; seed?: number; storage?: Storage } = {}) {
  const audio = new RetroAudio();
  const assets = new AssetStore();
  const game = new Game({
    characterId: opts.characterId ?? 'kai',
    mode: opts.mode ?? 'arcade',
    audio,
    assets,
    seed: opts.seed ?? 42,
    storage: opts.storage,
  });
  return { game, audio, assets };
}

class MemoryStorage implements Storage {
  private map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }

  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

function makeAudioStub(tracks: string[]) {
  let muted = false;
  const audio = {
    unlock: vi.fn(),
    isMuted: vi.fn(() => muted),
    toggleMute: vi.fn(() => {
      muted = !muted;
      return muted;
    }),
    setTrack: vi.fn((track: string) => {
      tracks.push(track);
    }),
    stopMusic: vi.fn(),
    playShoot: vi.fn(),
    playDryClick: vi.fn(),
    playJump: vi.fn(),
    playStomp: vi.fn(),
    playBash: vi.fn(),
    playShardPickup: vi.fn(),
    playPowerUp: vi.fn(),
    playExplosion: vi.fn(),
    playHit: vi.fn(),
    playHurt: vi.fn(),
    playBossPhase: vi.fn(),
    playSecret: vi.fn(),
  };
  return audio;
}

function started(opts: { characterId?: 'kai' | 'vexa' | 'bram'; mode?: 'arcade' | 'endless' } = {}) {
  const ctx = makeGame(opts);
  ctx.game.start(opts.characterId ?? 'kai', opts.mode ?? 'arcade');
  return ctx;
}

/** Freeze wave director progression so isolated tests only exercise the requested system. */
function quiet(game: Game): void {
  game.director.finished = true;
  game.enemies = [];
  game.projectiles = [];
  game.beams = [];
  game.powerUps = [];
}

function syncWave(game: Game, wave: number): void {
  game.director.startWave(wave);
  game.update(DT, inp());
  game.director.finished = true;
  game.enemies = [];
  game.projectiles = [];
  game.beams = [];
  game.powerUps = [];
}

function makeCtx(): CanvasRenderingContext2D {
  const gradient = { addColorStop: vi.fn() };
  const ctx: Record<string, unknown> = {
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    font: '',
    textAlign: 'left',
    textBaseline: 'middle',
    lineWidth: 1,
    imageSmoothingEnabled: false,
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    drawImage: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    fillText: vi.fn(),
    createRadialGradient: vi.fn(() => gradient),
  };
  return ctx as unknown as CanvasRenderingContext2D;
}

function pushShardAt(
  game: Game,
  x: number,
  y: number,
  value = 1,
  superShard = false
): Shard {
  const shard = spawnShard(9000 + game.shards.length, x, y, 0, 0, value, superShard);
  game.shards.push(shard);
  return shard;
}

function playerCenter(game: Game) {
  return {
    x: game.player.x + game.player.w / 2,
    y: game.player.y + game.player.h / 2,
  };
}

function driveAndKill(game: Game, maxFrames: number, until: () => boolean): boolean {
  let bossWait = 0;
  for (let i = 0; i < maxFrames; i++) {
    if (until()) return true;
    game.player.invulnTimer = 999;
    game.update(DT, inp());
    if (game.boss) {
      if (bossWait === 0) bossWait = 1;
      else {
        game.damageBoss(99999);
        bossWait = 0;
      }
    } else {
      bossWait = 0;
    }
    for (const enemy of [...game.enemies]) {
      game.damageEnemy(enemy, 99999);
    }
  }
  return until();
}

describe('closed shard economy', () => {
  it('fires sunbolt, costs ammo, applies recoil, and dry-clicks at 0 ammo', () => {
    const { game, audio } = started();
    quiet(game);
    const shootSpy = vi.spyOn(audio, 'playShoot');
    const drySpy = vi.spyOn(audio, 'playDryClick');

    expect(game.player.ammo).toBe(CHARACTERS.kai.startAmmo);
    game.update(DT, inp({ fireHeld: true, firePressed: true, aimDir: { x: 1, y: 0 } }));

    expect(game.player.ammo).toBe(CHARACTERS.kai.startAmmo - WEAPONS.sunbolt.ammoCost);
    expect(game.projectiles.length).toBe(1);
    expect(game.projectiles[0].weapon).toBe('sunbolt');
    expect(game.projectiles[0].fromPlayer).toBe(true);
    expect(shootSpy).toHaveBeenCalledWith('sunbolt');
    expect(game.player.vx).toBeCloseTo(-WEAPONS.sunbolt.recoil, 5);
    expect(game.particles.length).toBeGreaterThan(0); // muzzle flash

    // Empty magazine: no shot, dry click
    game.projectiles = [];
    game.player.ammo = 0;
    game.player.fireCooldown = 0;
    game.update(DT, inp({ fireHeld: true, firePressed: true, aimDir: { x: 1, y: 0 } }));
    expect(game.player.ammo).toBe(0);
    expect(game.projectiles.length).toBe(0);
    expect(drySpy).toHaveBeenCalled();
  });

  it('spawns an emergency shard after the delay at 0 ammo and it restores ammo when collected', () => {
    const { game } = started();
    quiet(game);
    game.player.ammo = 0;
    game.emergencySparkTimer = 0;

    let spawnedFrame = -1;
    for (let i = 0; i < 220; i++) {
      game.update(DT, inp());
      if (game.shards.length > 0) {
        spawnedFrame = i;
        break;
      }
    }
    expect(spawnedFrame).toBeGreaterThanOrEqual(Math.floor((EMERGENCY_SPARK_DELAY - 0.1) / DT));
    expect(spawnedFrame).toBeLessThanOrEqual(Math.ceil((EMERGENCY_SPARK_DELAY + 0.2) / DT));
    expect(game.shards.length).toBe(1);
    const shardPos = { x: game.shards[0].x, y: game.shards[0].y };
    const pc = playerCenter(game);
    expect(Math.hypot(shardPos.x - pc.x, shardPos.y - pc.y)).toBeLessThan(80);

    // Collect it -> ammo restored (no softlock)
    for (let i = 0; i < 180 && game.player.ammo === 0; i++) {
      game.update(DT, inp());
    }
    expect(game.player.ammo).toBeGreaterThan(0);
  });

  it('scatter fires 5 pellets at cost 3; lance is instant beam; repeater rapid; mortar launches', () => {
    const { game, audio } = started();
    quiet(game);
    const shootSpy = vi.spyOn(audio, 'playShoot');

    // Scatter
    game.player.weapon = 'scatter';
    game.player.ammo = 10;
    game.update(DT, inp({ fireHeld: true, firePressed: true, aimDir: { x: 1, y: 0 } }));
    expect(game.player.ammo).toBe(7);
    expect(game.projectiles.length).toBe(5);
    const angles = game.projectiles
      .map((p) => (Math.atan2(p.vy, p.vx) * 180) / Math.PI)
      .sort((a, b) => a - b);
    expect(angles[0]).toBeCloseTo(-14, 1);
    expect(angles[2]).toBeCloseTo(0, 1);
    expect(angles[4]).toBeCloseTo(14, 1);

    // Lance
    game.projectiles = [];
    game.player.weapon = 'lance';
    game.player.ammo = 5;
    game.player.fireCooldown = 0;
    game.update(DT, inp({ fireHeld: true, firePressed: true, aimDir: { x: 1, y: 0 } }));
    expect(game.player.ammo).toBe(3);
    expect(game.projectiles.length).toBe(0);
    expect(game.beams.length).toBe(1);
    expect(shootSpy).toHaveBeenCalledWith('lance');

    // Repeater
    game.beams = [];
    game.player.weapon = 'repeater';
    game.player.ammo = 5;
    game.player.fireCooldown = 0;
    game.update(DT, inp({ fireHeld: true, firePressed: true, aimDir: { x: 1, y: 0 } }));
    expect(game.player.ammo).toBe(4);
    expect(game.projectiles.length).toBe(1);
    expect(game.player.fireCooldown).toBeCloseTo(WEAPONS.repeater.cooldown, 5);
    // cooldown blocks immediate second shot, then rapid fire resumes
    step(game, 7, inp({ fireHeld: true, aimDir: { x: 1, y: 0 } }));
    expect(game.projectiles.length).toBe(2);

    // Mortar
    game.projectiles = [];
    game.player.weapon = 'mortar';
    game.player.ammo = 10;
    game.player.fireCooldown = 0;
    game.update(DT, inp({ fireHeld: true, firePressed: true, aimDir: { x: 1, y: 0 } }));
    expect(game.player.ammo).toBe(6);
    expect(game.projectiles.length).toBe(1);
    expect(game.projectiles[0].explosiveRadius).toBe(46);
    expect(game.projectiles[0].gravity).toBeGreaterThan(0);
  });

  it('mortar explodes on impact: AoE damage, particles, shake, explosion audio, scorch', () => {
    const { game, audio } = started();
    quiet(game);
    const explosionSpy = vi.spyOn(audio, 'playExplosion');
    const enemy = spawnEnemy(950, 'brute', new SeededRng(5), 1, {
      x: game.player.x + 52,
      y: FLOOR_Y - ENEMY_SPECS.brute.h,
    });
    enemy.hp = 13;
    enemy.maxHp = 13;
    game.enemies.push(enemy);
    game.player.weapon = 'mortar';
    game.player.ammo = 10;

    game.update(DT, inp({ fireHeld: true, firePressed: true, aimDir: { x: 1, y: 1 } }));
    expect(game.projectiles.length).toBe(1);
    let maxShake = 0;
    for (let i = 0; i < 60 && game.scorches.length === 0; i++) {
      game.update(DT, inp());
      maxShake = Math.max(maxShake, game.shakeMagnitude);
    }
    expect(game.scorches.length).toBeGreaterThan(0);
    expect(game.particles.some((p) => p.persistOnFloor)).toBe(true);
    expect(explosionSpy).toHaveBeenCalled();
    expect(maxShake).toBeGreaterThan(0);
    expect(enemy.hp).toBeLessThan(13);
  });

  it('grants shard pickup ammo, combo, score, audio pitch, and decays combo back to 1', () => {
    const { game, audio } = started();
    quiet(game);
    const pickupSpy = vi.spyOn(audio, 'playShardPickup');
    game.player.ammo = 5;
    const pc = playerCenter(game);
    pushShardAt(game, pc.x, pc.y, 1, false);

    game.update(DT, inp());
    expect(game.shards.length).toBe(0);
    expect(game.player.ammo).toBe(6);
    expect(game.combo).toBe(2);
    expect(game.comboTimer).toBeCloseTo(COMBO_DECAY_TIME, 5);
    expect(game.score).toBe(Math.round(1 * 10 * 1.2));
    expect(pickupSpy).toHaveBeenCalledWith(2);
    expect(game.player.animState).toBe('collect');

    step(game, 240, inp());
    expect(game.combo).toBe(1);
    expect(game.comboTimer).toBe(0);
  });

  it('Vexa gets a collection speed surge on pickup', () => {
    const { game } = started({ characterId: 'vexa' });
    quiet(game);
    const pc = playerCenter(game);
    pushShardAt(game, pc.x, pc.y, 1, false);
    game.update(DT, inp());
    expect(game.player.collectSurgeTimer).toBeGreaterThan(1.1);
    expect(game.player.collectSurgeTimer).toBeLessThanOrEqual(1.2);

    game.update(DT, inp({ moveX: 1 }));
    expect(game.player.vx).toBeGreaterThan(CHARACTERS.vexa.moveSpeed);
  });

  it('Sky-Stomp damages stompable ground enemies, bounces, plays stomp, and grants +1 ammo at 0', () => {
    const { game, audio } = started();
    quiet(game);
    const stompSpy = vi.spyOn(audio, 'playStomp');
    const enemy = spawnEnemy(960, 'skitter', new SeededRng(5), 1, {
      x: game.player.x + 18,
      y: FLOOR_Y - ENEMY_SPECS.skitter.h,
    });
    enemy.hp = 3;
    enemy.maxHp = 3;
    enemy.vx = 0;
    enemy.aiTimer = 99;
    game.enemies.push(enemy);
    game.player.ammo = 0;
    game.player.x = enemy.x;
    game.player.y = enemy.y - game.player.h - 2;
    game.player.vy = 120;
    setGrounded(game.player, false);
    game.player.invulnTimer = 5;

    game.update(DT, inp({ jumpPressed: true, jumpHeld: true }));
    expect(stompSpy).toHaveBeenCalled();
    expect(game.player.vy).toBe(STOMP_BOUNCE_VY);
    expect(game.player.ammo).toBeGreaterThanOrEqual(1);
    expect(game.enemies.includes(enemy)).toBe(false); // 4 dmg killed 3 hp skitter
  });

  it('Solar Bash hits enemies within BASH_RADIUS for 3 dmg with knockback', () => {
    const { game, audio } = started();
    quiet(game);
    const bashSpy = vi.spyOn(audio, 'playBash');
    const near = spawnEnemy(970, 'beetle', new SeededRng(5), 1, {
      x: game.player.x + 20,
      y: FLOOR_Y - ENEMY_SPECS.beetle.h,
    });
    near.hp = 7;
    near.maxHp = 7;
    near.aiTimer = 99;
    const far = spawnEnemy(971, 'beetle', new SeededRng(5), 1, {
      x: game.player.x + 160,
      y: FLOOR_Y - ENEMY_SPECS.beetle.h,
    });
    far.hp = 7;
    far.maxHp = 7;
    far.aiTimer = 99;
    game.enemies.push(near, far);
    game.player.x = 200;
    game.player.y = FLOOR_Y - game.player.h;
    game.player.facing = 1;
    game.player.vx = 0;
    game.player.invulnTimer = 5;
    const nearStartX = near.x;

    game.update(DT, inp({ bashPressed: true }));
    expect(bashSpy).toHaveBeenCalled();
    expect(game.player.bashCooldown).toBeGreaterThan(0);
    expect(near.hp).toBe(4);
    expect(far.hp).toBe(7);
    expect(near.x).toBeGreaterThan(nearStartX + 10);
    expect(BASH_RADIUS).toBe(38);
  });
});

describe('arena mechanics and collisions', () => {
  it('oneway platforms land from above and drop through when holding down', () => {
    const { game } = started();
    syncWave(game, 2);
    const plat = game.arena.platforms.find((p) => p.kind === 'oneway')!;
    expect(plat).toBeDefined();

    game.player.x = plat.x + 10;
    game.player.y = plat.y - game.player.h - 6;
    game.player.vx = 0;
    game.player.vy = 0;
    setGrounded(game.player, false);

    step(game, 40, inp());
    expect(game.player.grounded).toBe(true);
    expect(game.player.y + game.player.h).toBeCloseTo(plat.y, 1);

    // Holding down drops through the oneway platform to the floor.
    for (let i = 0; i < 90; i++) game.update(DT, inp({ downHeld: true }));
    expect(game.player.y).toBeGreaterThan(plat.y);
    expect(game.player.y + game.player.h).toBeCloseTo(FLOOR_Y, 1);
    expect(game.player.grounded).toBe(true);
  });

  it('conveyor platforms push the player and resting shards horizontally', () => {
    const { game } = started();
    syncWave(game, 5);
    const conv = game.arena.platforms.find(
      (p) => p.kind === 'conveyor' && (p.conveyorSpeed ?? 0) > 0
    )!;
    expect(conv).toBeDefined();
    expect(conv.conveyorSpeed).toBeGreaterThan(0);

    game.player.x = conv.x + 20;
    game.player.y = conv.y - game.player.h;
    game.player.vx = 0;
    game.player.vy = 0;
    setGrounded(game.player, true);
    const startX = game.player.x;

    const shard = pushShardAt(game, conv.x + 150, FLOOR_Y, 1, false);
    shard.grounded = true;
    shard.vx = 0;
    shard.vy = 0;
    const shardStartX = shard.x;

    step(game, 30, inp());
    expect(game.player.x).toBeGreaterThan(startX + 20);
    expect(shard.x).toBeGreaterThan(shardStartX + 10);
  });

  it('ice arena friction slows horizontal drift compared to open ground', () => {
    const { game } = started();
    syncWave(game, 6);
    expect(game.arena.friction).toBeLessThan(1);
    game.player.x = 200;
    game.player.y = FLOOR_Y - game.player.h;
    setGrounded(game.player, true);
    game.player.vx = 120;
    game.player.vy = 0;

    step(game, 10, inp());
    expect(game.player.vx).toBeLessThan(120);
    expect(game.player.vx).toBeGreaterThan(0);
    expect(game.player.x).toBeGreaterThan(200);
  });

  it('pillars block the piercing lance beam and only enemies before the pillar are hit', () => {
    const { game } = started();
    syncWave(game, 2);
    const pillar = game.arena.platforms.find((p) => p.kind === 'pillar')!;
    expect(pillar).toBeDefined();

    game.player.x = 60;
    game.player.y = FLOOR_Y - game.player.h;
    game.player.vx = 0;
    game.player.vy = 0;
    setGrounded(game.player, true);
    game.player.invulnTimer = 5;
    game.player.weapon = 'lance';
    game.player.ammo = 5;
    game.player.fireCooldown = 0;

    const rng = new SeededRng(5);
    const before = spawnEnemy(900, 'beetle', rng, 1, { x: 80, y: 205 });
    before.hp = 7;
    before.maxHp = 7;
    before.aiTimer = 99;
    const behind = spawnEnemy(901, 'beetle', rng, 1, { x: 200, y: 205 });
    behind.hp = 7;
    behind.maxHp = 7;
    behind.aiTimer = 99;
    game.enemies.push(before, behind);

    game.update(DT, inp({ fireHeld: true, firePressed: true, aimDir: { x: 1, y: 0 } }));

    expect(game.beams.length).toBe(1);
    const beam = game.beams[0];
    expect(beam.x2).toBeLessThanOrEqual(pillar.x + 1);
    expect(beam.x2).toBeGreaterThanOrEqual(pillar.x - 1);
    expect(beam.x2).toBeLessThan(behind.x);
    expect(before.hp).toBeCloseTo(7 - WEAPONS.lance.damage, 5);
    expect(behind.hp).toBe(7);
  });

  it('pong barriers reflect player projectiles by flipping vy', () => {
    const { game } = started();
    syncWave(game, 4);
    const barrier = game.arena.platforms.find((p) => p.kind === 'barrier')!;
    expect(barrier).toBeDefined();

    game.projectiles.push({
      id: 777,
      fromPlayer: true,
      weapon: 'sunbolt',
      x: barrier.x - 6,
      y: barrier.y + 20,
      vx: 200,
      vy: 50,
      radius: 4,
      damage: 2,
      color: '#ffcf56',
      life: 2,
      pierce: 0,
      hitIds: [],
    });

    game.update(DT, inp());
    expect(game.projectiles.length).toBe(1);
    expect(game.projectiles[0].vy).toBeCloseTo(-50, 5);
  });

  it('darkness arena stores darkness and side teleport wraps player and shards', () => {
    const { game } = started();
    game.director.startWave(9);
    game.update(DT, inp());
    expect(game.arena.wave).toBe(9);
    expect(game.arena.darkness).toBeGreaterThan(0);
    expect(game.arena.sideTeleport).toBe(true);

    game.director.finished = true;
    game.enemies = [];
    game.projectiles = [];
    game.player.x = ARENA_LEFT;
    game.player.y = FLOOR_Y - game.player.h;
    setGrounded(game.player, true);
    game.player.invulnTimer = 5;

    game.update(DT, inp({ moveX: -1 }));
    expect(game.player.x).toBeGreaterThan(VIRTUAL_WIDTH / 2);

    const shard = pushShardAt(game, ARENA_RIGHT + 10, 200, 1, false);
    game.update(DT, inp());
    expect(shard.x).toBeLessThan(VIRTUAL_WIDTH / 2);
  });

  it('solid pillars block player horizontal movement from both sides', () => {
    const { game } = started();
    syncWave(game, 2);
    const pillar = game.arena.platforms.find((p) => p.kind === 'pillar')!;
    game.player.y = FLOOR_Y - game.player.h;
    game.player.vy = 0;
    setGrounded(game.player, true);

    game.player.x = pillar.x - game.player.w - 4;
    for (let i = 0; i < 20; i++) game.update(DT, inp({ moveX: 1 }));
    expect(game.player.x).toBeCloseTo(pillar.x - game.player.w, 1);

    game.player.x = pillar.x + pillar.w + 4;
    game.player.vx = 0;
    for (let i = 0; i < 20; i++) game.update(DT, inp({ moveX: -1 }));
    expect(game.player.x).toBeCloseTo(pillar.x + pillar.w, 1);
  });

  it('active hazards hurt the player while inactive hazards are safe', () => {
    const { game } = started();
    syncWave(game, 5);
    const hazard = game.arena.platforms.find((p) => p.kind === 'hazard')!;
    expect(hazard).toBeDefined();
    game.player.x = hazard.x + 10;
    game.player.y = FLOOR_Y - game.player.h;
    setGrounded(game.player, true);
    game.player.invulnTimer = 0;

    hazard.active = false;
    hazard.phaseTimer = 0; // updatePlatforms will keep it inactive for the first 1.6s
    game.update(DT, inp());
    expect(game.player.lives).toBe(3);

    hazard.active = true;
    hazard.phaseTimer = 2.0; // inside the active window
    game.update(DT, inp());
    expect(game.player.lives).toBe(2);
  });

  it('moving barriers and dynamic-core platforms bounce inside their bounds', () => {
    const { game } = started();
    syncWave(game, 4);
    const barrier = game.arena.platforms.find((p) => p.kind === 'barrier')!;
    barrier.y = (barrier.maxY ?? FLOOR_Y) - barrier.h - 0.5;
    barrier.vy = 64;
    game.update(DT, inp());
    expect(barrier.vy).toBeLessThan(0);

    syncWave(game, 10);
    const moving = game.arena.platforms.find((p) => p.kind === 'oneway' && p.vx)!;
    expect(moving).toBeDefined();
    moving.x = (moving.maxX ?? moving.x) - 0.5;
    moving.vx = 38;
    game.update(DT, inp());
    expect(moving.vx).toBeLessThan(0);
  });

  it('edge turrets damage the player with 1 life when their beam is firing', () => {
    const { game } = started();
    syncWave(game, 7);
    expect(game.director.turrets.length).toBe(2);
    const turret = game.director.turrets[0];
    turret.state = 'firing';
    turret.timer = 0;
    turret.y = FLOOR_Y - 20;
    game.player.x = 240;
    game.player.y = FLOOR_Y - game.player.h;
    setGrounded(game.player, true);
    game.player.invulnTimer = 0;
    game.update(DT, inp());
    expect(game.player.lives).toBe(2);
  });
});

describe('enemy contracts via driven frames', () => {
  it('skitter patrols and hops while remaining stompable', () => {
    const { game } = started();
    quiet(game);
    const skitter = spawnEnemy(980, 'skitter', new SeededRng(7), 1, {
      x: 100,
      y: FLOOR_Y - ENEMY_SPECS.skitter.h,
    });
    skitter.aiTimer = 0.05;
    game.enemies.push(skitter);
    game.player.x = 400;
    game.player.invulnTimer = 5;
    const startX = skitter.x;
    let minVy = 0;

    for (let i = 0; i < 40; i++) {
      game.update(DT, inp());
      minVy = Math.min(minVy, skitter.vy);
    }
    expect(skitter.stompable).toBe(true);
    expect(minVy).toBeLessThan(-100);
    expect(skitter.x).not.toBe(startX);
  });

  it('shield beetle survives a single sunbolt hit (multi-hit contract)', () => {
    const { game } = started();
    quiet(game);
    const beetle = spawnEnemy(981, 'beetle', new SeededRng(5), 1, {
      x: game.player.x + 110,
      y: FLOOR_Y - ENEMY_SPECS.beetle.h,
    });
    beetle.maxHp = 7;
    beetle.hp = 7;
    beetle.aiTimer = 99;
    game.enemies.push(beetle);
    game.player.invulnTimer = 5;
    game.player.weapon = 'sunbolt';
    game.player.ammo = 5;
    game.player.fireCooldown = 0;

    game.update(DT, inp({ fireHeld: true, firePressed: true, aimDir: { x: 1, y: 0 } }));
    for (let i = 0; i < 60 && beetle.hp === 7; i++) game.update(DT, inp());
    expect(beetle.hp).toBeCloseTo(5, 5);
    expect(game.enemies.includes(beetle)).toBe(true);
  });

  it('obsidian brute cannot be sky-stomped', () => {
    const { game } = started();
    quiet(game);
    const brute = spawnEnemy(982, 'brute', new SeededRng(5), 1, {
      x: game.player.x,
      y: FLOOR_Y - ENEMY_SPECS.brute.h,
    });
    brute.hp = 13;
    brute.maxHp = 13;
    brute.aiTimer = 99;
    brute.vx = 0;
    brute.chargeTelegraph = 0;
    brute.charging = false;
    game.enemies.push(brute);
    game.player.x = brute.x;
    game.player.y = brute.y - game.player.h - 2;
    game.player.vy = 120;
    setGrounded(game.player, false);
    game.player.invulnTimer = 5;

    game.update(DT, inp({ jumpPressed: true, jumpHeld: true }));
    expect(brute.hp).toBe(13);
    expect(game.player.vy).toBeGreaterThan(0);
  });

  it('shard leech steals a grounded shard and drops stolen shards on death', () => {
    const { game } = started();
    quiet(game);
    const leech = spawnEnemy(983, 'leech', new SeededRng(7), 1, {
      x: 100,
      y: FLOOR_Y - ENEMY_SPECS.leech.h,
    });
    leech.aiTimer = 99;
    game.enemies.push(leech);
    game.player.x = 400;
    game.player.invulnTimer = 5;
    const shard = pushShardAt(game, 132, FLOOR_Y - 8, 1, false);
    shard.grounded = true;
    shard.vx = 0;
    shard.vy = 0;
    shard.life = 8.5;

    for (let i = 0; i < 90 && leech.stolenShards === 0; i++) game.update(DT, inp());
    expect(leech.stolenShards).toBeGreaterThanOrEqual(1);
    expect(game.shards.length).toBe(0);

    game.damageEnemy(leech, 999);
    expect(game.shards.length).toBeGreaterThanOrEqual(4);
    expect(leech.stolenShards).toBe(0);
  });

  it('split prism spawns two faster 40%-hp children once', () => {
    const { game } = started();
    quiet(game);
    const prism = spawnEnemy(984, 'prism', new SeededRng(5), 1, {
      x: game.player.x + 120,
      y: game.player.y + game.player.h / 2 - 12,
    });
    prism.maxHp = 6;
    prism.hp = 1;
    prism.vx = 0;
    prism.aiTimer = 99;
    game.enemies.push(prism);
    game.player.invulnTimer = 5;
    game.player.weapon = 'sunbolt';
    game.player.ammo = 5;
    game.player.fireCooldown = 0;

    game.update(DT, inp({ fireHeld: true, firePressed: true, aimDir: { x: 1, y: 0 } }));
    for (let i = 0; i < 60 && game.enemies.length === 1; i++) game.update(DT, inp());
    expect(game.enemies.length).toBe(2);
    const children = [...game.enemies];
    for (const child of children) {
      expect(child.kind).toBe('prism');
      expect(child.maxHp).toBeCloseTo(2.4, 5);
      expect(child.hp).toBeCloseTo(2.4, 5);
      expect(Math.abs(child.vx)).toBeGreaterThan(ENEMY_SPECS.prism.speed);
    }

    game.damageEnemy(children[0], 9999);
    expect(game.enemies.length).toBe(1);
  });
});

describe('boss contracts', () => {
  it('quetzal enters phase 2 at <=50% hp and drops 3 shards on cadence', () => {
    const { game, audio } = started();
    quiet(game);
    const phaseSpy = vi.spyOn(audio, 'playBossPhase');
    const boss = createBoss(990, 'quetzal', 1);
    game.boss = boss;
    game.player.x = 40;
    game.player.y = FLOOR_Y - game.player.h;
    setGrounded(game.player, true);
    game.player.invulnTimer = 999;
    boss.hp = boss.maxHp * 0.45;
    boss.shardDropTimer = 0.05;

    game.update(DT, inp());
    expect(boss.phase).toBe(2);
    expect(game.bossPhaseCount).toBe(1);
    expect(phaseSpy).toHaveBeenCalled();

    step(game, 6, inp());
    expect(game.shards.length).toBeGreaterThanOrEqual(3);
    expect(boss.shardDropTimer).toBeGreaterThan(3);

    step(game, 216, inp());
    expect(game.shards.length).toBeGreaterThanOrEqual(6);
  });

  it('forge titan enrages on entering phase 2', () => {
    const { game, audio } = started();
    quiet(game);
    const phaseSpy = vi.spyOn(audio, 'playBossPhase');
    const titan = createBoss(991, 'titan', 1);
    game.boss = titan;
    game.player.invulnTimer = 999;
    titan.hp = titan.maxHp * 0.4;

    game.update(DT, inp());
    expect(titan.phase).toBe(2);
    expect(titan.enraged).toBe(true);
    expect(game.bossPhaseCount).toBe(1);
    expect(phaseSpy).toHaveBeenCalled();
  });

  it('eclipse sovereign runs 3 phases and fires onPhase callbacks', () => {
    const { game, audio } = started();
    quiet(game);
    const phaseSpy = vi.spyOn(audio, 'playBossPhase');
    const boss = createBoss(992, 'sovereign', 1);
    game.boss = boss;
    game.player.invulnTimer = 999;
    boss.hp = boss.maxHp * 0.6;

    game.update(DT, inp());
    expect(boss.phase).toBe(2);
    expect(game.bossPhaseCount).toBe(1);
    expect(game.enemies.length).toBe(2);
    expect(game.beams.length).toBeGreaterThan(0);

    boss.hp = boss.maxHp * 0.3;
    game.update(DT, inp());
    expect(boss.phase).toBe(3);
    expect(boss.enraged).toBe(true);
    expect(game.bossPhaseCount).toBe(2);
    expect(phaseSpy).toHaveBeenCalledTimes(2);
  });
});

describe('wave progression and screens', () => {
  it('clears wave 1 and advances to wave 2', () => {
    const { game } = started();
    const reached = driveAndKill(game, 4000, () => game.director.wave === 2 && game.arena.wave === 2);
    expect(reached).toBe(true);
    expect(game.screenMode).toBe('playing');
    expect(game.arena.name).toBe('SUNKEN AQUEDUCT');
  });

  it('reaches victory after defeating the wave 10 boss in arcade mode', () => {
    const { game, audio } = started();
    const trackSpy = vi.spyOn(audio, 'setTrack');
    game.director.startWave(10);
    game.update(DT, inp());
    const reached = driveAndKill(game, 4000, () => game.screenMode === 'victory');
    expect(reached).toBe(true);
    expect(trackSpy).toHaveBeenCalledWith('victory');
  });

  it('endless mode continues to wave 11 with endless composition after wave 10', () => {
    const { game } = started({ mode: 'endless' });
    game.director.startWave(10);
    game.update(DT, inp());
    const reached = driveAndKill(game, 4000, () => game.director.wave === 11);
    expect(reached).toBe(true);
    expect(game.screenMode).toBe('playing');
    expect(game.arena.wave).toBe(11);
    expect(game.arena.name).toBe('SUNLIT DUNES');
    expect(game.director.queue.length).toBe(12);
    expect(game.director.queue[4]).toBe('geode');

    game.update(DT, inp());
    expect(game.enemies.length).toBeGreaterThan(0);
  });

  it('transitions title -> select -> playing -> paused -> playing -> gameover -> title', () => {
    const { game, audio } = makeGame();
    const muteSpy = vi.spyOn(audio, 'toggleMute');
    expect(game.screenMode).toBe('title');

    game.update(DT, inp({ mutePressed: true }));
    expect(muteSpy).toHaveBeenCalled();

    game.update(DT, inp({ confirmPressed: true }));
    expect(game.screenMode).toBe('select');
    game.update(DT, inp({ confirmPressed: true }));
    expect(game.screenMode).toBe('playing');

    game.update(DT, inp({ pausePressed: true }));
    expect(game.screenMode).toBe('paused');
    game.update(DT, inp({ pausePressed: true }));
    expect(game.screenMode).toBe('playing');

    game.player.shield = false;
    for (let i = 0; i < 3; i++) {
      game.player.invulnTimer = 0;
      game.hurtPlayer(1);
    }
    expect(game.player.lives).toBe(0);
    expect(game.screenMode).toBe('gameover');

    game.update(DT, inp({ confirmPressed: true }));
    expect(game.screenMode).toBe('title');
  });
});

describe('power-ups and game feel', () => {
  it('drops the scheduled wave power-up after 40% kills and applies its effect on pickup', () => {
    const { game, audio } = started();
    syncWave(game, 4);
    const pickupSpy = vi.spyOn(audio, 'playPowerUp');

    for (let i = 0; i < 4; i++) {
      const e = spawnEnemy(700 + i, 'skitter', new SeededRng(i + 1), 1, {
        x: 100 + i * 30,
        y: FLOOR_Y - ENEMY_SPECS.skitter.h,
      });
      e.hp = 1;
      game.enemies.push(e);
      game.damageEnemy(e, 5);
    }
    expect(game.powerUps.length).toBe(1);
    expect(game.powerUps[0].kind).toBe('speed');

    const drop = game.powerUps[0];
    const pc = playerCenter(game);
    drop.x = pc.x;
    drop.y = pc.y;
    drop.vy = 0;
    step(game, 4, inp());
    expect(game.powerUps.length).toBe(0);
    expect(game.player.speedBoostTimer).toBeGreaterThan(POWERUP_DURATION.speed - 0.1);
    expect(pickupSpy).toHaveBeenCalled();
  });

  it('aegis sets shield on Kai and grants +1 life (capped) on Bram', () => {
    const { game } = started({ characterId: 'kai' });
    quiet(game);
    game.player.shield = false;
    const pc = playerCenter(game);
    const drop: PowerUpDrop = {
      id: 500,
      kind: 'aegis',
      x: pc.x,
      y: pc.y,
      vy: 0,
      life: 5,
      bobPhase: 0,
    };
    game.powerUps.push(drop);
    game.update(DT, inp());
    expect(game.player.shield).toBe(true);

    const { game: game2 } = started({ characterId: 'bram' });
    quiet(game2);
    expect(game2.player.shield).toBe(true);
    game2.player.lives = MAX_LIVES;
    const pc2 = playerCenter(game2);
    game2.powerUps.push({ id: 501, kind: 'aegis', x: pc2.x, y: pc2.y, vy: 0, life: 5, bobPhase: 0 });
    game2.update(DT, inp());
    expect(game2.player.lives).toBe(MAX_LIVES);
    game2.player.lives = 3;
    game2.powerUps.push({ id: 502, kind: 'aegis', x: pc2.x, y: pc2.y, vy: 0, life: 5, bobPhase: 0 });
    game2.update(DT, inp());
    expect(game2.player.lives).toBe(4);
  });

  it('magnet and freeze power-ups set their timers for the configured duration', () => {
    const { game } = started();
    quiet(game);
    const pc = playerCenter(game);
    game.powerUps.push({ id: 600, kind: 'magnet', x: pc.x, y: pc.y, vy: 0, life: 5, bobPhase: 0 });
    game.powerUps.push({ id: 601, kind: 'freeze', x: pc.x, y: pc.y, vy: 0, life: 5, bobPhase: 0 });
    game.update(DT, inp());
    expect(game.player.magnetTimer).toBeGreaterThan(POWERUP_DURATION.magnet - 0.1);
    expect(game.freezeTimer).toBeGreaterThan(POWERUP_DURATION.freeze - 0.1);
  });

  it('hitstop freezes simulation while render continues, and screenshake decays', () => {
    const { game } = started();
    quiet(game);
    const enemy = spawnEnemy(995, 'skitter', new SeededRng(1), 1, {
      x: 300,
      y: FLOOR_Y - ENEMY_SPECS.skitter.h,
    });
    enemy.hp = 1;
    game.enemies.push(enemy);
    game.damageEnemy(enemy, 5);
    expect(game.hitstopTimer).toBeGreaterThan(0);

    const xBefore = game.player.x;
    game.update(DT, inp({ moveX: 1 }));
    expect(game.player.x).toBe(xBefore);
    expect(() => game.render(makeCtx())).not.toThrow();

    step(game, 10, inp());
    game.shakeMagnitude = 8;
    step(game, 40, inp());
    expect(game.shakeMagnitude).toBe(0);
  });

  it('renders every screen without sprites (colored shape fallback, never crashes)', () => {
    const { game } = started();
    quiet(game);
    const ctx = makeCtx();
    const screens = [
      'title', 'select', 'controls', 'playing', 'paused', 'scores', 'gameover', 'victory',
    ] as const;
    for (const s of screens) {
      game.setScreen(s);
      expect(() => game.render(ctx)).not.toThrow();
    }
    // Darkness vignette path (wave 9)
    game.director.startWave(9);
    game.update(DT, inp());
    game.setScreen('playing');
    expect(() => game.render(makeCtx())).not.toThrow();
    expect(VIRTUAL_HEIGHT).toBe(270);
  });
});

describe('SOLSHARD S8/S9/S10 completion', () => {
  it('unlocks first_blood on the first kill and persists it to storage', () => {
    const storage = new MemoryStorage();
    const { game, audio } = started();
    const g = new Game({
      characterId: 'kai',
      mode: 'arcade',
      audio,
      assets: game.assets,
      seed: 42,
      storage,
    });
    g.start('kai', 'arcade');
    quiet(g);
    const powerSpy = vi.spyOn(audio, 'playPowerUp');
    expect(g.unlocked.has('first_blood')).toBe(false);

    const enemy = spawnEnemy(1200, 'skitter', new SeededRng(3), 1, {
      x: 120,
      y: FLOOR_Y - ENEMY_SPECS.skitter.h,
    });
    enemy.hp = 1;
    g.enemies.push(enemy);
    g.damageEnemy(enemy, 5);

    expect(g.unlocked.has('first_blood')).toBe(true);
    expect(powerSpy).toHaveBeenCalled();
    expect(
      g.floatingTexts.some((ft) => ft.text === `ACHIEVEMENT UNLOCKED: ${ACHIEVEMENTS.first_blood.title}`)
    ).toBe(true);
    const stored = JSON.parse(storage.getItem('solshard_achievements_v1') ?? '[]');
    expect(stored).toContain('first_blood');
  });

  it('unlocks combo_25 when the shard combo reaches 25', () => {
    const storage = new MemoryStorage();
    const { game, audio } = makeGame({ storage });
    game.start('kai', 'arcade');
    quiet(game);
    game.combo = 24;
    game.player.ammo = 1;
    const pc = playerCenter(game);
    pushShardAt(game, pc.x, pc.y, 1, false);
    game.update(DT, inp());
    expect(game.combo).toBe(25);
    expect(game.unlocked.has('combo_25')).toBe(true);
    expect(audio.isMuted()).toBe(false);
  });

  it('unlocks golden_gentleman through triggerSecret and plays the secret jingle', () => {
    const storage = new MemoryStorage();
    const { game, audio } = makeGame({ storage });
    const secretSpy = vi.spyOn(audio, 'playSecret');
    const powerSpy = vi.spyOn(audio, 'playPowerUp');

    game.triggerSecret();
    expect(secretSpy).toHaveBeenCalled();
    expect(game.unlocked.has('golden_gentleman')).toBe(true);
    expect(powerSpy).toHaveBeenCalled();
    expect(
      game.floatingTexts.some(
        (ft) => ft.text === `ACHIEVEMENT UNLOCKED: ${ACHIEVEMENTS.golden_gentleman.title}`
      )
    ).toBe(true);
    expect(storage.getItem('solshard_achievements_v1') ?? '').toContain('golden_gentleman');
  });

  it('unlocks wave-clear achievements only when their conditions hold', () => {
    const storage = new MemoryStorage();
    const { game } = makeGame({ storage });
    game.start('kai', 'arcade');
    const reached = driveAndKill(game, 2500, () => game.director.wave === 2);
    expect(reached).toBe(true);
    expect(game.unlocked.has('trigger_discipline')).toBe(true);
    expect(game.unlocked.has('untouchable')).toBe(true);

    const storage2 = new MemoryStorage();
    const { game: g2 } = makeGame({ storage: storage2 });
    g2.start('kai', 'arcade');
    g2.player.ammo = 0;
    g2.update(DT, inp());
    g2.player.ammo = 5;
    const reached2 = driveAndKill(g2, 2500, () => g2.director.wave === 2);
    expect(reached2).toBe(true);
    expect(g2.unlocked.has('untouchable')).toBe(true);
    expect(g2.unlocked.has('trigger_discipline')).toBe(false);
  });

  it('unlocks air_superiority after three Sky-Stomps in one run', () => {
    const storage = new MemoryStorage();
    const { game } = makeGame({ storage });
    game.start('kai', 'arcade');
    quiet(game);

    for (let i = 0; i < 3; i++) {
      const enemy = spawnEnemy(1300 + i, 'skitter', new SeededRng(i + 1), 1, {
        x: game.player.x + 18,
        y: FLOOR_Y - ENEMY_SPECS.skitter.h,
      });
      enemy.hp = 3;
      enemy.maxHp = 3;
      enemy.vx = 0;
      enemy.aiTimer = 99;
      game.enemies.push(enemy);
      game.player.x = enemy.x;
      game.player.y = enemy.y - game.player.h - 2;
      game.player.vy = 120;
      setGrounded(game.player, false);
      game.player.invulnTimer = 5;
      game.update(DT, inp({ jumpPressed: true, jumpHeld: true }));
      if (i < 2) expect(game.unlocked.has('air_superiority')).toBe(false);
      // Let the stomp hitstop expire before the next aerial stomp.
      step(game, 4, inp());
    }
    expect(game.unlocked.has('air_superiority')).toBe(true);
  });

  it('cycles initials, changes slot, and saves the high score exactly once on gameover', () => {
    const storage = new MemoryStorage();
    const { game } = makeGame({ storage });
    game.start('vexa', 'arcade');
    quiet(game);
    game.score = 4321;
    game.player.shield = false;
    for (let i = 0; i < 3; i++) {
      game.player.invulnTimer = 0;
      game.hurtPlayer(1);
    }
    expect(game.screenMode).toBe('gameover');

    game.update(DT, inp({ confirmPressed: true }));
    expect(game.screenMode).toBe('scores');
    expect(game.initialsEntry).toBe(true);
    expect(game.initialsSlots).toEqual(['A', 'A', 'A']);

    // Cycle slot 0 down twice: A -> B -> C
    game.update(DT, inp({ moveY: 1 }));
    expect(game.initialsSlots[0]).toBe('B');
    game.update(DT, inp());
    game.update(DT, inp({ moveY: 1 }));
    expect(game.initialsSlots[0]).toBe('C');

    // Move to slot 1 and cycle A -> B
    game.update(DT, inp());
    game.update(DT, inp({ moveX: 1 }));
    expect(game.initialsIndex).toBe(1);
    game.update(DT, inp());
    game.update(DT, inp({ moveY: 1 }));
    expect(game.initialsSlots).toEqual(['C', 'B', 'A']);

    // Confirm advances from slot 1 to slot 2, then saves.
    game.update(DT, inp({ confirmPressed: true }));
    expect(game.initialsIndex).toBe(2);
    expect(game.initialsEntry).toBe(true);
    game.update(DT, inp({ confirmPressed: true }));
    expect(game.initialsEntry).toBe(false);

    const saved = loadHighScores(storage);
    expect(saved).toHaveLength(1);
    expect(saved[0].initials).toBe('CBA');
    expect(saved[0].character).toBe('vexa');
    expect(saved[0].score).toBe(4321);
    expect(saved[0].mode).toBe('arcade');
    expect(saved[0].wave).toBe(1);
    expect(typeof saved[0].date).toBe('string');

    // Leaving scores never saves a duplicate.
    game.update(DT, inp({ confirmPressed: true }));
    expect(game.screenMode).toBe('title');
    expect(loadHighScores(storage)).toHaveLength(1);
  });

  it('wraps initials A-Z and cycles slots with left/right', () => {
    const storage = new MemoryStorage();
    const { game } = makeGame({ storage });
    game.start('kai', 'arcade');
    quiet(game);
    game.score = 900;
    game.player.shield = false;
    game.player.invulnTimer = 0;
    game.hurtPlayer(5);
    game.update(DT, inp({ confirmPressed: true }));
    expect(game.screenMode).toBe('scores');

    game.update(DT, inp({ moveY: -1 }));
    expect(game.initialsSlots[0]).toBe('Z');
    game.update(DT, inp());
    game.update(DT, inp({ moveY: 1 }));
    expect(game.initialsSlots[0]).toBe('A');
    game.update(DT, inp());
    game.update(DT, inp({ moveX: -1 }));
    expect(game.initialsIndex).toBe(2);
  });

  it('navigates the pause menu and reaches controls, scores, quit, and resume', () => {
    const { game } = started();
    game.update(DT, inp({ pausePressed: true }));
    expect(game.screenMode).toBe('paused');
    expect(game.pausedIndex).toBe(0);
    game.update(DT, inp({ confirmPressed: true }));
    expect(game.screenMode).toBe('playing');

    game.update(DT, inp({ pausePressed: true }));
    expect(game.screenMode).toBe('paused');
    expect(game.pausedIndex).toBe(0);
    game.update(DT, inp({ moveY: 1 }));
    expect(game.pausedIndex).toBe(1);
    game.update(DT, inp());
    game.update(DT, inp({ confirmPressed: true }));
    expect(game.screenMode).toBe('controls');
    expect(game.controlsReturn).toBe('paused');
    game.update(DT, inp({ backPressed: true }));
    expect(game.screenMode).toBe('paused');

    game.update(DT, inp({ moveY: 1 }));
    expect(game.pausedIndex).toBe(2);
    game.update(DT, inp());
    game.update(DT, inp({ confirmPressed: true }));
    expect(game.screenMode).toBe('scores');
    game.update(DT, inp({ backPressed: true }));
    expect(game.screenMode).toBe('paused');

    game.update(DT, inp({ moveY: 1 }));
    expect(game.pausedIndex).toBe(3);
    game.update(DT, inp());
    game.update(DT, inp({ confirmPressed: true }));
    expect(game.screenMode).toBe('title');
  });

  it('records music track changes for title, arena, boss, gameover, and victory with a stub audio recorder', () => {
    const tracks: string[] = [];
    const audio = makeAudioStub(tracks);
    const assets = new AssetStore();
    const game = new Game({
      characterId: 'kai',
      mode: 'arcade',
      audio: audio as unknown as RetroAudio,
      assets,
      seed: 42,
      storage: new MemoryStorage(),
    });
    expect(tracks).toContain('title');

    game.update(DT, inp({ confirmPressed: true }));
    expect(game.screenMode).toBe('select');
    expect(audio.unlock).toHaveBeenCalled();
    game.update(DT, inp({ confirmPressed: true }));
    expect(game.screenMode).toBe('playing');
    expect(tracks[tracks.length - 1]).toBe('arena');

    // Wave 3 spawns a boss -> boss track, boss death -> back to arena.
    game.director.startWave(3);
    let sawBoss = false;
    for (let i = 0; i < 900 && !sawBoss; i++) {
      game.player.invulnTimer = 999;
      game.update(DT, inp());
      if (game.boss) {
        sawBoss = true;
        break;
      }
      for (const enemy of [...game.enemies]) game.damageEnemy(enemy, 99999);
      if (game.boss) sawBoss = true;
    }
    expect(sawBoss).toBe(true);
    expect(tracks).toContain('boss');
    game.damageBoss(99999);
    expect(tracks[tracks.length - 1]).toBe('arena');

    // Wave 10 boss kill -> victory track + arcade_champion achievement.
    game.director.startWave(10);
    game.update(DT, inp());
    const won = driveAndKill(game, 4000, () => game.screenMode === 'victory');
    expect(won).toBe(true);
    expect(tracks).toContain('victory');
    expect(game.unlocked.has('boss_breaker')).toBe(true);
    expect(game.unlocked.has('arcade_champion')).toBe(true);

    // Game over track on another run.
    const tracks2: string[] = [];
    const audio2 = makeAudioStub(tracks2);
    const g2 = new Game({
      characterId: 'kai',
      mode: 'arcade',
      audio: audio2 as unknown as RetroAudio,
      assets: new AssetStore(),
      seed: 42,
      storage: new MemoryStorage(),
    });
    g2.start('kai', 'arcade');
    quiet(g2);
    g2.player.shield = false;
    for (let i = 0; i < 3; i++) {
      g2.player.invulnTimer = 0;
      g2.hurtPlayer(1);
    }
    expect(g2.screenMode).toBe('gameover');
    expect(tracks2).toContain('gameover');
  });
});
