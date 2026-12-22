import { AssetStore } from '../engine/assets';
import {
  ARENA_LEFT,
  ARENA_RIGHT,
  ARENA_TOP,
  BASH_COOLDOWN,
  BASH_RADIUS,
  COMBO_DECAY_TIME,
  EMERGENCY_SPARK_DELAY,
  FLOOR_Y,
  INVULN_DURATION,
  MAX_LIVES,
  POWERUP_DURATION,
  STOMP_BOUNCE_VY,
  VIRTUAL_HEIGHT,
  VIRTUAL_WIDTH,
} from '../engine/constants';
import {
  SeededRng,
  aabbOverlap,
  circleRectOverlap,
  clamp,
  dist,
  normalize,
  segmentRectHit,
} from '../engine/math';
import type {
  AchievementId,
  ArenaConfig,
  BeamFX,
  Boss,
  BossKind,
  CharacterId,
  Enemy,
  EnemyKind,
  FloatingText,
  GameMode,
  HighScoreEntry,
  InputSnapshot,
  Particle,
  Platform,
  Player,
  PowerUpDrop,
  PowerUpKind,
  Projectile,
  Rect,
  ScorchMark,
  ScreenMode,
  Shard,
  Vec2,
  WeaponId,
} from '../engine/types';
import { CHARACTERS, CHARACTER_ORDER } from './characters';
import { WEAPONS, cycleWeapon } from './weapons';
import { getArenaForWave } from './arenas';
import { ENEMY_SPECS, createBoss, createEnemy } from './enemies';
import { WaveDirector, waveDifficultyScale } from './waveDirector';
import { collectShards, spawnShard, updateShards } from './shards';
import { createPlayer, setGrounded, updatePlayer } from './entities/player';
import { updateEnemy } from './entities/enemyAI';
import { updateBoss } from './entities/bossAI';
import {
  ACHIEVEMENTS,
  loadAchievements,
  loadHighScores,
  saveHighScore,
  unlockAchievement,
} from './storage';
import {
  renderCharacterSelect,
  renderControlsScreen,
  renderPauseMenu,
  renderScoresScreen,
  renderWaveClearBanner,
} from './screens';
import type { RetroAudio } from './audio';

const EMPTY_INPUT: InputSnapshot = {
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
};

const DEFAULT_SEED = 0x50154a2d;
const TITLE_ITEMS = ['START RUN', 'CONTROLS', 'HIGH SCORES'] as const;
const POWER_UP_ORDER: PowerUpKind[] = ['speed', 'magnet', 'freeze', 'aegis'];
const PAUSE_ITEM_COUNT = 4;

export interface GameOptions {
  characterId: CharacterId;
  mode: GameMode;
  audio: RetroAudio;
  assets: AssetStore;
  onSecret?: () => void;
  seed?: number;
  storage?: Storage;
}

function defaultStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

interface PlayerCallbacks {
  onJump: () => void;
  onBash: () => void;
}

function powerUpForWave(wave: number): PowerUpKind | null {
  const base = ((Math.max(1, wave) - 1) % 10) + 1;
  switch (base) {
    case 4:
      return 'speed';
    case 6:
      return 'magnet';
    case 8:
      return 'freeze';
    case 9:
      return 'aegis';
    default:
      return null;
  }
}

function playerRect(p: Player): Rect {
  return { x: p.x, y: p.y, w: p.w, h: p.h };
}

function enemyRect(e: Enemy): Rect {
  return { x: e.x, y: e.y, w: e.w, h: e.h };
}

function bossRect(b: Boss): Rect {
  return { x: b.x, y: b.y, w: b.w, h: b.h };
}

function rotateVec(v: Vec2, rad: number): Vec2 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

/** Liang-Barsky ray/segment distance to an AABB, or null when there is no hit. */
function rayRectDistance(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  maxDist: number,
  rect: Rect
): number | null {
  let t0 = 0;
  let t1 = maxDist;
  const checks: [number, number][] = [
    [-dx, ox - rect.x],
    [dx, rect.x + rect.w - ox],
    [-dy, oy - rect.y],
    [dy, rect.y + rect.h - oy],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  if (t0 > t1) return null;
  return t0;
}

export class Game {
  readonly seed: number;
  characterId: CharacterId;
  mode: GameMode;
  readonly audio: RetroAudio;
  readonly assets: AssetStore;
  readonly onSecret?: () => void;
  readonly rng: SeededRng;
  readonly storage: Storage | null;

  unlocked: Set<AchievementId>;
  highScores: HighScoreEntry[] = [];
  screen: ScreenMode = 'title';
  player: Player;
  enemies: Enemy[] = [];
  boss: Boss | null = null;
  shards: Shard[] = [];
  projectiles: Projectile[] = [];
  beams: BeamFX[] = [];
  particles: Particle[] = [];
  scorches: ScorchMark[] = [];
  floatingTexts: FloatingText[] = [];
  powerUps: PowerUpDrop[] = [];
  arena: ArenaConfig;
  director: WaveDirector;

  score = 0;
  combo = 1;
  comboTimer = 0;
  freezeTimer = 0;
  hitstopTimer = 0;
  shakeMagnitude = 0;
  time = 0;
  bossPhaseCount = 0;
  emergencySparkTimer = 0;

  titleIndex = 0;
  selectIndex = 0;
  pausedIndex = 0;
  controlsReturn: ScreenMode = 'title';
  scoresReturn: ScreenMode = 'title';
  initialsEntry = false;
  initialsSlots: string[] = ['A', 'A', 'A'];
  initialsIndex = 0;

  private nextId = 1;
  private lastMoveY = 0;
  private audioUnlocked = false;
  private enemiesKilled = 0;
  private skyStompCount = 0;
  private waveHitZeroAmmo = false;
  private waveTookDamage = false;
  private runScoreSaved = false;
  private lastMoveX = 0;
  private waveKillCount = 0;
  private waveKillThreshold = 1;
  private scheduledPowerUp: PowerUpKind | null = null;
  private powerUpDropped = false;
  private splitPrismIds = new Set<number>();
  private bashTriggeredThisFrame = false;
  private readonly starSeeds: { x: number; y: number; s: number; p: number }[] = [];

  constructor(opts: GameOptions) {
    this.characterId = opts.characterId;
    this.mode = opts.mode;
    this.seed = opts.seed ?? DEFAULT_SEED;
    this.audio = opts.audio;
    this.assets = opts.assets;
    this.onSecret = opts.onSecret;
    this.storage = opts.storage ?? defaultStorage();
    this.unlocked = loadAchievements(this.storage);
    this.highScores = loadHighScores(this.storage);
    this.rng = new SeededRng(this.seed);

    for (let i = 0; i < 36; i++) {
      this.starSeeds.push({
        x: this.rng.range(0, VIRTUAL_WIDTH),
        y: this.rng.range(ARENA_TOP, FLOOR_Y - 30),
        s: this.rng.int(1, 2),
        p: this.rng.range(0, Math.PI * 2),
      });
    }

    this.arena = getArenaForWave(1);
    this.player = createPlayer(this.characterId);
    this.director = new WaveDirector({ seed: this.seed, mode: this.mode, startWave: 1 });
    this.audio.setTrack('title');
  }

  get screenMode(): ScreenMode {
    return this.screen;
  }

  get comboMult(): number {
    return Math.min(3, 1 + this.combo * 0.1);
  }

  setScreen(screen: ScreenMode): void {
    this.screen = screen;
  }

  triggerSecret(): void {
    this.audio.playSecret();
    this.addFloatingText(VIRTUAL_WIDTH / 2, 120, 'GOLDEN GENTLEMAN!', '#ffcf56', 1.6, 1.2);
    this.unlockAchievementById('golden_gentleman');
    this.onSecret?.();
  }

  private unlockAchievementById(id: AchievementId): void {
    if (!unlockAchievement(id, this.unlocked, this.storage)) return;
    const def = ACHIEVEMENTS[id];
    this.audio.playPowerUp();
    this.addFloatingText(
      VIRTUAL_WIDTH / 2,
      140,
      `ACHIEVEMENT UNLOCKED: ${def.title}`,
      '#ffcf56',
      2,
      0.9
    );
  }

  start(characterId: CharacterId, mode: GameMode): void {
    this.characterId = characterId;
    this.mode = mode;
    this.player = createPlayer(characterId);
    this.enemies = [];
    this.boss = null;
    this.shards = [];
    this.projectiles = [];
    this.beams = [];
    this.particles = [];
    this.scorches = [];
    this.floatingTexts = [];
    this.powerUps = [];
    this.score = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.freezeTimer = 0;
    this.hitstopTimer = 0;
    this.shakeMagnitude = 0;
    this.bossPhaseCount = 0;
    this.emergencySparkTimer = 0;
    this.enemiesKilled = 0;
    this.skyStompCount = 0;
    this.waveHitZeroAmmo = false;
    this.waveTookDamage = false;
    this.runScoreSaved = false;
    this.initialsEntry = false;
    this.initialsIndex = 0;
    this.initialsSlots = ['A', 'A', 'A'];
    this.pausedIndex = 0;
    this.highScores = loadHighScores(this.storage);
    this.splitPrismIds.clear();
    this.nextId = 1;
    this.director = new WaveDirector({ seed: this.seed, mode, startWave: 1 });
    this.prepareWaveState(1);
    this.screen = 'playing';
    this.audio.setTrack('arena');
  }

  private prepareWaveState(wave: number): void {
    this.arena = getArenaForWave(wave);
    this.waveHitZeroAmmo = false;
    this.waveTookDamage = false;
    this.waveKillCount = 0;
    this.scheduledPowerUp = powerUpForWave(wave);
    this.powerUpDropped = false;
    const queueLen = this.director.queue.length;
    this.waveKillThreshold = Math.max(1, Math.ceil(queueLen * 0.4));
    for (const plat of this.arena.platforms) {
      if (plat.minX !== undefined) plat.x = Math.max(plat.x, plat.minX);
      if (plat.maxX !== undefined) plat.x = Math.min(plat.x, plat.maxX);
    }
  }

  update(dt: number, input: InputSnapshot = EMPTY_INPUT): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);
    this.time += safeDt;

    if (!this.audioUnlocked && this.hasInputActivity(input)) {
      this.audioUnlocked = true;
      this.audio.unlock();
    }

    if (input.mutePressed) {
      this.audio.toggleMute();
    }

    const menuY = this.menuAxisY(input);

    switch (this.screen) {
      case 'title':
        this.updateTitleInput(input);
        this.lastMoveX = input.moveX;
        this.lastMoveY = menuY;
        return;
      case 'select':
        this.updateSelectInput(input);
        this.lastMoveX = input.moveX;
        this.lastMoveY = menuY;
        return;
      case 'controls':
        if (input.confirmPressed || input.backPressed) {
          const target = this.controlsReturn;
          this.screen = target;
          this.audio.setTrack(target === 'paused' ? 'arena' : 'title');
        }
        this.lastMoveX = input.moveX;
        this.lastMoveY = menuY;
        return;
      case 'scores':
        this.updateScoresInput(input);
        this.lastMoveX = input.moveX;
        this.lastMoveY = menuY;
        return;
      case 'paused':
        this.updatePausedInput(input);
        this.lastMoveX = input.moveX;
        this.lastMoveY = menuY;
        return;
      case 'gameover':
      case 'victory':
        this.updateResultInput(input);
        this.lastMoveX = input.moveX;
        this.lastMoveY = menuY;
        return;
      case 'playing':
      case 'wave_clear':
        break;
      default:
        break;
    }

    if ((this.screen === 'playing' || this.screen === 'wave_clear') && input.pausePressed) {
      this.screen = 'paused';
      this.pausedIndex = 0;
      this.lastMoveX = input.moveX;
      this.lastMoveY = menuY;
      return;
    }

    this.lastMoveX = input.moveX;
    this.lastMoveY = menuY;

    if (this.player.ammo === 0) this.waveHitZeroAmmo = true;

    // Hitstop freezes all simulation updates, but rendering continues.
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - safeDt);
      return;
    }

    this.updateTimers(safeDt);
    this.updatePlatforms(safeDt);

    // External/debug wave change sync.
    if (this.director.wave !== this.arena.wave) {
      this.enemies = [];
      this.boss = null;
      this.projectiles = [];
      this.prepareWaveState(this.director.wave);
      this.screen = 'playing';
    }

    const bossAlive = this.boss !== null && this.boss.hp > 0;
    const waveResult = this.director.update(safeDt, this.enemies.length, bossAlive);

    for (const kind of waveResult.spawns) {
      this.spawnEnemy(kind);
    }
    if (waveResult.spawnBoss) {
      this.spawnBoss(waveResult.spawnBoss);
    }
    if (waveResult.clearing && this.screen === 'playing') {
      if (!this.waveHitZeroAmmo) this.unlockAchievementById('trigger_discipline');
      if (!this.waveTookDamage) this.unlockAchievementById('untouchable');
      this.screen = 'wave_clear';
    }
    if (waveResult.waveAdvanced) {
      this.enemies = [];
      this.boss = null;
      this.projectiles = [];
      this.prepareWaveState(this.director.wave);
      this.screen = 'playing';
      this.audio.setTrack('arena');
    }
    if (waveResult.victory) {
      this.screen = 'victory';
      this.audio.setTrack('victory');
      return;
    }

    this.updatePowerUpDrops(safeDt);
    this.updatePlayerInput(safeDt, input);
    this.updateSideTeleport(input);
    this.updateShards(safeDt);
    this.updateEnemies(safeDt);
    this.updateBoss(safeDt);
    this.updateProjectiles(safeDt);
    this.updateBeams(safeDt);
    this.updateParticles(safeDt);
    this.updateFloatingTexts(safeDt);
    this.updateEdgeTurrets();
    this.updateHazardDamage();
    this.updateEmergencySpark(safeDt);

    if (this.player.ammo === 0) this.waveHitZeroAmmo = true;

    if (this.shakeMagnitude > 0) {
      this.shakeMagnitude = Math.max(0, this.shakeMagnitude - 34 * safeDt);
    }
  }

  private hasInputActivity(input: InputSnapshot): boolean {
    return (
      input.moveX !== 0 ||
      input.jumpPressed ||
      input.jumpHeld ||
      input.fireHeld ||
      input.firePressed ||
      input.bashPressed ||
      input.pausePressed ||
      input.mutePressed ||
      input.confirmPressed ||
      input.backPressed ||
      input.weaponSelect !== null ||
      input.weaponCycle !== 0 ||
      input.aimDir !== null ||
      input.aimPointer !== null ||
      this.menuAxisY(input) !== 0
    );
  }

  private menuAxisY(input: InputSnapshot): number {
    const withY = input as InputSnapshot & { moveY?: number };
    if (typeof withY.moveY === 'number' && withY.moveY !== 0) {
      return Math.sign(withY.moveY);
    }
    if (input.aimDir && Math.abs(input.aimDir.y) > 0.5) {
      return Math.sign(input.aimDir.y);
    }
    return 0;
  }

  private updateTitleInput(input: InputSnapshot): void {
    const moved = input.moveX !== 0 && this.lastMoveX === 0 ? Math.sign(input.moveX) : 0;
    if (moved !== 0) {
      this.titleIndex = (this.titleIndex + moved + TITLE_ITEMS.length) % TITLE_ITEMS.length;
    }
    if (input.confirmPressed) {
      this.audio.setTrack('title');
      if (this.titleIndex === 0) {
        this.screen = 'select';
      } else if (this.titleIndex === 1) {
        this.controlsReturn = 'title';
        this.screen = 'controls';
      } else {
        this.scoresReturn = 'title';
        this.initialsEntry = false;
        this.highScores = loadHighScores(this.storage);
        this.screen = 'scores';
      }
    }
  }

  private updateSelectInput(input: InputSnapshot): void {
    const hx = input.moveX !== 0 && this.lastMoveX === 0 ? Math.sign(input.moveX) : 0;
    const vy = this.menuAxisY(input);
    const vyEdge = vy !== 0 && this.lastMoveY === 0 ? vy : 0;
    const moved = hx !== 0 ? hx : vyEdge;
    if (moved !== 0) {
      this.selectIndex = (this.selectIndex + moved + CHARACTER_ORDER.length) % CHARACTER_ORDER.length;
    }
    if (input.backPressed) {
      this.screen = 'title';
      this.audio.setTrack('title');
    } else if (input.confirmPressed) {
      this.start(CHARACTER_ORDER[this.selectIndex], this.mode);
    }
  }

  private updatePausedInput(input: InputSnapshot): void {
    const vy = this.menuAxisY(input);
    const vyEdge = vy !== 0 && this.lastMoveY === 0 ? vy : 0;
    if (vyEdge !== 0) {
      this.pausedIndex = (this.pausedIndex + vyEdge + PAUSE_ITEM_COUNT) % PAUSE_ITEM_COUNT;
    }
    if (input.pausePressed) {
      this.screen = 'playing';
      this.audio.setTrack('arena');
      return;
    }
    if (input.backPressed) {
      this.screen = 'title';
      this.audio.setTrack('title');
      return;
    }
    if (!input.confirmPressed) return;
    if (this.pausedIndex === 0) {
      this.screen = 'playing';
      this.audio.setTrack('arena');
    } else if (this.pausedIndex === 1) {
      this.controlsReturn = 'paused';
      this.screen = 'controls';
      this.audio.setTrack('title');
    } else if (this.pausedIndex === 2) {
      this.scoresReturn = 'paused';
      this.initialsEntry = false;
      this.highScores = loadHighScores(this.storage);
      this.screen = 'scores';
      this.audio.setTrack('title');
    } else {
      this.screen = 'title';
      this.audio.setTrack('title');
    }
  }

  private updateResultInput(input: InputSnapshot): void {
    if (input.backPressed) {
      this.screen = 'title';
      this.audio.setTrack('title');
      return;
    }
    if (!input.confirmPressed) return;
    if (this.score > 0 && !this.runScoreSaved) {
      this.scoresReturn = 'title';
      this.beginInitialsEntry();
      this.screen = 'scores';
      this.audio.setTrack('title');
    } else {
      this.screen = 'title';
      this.audio.setTrack('title');
    }
  }

  private beginInitialsEntry(): void {
    this.initialsEntry = true;
    this.initialsIndex = 0;
    this.initialsSlots = ['A', 'A', 'A'];
    this.highScores = loadHighScores(this.storage);
  }

  private saveRunScore(): void {
    if (this.runScoreSaved) {
      this.initialsEntry = false;
      return;
    }
    const entry: HighScoreEntry = {
      initials: this.initialsSlots.join(''),
      character: this.characterId,
      score: this.score,
      wave: this.arena.wave,
      mode: this.mode,
      date: new Date().toISOString(),
    };
    this.highScores = saveHighScore(entry, this.storage);
    this.runScoreSaved = true;
    this.initialsEntry = false;
    this.initialsIndex = 0;
  }

  private updateScoresInput(input: InputSnapshot): void {
    const hx = input.moveX !== 0 && this.lastMoveX === 0 ? Math.sign(input.moveX) : 0;
    const vy = this.menuAxisY(input);
    const vyEdge = vy !== 0 && this.lastMoveY === 0 ? vy : 0;

    if (this.initialsEntry) {
      if (input.backPressed) {
        this.initialsEntry = false;
        const target = this.scoresReturn;
        this.screen = target;
        this.audio.setTrack(target === 'paused' ? 'arena' : 'title');
        return;
      }
      if (hx !== 0) {
        this.initialsIndex = (this.initialsIndex + hx + 3) % 3;
      }
      if (vyEdge !== 0) {
        const current = this.initialsSlots[this.initialsIndex].charCodeAt(0) - 65;
        const next = (current + vyEdge + 26) % 26;
        this.initialsSlots[this.initialsIndex] = String.fromCharCode(65 + next);
      }
      if (input.confirmPressed) {
        if (this.initialsIndex < 2) {
          this.initialsIndex += 1;
        } else {
          this.saveRunScore();
        }
      }
      return;
    }

    if (input.confirmPressed || input.backPressed) {
      const target = this.scoresReturn;
      this.screen = target;
      this.audio.setTrack(target === 'paused' ? 'arena' : 'title');
    }
  }

  private updateTimers(dt: number): void {
    // Player-owned timers tick in updatePlayer; game owns combo + freeze timers.
    this.freezeTimer = Math.max(0, this.freezeTimer - dt);
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.comboTimer = 0;
        this.combo = 1;
      }
    }
  }

  private updatePlatforms(dt: number): void {
    for (const plat of this.arena.platforms) {
      if (plat.vx) {
        plat.x += plat.vx * dt;
        if (plat.minX !== undefined && plat.x < plat.minX) {
          plat.x = plat.minX;
          plat.vx = -plat.vx;
        }
        if (plat.maxX !== undefined && plat.x > plat.maxX) {
          plat.x = plat.maxX;
          plat.vx = -plat.vx;
        }
      }
      if (plat.kind === 'barrier' && plat.vy) {
        plat.y += plat.vy * dt;
        const minY = plat.minY ?? ARENA_TOP;
        const maxY = plat.maxY ?? FLOOR_Y;
        if (plat.y < minY) {
          plat.y = minY;
          plat.vy = -plat.vy;
        }
        if (plat.y + plat.h > maxY) {
          plat.y = maxY - plat.h;
          plat.vy = -plat.vy;
        }
      }
      if (plat.kind === 'hazard') {
        plat.phaseTimer = (plat.phaseTimer ?? 0) + dt;
        const cycle = 3.2;
        const t = plat.phaseTimer % cycle;
        plat.active = t >= 1.6 && t < 3.0;
      }
    }
  }

  private makeCollector(): { x: number; y: number; magnetRadius: number } {
    const char = CHARACTERS[this.player.characterId];
    const magnetRadius = char.magnetRadius * (this.player.magnetTimer > 0 ? 2 : 1);
    return {
      x: this.player.x + this.player.w / 2,
      y: this.player.y + this.player.h / 2,
      magnetRadius,
    };
  }

  private updateShards(dt: number): void {
    // Conveyor belts shift shards that rest on them.
    if (this.arena.modifier === 'conveyor_hazards') {
      for (const shard of this.shards) {
        if (shard.y < FLOOR_Y - 10) continue;
        for (const plat of this.arena.platforms) {
          if (plat.kind !== 'conveyor' || !plat.conveyorSpeed) continue;
          if (shard.x >= plat.x && shard.x <= plat.x + plat.w) {
            shard.x += plat.conveyorSpeed * dt;
            break;
          }
        }
      }
    }

    const collector = this.makeCollector();
    updateShards(this.shards, dt, this.arena, collector);
    const result = collectShards(this.shards, collector);
    for (const shard of result.collected) {
      this.applyShardPickup(shard.value, false);
    }
    for (const shard of result.superCollected) {
      this.applyShardPickup(shard.value, true);
    }
  }

  private applyShardPickup(value: number, superShard: boolean): void {
    const p = this.player;
    p.ammo = Math.min(p.maxAmmo, p.ammo + value);
    this.emergencySparkTimer = 0;
    p.emergencySparkTimer = 0;
    this.combo += 1;
    if (this.combo >= 25) this.unlockAchievementById('combo_25');
    this.comboTimer = COMBO_DECAY_TIME;
    const gained = Math.round(value * 10 * this.comboMult);
    this.score += gained;
    this.audio.playShardPickup(this.combo);
    p.collectTimer = 0.22;
    p.animState = 'collect';
    const char = CHARACTERS[p.characterId];
    if (superShard) {
      p.collectSurgeTimer = 1.4;
      this.addFloatingText(p.x + p.w / 2, p.y - 8, `SUPER +${gained}`, '#ffcf56', 0.7, 0.9);
      this.spawnBurst(p.x + p.w / 2, p.y + p.h / 2, 8, '#ffcf56');
    } else {
      if (char.collectSpeedBoost > 0) p.collectSurgeTimer = 1.2;
      this.addFloatingText(p.x + p.w / 2, p.y - 6, `+${gained}`, '#ffcf56', 0.55, 0.8);
      this.spawnBurst(p.x + p.w / 2, p.y + p.h / 2, 3, '#ffe27a');
    }
  }

  private wrapShardsHorizontal(): void {
    if (!this.arena.sideTeleport) return;
    const span = ARENA_RIGHT - ARENA_LEFT;
    for (const s of this.shards) {
      if (s.x < ARENA_LEFT) s.x += span;
      else if (s.x > ARENA_RIGHT) s.x -= span;
    }
  }

  private updateSideTeleport(input: InputSnapshot): void {
    if (!this.arena.sideTeleport) return;
    const p = this.player;
    const span = ARENA_RIGHT - ARENA_LEFT;
    if (input.moveX < 0 && p.x <= ARENA_LEFT + 0.5) {
      p.x = ARENA_RIGHT - p.w - 1;
    } else if (input.moveX > 0 && p.x + p.w >= ARENA_RIGHT - 0.5) {
      p.x = ARENA_LEFT + 1;
    }
    if (p.x + p.w < ARENA_LEFT) p.x += span;
    else if (p.x > ARENA_RIGHT) p.x -= span;
    this.wrapShardsHorizontal();
  }

  private computeAim(input: InputSnapshot): Vec2 {
    const p = this.player;
    const px = p.x + p.w / 2;
    const py = p.y + p.h / 2;
    let aim: Vec2;
    if (input.aimDir && (input.aimDir.x !== 0 || input.aimDir.y !== 0)) {
      aim = normalize(input.aimDir.x, input.aimDir.y);
    } else if (input.usingPointer && input.aimPointer) {
      aim = normalize(input.aimPointer.x - px, input.aimPointer.y - py);
    } else {
      const ax = p.aimX !== 0 ? p.aimX : p.facing;
      const ay = p.aimY;
      aim = normalize(ax, ay);
    }
    p.aimX = aim.x;
    p.aimY = aim.y;
    if (aim.x > 0.05) p.facing = 1;
    else if (aim.x < -0.05) p.facing = -1;
    return aim;
  }

  private updatePlayerInput(dt: number, input: InputSnapshot): void {
    const p = this.player;
    if (!p.alive) return;

    if (input.weaponSelect) {
      p.weapon = input.weaponSelect;
    } else if (input.weaponCycle !== 0) {
      p.weapon = cycleWeapon(p.weapon, input.weaponCycle);
    }

    this.computeAim(input);

    this.bashTriggeredThisFrame = false;
    const callbacks: PlayerCallbacks = {
      onJump: () => {
        this.audio.playJump();
        this.spawnBurst(p.x + p.w / 2, p.y + p.h, 3, '#d9d2c0');
      },
      onBash: () => {
        this.performBash();
      },
    };
    updatePlayer(p, input, dt, this.arena, callbacks);
    this.resolvePlayerPhysics(p, input, dt);
    if (p.alive && p.hurtTimer <= 0 && p.shootTimer <= 0 && p.collectTimer > 0) {
      p.animState = 'collect';
    }

    this.trySkyStomp(input);
    this.handleFiring(input);
  }

  private resolvePlayerPhysics(p: Player, input: InputSnapshot, dt: number): void {
    const downHeld = Boolean((input as InputSnapshot & { downHeld?: boolean }).downHeld);
    const prevY = p.y;
    const prevFeet = prevY + p.h;
    const vyBefore = p.vy;

    let droppingThrough = false;
    if (downHeld && p.grounded) {
      for (const plat of this.arena.platforms) {
        if (plat.kind !== 'oneway') continue;
        if (
          p.x + p.w > plat.x &&
          p.x < plat.x + plat.w &&
          Math.abs(prevFeet - plat.y) <= 3
        ) {
          droppingThrough = true;
          setGrounded(p, false);
          p.y += 2;
          p.vy = Math.max(p.vy, 10);
          break;
        }
      }
    }

    // Horizontal movement + solid/pillar blocking on all sides.
    p.x += p.vx * dt;
    if (!this.arena.sideTeleport) {
      p.x = clamp(p.x, ARENA_LEFT, ARENA_RIGHT - p.w);
    }
    for (const plat of this.arena.platforms) {
      if (plat.kind !== 'solid' && plat.kind !== 'pillar') continue;
      if (!aabbOverlap(playerRect(p), plat)) continue;
      if (p.vx > 0) p.x = plat.x - p.w;
      else if (p.vx < 0) p.x = plat.x + plat.w;
      else {
        const cx = p.x + p.w / 2;
        p.x = cx < plat.x + plat.w / 2 ? plat.x - p.w : plat.x + plat.w;
      }
      p.vx = 0;
    }

    // Vertical movement + floor/platform landing.
    p.y += p.vy * dt;
    let landed = false;
    let support: Platform | null = null;
    const feetNow = p.y + p.h;
    if (feetNow >= FLOOR_Y) {
      p.y = FLOOR_Y - p.h;
      if (p.vy > 0) p.vy = 0;
      landed = true;
    }
    for (const plat of this.arena.platforms) {
      if (plat.kind === 'hazard' || plat.kind === 'barrier') continue;
      const withinX = p.x + p.w > plat.x + 0.01 && p.x < plat.x + plat.w - 0.01;
      const feet = p.y + p.h;
      if (plat.kind === 'solid' || plat.kind === 'pillar') {
        if (withinX && vyBefore >= 0 && prevFeet <= plat.y + 1 && feet >= plat.y - 0.5) {
          p.y = plat.y - p.h;
          p.vy = 0;
          landed = true;
          support = plat;
          continue;
        }
        if (!aabbOverlap(playerRect(p), plat)) continue;
        if (p.vy < 0) {
          p.y = plat.y + plat.h;
          p.vy = 0;
        } else {
          p.y = plat.y - p.h;
          p.vy = 0;
          landed = true;
          support = plat;
        }
      } else if (plat.kind === 'oneway' || plat.kind === 'conveyor') {
        if (droppingThrough && plat.kind === 'oneway') continue;
        if (vyBefore < 0) continue;
        if (!withinX && !(p.x + p.w > plat.x && p.x < plat.x + plat.w)) continue;
        if (prevFeet <= plat.y + 1 && feet >= plat.y - 0.5) {
          p.y = plat.y - p.h;
          p.vy = 0;
          landed = true;
          support = plat;
        }
      }
    }

    if (landed) {
      if (!p.grounded) {
        p.squashX = 1.15;
        p.squashY = 0.85;
      }
      setGrounded(p, true);
      if (support && support.kind === 'conveyor' && support.conveyorSpeed) {
        p.x += support.conveyorSpeed * dt;
        if (!this.arena.sideTeleport) {
          p.x = clamp(p.x, ARENA_LEFT, ARENA_RIGHT - p.w);
        }
      }
    } else {
      setGrounded(p, false);
    }
  }

  private performBash(): void {
    const p = this.player;
    if (!p.grounded || this.bashTriggeredThisFrame) return;
    this.bashTriggeredThisFrame = true;
    p.bashCooldown = BASH_COOLDOWN;
    p.bashFlashTimer = 0.18;
    this.audio.playBash();
    this.addShake(3);
    const pcx = p.x + p.w / 2;
    const pcy = p.y + p.h / 2;
    const dir = p.facing;
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI * 0.5 + (i / 9 - 0.5) * Math.PI * 0.9;
      this.particles.push({
        x: pcx + dir * 14,
        y: pcy,
        vx: Math.cos(a) * 130 * dir,
        vy: Math.sin(a) * 130,
        size: 2,
        color: '#ffe27a',
        life: 0.22,
        maxLife: 0.22,
        gravity: 0,
      });
    }

    for (const enemy of [...this.enemies]) {
      const ecx = enemy.x + enemy.w / 2;
      const ecy = enemy.y + enemy.h / 2;
      if (dist(pcx, pcy, ecx, ecy) <= BASH_RADIUS + Math.max(enemy.w, enemy.h) / 2) {
        enemy.x = clamp(enemy.x + dir * 26, ARENA_LEFT, ARENA_RIGHT - enemy.w);
        enemy.vx = dir * 150;
        if (enemy.airborne) enemy.vy = -120;
        this.damageEnemy(enemy, 3);
      }
    }
    if (this.boss && this.boss.hp > 0) {
      const bcx = this.boss.x + this.boss.w / 2;
      const bcy = this.boss.y + this.boss.h / 2;
      if (dist(pcx, pcy, bcx, bcy) <= BASH_RADIUS + Math.max(this.boss.w, this.boss.h) / 2) {
        this.damageBoss(3);
      }
    }
  }

  private trySkyStomp(input: InputSnapshot): void {
    const p = this.player;
    if (!input.jumpPressed || !p.alive) return;
    if (p.grounded) return;
    if (p.vy <= 0) return;
    const char = CHARACTERS[p.characterId];
    const radius = 18 + char.stompRadiusBonus;
    const pcx = p.x + p.w / 2;
    const pBottom = p.y + p.h;
    for (const enemy of [...this.enemies]) {
      if (enemy.airborne || !enemy.stompable || enemy.hp <= 0) continue;
      const ecx = enemy.x + enemy.w / 2;
      if (Math.abs(pcx - ecx) > radius + enemy.w / 2) continue;
      if (pBottom < enemy.y - 14 || pBottom > enemy.y + enemy.h + 14) continue;
      const wasZero = p.ammo === 0;
      this.damageEnemy(enemy, 4);
      p.vy = STOMP_BOUNCE_VY;
      setGrounded(p, false);
      this.audio.playStomp();
      this.addShake(4);
      this.triggerHitstop(0.035);
      this.spawnBurst(ecx, enemy.y, 8, '#ffcf56');
      this.addFloatingText(ecx, enemy.y - 6, 'STOMP!', '#ffcf56', 0.55, 0.9);
      this.skyStompCount += 1;
      if (this.skyStompCount >= 3) this.unlockAchievementById('air_superiority');
      if (wasZero && p.alive) {
        p.ammo = Math.min(p.maxAmmo, p.ammo + 1);
        this.addFloatingText(p.x + p.w / 2, p.y - 12, '+1 SHARD', '#5ce67e', 0.6, 0.85);
      }
      break;
    }
  }

  private handleFiring(input: InputSnapshot): void {
    const p = this.player;
    if (!p.alive || !input.fireHeld) return;
    if (p.fireCooldown > 0) return;
    const weapon = WEAPONS[p.weapon];
    if (p.ammo < weapon.ammoCost) {
      this.audio.playDryClick();
      p.fireCooldown = 0.22;
      return;
    }
    this.fireWeapon(input, weapon.id);
  }

  private fireWeapon(input: InputSnapshot, weaponId: WeaponId): void {
    const p = this.player;
    const cfg = WEAPONS[weaponId];
    p.ammo -= cfg.ammoCost;
    p.fireCooldown = cfg.cooldown;
    p.shootTimer = 0.12;
    p.animState = 'shoot';
    if (p.ammo > 0) p.emergencySparkTimer = 0;

    const aim = this.computeAim(input);
    const pcx = p.x + p.w / 2;
    const pcy = p.y + p.h / 2;
    const mx = pcx + aim.x * 14;
    const my = pcy + aim.y * 14;

    p.vx -= aim.x * cfg.recoil;
    this.audio.playShoot(weaponId);
    this.spawnMuzzleFlash(mx, my, aim.x, aim.y, cfg.color);

    if (weaponId === 'sunbolt') {
      this.spawnPlayerProjectile({
        weapon: 'sunbolt', x: mx, y: my, vx: aim.x * cfg.speed, vy: aim.y * cfg.speed,
        radius: 4, damage: cfg.damage, color: cfg.color, life: 1.8,
      });
    } else if (weaponId === 'scatter') {
      for (const deg of [-14, -7, 0, 7, 14]) {
        const dir = rotateVec(aim, (deg * Math.PI) / 180);
        this.spawnPlayerProjectile({
          weapon: 'scatter', x: mx, y: my, vx: dir.x * cfg.speed, vy: dir.y * cfg.speed,
          radius: 3, damage: cfg.damage, color: cfg.color, life: 0.85,
        });
      }
    } else if (weaponId === 'lance') {
      this.fireLance(mx, my, aim, cfg.damage, cfg.color);
    } else if (weaponId === 'repeater') {
      const spread = (this.rng.next() - 0.5) * ((6 * Math.PI) / 180);
      const dir = rotateVec(aim, spread);
      this.spawnPlayerProjectile({
        weapon: 'repeater', x: mx, y: my, vx: dir.x * cfg.speed, vy: dir.y * cfg.speed,
        radius: 3, damage: cfg.damage, color: cfg.color, life: 1.35,
      });
    } else {
      this.spawnPlayerProjectile({
        weapon: 'mortar', x: mx, y: my, vx: aim.x * cfg.speed, vy: aim.y * cfg.speed,
        radius: 5, damage: cfg.damage, color: cfg.color, life: 3,
        explosiveRadius: 46, gravity: 240,
      });
    }
  }

  private fireLance(ox: number, oy: number, aim: Vec2, damage: number, color: string): void {
    const maxDist = 620;
    let hitDist = maxDist;
    const obstacles: Rect[] = [];
    for (const plat of this.arena.platforms) {
      if (plat.kind === 'pillar' || plat.kind === 'solid' || plat.kind === 'barrier') {
        obstacles.push(plat);
      }
    }
    obstacles.push({ x: -100, y: FLOOR_Y, w: VIRTUAL_WIDTH + 200, h: 40 });
    for (const rect of obstacles) {
      const t = rayRectDistance(ox, oy, aim.x, aim.y, maxDist, rect);
      if (t !== null && t >= 0 && t < hitDist) hitDist = t;
    }
    const ex = ox + aim.x * hitDist;
    const ey = oy + aim.y * hitDist;
    this.beams.push({
      x1: ox, y1: oy, x2: ex, y2: ey, color, timer: 0.18, maxTimer: 0.18, width: 4,
    });
    for (const enemy of [...this.enemies]) {
      if (enemy.hp <= 0) continue;
      const r = enemyRect(enemy);
      const expanded = { x: r.x - 2, y: r.y - 2, w: r.w + 4, h: r.h + 4 };
      if (segmentRectHit(ox, oy, ex, ey, expanded)) this.damageEnemy(enemy, damage);
    }
    if (this.boss && this.boss.hp > 0) {
      const r = bossRect(this.boss);
      const expanded = { x: r.x - 2, y: r.y - 2, w: r.w + 4, h: r.h + 4 };
      if (segmentRectHit(ox, oy, ex, ey, expanded)) this.damageBoss(damage);
    }
    this.addShake(2);
  }

  private spawnPlayerProjectile(partial: Partial<Projectile> & { x: number; y: number }): void {
    const weapon = partial.weapon ?? 'sunbolt';
    const color = partial.color ?? WEAPONS[weapon as WeaponId]?.color ?? '#ffcf56';
    const proj: Projectile = {
      id: this.nextId++,
      fromPlayer: true,
      weapon,
      x: partial.x,
      y: partial.y,
      vx: partial.vx ?? 0,
      vy: partial.vy ?? 0,
      radius: partial.radius ?? 4,
      damage: partial.damage ?? 1,
      color,
      life: partial.life ?? 1.6,
      pierce: partial.pierce ?? 0,
      hitIds: partial.hitIds ? [...partial.hitIds] : [],
      explosiveRadius: partial.explosiveRadius,
      bouncesLeft: partial.bouncesLeft,
      gravity: partial.gravity,
    };
    this.projectiles.push(proj);
  }

  private spawnMuzzleFlash(x: number, y: number, ax: number, ay: number, color: string): void {
    for (let i = 0; i < 3; i++) {
      const spread = (this.rng.next() - 0.5) * 0.8;
      this.particles.push({
        x, y,
        vx: ax * 90 + -ay * 50 * spread,
        vy: ay * 90 + ax * 50 * spread,
        size: 2, color, life: 0.09, maxLife: 0.09, gravity: 0,
      });
    }
  }

  private updateEmergencySpark(dt: number): void {
    const p = this.player;
    if (!p.alive) return;
    if (p.ammo > 0) {
      this.emergencySparkTimer = 0;
      p.emergencySparkTimer = 0;
      return;
    }
    this.emergencySparkTimer += dt;
    p.emergencySparkTimer = this.emergencySparkTimer;
    if (this.emergencySparkTimer >= EMERGENCY_SPARK_DELAY) {
      this.emergencySparkTimer = 0;
      p.emergencySparkTimer = 0;
      const offset = this.rng.next() < 0.5 ? -24 : 24;
      const x = clamp(p.x + p.w / 2 + offset, ARENA_LEFT + 8, ARENA_RIGHT - 8);
      const y = clamp(p.y - 18, ARENA_TOP + 8, FLOOR_Y - 8);
      this.spawnShardAt(x, y, offset * -0.6, -40, 1, false);
      this.addFloatingText(x, y - 6, 'EMERGENCY SHARD', '#5ce67e', 0.9, 0.8);
    }
  }

  private spawnShardAt(
    x: number, y: number, vx: number, vy: number, value: number, superShard: boolean
  ): void {
    const shard = spawnShard(this.nextId++, x, y, vx, vy, value, superShard);
    if (shard) this.shards.push(shard);
  }

  private spawnShardsBurst(x: number, y: number, count: number, superCount = 0): void {
    const total = Math.max(0, Math.round(count));
    for (let i = 0; i < total; i++) {
      const isSuper = i < superCount;
      const vx = this.rng.range(-60, 60);
      const vy = this.rng.range(-150, -40);
      const sx = clamp(x + this.rng.range(-8, 8), ARENA_LEFT + 4, ARENA_RIGHT - 4);
      const sy = clamp(y + this.rng.range(-6, 4), ARENA_TOP + 4, FLOOR_Y - 8);
      this.spawnShardAt(sx, sy, vx, vy, isSuper ? 3 : 1, isSuper);
    }
  }

  private spawnEnemy(kind: EnemyKind, posOverride?: { x: number; y: number }): Enemy {
    const waveScale = waveDifficultyScale(this.director.wave);
    const enemy = createEnemy(this.nextId++, kind, this.rng, waveScale, posOverride);
    this.enemies.push(enemy);
    return enemy;
  }

  private spawnBoss(kind: BossKind): Boss {
    const waveScale = waveDifficultyScale(this.director.wave);
    const boss = createBoss(this.nextId++, kind, waveScale);
    this.boss = boss;
    this.audio.setTrack('boss');
    this.addFloatingText(VIRTUAL_WIDTH / 2, 80, boss.name, '#ff5277', 1.4, 1.2);
    this.addShake(6);
    return boss;
  }

  private updateEnemies(dt: number): void {
    const frozen = this.freezeTimer > 0;
    const p = this.player;
    for (const enemy of [...this.enemies]) {
      if (!this.enemies.includes(enemy)) continue;
      if (enemy.hitFlash > 0) enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
      updateEnemy(
        enemy,
        p,
        dt,
        this.arena,
        this.shards,
        frozen,
        this.rng,
        this.handleSpawnProjectile,
        this.handleStealShard,
        this.handleDropStolen
      );
      if (!this.enemies.includes(enemy)) continue;

      if (!enemy.airborne) {
        const floorY = FLOOR_Y - enemy.h;
        if (enemy.y > floorY) enemy.y = floorY;
        if (enemy.x < ARENA_LEFT) {
          enemy.x = ARENA_LEFT;
          enemy.vx = Math.abs(enemy.vx);
          enemy.facing = 1;
        } else if (enemy.x + enemy.w > ARENA_RIGHT) {
          enemy.x = ARENA_RIGHT - enemy.w;
          enemy.vx = -Math.abs(enemy.vx);
          enemy.facing = -1;
        }
      } else {
        enemy.x = clamp(enemy.x, ARENA_LEFT, ARENA_RIGHT - enemy.w);
        enemy.y = clamp(enemy.y, ARENA_TOP, FLOOR_Y - enemy.h);
      }

      if (p.alive && aabbOverlap(playerRect(p), enemyRect(enemy))) {
        this.hurtPlayer(1);
      }
    }
  }

  private updateBoss(dt: number): void {
    const b = this.boss;
    if (!b) return;
    if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt);
    const frozen = this.freezeTimer > 0;
    updateBoss(
      b,
      this.player,
      dt,
      this.arena,
      frozen,
      this.handleSpawnOrb,
      this.handleSpawnLaser,
      this.handleSpawnMinion,
      this.handleDropShards,
      this.handleBossPhase
    );
    if (this.boss && this.boss.hp > 0) {
      if (this.player.alive && aabbOverlap(playerRect(this.player), bossRect(b))) {
        this.hurtPlayer(1);
      }
    }
  }

  private updateProjectiles(dt: number): void {
    const survivors: Projectile[] = [];
    const player = this.player;

    for (const proj of this.projectiles) {
      proj.x += proj.vx * dt;
      proj.y += proj.vy * dt;
      if (proj.gravity) proj.vy += proj.gravity * dt;
      proj.life -= dt;

      if (proj.life <= 0) {
        if (proj.explosiveRadius) this.explodeMortar(proj.x, proj.y, proj.damage);
        continue;
      }
      if (proj.x < -20 || proj.x > VIRTUAL_WIDTH + 20 || proj.y < -20 || proj.y > VIRTUAL_HEIGHT + 20) {
        continue;
      }

      let consumed = false;
      for (const plat of this.arena.platforms) {
        if (plat.kind === 'oneway' || plat.kind === 'hazard' || plat.kind === 'conveyor') continue;
        if (!circleRectOverlap(proj.x, proj.y, proj.radius, plat)) continue;
        if (plat.kind === 'barrier') {
          if (proj.fromPlayer) {
            const incomingVy = proj.vy;
            proj.vy = -proj.vy;
            if (proj.vx > 0) proj.x = plat.x - proj.radius - 1;
            else if (proj.vx < 0) proj.x = plat.x + plat.w + proj.radius + 1;
            else if (incomingVy > 0) proj.y = plat.y - proj.radius - 1;
            else if (incomingVy < 0) proj.y = plat.y + plat.h + proj.radius + 1;
          } else {
            this.spawnBurst(proj.x, proj.y, 3, '#3bf4fb');
            consumed = true;
          }
          break;
        }
        if (proj.explosiveRadius) this.explodeMortar(proj.x, proj.y, proj.damage);
        else this.spawnBurst(proj.x, proj.y, 3, proj.color);
        consumed = true;
        break;
      }
      if (consumed) continue;

      if (proj.y + proj.radius >= FLOOR_Y) {
        if (proj.explosiveRadius) this.explodeMortar(proj.x, FLOOR_Y - 2, proj.damage);
        else this.spawnBurst(proj.x, FLOOR_Y - 2, 3, proj.color);
        continue;
      }

      if (proj.fromPlayer) {
        for (const enemy of [...this.enemies]) {
          if (enemy.hp <= 0) continue;
          if (proj.hitIds.includes(enemy.id)) continue;
          if (!circleRectOverlap(proj.x, proj.y, proj.radius, enemyRect(enemy))) continue;
          proj.hitIds.push(enemy.id);
          if (proj.explosiveRadius) {
            this.explodeMortar(proj.x, proj.y, proj.damage);
            consumed = true;
          } else {
            this.damageEnemy(enemy, proj.damage);
            if (proj.pierce > 0) proj.pierce -= 1;
            else consumed = true;
          }
          if (consumed) break;
        }
        if (!consumed && this.boss && this.boss.hp > 0) {
          if (
            !proj.hitIds.includes(this.boss.id) &&
            circleRectOverlap(proj.x, proj.y, proj.radius, bossRect(this.boss))
          ) {
            proj.hitIds.push(this.boss.id);
            if (proj.explosiveRadius) {
              this.explodeMortar(proj.x, proj.y, proj.damage);
              consumed = true;
            } else {
              this.damageBoss(proj.damage);
              if (proj.pierce > 0) proj.pierce -= 1;
              else consumed = true;
            }
          }
        }
        if (consumed) continue;
      } else if (circleRectOverlap(proj.x, proj.y, proj.radius, playerRect(player))) {
        this.spawnBurst(proj.x, proj.y, 4, proj.color);
        this.hurtPlayer(1);
        continue;
      }

      survivors.push(proj);
    }

    this.projectiles = survivors;
  }

  private explodeMortar(x: number, y: number, damage: number): void {
    const radius = 46;
    for (const enemy of [...this.enemies]) {
      if (enemy.hp <= 0) continue;
      const ecx = enemy.x + enemy.w / 2;
      const ecy = enemy.y + enemy.h / 2;
      if (dist(x, y, ecx, ecy) <= radius + Math.max(enemy.w, enemy.h) / 2) {
        this.damageEnemy(enemy, damage);
      }
    }
    if (this.boss && this.boss.hp > 0) {
      const bcx = this.boss.x + this.boss.w / 2;
      const bcy = this.boss.y + this.boss.h / 2;
      if (dist(x, y, bcx, bcy) <= radius + Math.max(this.boss.w, this.boss.h) / 2) {
        this.damageBoss(damage);
      }
    }
    this.spawnBurst(x, y, 18, '#ffa938', 150);
    this.spawnBurst(x, y, 8, '#ffe27a', 220);
    this.audio.playExplosion(false);
    this.addShake(7);
    this.triggerHitstop(0.045);
    this.addScorch(x, y);
  }

  private addScorch(x: number, impactY: number): void {
    const floorY = impactY >= FLOOR_Y - 12 ? FLOOR_Y : Math.min(impactY + 8, FLOOR_Y);
    this.scorches.push({
      x: clamp(x, ARENA_LEFT, ARENA_RIGHT - 24),
      y: floorY - 2,
      w: 26,
      color: '#141018',
      alpha: 0.55,
    });
    if (this.scorches.length > 40) this.scorches.shift();
    for (let i = 0; i < 3; i++) {
      this.particles.push({
        x: clamp(x + this.rng.range(-12, 12), ARENA_LEFT, ARENA_RIGHT),
        y: floorY - 1,
        vx: 0, vy: 0, size: 5, color: '#1c121a', life: 4.5, maxLife: 4.5,
        gravity: 0, persistOnFloor: true,
      });
    }
  }

  private updateBeams(dt: number): void {
    for (const beam of this.beams) beam.timer -= dt;
    this.beams = this.beams.filter((b) => b.timer > 0);
  }

  private updateParticles(dt: number): void {
    const alive: Particle[] = [];
    for (const pt of this.particles) {
      pt.life -= dt;
      if (pt.life <= 0) continue;
      pt.vy += pt.gravity * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      if (pt.y >= FLOOR_Y) {
        pt.y = FLOOR_Y;
        if (pt.persistOnFloor) {
          pt.vx = 0;
          pt.vy = 0;
        } else {
          pt.vy = 0;
          pt.vx *= 0.55;
        }
      }
      alive.push(pt);
    }
    this.particles = alive;
  }

  private updateFloatingTexts(dt: number): void {
    const alive: FloatingText[] = [];
    for (const ft of this.floatingTexts) {
      ft.life -= dt;
      if (ft.life <= 0) continue;
      ft.y += ft.vy * dt;
      ft.vy *= 0.96;
      alive.push(ft);
    }
    this.floatingTexts = alive;
  }

  private updatePowerUpDrops(dt: number): void {
    const p = this.player;
    const survivors: PowerUpDrop[] = [];
    for (const drop of this.powerUps) {
      drop.life -= dt;
      if (drop.life <= 0) continue;
      drop.bobPhase += dt;
      if (drop.y < FLOOR_Y - 12) {
        drop.vy += 220 * dt;
        drop.y += drop.vy * dt;
        if (drop.y > FLOOR_Y - 12) {
          drop.y = FLOOR_Y - 12;
          drop.vy = 0;
        }
      }
      const rect: Rect = { x: drop.x - 8, y: drop.y - 8, w: 16, h: 16 };
      if (p.alive && aabbOverlap(playerRect(p), rect)) {
        this.applyPowerUp(drop.kind);
        continue;
      }
      survivors.push(drop);
    }
    this.powerUps = survivors;
  }

  private spawnPowerUp(kind: PowerUpKind, x: number, y: number): void {
    this.powerUps.push({
      id: this.nextId++,
      kind,
      x: clamp(x, ARENA_LEFT + 12, ARENA_RIGHT - 12),
      y: clamp(y, ARENA_TOP + 10, FLOOR_Y - 40),
      vy: -20,
      life: 11,
      bobPhase: this.rng.range(0, Math.PI * 2),
    });
    this.addFloatingText(x, y - 12, kind.toUpperCase(), '#3bf4fb', 1.1, 0.9);
  }

  private applyPowerUp(kind: PowerUpKind): void {
    const p = this.player;
    if (kind === 'speed') p.speedBoostTimer = POWERUP_DURATION.speed;
    else if (kind === 'magnet') p.magnetTimer = POWERUP_DURATION.magnet;
    else if (kind === 'freeze') this.freezeTimer = POWERUP_DURATION.freeze;
    else if (!p.shield) p.shield = true;
    else p.lives = Math.min(MAX_LIVES, p.lives + 1);
    this.audio.playPowerUp();
    this.addFloatingText(p.x + p.w / 2, p.y - 16, `${kind.toUpperCase()}!`, '#3bf4fb', 0.9, 0.9);
    this.spawnBurst(p.x + p.w / 2, p.y + p.h / 2, 10, '#3bf4fb');
  }

  private updateEdgeTurrets(): void {
    for (const turret of this.director.turrets) {
      if (turret.state !== 'firing') continue;
      const beamY = turret.y;
      const p = this.player;
      if (p.y <= beamY + 5 && p.y + p.h >= beamY - 5) {
        this.hurtPlayer(1);
      }
    }
  }

  private updateHazardDamage(): void {
    const p = this.player;
    if (!p.alive) return;
    for (const plat of this.arena.platforms) {
      if (plat.kind === 'hazard' && plat.active && aabbOverlap(playerRect(p), plat)) {
        this.hurtPlayer(1);
      }
    }
  }

  private triggerHitstop(seconds: number): void {
    this.hitstopTimer = Math.max(this.hitstopTimer, seconds);
  }

  private addShake(magnitude: number): void {
    this.shakeMagnitude = Math.min(14, Math.max(this.shakeMagnitude, magnitude));
  }

  private addFloatingText(
    x: number, y: number, text: string, color: string, life: number, scale = 1
  ): void {
    this.floatingTexts.push({ x, y, vy: -28, text, color, life, maxLife: life, scale });
  }

  private spawnBurst(x: number, y: number, count: number, color: string, speed = 110): void {
    for (let i = 0; i < count; i++) {
      const angle = this.rng.range(0, Math.PI * 2);
      const spd = this.rng.range(speed * 0.35, speed);
      const life = this.rng.range(0.22, 0.5);
      this.particles.push({
        x, y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        size: this.rng.int(1, 3),
        color, life, maxLife: life, gravity: 260,
      });
    }
  }

  damageEnemy(enemy: Enemy, amount: number): void {
    if (enemy.hp <= 0 || !this.enemies.includes(enemy)) return;
    enemy.hp -= amount;
    enemy.hitFlash = 0.12;
    this.audio.playHit();
    this.spawnBurst(enemy.x + enemy.w / 2, enemy.y + enemy.h / 2, 3, '#fff3c4', 70);
    if (enemy.hp <= 0) this.killEnemy(enemy);
  }

  private killEnemy(enemy: Enemy): void {
    const idx = this.enemies.indexOf(enemy);
    if (idx < 0) return;
    this.enemies.splice(idx, 1);
    this.director.onEnemyKilled();
    this.waveKillCount += 1;
    this.enemiesKilled += 1;
    if (this.enemiesKilled === 1) this.unlockAchievementById('first_blood');

    const points = Math.round(enemy.scoreValue * this.comboMult);
    this.score += points;
    this.addFloatingText(enemy.x + enemy.w / 2, enemy.y - 4, `+${points}`, '#ffcf56', 0.75, 0.9);
    const big = enemy.kind === 'brute' || enemy.kind === 'geode';
    this.triggerHitstop(big ? 0.06 : 0.03);
    this.addShake(big ? 5 : 2);
    this.audio.playExplosion(big);
    this.spawnBurst(enemy.x + enemy.w / 2, enemy.y + enemy.h / 2, big ? 14 : 8, '#ffcf56');

    const cx = enemy.x + enemy.w / 2;
    const cy = enemy.y + enemy.h / 2;
    if (enemy.kind === 'geode') {
      this.spawnShardsBurst(cx, cy, 8, 1);
    } else {
      this.spawnShardsBurst(cx, cy, enemy.shardDrops, 0);
    }
    this.handleDropStolen(enemy);

    if (enemy.kind === 'prism' && !this.splitPrismIds.has(enemy.id)) {
      this.splitPrismIds.add(enemy.id);
      const spec = ENEMY_SPECS.prism;
      for (let i = 0; i < 2; i++) {
        const child = createEnemy(
          this.nextId++,
          'prism',
          this.rng,
          waveDifficultyScale(this.director.wave),
          {
            x: clamp(enemy.x + (i === 0 ? -14 : 14), ARENA_LEFT, ARENA_RIGHT - spec.w),
            y: clamp(enemy.y, ARENA_TOP, FLOOR_Y - spec.h),
          }
        );
        child.maxHp = Math.max(1, Math.round(enemy.maxHp * 0.4 * 10) / 10);
        child.hp = child.maxHp;
        child.vx = (i === 0 ? -1 : 1) * spec.speed * 1.4;
        child.facing = i === 0 ? -1 : 1;
        this.splitPrismIds.add(child.id);
        this.enemies.push(child);
      }
    }

    if (enemy.kind === 'geode' && this.rng.next() < 0.25) {
      const kind = this.scheduledPowerUp ?? this.rng.pick(POWER_UP_ORDER);
      if (!this.powerUpDropped) {
        this.powerUpDropped = true;
        this.spawnPowerUp(kind, cx, cy);
      }
    }
    if (this.scheduledPowerUp && !this.powerUpDropped && this.waveKillCount >= this.waveKillThreshold) {
      this.powerUpDropped = true;
      this.spawnPowerUp(this.scheduledPowerUp, cx, cy);
    }
  }

  damageBoss(amount: number): void {
    const b = this.boss;
    if (!b || b.hp <= 0) return;
    b.hp -= amount;
    b.hitFlash = 0.1;
    this.audio.playHit();
    this.spawnBurst(b.x + b.w / 2, b.y + b.h / 2, 3, '#fff3c4', 80);
    if (b.hp <= 0) this.killBoss(b);
  }

  private killBoss(b: Boss): void {
    if (this.boss !== b) return;
    this.boss = null;
    this.director.onEnemyKilled();
    this.waveKillCount += 1;
    this.enemiesKilled += 1;
    if (this.enemiesKilled === 1) this.unlockAchievementById('first_blood');
    this.unlockAchievementById('boss_breaker');
    if (this.mode === 'arcade' && this.arena.wave === 10) {
      this.unlockAchievementById('arcade_champion');
    }
    this.audio.setTrack('arena');
    const points = Math.round(2000 * this.comboMult);
    this.score += points;
    this.addFloatingText(b.x + b.w / 2, b.y, `+${points}`, '#ffcf56', 1.2, 1.2);
    this.audio.playExplosion(true);
    this.addShake(12);
    this.triggerHitstop(0.14);
    this.spawnBurst(b.x + b.w / 2, b.y + b.h / 2, 26, '#ffcf56', 200);
    this.spawnBurst(b.x + b.w / 2, b.y + b.h / 2, 14, '#ff5277', 240);
    this.spawnShardsBurst(b.x + b.w / 2, b.y + b.h / 2, 6, 1);
  }

  hurtPlayer(amount = 1): void {
    const p = this.player;
    if (!p.alive || p.invulnTimer > 0) return;
    if (this.screen !== 'playing' && this.screen !== 'wave_clear') return;
    this.waveTookDamage = true;
    const char = CHARACTERS[p.characterId];
    if (p.shield) {
      p.shield = false;
      p.invulnTimer = INVULN_DURATION + char.invulnBonus;
      p.hurtTimer = 0.25;
      p.animState = 'hurt';
      this.audio.playHurt();
      this.addShake(5);
      this.triggerHitstop(0.04);
      this.spawnBurst(p.x + p.w / 2, p.y + p.h / 2, 12, '#3bf4fb');
      this.addFloatingText(p.x + p.w / 2, p.y - 10, 'SHIELD BREAK', '#3bf4fb', 0.8, 0.9);
      return;
    }
    p.lives = Math.max(0, p.lives - amount);
    p.invulnTimer = INVULN_DURATION + char.invulnBonus;
    p.hurtTimer = 0.3;
    p.animState = 'hurt';
    this.audio.playHurt();
    this.addShake(7);
    this.triggerHitstop(0.05);
    this.spawnBurst(p.x + p.w / 2, p.y + p.h / 2, 12, '#ff5277');
    this.addFloatingText(p.x + p.w / 2, p.y - 10, '-1 LIFE', '#ff5277', 0.9, 0.95);
    if (p.lives <= 0) {
      p.lives = 0;
      p.alive = false;
      p.animState = 'dead';
      this.screen = 'gameover';
      this.audio.setTrack('gameover');
      this.addShake(10);
    }
  }

  // ----- Sibling module callback adapters -----

  private handleSpawnProjectile = (...args: unknown[]): void => {
    const proj = this.parseEnemyProjectile(args, 'enemy_orb', '#f749a0');
    if (proj) this.projectiles.push(proj);
  };

  private handleSpawnOrb = (...args: unknown[]): void => {
    const proj = this.parseEnemyProjectile(args, 'boss_bolt', '#ff5277');
    if (proj) this.projectiles.push(proj);
  };

  private parseEnemyProjectile(
    args: unknown[],
    defaultWeapon: Projectile['weapon'],
    defaultColor: string
  ): Projectile | null {
    let x: number | undefined;
    let y: number | undefined;
    let vx: number | undefined;
    let vy: number | undefined;
    let damage = 1;
    let radius = 4;
    let color = defaultColor;
    let life = 5;
    let weapon: Projectile['weapon'] = defaultWeapon;

    // Exact enemyAI contract: (kind, from, to)
    if (
      typeof args[0] === 'string' &&
      typeof args[1] === 'object' && args[1] !== null &&
      typeof args[2] === 'object' && args[2] !== null
    ) {
      const kind = args[0];
      const from = args[1] as { x: number; y: number };
      const to = args[2] as { x: number; y: number };
      const dir = normalize(to.x - from.x, to.y - from.y);
      const spd = kind === 'enemy_mine' ? 60 : 130;
      return {
        id: this.nextId++,
        fromPlayer: false,
        weapon: kind === 'enemy_mine' ? 'enemy_mine' : defaultWeapon,
        x: from.x,
        y: from.y,
        vx: dir.x * spd,
        vy: dir.y * spd,
        radius: kind === 'enemy_mine' ? 5 : radius,
        damage,
        color: kind === 'enemy_mine' ? '#ff5a2a' : defaultColor,
        life,
        pierce: 0,
        hitIds: [],
      };
    }

    // Exact bossAI contract: spawnOrb(from, angleRad, speed)
    if (
      typeof args[0] === 'object' && args[0] !== null &&
      typeof (args[0] as { x?: unknown }).x === 'number' &&
      typeof args[1] === 'number' &&
      typeof args[2] === 'number'
    ) {
      const from = args[0] as { x: number; y: number };
      const angle = args[1];
      const speed = args[2];
      return {
        id: this.nextId++,
        fromPlayer: false,
        weapon: defaultWeapon,
        x: from.x,
        y: from.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: 4,
        damage,
        color: defaultColor,
        life,
        pierce: 0,
        hitIds: [],
      };
    }

    const obj = args.find(
      (a): a is Record<string, unknown> =>
        typeof a === 'object' && a !== null && typeof (a as { x?: unknown }).x === 'number'
    );
    if (obj) {
      x = obj.x as number;
      y = obj.y as number;
      if (typeof obj.vx === 'number') vx = obj.vx;
      if (typeof obj.vy === 'number') vy = obj.vy;
      if (typeof obj.damage === 'number') damage = obj.damage;
      if (typeof obj.radius === 'number') radius = obj.radius;
      if (typeof obj.color === 'string') color = obj.color;
      if (typeof obj.life === 'number') life = obj.life;
      if (typeof obj.weapon === 'string') weapon = obj.weapon as Projectile['weapon'];
    }
    const nums = args.filter((a): a is number => typeof a === 'number');
    if (x === undefined) x = nums[0];
    if (y === undefined) y = nums[1];
    if (vx === undefined) vx = nums.length >= 4 ? nums[2] : undefined;
    if (vy === undefined) vy = nums.length >= 4 ? nums[3] : undefined;
    if (nums.length >= 5 && damage === 1) damage = nums[4];

    if (x === undefined || y === undefined) {
      const enemyLike = args.find(
        (a): a is Record<string, unknown> =>
          typeof a === 'object' &&
          a !== null &&
          typeof (a as { x?: unknown }).x === 'number' &&
          typeof (a as { w?: unknown }).w === 'number'
      );
      if (!enemyLike) return null;
      x = (enemyLike.x as number) + (enemyLike.w as number) / 2;
      y = (enemyLike.y as number) + (enemyLike.h as number) / 2;
    }
    if (vx === undefined || vy === undefined) {
      const pcx = this.player.x + this.player.w / 2;
      const pcy = this.player.y + this.player.h / 2;
      const dir = normalize(pcx - x, pcy - y);
      const spd = weapon === 'boss_bolt' ? 145 : 125;
      vx = dir.x * spd;
      vy = dir.y * spd;
    }
    return {
      id: this.nextId++,
      fromPlayer: false,
      weapon,
      x,
      y,
      vx,
      vy,
      radius,
      damage,
      color,
      life,
      pierce: 0,
      hitIds: [],
    };
  }

  private handleStealShard = (...args: unknown[]): void => {
    const enemy = args.find(
      (a): a is Enemy =>
        typeof a === 'object' &&
        a !== null &&
        typeof (a as { stolenShards?: unknown }).stolenShards === 'number'
    );
    const shard = args.find(
      (a): a is Shard =>
        typeof a === 'object' &&
        a !== null &&
        typeof (a as { bobPhase?: unknown }).bobPhase === 'number' &&
        typeof (a as { superShard?: unknown }).superShard === 'boolean'
    );
    const nums = args.filter((a): a is number => typeof a === 'number');
    if (shard) {
      const idx = this.shards.indexOf(shard);
      if (idx >= 0) this.shards.splice(idx, 1);
    }
    if (enemy) {
      const amount = nums.length > 0 ? nums[0] : shard ? 1 : 1;
      enemy.stolenShards += amount;
    }
  };

  private handleDropStolen = (...args: unknown[]): void => {
    const enemy = args.find(
      (a): a is Enemy =>
        typeof a === 'object' &&
        a !== null &&
        typeof (a as { stolenShards?: unknown }).stolenShards === 'number'
    );
    if (enemy) {
      const count = Math.round(enemy.stolenShards);
      if (count > 0) {
        this.spawnShardsBurst(enemy.x + enemy.w / 2, enemy.y + enemy.h / 2, count, 0);
        enemy.stolenShards = 0;
      }
      return;
    }
    const nums = args.filter((a): a is number => typeof a === 'number');
    if (nums.length >= 3) {
      this.spawnShardsBurst(nums[0], nums[1], nums[2], nums[3] ?? 0);
    }
  };

  private handleSpawnLaser = (...args: unknown[]): void => {
    const obj = args.find(
      (a): a is Record<string, unknown> => typeof a === 'object' && a !== null
    );
    const nums = args.filter((a): a is number => typeof a === 'number');
    const b = this.boss;
    let x1: number;
    let y1: number;
    let x2: number;
    let y2: number;
    let angle = 0;
    let duration = 0.6;

    if (obj && (typeof obj.angle === 'number' || typeof obj.x1 === 'number')) {
      angle = typeof obj.angle === 'number' ? obj.angle : 0;
      duration = typeof obj.duration === 'number' ? obj.duration : 0.6;
      x1 = typeof obj.x1 === 'number' ? obj.x1 : (b ? b.x + b.w / 2 : VIRTUAL_WIDTH / 2);
      y1 = typeof obj.y1 === 'number' ? obj.y1 : (b ? b.y + b.h / 2 : ARENA_TOP);
      x2 = typeof obj.x2 === 'number' ? obj.x2 : x1 + Math.cos(angle) * 520;
      y2 = typeof obj.y2 === 'number' ? obj.y2 : y1 + Math.sin(angle) * 520;
    } else if (nums.length >= 4) {
      [x1, y1, x2, y2] = nums;
      angle = Math.atan2(y2 - y1, x2 - x1);
      duration = nums.length >= 5 ? nums[4] : 0.6;
    } else {
      angle = nums.length >= 1 ? nums[0] : 0;
      duration = nums.length >= 2 ? nums[1] : 0.6;
      x1 = b ? b.x + b.w / 2 : VIRTUAL_WIDTH / 2;
      y1 = b ? b.y + b.h / 2 : ARENA_TOP + 30;
      x2 = x1 + Math.cos(angle) * 520;
      y2 = y1 + Math.sin(angle) * 520;
    }

    this.beams.push({
      x1, y1, x2, y2, color: '#ff5277', timer: duration, maxTimer: duration, width: 8,
    });
    const pr = playerRect(this.player);
    const padded = { x: pr.x - 3, y: pr.y - 3, w: pr.w + 6, h: pr.h + 6 };
    if (segmentRectHit(x1, y1, x2, y2, padded)) {
      this.hurtPlayer(1);
    }
  };

  private handleSpawnMinion = (...args: unknown[]): void => {
    const obj = args.find(
      (a): a is Record<string, unknown> => typeof a === 'object' && a !== null
    );
    let kind: EnemyKind = 'skitter';
    const str = args.find((a): a is string => typeof a === 'string');
    if (str && str in ENEMY_SPECS) kind = str as EnemyKind;
    if (obj && typeof obj.kind === 'string' && obj.kind in ENEMY_SPECS) {
      kind = obj.kind as EnemyKind;
    }
    const nums = args.filter((a): a is number => typeof a === 'number');
    let pos: { x: number; y: number } | undefined;
    if (nums.length >= 2) {
      pos = { x: nums[0], y: nums[1] };
    } else if (obj && typeof obj.x === 'number' && typeof obj.y === 'number') {
      pos = { x: obj.x, y: obj.y };
    }
    this.spawnEnemy(kind, pos);
  };

  private handleDropShards = (...args: unknown[]): void => {
    const obj = args.find(
      (a): a is Record<string, unknown> =>
        typeof a === 'object' &&
        a !== null &&
        typeof (a as { x?: unknown }).x === 'number'
    );
    const nums = args.filter((a): a is number => typeof a === 'number');
    let x: number;
    let y: number;
    let count: number;
    let superCount = 0;
    if (obj) {
      x = (obj.x as number) + ((obj.w as number | undefined) ?? 0) / 2;
      y = (obj.y as number) + ((obj.h as number | undefined) ?? 0) / 2;
      count = nums[0] ?? 1;
      superCount = nums[1] ?? 0;
    } else if (nums.length >= 3) {
      x = nums[0];
      y = nums[1];
      count = nums[2];
      superCount = nums[3] ?? 0;
    } else if (nums.length === 2) {
      x = nums[0];
      y = nums[1];
      count = 2;
    } else {
      const b = this.boss;
      x = b ? b.x + b.w / 2 : VIRTUAL_WIDTH / 2;
      y = b ? b.y + b.h / 2 : ARENA_TOP + 40;
      count = nums[0] ?? 2;
    }
    this.spawnShardsBurst(x, y, count, superCount);
  };

  private handleBossPhase = (...args: unknown[]): void => {
    const nums = args.filter((a): a is number => typeof a === 'number');
    const bossObj = args.find(
      (a): a is Boss =>
        typeof a === 'object' && a !== null && typeof (a as { phase?: unknown }).phase === 'number'
    );
    const target = bossObj ?? this.boss ?? undefined;
    let phase: 1 | 2 | 3 = (target?.phase ?? 1) as 1 | 2 | 3;
    if (nums.length > 0) {
      const candidate = nums[nums.length - 1];
      if (candidate === 1 || candidate === 2 || candidate === 3) phase = candidate;
    }
    if (target) target.phase = phase;
    this.bossPhaseCount += 1;
    this.audio.playBossPhase();
    this.addShake(8);
    if (target) {
      const cx = target.x + target.w / 2;
      const cy = target.y + target.h / 2;
      this.spawnBurst(cx, cy, 20, '#ffcf56', 170);
      this.spawnBurst(cx, cy, 10, '#ff5277', 210);
      this.addFloatingText(cx, target.y - 8, `PHASE ${phase}!`, '#ffcf56', 1.1, 1.1);
    }
  };

  // ----- Rendering -----

  render(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    if (this.shakeMagnitude > 0.25) {
      const sx = Math.sin(this.time * 113) * this.shakeMagnitude;
      const sy = Math.cos(this.time * 97) * this.shakeMagnitude * 0.7;
      ctx.translate(Math.round(sx), Math.round(sy));
    }
    switch (this.screen) {
      case 'title':
        this.renderTitle(ctx);
        break;
      case 'select':
        this.renderSelect(ctx);
        break;
      case 'controls':
        this.renderControls(ctx);
        break;
      case 'scores':
        this.renderScores(ctx);
        break;
      default:
        this.renderWorld(ctx);
        if (this.screen === 'paused') this.renderPaused(ctx);
        else if (this.screen === 'wave_clear') this.renderWaveClear(ctx);
        else if (this.screen === 'gameover') this.renderGameOver(ctx);
        else if (this.screen === 'victory') this.renderVictory(ctx);
        break;
    }
    ctx.restore();
  }

  private drawText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    size: number,
    color: string,
    align: CanvasTextAlign = 'left',
    alpha = 1
  ): void {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.font = `${size}px "Press Start 2P", monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  private renderStars(ctx: CanvasRenderingContext2D, alpha = 1): void {
    for (const s of this.starSeeds) {
      const a = 0.3 + 0.55 * Math.abs(Math.sin(this.time * 1.7 + s.p));
      ctx.globalAlpha = a * alpha;
      ctx.fillStyle = '#f7f4e8';
      ctx.fillRect(Math.round(s.x), Math.round(s.y), s.s, s.s);
    }
    ctx.globalAlpha = 1;
  }

  private renderTitle(ctx: CanvasRenderingContext2D): void {
    const bg = this.assets.get('bg_title');
    if (bg) ctx.drawImage(bg, 0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
    else {
      ctx.fillStyle = '#120c1c';
      ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
      this.renderStars(ctx, 0.9);
    }
    ctx.fillStyle = 'rgba(7, 6, 15, 0.55)';
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
    this.drawText(ctx, 'SOLSHARD', VIRTUAL_WIDTH / 2, 62, 26, '#ffcf56', 'center');
    this.drawText(
      ctx,
      'MESOAMERICAN CYBER-ALCHEMICAL RELIQUARY',
      VIRTUAL_WIDTH / 2,
      88,
      7,
      '#3bf4fb',
      'center'
    );
    this.drawText(
      ctx,
      '10 WAVES · 3 LIVES · CLOSED SHARD ECONOMY',
      VIRTUAL_WIDTH / 2,
      104,
      7,
      '#f7f4e8',
      'center'
    );

    for (let i = 0; i < TITLE_ITEMS.length; i++) {
      const selected = i === this.titleIndex;
      const y = 150 + i * 20;
      const pulse = selected ? 0.75 + 0.25 * Math.sin(this.time * 6) : 0.85;
      this.drawText(
        ctx,
        `${selected ? '> ' : '  '}${TITLE_ITEMS[i]}`,
        VIRTUAL_WIDTH / 2,
        y,
        selected ? 10 : 8,
        selected ? '#ffcf56' : '#c9c2d6',
        'center',
        pulse
      );
    }

    this.drawText(
      ctx,
      'A/D MOVE · W/SPACE JUMP · J FIRE · K BASH · 1-5 WEAPON',
      VIRTUAL_WIDTH / 2,
      232,
      6,
      '#8f88a3',
      'center'
    );
    this.drawText(
      ctx,
      'MOVE: A/D · CONFIRM: ENTER · BACK: ESC · MUTE: M',
      VIRTUAL_WIDTH / 2,
      246,
      6,
      '#8f88a3',
      'center'
    );
  }

  private renderSelect(ctx: CanvasRenderingContext2D): void {
    renderCharacterSelect(ctx, {
      selectedIdx: this.selectIndex,
      chars: CHARACTER_ORDER.map((id) => CHARACTERS[id]),
      time: this.time,
      assets: this.assets,
    });
    this.drawText(ctx, `MODE: ${this.mode.toUpperCase()}`, VIRTUAL_WIDTH - 8, 8, 5, '#3bf4fb', 'right');
  }

  private renderControls(ctx: CanvasRenderingContext2D): void {
    renderControlsScreen(ctx, { time: this.time });
  }

  private renderScores(ctx: CanvasRenderingContext2D): void {
    renderScoresScreen(ctx, {
      scores: this.highScores,
      unlocked: this.unlocked,
      time: this.time,
      initials: this.initialsEntry
        ? { slots: this.initialsSlots, index: this.initialsIndex }
        : undefined,
    });
  }

  private renderBackdrop(ctx: CanvasRenderingContext2D): void {
    const bg = this.assets.get(this.arena.backdropKey);
    if (bg) {
      ctx.drawImage(bg, 0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
    } else {
      ctx.fillStyle = '#0c0a18';
      ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
      this.renderStars(ctx, 0.8);
      ctx.fillStyle = this.arena.accentColor;
      ctx.globalAlpha = 0.12;
      ctx.fillRect(0, ARENA_TOP, VIRTUAL_WIDTH, 36);
      ctx.globalAlpha = 1;
    }
  }

  private renderFloor(ctx: CanvasRenderingContext2D): void {
    const tile = this.assets.get(this.arena.tileKey);
    if (tile) {
      for (let x = 0; x < VIRTUAL_WIDTH; x += 24) {
        ctx.drawImage(tile, x, FLOOR_Y, 24, VIRTUAL_HEIGHT - FLOOR_Y);
      }
    } else {
      ctx.fillStyle = this.arena.floorColor;
      ctx.fillRect(0, FLOOR_Y, VIRTUAL_WIDTH, VIRTUAL_HEIGHT - FLOOR_Y);
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(0, FLOOR_Y - 1, VIRTUAL_WIDTH, 1);
  }

  private renderPlatforms(ctx: CanvasRenderingContext2D): void {
    for (const plat of this.arena.platforms) {
      if (plat.kind === 'pillar' || plat.kind === 'solid') {
        ctx.fillStyle = '#2c2640';
        ctx.fillRect(plat.x, plat.y, plat.w, plat.h);
        ctx.fillStyle = this.arena.accentColor;
        ctx.globalAlpha = 0.5;
        ctx.fillRect(plat.x, plat.y, plat.w, 2);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.strokeRect(plat.x + 0.5, plat.y + 0.5, plat.w - 1, plat.h - 1);
      } else if (plat.kind === 'oneway') {
        ctx.fillStyle = '#4a4160';
        ctx.fillRect(plat.x, plat.y, plat.w, plat.h);
        ctx.fillStyle = this.arena.accentColor;
        ctx.globalAlpha = 0.7;
        ctx.fillRect(plat.x, plat.y, plat.w, 2);
        ctx.globalAlpha = 1;
      } else if (plat.kind === 'barrier') {
        ctx.fillStyle = '#f749a0';
        ctx.globalAlpha = 0.65 + 0.25 * Math.sin(this.time * 9 + plat.x);
        ctx.fillRect(plat.x, plat.y, plat.w, plat.h);
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(plat.x + 2, plat.y + 2, Math.max(1, plat.w - 4), plat.h - 4);
        ctx.globalAlpha = 1;
      } else if (plat.kind === 'conveyor') {
        ctx.fillStyle = '#3d2f33';
        ctx.fillRect(plat.x, plat.y, plat.w, plat.h);
        ctx.fillStyle = '#ff9a3c';
        const dir = (plat.conveyorSpeed ?? 1) >= 0 ? 1 : -1;
        const offset = ((this.time * 34 * dir) % 12 + 12) % 12;
        for (let sx = plat.x + offset; sx < plat.x + plat.w; sx += 12) {
          const arrowX = Math.max(plat.x, Math.min(plat.x + plat.w - 4, sx));
          ctx.fillRect(arrowX, plat.y + 1, 3, plat.h - 2);
        }
      } else if (plat.kind === 'hazard') {
        const active = Boolean(plat.active);
        ctx.fillStyle = active ? '#ff5a2a' : '#3a2428';
        ctx.globalAlpha = active ? 0.75 + 0.25 * Math.sin(this.time * 18) : 0.85;
        ctx.fillRect(plat.x, plat.y, plat.w, plat.h);
        ctx.globalAlpha = 1;
      }
    }
  }

  private renderWorld(ctx: CanvasRenderingContext2D): void {
    this.renderBackdrop(ctx);
    this.renderFloor(ctx);

    for (const scorch of this.scorches) {
      ctx.globalAlpha = scorch.alpha;
      ctx.fillStyle = scorch.color;
      ctx.fillRect(scorch.x, scorch.y, scorch.w, 4);
    }
    ctx.globalAlpha = 1;

    this.renderPlatforms(ctx);

    for (const drop of this.powerUps) {
      const bob = Math.sin(this.time * 4 + drop.bobPhase) * 2.5;
      const cx = drop.x;
      const cy = drop.y + bob;
      const ok = this.assets.drawSprite(ctx, `powerup_${drop.kind}`, cx, cy, 16, 16);
      if (!ok) {
        const colors: Record<PowerUpKind, string> = {
          speed: '#5ce67e',
          magnet: '#3bf4fb',
          freeze: '#7be8ff',
          aegis: '#ffcf56',
        };
        ctx.fillStyle = colors[drop.kind];
        ctx.beginPath();
        ctx.arc(cx, cy, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    for (const shard of this.shards) {
      const bob = shard.grounded ? Math.sin(this.time * 5 + shard.bobPhase) * 1.5 : 0;
      const blink = shard.life < 2.2 ? (Math.sin(shard.life * 20) > 0 ? 1 : 0.25) : 1;
      const key = shard.superShard ? 'shard_super' : 'shard_gold';
      const size = shard.superShard ? 14 : 10;
      const ok = this.assets.drawSprite(ctx, key, shard.x, shard.y + bob, size, size, false, blink);
      if (!ok) {
        ctx.globalAlpha = blink;
        ctx.fillStyle = shard.superShard ? '#ffcf56' : '#ffe27a';
        ctx.fillRect(Math.round(shard.x - size / 2), Math.round(shard.y + bob - size / 2), size, size);
        ctx.globalAlpha = 1;
      }
    }

    for (const enemy of this.enemies) {
      const spec = ENEMY_SPECS[enemy.kind];
      const cx = enemy.x + enemy.w / 2;
      const cy = enemy.y + enemy.h / 2;
      const ok = this.assets.drawSprite(ctx, spec.spriteKey, cx, cy, enemy.w + 4, enemy.h + 4, enemy.facing < 0);
      if (!ok) {
        const colors: Record<EnemyKind, string> = {
          skitter: '#5ce67e', beetle: '#3bf4fb', brute: '#8f6a4a', wisp: '#c97bff',
          spire: '#ff9a3c', bomber: '#ff5a2a', geode: '#ffcf56', leech: '#f749a0', prism: '#7be8ff',
        };
        ctx.fillStyle = colors[enemy.kind];
        ctx.fillRect(enemy.x, enemy.y, enemy.w, enemy.h);
      }
      if (this.freezeTimer > 0) {
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = '#7be8ff';
        ctx.fillRect(enemy.x, enemy.y, enemy.w, enemy.h);
        ctx.globalAlpha = 1;
      }
      if (enemy.hitFlash > 0) {
        ctx.globalAlpha = 0.65;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(enemy.x, enemy.y, enemy.w, enemy.h);
        ctx.globalAlpha = 1;
      }
      if (enemy.kind === 'beetle' || enemy.kind === 'brute' || enemy.kind === 'prism') {
        const ratio = Math.max(0, enemy.hp / enemy.maxHp);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(enemy.x, enemy.y - 5, enemy.w, 2);
        ctx.fillStyle = '#ff5277';
        ctx.fillRect(enemy.x, enemy.y - 5, enemy.w * ratio, 2);
      }
    }

    if (this.boss) {
      const b = this.boss;
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      const ok = this.assets.drawSprite(ctx, `boss_${b.kind}`, cx, cy, b.w + 8, b.h + 8);
      if (!ok) {
        ctx.fillStyle = b.enraged ? '#ff5a2a' : '#8f2d5a';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.fillStyle = '#ffcf56';
        ctx.fillRect(cx - 8, cy - 10, 16, 6);
      }
      if (b.hitFlash > 0) {
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.globalAlpha = 1;
      }
    }

    // Player sprite with fallback.
    const p = this.player;
    const char = CHARACTERS[p.characterId];
    let spriteState = 'idle';
    if (p.animState === 'run') spriteState = 'run';
    else if (p.animState === 'jump') spriteState = 'jump';
    else if (p.animState === 'shoot') spriteState = 'shoot';
    const blink = p.invulnTimer > 0 && Math.floor(p.invulnTimer * 18) % 2 === 0 ? 0.35 : 1;
    const pKey = `player_${p.characterId}_${spriteState}`;
    const pOk = this.assets.drawSprite(
      ctx, pKey, p.x + p.w / 2, p.y + p.h / 2, p.w + 4, p.h,
      p.facing < 0, blink
    );
    if (!pOk) {
      ctx.globalAlpha = blink;
      ctx.fillStyle = char.accent;
      ctx.fillRect(p.x, p.y, p.w, p.h);
      ctx.fillStyle = '#0d0a1a';
      ctx.fillRect(p.x + (p.facing > 0 ? p.w - 11 : 5), p.y + 8, 6, 6);
      ctx.globalAlpha = 1;
    }
    if (p.shield) {
      ctx.strokeStyle = '#3bf4fb';
      ctx.globalAlpha = 0.65 + 0.25 * Math.sin(this.time * 8);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x + p.w / 2, p.y + p.h / 2, p.w * 0.85, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (p.bashFlashTimer > 0) {
      ctx.strokeStyle = '#ffe27a';
      ctx.globalAlpha = Math.min(1, p.bashFlashTimer * 5);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x + p.w / 2, p.y + p.h / 2, BASH_RADIUS * 0.7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    for (const proj of this.projectiles) {
      ctx.beginPath();
      ctx.fillStyle = proj.color;
      ctx.arc(proj.x, proj.y, proj.radius, 0, Math.PI * 2);
      ctx.fill();
      if (proj.explosiveRadius) {
        ctx.strokeStyle = '#ffe27a';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    for (const beam of this.beams) {
      const a = Math.max(0, beam.timer / beam.maxTimer);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = beam.color;
      ctx.lineWidth = beam.width * (0.5 + a * 0.8);
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1, beam.width * 0.35);
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.stroke();
      ctx.restore();
    }

    for (const turret of this.director.turrets) {
      const edgeX = turret.side === 'left' ? ARENA_LEFT : ARENA_RIGHT;
      ctx.fillStyle = '#ff6b3d';
      ctx.fillRect(edgeX - 4, turret.y - 6, 8, 12);
      if (turret.state === 'telegraph') {
        const pulse = 0.35 + 0.45 * Math.abs(Math.sin(this.time * 16));
        ctx.globalAlpha = pulse;
        ctx.fillStyle = '#ff6b3d';
        ctx.fillRect(ARENA_LEFT, turret.y - 1, VIRTUAL_WIDTH - 24, 2);
        ctx.globalAlpha = 1;
      } else if (turret.state === 'firing') {
        ctx.fillStyle = '#ffcf56';
        ctx.fillRect(ARENA_LEFT, turret.y - 3, VIRTUAL_WIDTH - 24, 6);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(ARENA_LEFT, turret.y - 1, VIRTUAL_WIDTH - 24, 2);
      }
    }

    for (const pt of this.particles) {
      const a = Math.max(0, Math.min(1, pt.life / pt.maxLife));
      ctx.globalAlpha = a;
      ctx.fillStyle = pt.color;
      ctx.fillRect(Math.round(pt.x - pt.size / 2), Math.round(pt.y - pt.size / 2), pt.size, pt.size);
    }
    ctx.globalAlpha = 1;

    for (const ft of this.floatingTexts) {
      const a = Math.max(0, Math.min(1, ft.life / ft.maxLife));
      this.drawText(
        ctx, ft.text, ft.x, ft.y, Math.round(7 * (ft.scale ?? 1)), ft.color, 'center', a
      );
    }

    if (this.arena.darkness > 0) {
      const pcx = p.x + p.w / 2;
      const pcy = p.y + p.h / 2;
      const grad = ctx.createRadialGradient(pcx, pcy, 0, pcx, pcy, 110);
      grad.addColorStop(0, 'rgba(4, 4, 12, 0)');
      grad.addColorStop(0.62, 'rgba(4, 4, 12, 0.08)');
      grad.addColorStop(1, `rgba(4, 4, 12, ${this.arena.darkness})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
    }

    this.renderHud(ctx);
  }

  private renderHud(ctx: CanvasRenderingContext2D): void {
    const p = this.player;
    ctx.fillStyle = 'rgba(7, 6, 15, 0.72)';
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, 26);

    for (let i = 0; i < p.lives; i++) {
      const ok = this.assets.drawSprite(ctx, 'hud_heart', 12 + i * 13, 12, 12, 12);
      if (!ok) {
        ctx.fillStyle = '#ff5277';
        ctx.fillRect(6 + i * 13, 7, 10, 10);
      }
    }
    let hx = 8 + p.lives * 13;
    if (p.shield) {
      const ok = this.assets.drawSprite(ctx, 'hud_shield', hx + 4, 12, 12, 12);
      if (!ok) {
        ctx.fillStyle = '#3bf4fb';
        ctx.fillRect(hx, 7, 10, 10);
      }
      hx += 14;
    }

    const weapon = WEAPONS[p.weapon];
    const ammoColor = p.ammo > 0 ? '#ffcf56' : '#ff5277';
    this.drawText(ctx, String(Math.round(p.ammo)), 100, 15, 14, ammoColor, 'left');
    this.drawText(ctx, weapon.shortName, 128, 10, 6, '#3bf4fb', 'left');
    this.drawText(ctx, `x${this.combo}`, 128, 20, 6, '#f749a0', 'left');

    this.drawText(ctx, String(this.score).padStart(6, '0'), VIRTUAL_WIDTH - 8, 10, 8, '#f7f4e8', 'right');
    this.drawText(
      ctx,
      `WAVE ${this.arena.wave}${this.mode === 'endless' ? ' ENDLESS' : ''}`,
      VIRTUAL_WIDTH - 8,
      21,
      6,
      this.arena.accentColor,
      'right'
    );

    if (this.boss) {
      const b = this.boss;
      const ratio = Math.max(0, b.hp / b.maxHp);
      this.drawText(ctx, b.name, VIRTUAL_WIDTH / 2 - 14, 9, 6, '#ff5277', 'center');
      const barX = 186;
      const barY = 15;
      const barW = 92;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(barX, barY, barW, 5);
      ctx.fillStyle = b.enraged ? '#ff5a2a' : '#ff5277';
      ctx.fillRect(barX, barY, barW * ratio, 5);
      ctx.strokeStyle = '#f7f4e8';
      ctx.lineWidth = 1;
      ctx.strokeRect(barX + 0.5, barY + 0.5, barW - 1, 4);
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i < b.phase ? '#ffcf56' : '#3a3350';
        ctx.fillRect(barX + barW + 4 + i * 6, barY, 4, 5);
      }
    }

    const activePowers: { kind: PowerUpKind; timer: number; duration: number }[] = [];
    if (p.speedBoostTimer > 0) activePowers.push({ kind: 'speed', timer: p.speedBoostTimer, duration: POWERUP_DURATION.speed });
    if (p.magnetTimer > 0) activePowers.push({ kind: 'magnet', timer: p.magnetTimer, duration: POWERUP_DURATION.magnet });
    if (this.freezeTimer > 0) activePowers.push({ kind: 'freeze', timer: this.freezeTimer, duration: POWERUP_DURATION.freeze });
    if (p.shield) activePowers.push({ kind: 'aegis', timer: 1, duration: 1 });
    const powerColors: Record<PowerUpKind, string> = {
      speed: '#5ce67e', magnet: '#3bf4fb', freeze: '#7be8ff', aegis: '#ffcf56',
    };
    activePowers.forEach((pw, i) => {
      const cx = 12 + i * 20;
      const cy = VIRTUAL_HEIGHT - 12;
      const ok = this.assets.drawSprite(ctx, `powerup_${pw.kind}`, cx, cy, 12, 12);
      if (!ok) {
        ctx.fillStyle = powerColors[pw.kind];
        ctx.fillRect(cx - 5, cy - 5, 10, 10);
      }
      const frac = Math.max(0, Math.min(1, pw.timer / pw.duration));
      ctx.strokeStyle = powerColors[pw.kind];
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();
    });

    if (this.audio.isMuted()) {
      this.drawText(ctx, 'M', VIRTUAL_WIDTH - 6, VIRTUAL_HEIGHT - 8, 6, '#f749a0', 'right');
    }
  }

  private renderOverlayPanel(ctx: CanvasRenderingContext2D, h: number): void {
    ctx.fillStyle = 'rgba(7, 6, 15, 0.78)';
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
    ctx.fillStyle = 'rgba(20, 16, 38, 0.92)';
    ctx.fillRect(70, VIRTUAL_HEIGHT / 2 - h / 2, VIRTUAL_WIDTH - 140, h);
    ctx.strokeStyle = '#ffcf56';
    ctx.lineWidth = 1;
    ctx.strokeRect(70.5, VIRTUAL_HEIGHT / 2 - h / 2 + 0.5, VIRTUAL_WIDTH - 141, h - 1);
  }

  private renderPaused(ctx: CanvasRenderingContext2D): void {
    renderPauseMenu(ctx, { pausedIdx: this.pausedIndex, muted: this.audio.isMuted() });
  }

  private renderWaveClear(ctx: CanvasRenderingContext2D): void {
    renderWaveClearBanner(ctx, {
      wave: this.arena.wave,
      stats: {
        kills: this.waveKillCount,
        score: this.score,
        combo: this.combo,
        nextWave: this.arena.wave + 1,
        mode: this.mode,
      },
      time: this.time,
    });
  }

  private renderGameOver(ctx: CanvasRenderingContext2D): void {
    this.renderOverlayPanel(ctx, 116);
    this.drawText(ctx, 'GAME OVER', VIRTUAL_WIDTH / 2, 102, 15, '#ff5277', 'center');
    this.drawText(ctx, `SCORE ${this.score}`, VIRTUAL_WIDTH / 2, 124, 8, '#ffcf56', 'center');
    this.drawText(ctx, `WAVE ${this.arena.wave} · ${this.mode.toUpperCase()}`, VIRTUAL_WIDTH / 2, 140, 7, '#3bf4fb', 'center');
    this.drawText(ctx, 'ENTER: TITLE', VIRTUAL_WIDTH / 2, 160, 7, '#f7f4e8', 'center');
  }

  private renderVictory(ctx: CanvasRenderingContext2D): void {
    const bg = this.assets.get('bg_victory');
    if (bg) ctx.drawImage(bg, 0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
    else {
      ctx.fillStyle = 'rgba(7, 6, 15, 0.72)';
      ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
    }
    ctx.fillStyle = 'rgba(7, 6, 15, 0.55)';
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
    this.drawText(ctx, 'SOLSHARD RESTORED', VIRTUAL_WIDTH / 2, 86, 16, '#ffcf56', 'center');
    this.drawText(ctx, 'THE ECLIPSE SOVEREIGN FALLS', VIRTUAL_WIDTH / 2, 110, 7, '#3bf4fb', 'center');
    this.drawText(ctx, `FINAL SCORE ${this.score}`, VIRTUAL_WIDTH / 2, 136, 9, '#f7f4e8', 'center');
    this.drawText(ctx, 'ENTER: TITLE', VIRTUAL_WIDTH / 2, 168, 7, '#5ce67e', 'center');
  }
}
