import { ARENA_LEFT, ARENA_RIGHT, ARENA_TOP, FLOOR_Y, VIRTUAL_WIDTH } from '../engine/constants';
import type { Boss, BossKind, Enemy, EnemyKind } from '../engine/types';
import type { SeededRng } from '../engine/math';

export interface EnemySpec {
  kind: EnemyKind;
  name: string;
  w: number;
  h: number;
  hp: number;
  speed: number;
  airborne: boolean;
  stompable: boolean;
  scoreValue: number;
  shardDrops: number;
  spriteKey: string;
}

export const ENEMY_SPECS: Record<EnemyKind, EnemySpec> = {
  skitter: {
    kind: 'skitter',
    name: 'Skitter Drone',
    w: 20,
    h: 18,
    hp: 3,
    speed: 62,
    airborne: false,
    stompable: true,
    scoreValue: 100,
    shardDrops: 2,
    spriteKey: 'enemy_skitter',
  },
  beetle: {
    kind: 'beetle',
    name: 'Shield Beetle',
    w: 24,
    h: 22,
    hp: 7,
    speed: 44,
    airborne: false,
    stompable: true,
    scoreValue: 220,
    shardDrops: 4,
    spriteKey: 'enemy_beetle',
  },
  brute: {
    kind: 'brute',
    name: 'Obsidian Brute',
    w: 30,
    h: 32,
    hp: 13,
    speed: 48,
    airborne: false,
    stompable: false,
    scoreValue: 350,
    shardDrops: 6,
    spriteKey: 'enemy_brute',
  },
  wisp: {
    kind: 'wisp',
    name: 'Swoop Wisp',
    w: 20,
    h: 18,
    hp: 2.5,
    speed: 74,
    airborne: true,
    stompable: false,
    scoreValue: 120,
    shardDrops: 2,
    spriteKey: 'enemy_wisp',
  },
  spire: {
    kind: 'spire',
    name: 'Spire Flyer',
    w: 22,
    h: 22,
    hp: 5,
    speed: 46,
    airborne: true,
    stompable: false,
    scoreValue: 200,
    shardDrops: 3,
    spriteKey: 'enemy_spire',
  },
  bomber: {
    kind: 'bomber',
    name: 'Cinder Bomber',
    w: 22,
    h: 24,
    hp: 5.5,
    speed: 58,
    airborne: true,
    stompable: false,
    scoreValue: 240,
    shardDrops: 3,
    spriteKey: 'enemy_bomber',
  },
  geode: {
    kind: 'geode',
    name: 'Pinata Geode',
    w: 22,
    h: 22,
    hp: 4,
    speed: 88,
    airborne: true,
    stompable: false,
    scoreValue: 400,
    shardDrops: 8,
    spriteKey: 'enemy_geode',
  },
  leech: {
    kind: 'leech',
    name: 'Shard Leech',
    w: 22,
    h: 24,
    hp: 4,
    speed: 92,
    airborne: false,
    stompable: true,
    scoreValue: 260,
    shardDrops: 3,
    spriteKey: 'enemy_leech',
  },
  prism: {
    kind: 'prism',
    name: 'Split Prism',
    w: 22,
    h: 24,
    hp: 6,
    speed: 52,
    airborne: true,
    stompable: false,
    scoreValue: 280,
    shardDrops: 4,
    spriteKey: 'enemy_prism',
  },
};

export function createEnemy(
  id: number,
  kind: EnemyKind,
  rng: SeededRng,
  waveScale = 1,
  posOverride?: { x: number; y: number }
): Enemy {
  const spec = ENEMY_SPECS[kind];
  const fromLeft = rng.next() < 0.5;
  let x = posOverride?.x ?? (fromLeft ? ARENA_LEFT + 6 : ARENA_RIGHT - spec.w - 6);
  let y = posOverride?.y ?? (spec.airborne ? ARENA_TOP + rng.range(8, 34) : FLOOR_Y - spec.h);

  if (spec.airborne && !posOverride) {
    x = rng.range(ARENA_LEFT + 28, ARENA_RIGHT - spec.w - 28);
  }

  const maxHp = Math.max(2, Math.round(spec.hp * waveScale * 10) / 10);
  return {
    id,
    kind,
    x,
    y,
    w: spec.w,
    h: spec.h,
    vx: fromLeft ? spec.speed : -spec.speed,
    vy: 0,
    hp: maxHp,
    maxHp,
    facing: fromLeft ? 1 : -1,
    airborne: spec.airborne,
    stompable: spec.stompable,
    scoreValue: spec.scoreValue,
    shardDrops: spec.shardDrops,
    stolenShards: 0,
    aiTimer: rng.range(0.2, 1.4),
    fireTimer: rng.range(1.4, 2.8),
    hitFlash: 0,
    phaseOffset: rng.range(0, Math.PI * 2),
  };
}

export function createBoss(id: number, kind: BossKind, waveScale = 1): Boss {
  const defs: Record<BossKind, { name: string; hp: number; w: number; h: number }> = {
    quetzal: { name: 'QUETZAL-VEX', hp: 78, w: 72, h: 60 },
    titan: { name: 'FORGE TITAN', hp: 118, w: 76, h: 68 },
    sovereign: { name: 'ECLIPSE SOVEREIGN', hp: 165, w: 78, h: 72 },
  };
  const d = defs[kind];
  const maxHp = Math.round(d.hp * waveScale);
  return {
    id,
    kind,
    name: d.name,
    x: VIRTUAL_WIDTH / 2 - d.w / 2,
    y: kind === 'titan' ? FLOOR_Y - d.h : ARENA_TOP + 22,
    w: d.w,
    h: d.h,
    vx: 0,
    vy: 0,
    hp: maxHp,
    maxHp,
    phase: 1,
    aiTimer: 0,
    attackTimer: 1.6,
    shardDropTimer: 3.2,
    telegraphTimer: 0,
    targetX: VIRTUAL_WIDTH / 2 - d.w / 2,
    targetY: kind === 'titan' ? FLOOR_Y - d.h : ARENA_TOP + 26,
    hitFlash: 0,
    enraged: false,
  };
}

const WAVE_COMPOSITIONS: EnemyKind[][] = [
  // Wave 1: Desert intro (ground + air + 1 geode)
  ['skitter', 'wisp', 'skitter', 'wisp', 'skitter', 'geode', 'wisp', 'skitter'],
  // Wave 2: Aqueduct ruins (beetle + spire introduced)
  ['skitter', 'beetle', 'wisp', 'spire', 'skitter', 'beetle', 'geode', 'wisp', 'spire'],
  // Wave 3: Canopy + Quetzal-Vex Boss (escort wave then boss)
  ['wisp', 'skitter', 'leech', 'spire', 'geode', 'wisp'],
  // Wave 4: Prism Conduit (leech + prism + pong barriers)
  ['wisp', 'leech', 'prism', 'beetle', 'spire', 'leech', 'geode', 'prism', 'skitter', 'wisp'],
  // Wave 5: Alchemy Kiln (bomber + conveyors)
  ['skitter', 'bomber', 'leech', 'beetle', 'bomber', 'geode', 'spire', 'leech', 'prism', 'skitter'],
  // Wave 6: Frost Observatory (brute + slippery ice)
  ['skitter', 'brute', 'wisp', 'leech', 'bomber', 'beetle', 'geode', 'brute', 'spire', 'wisp'],
  // Wave 7: Brass Foundry + Forge Titan Boss
  ['beetle', 'bomber', 'leech', 'spire', 'geode', 'brute'],
  // Wave 8: Astral Temple (low-grav chaos: prism + bomber + wisp + brute)
  ['prism', 'wisp', 'bomber', 'leech', 'brute', 'geode', 'prism', 'spire', 'beetle', 'wisp', 'bomber'],
  // Wave 9: Eclipse Deck (darkness + teleport: full roster)
  ['leech', 'spire', 'brute', 'prism', 'bomber', 'geode', 'beetle', 'leech', 'wisp', 'brute', 'spire', 'prism'],
  // Wave 10: Obsidian Core + 3-phase Eclipse Sovereign Final Boss
  ['prism', 'leech', 'brute', 'bomber', 'geode', 'spire', 'beetle'],
];

export function buildWaveQueue(wave: number, rng: SeededRng): EnemyKind[] {
  if (wave <= WAVE_COMPOSITIONS.length) {
    return [...WAVE_COMPOSITIONS[wave - 1]];
  }
  const allKinds: EnemyKind[] = [
    'skitter',
    'beetle',
    'brute',
    'wisp',
    'spire',
    'bomber',
    'geode',
    'leech',
    'prism',
  ];
  const count = Math.min(20, 10 + (wave - 10) * 2);
  const list: EnemyKind[] = [];
  for (let i = 0; i < count; i++) {
    list.push(i % 5 === 4 ? 'geode' : rng.pick(allKinds));
  }
  return list;
}
