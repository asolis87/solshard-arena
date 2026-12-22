import {
  ARENA_LEFT,
  ARENA_RIGHT,
  DEFAULT_GRAVITY,
  FLOOR_Y,
  SHARD_LIFETIME,
} from '../engine/constants';
import { dist, lerp } from '../engine/math';
import type { ArenaConfig, Shard } from '../engine/types';

export const SHARD_GRAVITY = DEFAULT_GRAVITY * 0.55;
export const SHARD_MAGNET_SPEED = 220;
export const SHARD_GROUND_FRICTION = 0.86;
export const SHARD_SETTLE_VY = 20;
export const SHARD_COLLECT_RADIUS = 16;
export const SHARD_TELEPORT_INSET = 4;

export interface ShardCollector {
  x: number;
  y: number;
  magnetRadius: number;
}

export function spawnShard(
  id: number,
  x: number,
  y: number,
  vx: number,
  vy: number,
  value: number,
  superShard: boolean
): Shard {
  return {
    id,
    x,
    y,
    vx,
    vy,
    value,
    superShard,
    life: SHARD_LIFETIME,
    maxLife: SHARD_LIFETIME,
    grounded: false,
    bobPhase: Math.random() * Math.PI * 2,
  };
}

export function updateShards(
  shards: Shard[],
  dt: number,
  arena: ArenaConfig,
  collector: ShardCollector
): void {
  for (let i = shards.length - 1; i >= 0; i--) {
    const shard = shards[i];

    shard.life -= dt;
    if (shard.life <= 0) {
      shards.splice(i, 1);
      continue;
    }

    if (!shard.grounded) {
      shard.vy += SHARD_GRAVITY * dt;
    }

    // Magnet pull toward the collector.
    const magnetRadius = collector.magnetRadius;
    if (magnetRadius > 0) {
      const d = dist(shard.x, shard.y, collector.x, collector.y);
      if (d > 1e-6 && d < magnetRadius) {
        const pull = Math.min(1, dt * 10);
        shard.vx = lerp(shard.vx, ((collector.x - shard.x) / d) * SHARD_MAGNET_SPEED, pull);
        shard.vy = lerp(shard.vy, ((collector.y - shard.y) / d) * SHARD_MAGNET_SPEED, pull);
        shard.grounded = false;
      }
    }

    shard.x += shard.vx * dt;
    shard.y += shard.vy * dt;

    // Floor collision: bounce, bleed horizontal speed, settle when the bounce is tiny.
    if (shard.y >= FLOOR_Y) {
      shard.y = FLOOR_Y;
      if (shard.vy > 0) {
        shard.vy = -shard.vy * arena.shardBounce;
        shard.vx *= SHARD_GROUND_FRICTION;
        if (Math.abs(shard.vy) < SHARD_SETTLE_VY) {
          shard.vy = 0;
          shard.grounded = true;
        }
      }
    }

    if (arena.sideTeleport) {
      if (shard.x < ARENA_LEFT) {
        shard.x = ARENA_RIGHT - SHARD_TELEPORT_INSET;
      } else if (shard.x > ARENA_RIGHT) {
        shard.x = ARENA_LEFT + SHARD_TELEPORT_INSET;
      }
    }
  }
}

export function collectShards(
  shards: Shard[],
  collector: { x: number; y: number }
): { collected: Shard[]; superCollected: Shard[] } {
  const collected: Shard[] = [];
  const superCollected: Shard[] = [];

  for (let i = shards.length - 1; i >= 0; i--) {
    const shard = shards[i];
    if (dist(shard.x, shard.y, collector.x, collector.y) < SHARD_COLLECT_RADIUS) {
      shards.splice(i, 1);
      if (shard.superShard) superCollected.push(shard);
      else collected.push(shard);
    }
  }

  // Iterating from the end preserved array order in reverse: restore it.
  collected.reverse();
  superCollected.reverse();
  return { collected, superCollected };
}
