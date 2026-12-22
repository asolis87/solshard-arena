import { SeededRng } from '../engine/math';
import type { ArenaConfig, BossKind, EdgeTurret, EnemyKind, GameMode } from '../engine/types';
import { FLOOR_Y } from '../engine/constants';
import { getArenaForWave } from './arenas';
import { buildWaveQueue } from './enemies';

export const SPAWN_INTERVAL = 0.9;
export const MAX_CONCURRENT = 6;
export const BOSS_SPAWN_DELAY = 1;
export const WAVE_CLEAR_DELAY = 2.5;
export const TURRET_PERIOD = 4;
export const TURRET_IDLE_DURATION = 2;
export const TURRET_CHARGE_TIME = 1.2;
export const TURRET_FIRE_DURATION = 0.8;

export function waveDifficultyScale(wave: number): number {
  return 1 + (Math.max(1, wave) - 1) * 0.12;
}

export interface WaveDirectorOptions {
  seed?: number;
  mode?: GameMode;
  startWave?: number;
  arenaForWave?: (wave: number) => ArenaConfig;
}

export interface WaveUpdateResult {
  spawns: EnemyKind[];
  spawnBoss: BossKind | null;
  clearing: boolean;
  waveCleared: boolean;
  waveAdvanced: boolean;
  victory: boolean;
}

export interface WaveStats {
  killed: number;
  spawned: number;
  wave: number;
}

export class WaveDirector {
  readonly rng: SeededRng;
  readonly mode: GameMode;
  readonly arenaForWave: (wave: number) => ArenaConfig;
  wave: number;
  queue: EnemyKind[] = [];
  spawnTimer = 0;
  killed = 0;
  spawned = 0;
  stats: WaveStats = { killed: 0, spawned: 0, wave: 1 };

  bossSpawned = false;
  bossEngaged = false;
  waitingForBoss = false;
  bossDelayTimer = 0;

  clearing = false;
  clearTimer = 0;
  finished = false;

  turrets: EdgeTurret[] = [];
  private turretNextId = 1;

  constructor(opts: WaveDirectorOptions = {}) {
    this.rng = new SeededRng(opts.seed ?? 0x50154a2d);
    this.mode = opts.mode ?? 'arcade';
    this.arenaForWave = opts.arenaForWave ?? getArenaForWave;
    this.wave = Math.max(1, opts.startWave ?? 1);
    this.startWave(this.wave);
  }

  get arena(): ArenaConfig {
    return this.arenaForWave(this.wave);
  }

  startWave(wave: number): void {
    this.wave = Math.max(1, wave);
    this.queue = buildWaveQueue(this.wave, this.rng);
    this.spawnTimer = 0;
    this.bossSpawned = false;
    this.bossEngaged = false;
    this.waitingForBoss = false;
    this.bossDelayTimer = 0;
    this.clearing = false;
    this.clearTimer = 0;
    this.finished = false;
    this.stats.wave = this.wave;
    this.setupTurrets();
  }

  private setupTurrets(): void {
    this.turrets = [];
    if (this.arena.modifier !== 'edge_turrets') return;
    const leftY = Math.round(FLOOR_Y - 28);
    const rightY = Math.round(FLOOR_Y - 16);
    this.turrets = [
      {
        id: this.turretNextId++,
        side: 'left',
        y: leftY,
        timer: 0,
        chargeTime: TURRET_CHARGE_TIME,
        fireDuration: TURRET_FIRE_DURATION,
        state: 'idle',
      },
      {
        id: this.turretNextId++,
        side: 'right',
        y: rightY,
        // Half-period offset so both edges alternate beams.
        timer: TURRET_PERIOD / 2,
        chargeTime: TURRET_CHARGE_TIME,
        fireDuration: TURRET_FIRE_DURATION,
        state: 'idle',
      },
    ];
  }

  onEnemyKilled(): void {
    this.killed += 1;
    this.stats.killed = this.killed;
  }

  private updateTurrets(dt: number): void {
    for (const turret of this.turrets) {
      turret.timer += dt;
      if (turret.state === 'idle') {
        if (turret.timer >= TURRET_IDLE_DURATION) {
          turret.state = 'telegraph';
          turret.timer = 0;
        }
      } else if (turret.state === 'telegraph') {
        if (turret.timer >= turret.chargeTime) {
          turret.state = 'firing';
          turret.timer = 0;
        }
      } else if (turret.state === 'firing') {
        if (turret.timer >= turret.fireDuration) {
          turret.state = 'idle';
          turret.timer = 0;
        }
      }
    }
  }

  update(dt: number, activeCount = 0, bossAlive = false): WaveUpdateResult {
    const result: WaveUpdateResult = {
      spawns: [],
      spawnBoss: null,
      clearing: false,
      waveCleared: false,
      waveAdvanced: false,
      victory: false,
    };
    if (this.finished) {
      this.updateTurrets(dt);
      return result;
    }

    this.updateTurrets(dt);

    if (this.clearing) {
      this.clearTimer -= dt;
      if (this.clearTimer <= 0) {
        this.clearing = false;
        this.clearTimer = 0;
        result.waveCleared = true;
        if (this.mode === 'arcade' && this.wave >= 10) {
          this.finished = true;
          result.victory = true;
        } else {
          this.startWave(this.wave + 1);
          result.waveAdvanced = true;
        }
      }
      return result;
    }

    const arena = this.arena;

    // Queue spawning, capped at MAX_CONCURRENT active enemies.
    if (!this.waitingForBoss && !this.bossSpawned && this.queue.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        if (activeCount + result.spawns.length < MAX_CONCURRENT) {
          result.spawns.push(this.queue.shift() as EnemyKind);
          this.spawned += 1;
          this.stats.spawned = this.spawned;
          this.spawnTimer = this.queue.length > 0 ? SPAWN_INTERVAL : 0;
        } else {
          this.spawnTimer = 0;
        }
      }
    }

    // Boss arrival: queue empty + 1s delay.
    if (this.queue.length === 0 && !this.bossSpawned && !this.waitingForBoss && arena.boss) {
      this.waitingForBoss = true;
      this.bossDelayTimer = BOSS_SPAWN_DELAY;
    }
    if (this.waitingForBoss && !this.bossSpawned) {
      this.bossDelayTimer -= dt;
      if (this.bossDelayTimer <= 0) {
        this.waitingForBoss = false;
        this.bossSpawned = true;
        this.bossEngaged = false;
        result.spawnBoss = arena.boss ?? null;
      }
      return result;
    }

    // Wave clear conditions.
    let shouldClear = false;
    if (arena.boss) {
      if (this.bossSpawned) {
        if (bossAlive) this.bossEngaged = true;
        if (this.bossEngaged && !bossAlive && activeCount === 0) shouldClear = true;
      }
    } else if (
      this.queue.length === 0 &&
      activeCount === 0 &&
      result.spawns.length === 0
    ) {
      shouldClear = true;
    }

    if (shouldClear) {
      this.clearing = true;
      this.clearTimer = WAVE_CLEAR_DELAY;
    }
    result.clearing = this.clearing;

    return result;
  }
}
