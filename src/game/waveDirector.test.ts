import { describe, expect, it } from 'vitest';
import { SeededRng } from '../engine/math';
import { createEnemy, buildWaveQueue } from './enemies';
import {
  WaveDirector,
  waveDifficultyScale,
  SPAWN_INTERVAL,
  MAX_CONCURRENT,
  WAVE_CLEAR_DELAY,
  BOSS_SPAWN_DELAY,
  TURRET_CHARGE_TIME,
  TURRET_FIRE_DURATION,
} from './waveDirector';

const DT = 1 / 60;
const SEED = 12345;

function step(
  director: WaveDirector,
  seconds: number,
  activeCount = 0,
  bossAlive = false
) {
  const results = [];
  const frames = Math.round(seconds / DT);
  for (let i = 0; i < frames; i++) {
    results.push(director.update(DT, activeCount, bossAlive));
  }
  return results;
}

describe('waveDirector', () => {
  it('spawns enemies at 0.9s intervals and never exceeds 6 concurrent', () => {
    const director = new WaveDirector({ seed: SEED, mode: 'arcade', startWave: 1 });
    expect(MAX_CONCURRENT).toBe(6);
    expect(SPAWN_INTERVAL).toBeCloseTo(0.9);

    // First update spawns immediately
    const first = director.update(DT, 0, false);
    expect(first.spawns.length).toBe(1);
    expect(director.stats.spawned).toBe(1);
    let active = 1;

    // Not ready again before interval elapses
    const early = step(director, 0.5, active, false);
    expect(early.reduce((sum, r) => sum + r.spawns.length, 0)).toBe(0);

    // Spawns after the remaining ~0.4s
    const later = step(director, 0.5, active, false);
    const spawnedLater = later.reduce((sum, r) => sum + r.spawns.length, 0);
    expect(spawnedLater).toBe(1);
    active += spawnedLater;

    // Fill to max concurrency
    while (director.stats.spawned < MAX_CONCURRENT) {
      const res = step(director, 1, active, false);
      const n = res.reduce((sum, r) => sum + r.spawns.length, 0);
      expect(n).toBeLessThanOrEqual(1);
      active += n;
    }
    expect(director.stats.spawned).toBe(MAX_CONCURRENT);

    // Queue still has enemies (wave 1 has 8), but concurrency cap blocks spawning
    expect(director.queue.length).toBeGreaterThan(0);
    const blocked = step(director, 4, MAX_CONCURRENT, false);
    expect(blocked.reduce((sum, r) => sum + r.spawns.length, 0)).toBe(0);

    // Freeing one slot allows exactly one spawn
    const freed = director.update(DT, MAX_CONCURRENT - 1, false);
    expect(freed.spawns.length).toBe(1);
    expect(director.stats.spawned).toBe(MAX_CONCURRENT + 1);
  });

  it('clears the wave 2.5s after all enemies are dead, then advances to wave 2', () => {
    const director = new WaveDirector({ seed: SEED, mode: 'arcade', startWave: 1 });
    expect(director.queue.length).toBe(buildWaveQueue(1, new SeededRng(SEED)).length);

    // Drain the entire queue with active enemies kept alive at 5 (still under cap).
    let guard = 0;
    while (director.queue.length > 0 && guard < 500) {
      director.update(DT, 5, false);
      guard += 1;
    }
    expect(director.queue.length).toBe(0);

    // Enemies still alive => no clear
    const aliveRes = step(director, 1, 5, false);
    expect(aliveRes.some((r) => r.waveCleared)).toBe(false);

    // All dead: clear timer starts and counts 2.5s
    const early = step(director, WAVE_CLEAR_DELAY - 0.2, 0, false);
    expect(early.some((r) => r.waveCleared)).toBe(false);
    expect(director.wave).toBe(1);

    const finish = step(director, 0.5, 0, false);
    expect(finish.some((r) => r.waveCleared)).toBe(true);
    expect(director.wave).toBe(2);
    expect(director.stats.wave).toBe(2);
  });

  it('spawns boss after queue is empty + 1s delay on boss waves', () => {
    const director = new WaveDirector({ seed: SEED, mode: 'arcade', startWave: 3 });
    expect(director.arena.boss).toBe('quetzal');

    let guard = 0;
    while (director.queue.length > 0 && guard < 500) {
      director.update(DT, 5, false);
      guard += 1;
    }
    expect(director.queue.length).toBe(0);

    const before = step(director, BOSS_SPAWN_DELAY - 0.15, 0, false);
    expect(before.some((r) => r.spawnBoss !== null)).toBe(false);

    const after = step(director, 0.35, 0, false);
    const bossEvents = after.filter((r) => r.spawnBoss !== null);
    expect(bossEvents.length).toBe(1);
    expect(bossEvents[0].spawnBoss).toBe('quetzal');
    expect(director.bossSpawned).toBe(true);
  });

  it('continues past wave 10 in endless mode with endless wave 11 composition and cycling arena', () => {
    const director = new WaveDirector({ seed: SEED, mode: 'endless', startWave: 10 });
    expect(director.wave).toBe(10);

    // Drain wave 10 escort queue
    let guard = 0;
    while (director.queue.length > 0 && guard < 500) {
      director.update(DT, 5, false);
      guard += 1;
    }
    // Wait for final boss
    const bossRes = step(director, BOSS_SPAWN_DELAY + 0.2, 0, false);
    expect(bossRes.some((r) => r.spawnBoss === 'sovereign')).toBe(true);

    // Boss alive then dies
    step(director, 0.2, 0, true);
    const clear: ReturnType<WaveDirector['update']>[] = [];
    for (let i = 0; i < Math.round((WAVE_CLEAR_DELAY + 1) / DT); i++) {
      clear.push(director.update(DT, 0, false));
      if (director.wave === 11) break;
    }
    expect(clear.some((r) => r.waveCleared)).toBe(true);
    expect(clear.some((r) => r.victory)).toBe(false);
    expect(director.wave).toBe(11);
    expect(director.stats.wave).toBe(11);

    // Endless composition: 10 + (11-10)*2 = 12 enemies, every 5th is a geode
    expect(director.queue.length).toBe(12);
    expect(director.queue[4]).toBe('geode');
    expect(director.queue[9]).toBe('geode');

    // Arena cycles back to base wave 1 but keeps logical wave number 11
    expect(director.arena.wave).toBe(11);
    expect(director.arena.name).toBe('SUNLIT DUNES');
  });

  it('reports victory after wave 10 boss clears in arcade mode', () => {
    const director = new WaveDirector({ seed: SEED, mode: 'arcade', startWave: 10 });
    let guard = 0;
    while (director.queue.length > 0 && guard < 500) {
      director.update(DT, 5, false);
      guard += 1;
    }
    step(director, BOSS_SPAWN_DELAY + 0.2, 0, false);
    step(director, 0.2, 0, true);
    const clear = step(director, WAVE_CLEAR_DELAY + 0.5, 0, false);
    expect(clear.some((r) => r.victory)).toBe(true);
    expect(director.finished).toBe(true);
    expect(director.wave).toBe(10);
  });

  it('scales enemy hp by 1 + (wave - 1) * 0.12', () => {
    expect(waveDifficultyScale(1)).toBeCloseTo(1);
    expect(waveDifficultyScale(2)).toBeCloseTo(1.12);
    expect(waveDifficultyScale(5)).toBeCloseTo(1.48);
    expect(waveDifficultyScale(11)).toBeCloseTo(2.2);

    const rng = new SeededRng(SEED);
    const e = createEnemy(1, 'skitter', rng, waveDifficultyScale(2));
    // skitter base hp 3 * 1.12 = 3.36 -> rounded to 3.4
    expect(e.maxHp).toBeCloseTo(3.4);
  });

  it('drives edge turret state on wave 7 with 1.2s telegraph, 0.8s fire, alternating sides', () => {
    const director = new WaveDirector({ seed: SEED, mode: 'arcade', startWave: 7 });
    expect(director.arena.modifier).toBe('edge_turrets');
    expect(director.turrets.length).toBe(2);
    const ids = director.turrets.map((t) => t.id);
    expect(new Set(ids).size).toBe(2);
    const sides = director.turrets.map((t) => t.side).sort();
    expect(sides).toEqual(['left', 'right']);

    // Immediately after starting, exactly one side is telegraphing (alternating offset)
    director.update(DT, 5, false);
    const statesAtStart = director.turrets.map((t) => t.state);
    expect(statesAtStart.filter((s) => s === 'telegraph').length).toBe(1);
    const firstTelegraph = director.turrets.find((t) => t.state === 'telegraph')!;
    const firstSide = firstTelegraph.side;
    expect(firstTelegraph.chargeTime).toBeCloseTo(TURRET_CHARGE_TIME);

    // After 1.2s it fires for 0.8s while the other side remains idle
    step(director, TURRET_CHARGE_TIME + 0.05, 5, false);
    const firing = director.turrets.find((t) => t.side === firstSide)!;
    expect(firing.state).toBe('firing');
    expect(firing.fireDuration).toBeCloseTo(TURRET_FIRE_DURATION);
    const other = director.turrets.find((t) => t.side !== firstSide)!;
    expect(other.state).not.toBe('firing');

    // After fire duration it goes idle; the other side telegraphs next (alternating)
    step(director, TURRET_FIRE_DURATION + 0.05, 5, false);
    expect(firing.state).toBe('idle');
    expect(other.state).toBe('telegraph');
  });

  it('does not create edge turrets on non-turret waves', () => {
    const director = new WaveDirector({ seed: SEED, mode: 'arcade', startWave: 1 });
    expect(director.turrets.length).toBe(0);
  });
});
