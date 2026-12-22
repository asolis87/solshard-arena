import {
  ARENA_LEFT,
  ARENA_RIGHT,
  ARENA_TOP,
  DEFAULT_GRAVITY,
  FLOOR_Y,
} from '../../engine/constants';
import { clamp } from '../../engine/math';
import type { SeededRng } from '../../engine/math';
import type { ArenaConfig, Enemy, Player, Shard, Vec2 } from '../../engine/types';
import { ENEMY_SPECS } from '../enemies';

export type EnemyProjectileSpawner = (
  kind: 'enemy_orb' | 'enemy_mine',
  from: Vec2,
  to: Vec2
) => void;

const LEECH_SEEK_RADIUS = 160;
const LEECH_STEAL_DISTANCE = 14;

function centerOf(box: { x: number; y: number; w: number; h: number }): Vec2 {
  return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
}

/**
 * Deterministic per-frame AI for regular enemies.
 *
 * `_arena`, `_rng` and `_dropStolen` are part of the agreed signature: arena/rng are
 * reserved for callers and `dropStolen` is explicitly owned by the caller (a leech's
 * stolen shards are dropped on death, never here).
 */
export function updateEnemy(
  e: Enemy,
  p: Player,
  dt: number,
  _arena: ArenaConfig,
  shards: Shard[],
  frozen: boolean,
  _rng: SeededRng,
  spawnProjectile: EnemyProjectileSpawner,
  stealShard: (s: Shard) => void,
  _dropStolen: (e: Enemy) => void
): void {
  if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
  if (frozen) return;

  const spec = ENEMY_SPECS[e.kind];
  const speed = spec.speed;
  const ec = centerOf(e);
  const pc = centerOf(p);
  const dirX: 1 | -1 = pc.x >= ec.x ? 1 : -1;
  const grounded = e.y + e.h >= FLOOR_Y - 0.001;

  switch (e.kind) {
    case 'skitter': {
      e.vx = e.facing * speed;
      e.aiTimer -= dt;
      if (e.aiTimer <= 0 && grounded) {
        e.vy = -180;
        e.aiTimer = 1.8;
      }
      break;
    }
    case 'beetle': {
      e.vx = e.facing * speed * 0.7;
      break;
    }
    case 'brute': {
      if ((e.chargeTelegraph ?? 0) > 0) {
        e.chargeTelegraph = Math.max(0, (e.chargeTelegraph ?? 0) - dt);
        e.vx = 0;
        if (e.chargeTelegraph === 0) {
          e.charging = true;
          e.facing = dirX;
          e.aiTimer = 0.9;
        }
      } else if (e.charging) {
        e.vx = e.facing * speed * 2.2;
        e.aiTimer -= dt;
        if (e.aiTimer <= 0) {
          e.charging = false;
          e.vx = 0;
          e.aiTimer = 2.6;
        }
      } else {
        e.vx = 0;
        e.aiTimer -= dt;
        if (e.aiTimer <= 0) e.chargeTelegraph = 0.5;
      }
      break;
    }
    case 'wisp': {
      e.phaseOffset += dt * 2;
      e.facing = dirX;
      e.vx = dirX * speed;
      let vy = Math.sin(e.phaseOffset) * 46;
      if (e.y < p.y - 120) vy += 140;
      e.vy = vy;
      break;
    }
    case 'spire': {
      e.phaseOffset += dt * 2;
      e.vx = 0;
      e.vy = Math.sin(e.phaseOffset) * 30;
      e.fireTimer -= dt;
      if (e.fireTimer <= 0) {
        e.fireTimer = 2.2;
        spawnProjectile('enemy_orb', centerOf(e), pc);
      }
      break;
    }
    case 'bomber': {
      e.phaseOffset += dt * 2;
      // `charging` doubles as the bomber's side toggle (true = right of the player).
      const side = e.charging ? 1 : -1;
      const targetX = p.x - e.w / 2 + side * 40;
      const dx = targetX - e.x;
      e.vx = Math.abs(dx) < 2 ? 0 : Math.sign(dx) * speed;
      const dy = ARENA_TOP + 30 - e.y;
      e.vy = Math.abs(dy) < 2 ? 0 : Math.sign(dy) * 40;
      e.fireTimer -= dt;
      if (e.fireTimer <= 0) {
        e.fireTimer = 2.6;
        const c = centerOf(e);
        spawnProjectile('enemy_mine', c, { x: c.x, y: c.y + 40 });
        e.charging = !e.charging;
      }
      break;
    }
    case 'geode': {
      e.phaseOffset += dt * 2;
      e.facing = dirX === 1 ? -1 : 1;
      e.vx = e.facing * speed;
      e.vy = Math.sin(e.phaseOffset) * 28;
      break;
    }
    case 'leech': {
      let target: Shard | null = null;
      let bestDist = LEECH_SEEK_RADIUS;
      for (const s of shards) {
        if (!s.grounded) continue;
        const d = Math.hypot(s.x - ec.x, s.y - ec.y);
        if (d < bestDist) {
          bestDist = d;
          target = s;
        }
      }
      if (target) {
        const toward: 1 | -1 = target.x >= ec.x ? 1 : -1;
        e.facing = toward;
        e.vx = toward * speed;
        if (bestDist < LEECH_STEAL_DISTANCE) {
          stealShard(target);
          e.stolenShards += 1;
        }
      } else {
        e.facing = dirX === 1 ? -1 : 1;
        e.vx = e.facing * speed;
      }
      break;
    }
    case 'prism': {
      e.phaseOffset += dt * 2;
      e.facing = dirX;
      e.vx = dirX * speed * 0.6;
      e.vy = Math.sin(e.phaseOffset) * 22;
      break;
    }
  }

  if (spec.airborne) {
    e.x = clamp(e.x + e.vx * dt, ARENA_LEFT, ARENA_RIGHT - e.w);
    e.y = clamp(e.y + e.vy * dt, ARENA_TOP, FLOOR_Y - e.h);
    return;
  }

  if (e.y + e.h < FLOOR_Y - 0.001) e.vy += DEFAULT_GRAVITY * dt * 0.8;
  e.y += e.vy * dt;
  if (e.y + e.h >= FLOOR_Y) {
    e.y = FLOOR_Y - e.h;
    e.vy = 0;
  }

  const maxX = ARENA_RIGHT - e.w;
  e.x += e.vx * dt;
  if (e.x <= ARENA_LEFT) {
    e.x = ARENA_LEFT;
    if (e.vx < 0) {
      e.facing = 1;
      e.vx = Math.abs(e.vx);
    }
  } else if (e.x >= maxX) {
    e.x = maxX;
    if (e.vx > 0) {
      e.facing = -1;
      e.vx = -Math.abs(e.vx);
    }
  }
}
