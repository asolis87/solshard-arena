import { describe, expect, it } from 'vitest';
import {
  ARENA_LEFT,
  ARENA_RIGHT,
  FLOOR_Y,
  SHARD_LIFETIME,
} from '../engine/constants';
import { getArenaForWave } from './arenas';
import { collectShards, spawnShard, updateShards } from './shards';

const DT = 1 / 60;
/** Collector far away with no magnet so only physics/motion applies. */
const FAR = { x: -9999, y: -9999, magnetRadius: 0 };

describe('spawnShard', () => {
  it('initializes every field from the shard contract', () => {
    const s = spawnShard(7, 40, 60, 30, -10, 5, false);
    expect(s.id).toBe(7);
    expect(s.x).toBe(40);
    expect(s.y).toBe(60);
    expect(s.vx).toBe(30);
    expect(s.vy).toBe(-10);
    expect(s.value).toBe(5);
    expect(s.superShard).toBe(false);
    expect(s.life).toBe(SHARD_LIFETIME);
    expect(s.maxLife).toBe(SHARD_LIFETIME);
    expect(s.grounded).toBe(false);
    expect(s.bobPhase).toBeGreaterThanOrEqual(0);
    expect(s.bobPhase).toBeLessThanOrEqual(6.29);

    expect(spawnShard(8, 0, 0, 0, 0, 25, true).superShard).toBe(true);
  });
});

describe('updateShards', () => {
  it('falls under gravity, bounces off the floor with arena.shardBounce, then settles grounded', () => {
    const arena = getArenaForWave(1);
    const shards = [spawnShard(1, 200, 120, 0, 0, 1, false)];
    const shard = shards[0];

    let sawBounce = false;
    let bounceVy = 0;
    for (let i = 0; i < 480 && !shard.grounded && shards.length > 0; i++) {
      const vyBefore = shard.vy;
      updateShards(shards, DT, arena, FAR);
      if (shard.y >= FLOOR_Y - 1e-6 && !shard.grounded && vyBefore > 0 && shard.vy < 0) {
        sawBounce = true;
        bounceVy = shard.vy;
        expect(shard.y).toBeCloseTo(FLOOR_Y, 5);
      }
    }

    expect(sawBounce).toBe(true);
    expect(bounceVy).toBeLessThan(0);
    expect(shard.grounded).toBe(true);
    expect(shard.y).toBeCloseTo(FLOOR_Y, 5);
    expect(shard.vy).toBe(0);
    expect(shards.length).toBe(1);
  });

  it('bounce strength matches arena.shardBounce on the first impact', () => {
    const arena = getArenaForWave(1);
    const shards = [spawnShard(1, 200, FLOOR_Y - 1, 0, 200, 1, false)];
    const shard = shards[0];

    // Impact frame: y crosses FLOOR_Y with vy = 200 + gravity*dt.
    const impactVy = 200 + 780 * 0.55 * DT;
    updateShards(shards, DT, arena, FAR);

    expect(shard.y).toBeCloseTo(FLOOR_Y, 5);
    expect(shard.vy).toBeCloseTo(-impactVy * arena.shardBounce, 4);
  });

  it('expires after SHARD_LIFETIME and is removed from the list', () => {
    const arena = getArenaForWave(1);
    const shards = [spawnShard(1, 200, FLOOR_Y, 0, 0, 1, false)];
    shards[0].grounded = true;

    updateShards(shards, SHARD_LIFETIME - 0.1, arena, FAR);
    expect(shards.length).toBe(1);

    updateShards(shards, 0.2, arena, FAR);
    expect(shards.length).toBe(0);
  });

  it('pulls shards toward a collector inside the magnet radius and leaves others alone', () => {
    const arena = getArenaForWave(1);
    const collector = { x: 100, y: 160, magnetRadius: 90 };

    const pulled = spawnShard(1, 100, 200, 0, 0, 1, false);
    const shards = [pulled];
    for (let i = 0; i < 10; i++) updateShards(shards, DT, arena, collector);

    expect(pulled.y).toBeLessThan(200);
    expect(Math.hypot(pulled.x - collector.x, pulled.y - collector.y)).toBeLessThan(40);

    // Outside the radius: only gravity, no horizontal pull.
    const ignored = spawnShard(2, 100, 200, 0, 0, 1, false);
    const shards2 = [ignored];
    const farCollector = { x: 100, y: 100, magnetRadius: 20 };
    updateShards(shards2, DT, arena, farCollector);
    expect(ignored.x).toBe(100);
    expect(ignored.vx).toBe(0);
    expect(ignored.vy).toBeGreaterThan(0);
  });

  it('wraps shards across both edges only when sideTeleport is active (wave 9)', () => {
    const warp = getArenaForWave(9);
    expect(warp.sideTeleport).toBe(true);

    const left = [spawnShard(1, ARENA_LEFT - 1, 200, -60, 0, 1, false)];
    updateShards(left, DT, warp, FAR);
    expect(left[0].x).toBeCloseTo(ARENA_RIGHT - 4, 5);

    const right = [spawnShard(2, ARENA_RIGHT + 1, 200, 60, 0, 1, false)];
    updateShards(right, DT, warp, FAR);
    expect(right[0].x).toBeCloseTo(ARENA_LEFT + 4, 5);

    // Open arena does not wrap.
    const open = getArenaForWave(1);
    expect(open.sideTeleport).toBe(false);
    const openShards = [spawnShard(3, ARENA_LEFT - 1, 200, -60, 0, 1, false)];
    updateShards(openShards, DT, open, FAR);
    expect(openShards[0].x).toBeLessThan(ARENA_LEFT);
  });
});

describe('collectShards', () => {
  it('collects within 16px, removes them, and splits super shards from normal ones', () => {
    const shards = [
      spawnShard(1, 100, 100, 0, 0, 1, false), // dist 0 -> collected
      spawnShard(2, 105, 100, 0, 0, 10, true), // dist 5 -> super collected
      spawnShard(3, 115.5, 100, 0, 0, 1, false), // dist 15.5 -> collected
      spawnShard(4, 300, 100, 0, 0, 1, false), // far -> stays
      spawnShard(5, 100, 117, 0, 0, 1, false), // dist 17 -> stays
    ];

    const result = collectShards(shards, { x: 100, y: 100 });

    expect(result.collected.map((s) => s.id)).toEqual([1, 3]);
    expect(result.superCollected.map((s) => s.id)).toEqual([2]);
    expect(shards.map((s) => s.id)).toEqual([4, 5]);
  });

  it('returns empty groups and keeps every shard when nothing is in range', () => {
    const shards = [spawnShard(1, 300, 100, 0, 0, 1, false)];
    const result = collectShards(shards, { x: 100, y: 100 });
    expect(result.collected).toEqual([]);
    expect(result.superCollected).toEqual([]);
    expect(shards.length).toBe(1);
  });
});
