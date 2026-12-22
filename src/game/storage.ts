import type { AchievementDef, AchievementId, HighScoreEntry } from '../engine/types';

const SCORES_KEY = 'solshard_highscores_v1';
const ACHIEVEMENTS_KEY = 'solshard_achievements_v1';

export const ACHIEVEMENTS: Record<AchievementId, AchievementDef> = {
  first_blood: {
    id: 'first_blood',
    title: 'FIRST SHARD',
    description: 'Shatter your first Eclipse construct.',
  },
  trigger_discipline: {
    id: 'trigger_discipline',
    title: 'TRIGGER DISCIPLINE',
    description: 'Clear a wave without ever dropping to 0 ammo.',
  },
  air_superiority: {
    id: 'air_superiority',
    title: 'SKY STOMPER',
    description: 'Crush 3 ground enemies with Sky-Stomp in one run.',
  },
  untouchable: {
    id: 'untouchable',
    title: 'UNTOUCHABLE',
    description: 'Clear an arena wave without taking damage.',
  },
  combo_25: {
    id: 'combo_25',
    title: 'SHARD FRENZY',
    description: 'Reach a 25x shard collection combo.',
  },
  boss_breaker: {
    id: 'boss_breaker',
    title: 'RELIC BREAKER',
    description: 'Defeat an Arena Boss.',
  },
  arcade_champion: {
    id: 'arcade_champion',
    title: 'SOLAR SOVEREIGN',
    description: 'Conquer all 10 waves and defeat the Eclipse Sovereign.',
  },
  golden_gentleman: {
    id: 'golden_gentleman',
    title: 'GOLDEN GENTLEMAN',
    description: 'Discover the secret arcade code.',
  },
};

export function loadHighScores(storage: Storage | null = safeLocalStorage()): HighScoreEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(SCORES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is HighScoreEntry => typeof item?.score === 'number')
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);
  } catch {
    return [];
  }
}

export function saveHighScore(
  entry: HighScoreEntry,
  storage: Storage | null = safeLocalStorage()
): HighScoreEntry[] {
  const list = [...loadHighScores(storage), entry]
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
  try {
    storage?.setItem(SCORES_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
  return list;
}

export function loadAchievements(
  storage: Storage | null = safeLocalStorage()
): Set<AchievementId> {
  if (!storage) return new Set();
  try {
    const raw = storage.getItem(ACHIEVEMENTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is AchievementId => id in ACHIEVEMENTS));
  } catch {
    return new Set();
  }
}

export function unlockAchievement(
  id: AchievementId,
  unlocked: Set<AchievementId>,
  storage: Storage | null = safeLocalStorage()
): boolean {
  if (unlocked.has(id)) return false;
  unlocked.add(id);
  try {
    storage?.setItem(ACHIEVEMENTS_KEY, JSON.stringify([...unlocked]));
  } catch {
    // Ignore storage errors
  }
  return true;
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}
