import {
  BASH_COOLDOWN,
  DEFAULT_GRAVITY,
  FLOOR_Y,
  MAX_FALL_SPEED,
  STARTING_LIVES,
  VIRTUAL_WIDTH,
} from '../../engine/constants';
import { lerp, normalize } from '../../engine/math';
import type {
  ArenaConfig,
  CharacterId,
  InputSnapshot,
  Player,
} from '../../engine/types';
import { CHARACTERS } from '../characters';

export const COYOTE_TIME = 0.09;
export const JUMP_BUFFER_TIME = 0.12;
export const SPEED_BOOST_MULT = 1.35;
export const COLLECT_SURGE_MULT = 1.25;
export const JUMP_CUT_MULT = 0.45;
export const JUMP_CUT_THRESHOLD = -60;
export const BASH_FLASH_TIME = 0.18;
export const SQUASH_RECOVERY_RATE = 12;

export interface PlayerCallbacks {
  onJump: () => void;
  onBash: () => void;
}

export function createPlayer(characterId: CharacterId): Player {
  const config = CHARACTERS[characterId];
  return {
    characterId,
    x: VIRTUAL_WIDTH / 2 - 14,
    y: FLOOR_Y - 48,
    w: 28,
    h: 48,
    vx: 0,
    vy: 0,
    facing: 1,
    aimX: 1,
    aimY: 0,
    grounded: true,
    coyoteTimer: 0,
    jumpBuffer: 0,
    lives: STARTING_LIVES,
    shield: config.startShield,
    ammo: config.startAmmo,
    maxAmmo: config.maxAmmo,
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
  };
}

export function setGrounded(p: Player, grounded: boolean): void {
  p.grounded = grounded;
  if (grounded) p.coyoteTimer = COYOTE_TIME;
}

export function updatePlayer(
  p: Player,
  input: InputSnapshot,
  dt: number,
  arena: ArenaConfig,
  callbacks: PlayerCallbacks
): void {
  const config = CHARACTERS[p.characterId];

  // Aim: normalize the requested direction when the caller supplies one.
  if (input.aimDir) {
    const aim = normalize(input.aimDir.x, input.aimDir.y);
    p.aimX = aim.x;
    p.aimY = aim.y;
  }

  // Horizontal movement: base speed scaled by speed boost and collect surge.
  const moveX = input.moveX;
  if (moveX !== 0) {
    const boost = p.speedBoostTimer > 0 ? SPEED_BOOST_MULT : 1;
    const surge = p.collectSurgeTimer > 0 ? COLLECT_SURGE_MULT : 1;
    p.vx = moveX * config.moveSpeed * boost * surge;
    p.facing = moveX > 0 ? 1 : -1;
  } else {
    p.vx *= Math.pow(arena.friction, dt * 10);
    if (p.aimX !== 0) p.facing = p.aimX >= 0 ? 1 : -1;
  }

  // Gravity.
  if (!p.grounded) {
    p.vy += DEFAULT_GRAVITY * arena.gravityScale * dt;
    if (p.vy > MAX_FALL_SPEED) p.vy = MAX_FALL_SPEED;
  }

  // Timers tick down before new actions set them.
  p.fireCooldown = Math.max(0, p.fireCooldown - dt);
  p.bashCooldown = Math.max(0, p.bashCooldown - dt);
  p.invulnTimer = Math.max(0, p.invulnTimer - dt);
  p.hurtTimer = Math.max(0, p.hurtTimer - dt);
  p.shootTimer = Math.max(0, p.shootTimer - dt);
  p.collectTimer = Math.max(0, p.collectTimer - dt);
  p.speedBoostTimer = Math.max(0, p.speedBoostTimer - dt);
  p.magnetTimer = Math.max(0, p.magnetTimer - dt);
  p.collectSurgeTimer = Math.max(0, p.collectSurgeTimer - dt);
  p.overchargeTimer = Math.max(0, p.overchargeTimer - dt);
  p.emergencySparkTimer = Math.max(0, p.emergencySparkTimer - dt);
  p.bashFlashTimer = Math.max(0, p.bashFlashTimer - dt);
  p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
  p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);

  // Jumping: coyote time + input buffer.
  if (p.grounded) p.coyoteTimer = COYOTE_TIME;
  if (input.jumpPressed) p.jumpBuffer = JUMP_BUFFER_TIME;
  if (p.jumpBuffer > 0 && p.coyoteTimer > 0) {
    p.vy = config.jumpVel;
    p.grounded = false;
    p.coyoteTimer = 0;
    p.jumpBuffer = 0;
    callbacks.onJump();
  }

  // Variable jump height: releasing early cuts the upward velocity.
  if (!input.jumpHeld && p.vy < JUMP_CUT_THRESHOLD) {
    p.vy *= JUMP_CUT_MULT;
  }

  // Ground bash.
  if (input.bashPressed && p.grounded && p.bashCooldown <= 0) {
    p.bashCooldown = BASH_COOLDOWN;
    p.bashFlashTimer = BASH_FLASH_TIME;
    callbacks.onBash();
  }

  // Squash & stretch recovery.
  const squashT = Math.min(1, dt * SQUASH_RECOVERY_RATE);
  p.squashX = lerp(p.squashX, 1, squashT);
  p.squashY = lerp(p.squashY, 1, squashT);

  // Animation state.
  if (!p.alive) p.animState = 'dead';
  else if (p.hurtTimer > 0) p.animState = 'hurt';
  else if (p.shootTimer > 0) p.animState = 'shoot';
  else if (!p.grounded) p.animState = 'jump';
  else if (moveX !== 0) p.animState = 'run';
  else p.animState = 'idle';

  p.animTime += dt;
}
