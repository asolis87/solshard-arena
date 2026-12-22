export const VIRTUAL_WIDTH = 480;
export const VIRTUAL_HEIGHT = 270;
export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;

export const ARENA_LEFT = 12;
export const ARENA_RIGHT = VIRTUAL_WIDTH - 12;
export const ARENA_TOP = 30;
export const FLOOR_Y = VIRTUAL_HEIGHT - 24;

export const DEFAULT_GRAVITY = 780;
export const MAX_FALL_SPEED = 420;
export const STARTING_LIVES = 3;
export const MAX_LIVES = 5;
export const INVULN_DURATION = 1.6;

export const SHARD_LIFETIME = 8.5;
export const SHARD_BLINK_TIME = 2.2;
export const COMBO_DECAY_TIME = 3.8;
export const EMERGENCY_SPARK_DELAY = 2.4;
export const BASH_COOLDOWN = 0.85;
export const BASH_RADIUS = 38;
export const STOMP_BOUNCE_VY = -265;

export const POWERUP_DURATION = {
  speed: 8,
  magnet: 9,
  freeze: 5,
} as const;
