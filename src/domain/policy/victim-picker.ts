import type { ChatSettings } from '../chat/chat-settings.js';

/**
 * Picks someone to joke about: never an immune member, targets weighted up
 * by the chat's multiplier. Returns null when nobody qualifies.
 */
export function pickVictim(userIds: readonly number[], settings: ChatSettings, random: () => number, exclude: readonly number[] = []): number | null {
  const { immune, targets, targetChanceMultiplier } = settings.people;
  const pool = [...new Set(userIds)].filter(id => !immune.includes(id) && !exclude.includes(id));
  if (!pool.length) return null;

  const weights = pool.map(id => (targets.includes(id) ? targetChanceMultiplier : 1));
  let roll = random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (let i = 0; i < pool.length; i++) {
    roll -= weights[i];
    if (roll < 0) return pool[i];
  }
  return pool[pool.length - 1];
}
