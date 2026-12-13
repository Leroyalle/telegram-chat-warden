import type { Topic } from './chat-settings.js';

/** Weighted random pick among enabled topics; null when there is nothing to pick. */
export function pickTopic(topics: readonly Topic[], random: () => number): Topic | null {
  const pool = topics.filter(topic => topic.enabled);
  const totalWeight = pool.reduce((sum, topic) => sum + topic.weight, 0);
  if (totalWeight === 0) return null;

  let roll = random() * totalWeight;
  for (const topic of pool) {
    roll -= topic.weight;
    if (roll < 0) return topic;
  }
  return pool[pool.length - 1];
}
