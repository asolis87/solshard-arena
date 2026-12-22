import type { WeaponConfig, WeaponId } from '../engine/types';

export const WEAPON_ORDER: WeaponId[] = ['sunbolt', 'scatter', 'lance', 'repeater', 'mortar'];

export const WEAPONS: Record<WeaponId, WeaponConfig> = {
  sunbolt: {
    id: 'sunbolt',
    key: 1,
    name: 'SUNBOLT',
    shortName: 'BOLT',
    ammoCost: 1,
    cooldown: 0.19,
    damage: 2,
    speed: 380,
    recoil: 24,
    color: '#ffcf56',
    description: 'Accurate solar bolt. Low shard cost.',
  },
  scatter: {
    id: 'scatter',
    key: 2,
    name: 'SCATTER PRISM',
    shortName: 'SHOT',
    ammoCost: 3,
    cooldown: 0.36,
    damage: 1.5,
    speed: 330,
    recoil: 78,
    color: '#ff7b54',
    description: '5-pellet crystal fan. Heavy close burst.',
  },
  lance: {
    id: 'lance',
    key: 3,
    name: 'SOLAR LANCE',
    shortName: 'LASER',
    ammoCost: 2,
    cooldown: 0.34,
    damage: 3.5,
    speed: 999,
    recoil: 45,
    color: '#3bf4fb',
    description: 'Instant piercing beam through enemy lines.',
  },
  repeater: {
    id: 'repeater',
    key: 4,
    name: 'EMBER REPEATER',
    shortName: 'RAPID',
    ammoCost: 1,
    cooldown: 0.085,
    damage: 1.2,
    speed: 410,
    recoil: 16,
    color: '#ff5277',
    description: 'Blistering rapid-fire shard stream.',
  },
  mortar: {
    id: 'mortar',
    key: 5,
    name: 'NOVA MORTAR',
    shortName: 'ROCKET',
    ammoCost: 4,
    cooldown: 0.52,
    damage: 5.5,
    speed: 255,
    recoil: 110,
    color: '#ffa938',
    description: 'Explosive warhead with wide AoE blast.',
  },
};

export function cycleWeapon(current: WeaponId, delta: -1 | 1): WeaponId {
  const idx = WEAPON_ORDER.indexOf(current);
  const next = (idx + delta + WEAPON_ORDER.length) % WEAPON_ORDER.length;
  return WEAPON_ORDER[next];
}
