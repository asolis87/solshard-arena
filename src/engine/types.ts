export type CharacterId = 'kai' | 'vexa' | 'bram';

export type WeaponId = 'sunbolt' | 'scatter' | 'lance' | 'repeater' | 'mortar';

export type PowerUpKind = 'speed' | 'magnet' | 'freeze' | 'aegis';

export type EnemyKind =
  | 'skitter'
  | 'beetle'
  | 'brute'
  | 'wisp'
  | 'spire'
  | 'bomber'
  | 'geode'
  | 'leech'
  | 'prism';

export type BossKind = 'quetzal' | 'titan' | 'sovereign';

export type ArenaModifier =
  | 'open'
  | 'pillars'
  | 'platforms'
  | 'pong_barriers'
  | 'conveyor_hazards'
  | 'ice'
  | 'edge_turrets'
  | 'low_grav_bounce'
  | 'dark_teleport'
  | 'dynamic_core';

export type ScreenMode =
  | 'title'
  | 'select'
  | 'controls'
  | 'playing'
  | 'paused'
  | 'wave_clear'
  | 'gameover'
  | 'victory'
  | 'scores';

export type GameMode = 'arcade' | 'endless';

export type PlayerAnimState = 'idle' | 'run' | 'jump' | 'shoot' | 'collect' | 'hurt' | 'dead';

export type AchievementId =
  | 'first_blood'
  | 'trigger_discipline'
  | 'air_superiority'
  | 'untouchable'
  | 'combo_25'
  | 'boss_breaker'
  | 'arcade_champion'
  | 'golden_gentleman';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CharacterConfig {
  id: CharacterId;
  name: string;
  title: string;
  accent: string;
  moveSpeed: number;
  jumpVel: number;
  maxAmmo: number;
  startAmmo: number;
  magnetRadius: number;
  stompRadiusBonus: number;
  invulnBonus: number;
  startShield: boolean;
  airCritMultiplier: number;
  collectSpeedBoost: number;
  perkLabel: string;
  perkDesc: string;
}

export interface WeaponConfig {
  id: WeaponId;
  key: number;
  name: string;
  shortName: string;
  ammoCost: number;
  cooldown: number;
  damage: number;
  speed: number;
  recoil: number;
  color: string;
  description: string;
}

export interface Platform extends Rect {
  kind: 'solid' | 'oneway' | 'pillar' | 'barrier' | 'conveyor' | 'hazard';
  vx?: number;
  vy?: number;
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
  conveyorSpeed?: number;
  active?: boolean;
  phaseTimer?: number;
}

export interface EdgeTurret {
  id: number;
  side: 'left' | 'right';
  y: number;
  timer: number;
  chargeTime: number;
  fireDuration: number;
  state: 'idle' | 'telegraph' | 'firing';
}

export interface ArenaConfig {
  wave: number;
  name: string;
  subtitle: string;
  backdropKey: string;
  tileKey: string;
  modifier: ArenaModifier;
  modifierLabel: string;
  gravityScale: number;
  friction: number;
  shardBounce: number;
  darkness: number;
  sideTeleport: boolean;
  accentColor: string;
  floorColor: string;
  platforms: Platform[];
  boss?: BossKind;
}

export interface Player {
  characterId: CharacterId;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  aimX: number;
  aimY: number;
  grounded: boolean;
  coyoteTimer: number;
  jumpBuffer: number;
  lives: number;
  shield: boolean;
  ammo: number;
  maxAmmo: number;
  weapon: WeaponId;
  fireCooldown: number;
  bashCooldown: number;
  bashFlashTimer: number;
  invulnTimer: number;
  hurtTimer: number;
  shootTimer: number;
  collectTimer: number;
  speedBoostTimer: number;
  magnetTimer: number;
  collectSurgeTimer: number;
  overchargeWeapon: WeaponId | null;
  overchargeTimer: number;
  emergencySparkTimer: number;
  animState: PlayerAnimState;
  animTime: number;
  squashX: number;
  squashY: number;
  alive: boolean;
}

export interface Projectile {
  id: number;
  fromPlayer: boolean;
  weapon: WeaponId | 'enemy_orb' | 'enemy_mine' | 'boss_bolt';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  color: string;
  life: number;
  pierce: number;
  hitIds: number[];
  explosiveRadius?: number;
  bouncesLeft?: number;
  gravity?: number;
}

export interface BeamFX {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  timer: number;
  maxTimer: number;
  width: number;
}

export interface Shard {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  value: number;
  superShard: boolean;
  life: number;
  maxLife: number;
  grounded: boolean;
  bobPhase: number;
}

export interface PowerUpDrop {
  id: number;
  kind: PowerUpKind;
  x: number;
  y: number;
  vy: number;
  life: number;
  bobPhase: number;
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  facing: 1 | -1;
  airborne: boolean;
  stompable: boolean;
  scoreValue: number;
  shardDrops: number;
  stolenShards: number;
  aiTimer: number;
  fireTimer: number;
  hitFlash: number;
  phaseOffset: number;
  charging?: boolean;
  chargeTelegraph?: number;
}

export interface Boss {
  id: number;
  kind: BossKind;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  phase: 1 | 2 | 3;
  aiTimer: number;
  attackTimer: number;
  shardDropTimer: number;
  telegraphTimer: number;
  targetX: number;
  targetY: number;
  hitFlash: number;
  enraged: boolean;
  activeLaserAngle?: number;
  laserDuration?: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
  persistOnFloor?: boolean;
}

export interface ScorchMark {
  x: number;
  y: number;
  w: number;
  color: string;
  alpha: number;
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale?: number;
}

export interface HighScoreEntry {
  initials: string;
  character: CharacterId;
  score: number;
  wave: number;
  mode: GameMode;
  date: string;
}

export interface AchievementDef {
  id: AchievementId;
  title: string;
  description: string;
}

export interface InputSnapshot {
  moveX: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  fireHeld: boolean;
  firePressed: boolean;
  bashPressed: boolean;
  pausePressed: boolean;
  mutePressed: boolean;
  confirmPressed: boolean;
  backPressed: boolean;
  weaponSelect: WeaponId | null;
  weaponCycle: -1 | 0 | 1;
  aimPointer: Vec2 | null;
  aimDir: Vec2 | null;
  usingPointer: boolean;
}
