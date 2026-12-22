import { ARENA_LEFT, ARENA_RIGHT, ARENA_TOP, FLOOR_Y } from '../../engine/constants';
import { clamp } from '../../engine/math';
import type { ArenaConfig, Boss, Player, Vec2 } from '../../engine/types';

const PHASE_TELEGRAPH = 0.6;

const QUETZAL_ATTACK_INTERVAL = 2.4;
const QUETZAL_DASH_TIME = 0.5;
const QUETZAL_DROP_INTERVAL = 3.5;

const TITAN_ATTACK_INTERVAL = 3;
const TITAN_LOB_INTERVAL = 4;
const TITAN_DROP_INTERVAL = 3;

const SOVEREIGN_BOLT_INTERVAL = 2;
const SOVEREIGN_RING_INTERVAL = 0.7;
const SOVEREIGN_DROP_PHASE2 = 2.8;
const SOVEREIGN_TELEPORT_INTERVAL = 2.2;
const SOVEREIGN_SWEEP_INTERVAL = 0.9;
const SOVEREIGN_DROP_PHASE3 = 2.2;

function centerOf(box: { x: number; y: number; w: number; h: number }): Vec2 {
  return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
}

function aimAngle(from: Vec2, to: Vec2): number {
  return Math.atan2(to.y - from.y, to.x - from.x);
}

function targetPhase(b: Boss): 1 | 2 | 3 {
  const ratio = b.maxHp > 0 ? b.hp / b.maxHp : 0;
  if (b.kind === 'sovereign') {
    if (ratio <= 0.33) return 3;
    if (ratio <= 0.66) return 2;
    return 1;
  }
  return ratio <= 0.5 ? 2 : 1;
}

/**
 * Deterministic per-frame boss AI.
 *
 * Timer fields are reused per boss kind because the Boss record has a fixed shape:
 * quetzal: `aiTimer` = hover clock, `laserDuration` = dash window;
 * titan: `aiTimer` = lob countdown;
 * sovereign: `laserDuration` = orbit clock, `aiTimer` = ring/teleport timer,
 * `attackTimer` = bolt (phase 1) / sweep (phase 3) timer.
 *
 * `_arena` is part of the agreed signature and reserved for the caller.
 */
export function updateBoss(
  b: Boss,
  p: Player,
  dt: number,
  _arena: ArenaConfig,
  frozen: boolean,
  spawnOrb: (from: Vec2, angleRad: number, speed: number) => void,
  spawnLaser: (angleRad: number, from: 'boss') => void,
  spawnMinion: () => void,
  dropShards: (count: number) => void,
  onPhase: (phase: 1 | 2 | 3) => void
): void {
  if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt);
  if (frozen) return;

  b.telegraphTimer = Math.max(0, b.telegraphTimer - dt);

  const next = targetPhase(b);
  if (next !== b.phase) {
    b.phase = next;
    onPhase(next);
    b.telegraphTimer = PHASE_TELEGRAPH;
    if (b.kind === 'titan' && next === 2) b.enraged = true;
    if (b.kind === 'sovereign' && next === 3) b.enraged = true;
    if (b.kind === 'sovereign' && next === 2) {
      spawnMinion();
      spawnMinion();
    }
  }

  const pc = centerOf(p);
  const maxX = ARENA_RIGHT - b.w;

  if (b.kind === 'quetzal') {
    b.aiTimer += dt;
    const hoverY = ARENA_TOP + 46 + Math.sin(b.aiTimer * 2) * 24;

    if ((b.laserDuration ?? 0) > 0) {
      b.laserDuration = Math.max(0, (b.laserDuration ?? 0) - dt);
      const dirX: 1 | -1 = pc.x >= centerOf(b).x ? 1 : -1;
      b.vx = dirX * 160;
    } else {
      b.vx = clamp((b.targetX - b.x) * 2.5, -90, 90);
    }
    b.x = clamp(b.x + b.vx * dt, ARENA_LEFT, maxX);
    b.y = hoverY;

    b.attackTimer -= dt;
    if (b.attackTimer <= 0) {
      b.attackTimer = QUETZAL_ATTACK_INTERVAL;
      const origin = centerOf(b);
      if (b.phase === 1) {
        for (let i = 0; i < 8; i++) spawnOrb(origin, (i * Math.PI) / 4, 130);
      } else {
        b.laserDuration = QUETZAL_DASH_TIME;
        const aim = aimAngle(origin, pc);
        for (let i = 0; i < 5; i++) {
          const spread = (i / 4 - 0.5) * 0.7;
          spawnOrb(origin, aim + spread, 140);
        }
      }
    }

    b.shardDropTimer -= dt;
    if (b.shardDropTimer <= 0) {
      b.shardDropTimer = QUETZAL_DROP_INTERVAL;
      dropShards(3);
    }
    return;
  }

  if (b.kind === 'titan') {
    b.y = FLOOR_Y - b.h;
    const dirX: 1 | -1 = pc.x >= centerOf(b).x ? 1 : -1;
    b.vx = dirX * (b.enraged ? 56 : 40);
    b.x = clamp(b.x + b.vx * dt, ARENA_LEFT, maxX);

    const origin = centerOf(b);

    b.attackTimer -= dt;
    if (b.attackTimer <= 0) {
      b.attackTimer = TITAN_ATTACK_INTERVAL;
      spawnOrb(origin, 0, 150);
      spawnOrb(origin, Math.PI, 150);
    }

    b.aiTimer -= dt;
    if (b.aiTimer <= 0) {
      b.aiTimer = TITAN_LOB_INTERVAL;
      spawnOrb(origin, -Math.PI / 2 - 0.3, 200);
      spawnOrb(origin, -Math.PI / 2 + 0.3, 200);
    }

    b.shardDropTimer -= dt;
    if (b.shardDropTimer <= 0) {
      b.shardDropTimer = TITAN_DROP_INTERVAL;
      dropShards(4);
    }
    return;
  }

  // sovereign: hover orbit around targetX / targetY.
  b.laserDuration = (b.laserDuration ?? 0) + dt;
  const orbitClock = b.laserDuration;
  const desiredX = b.targetX + Math.cos(orbitClock * 1.8) * 42;
  b.vx = clamp((desiredX - b.x) * 4, -140, 140);
  b.x = clamp(b.x + b.vx * dt, ARENA_LEFT, maxX);
  b.y = clamp(
    b.targetY + Math.sin(orbitClock * 2.4) * 14,
    ARENA_TOP + 8,
    FLOOR_Y - b.h - 24
  );

  const origin = centerOf(b);
  const aim = aimAngle(origin, pc);

  if (b.phase === 1) {
    b.attackTimer -= dt;
    if (b.attackTimer <= 0) {
      b.attackTimer = SOVEREIGN_BOLT_INTERVAL;
      spawnOrb(origin, aim - 0.25, 170);
      spawnOrb(origin, aim, 170);
      spawnOrb(origin, aim + 0.25, 170);
    }
  } else if (b.phase === 2) {
    b.aiTimer -= dt;
    if (b.aiTimer <= 0) {
      b.aiTimer = SOVEREIGN_RING_INTERVAL;
      const nextAngle = (b.activeLaserAngle ?? 0) + 0.4;
      b.activeLaserAngle = nextAngle;
      spawnLaser(nextAngle, 'boss');
    }

    b.shardDropTimer -= dt;
    if (b.shardDropTimer <= 0) {
      b.shardDropTimer = SOVEREIGN_DROP_PHASE2;
      dropShards(5);
    }
  } else {
    const leftX = ARENA_LEFT + 20;
    const rightX = ARENA_RIGHT - b.w - 20;
    const midX = (leftX + rightX) / 2;

    b.aiTimer -= dt;
    if (b.aiTimer <= 0) {
      b.aiTimer = SOVEREIGN_TELEPORT_INTERVAL;
      b.targetX = b.targetX < midX ? rightX : leftX;
      b.x = clamp(b.targetX, ARENA_LEFT, maxX);
      b.telegraphTimer = 0.4;
    }

    b.attackTimer -= dt;
    if (b.attackTimer <= 0) {
      b.attackTimer = SOVEREIGN_SWEEP_INTERVAL;
      spawnLaser(aim - 0.6, 'boss');
      spawnLaser(aim + 0.6, 'boss');
    }

    b.shardDropTimer -= dt;
    if (b.shardDropTimer <= 0) {
      b.shardDropTimer = SOVEREIGN_DROP_PHASE3;
      dropShards(5);
    }
  }
}
