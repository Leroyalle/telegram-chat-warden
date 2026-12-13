import type { CooldownSnapshot, TriggerKind } from '../../domain/policy/response-policy.js';

/**
 * Remembers when the bot last acted, per chat / trigger / user. Kept in memory on purpose:
 * losing it on restart only means cooldowns start fresh.
 */
export class CooldownTracker {
  private readonly lastBotMessage = new Map<number, number>();
  private readonly lastTrigger = new Map<string, number>();
  private readonly lastUser = new Map<string, number>();

  snapshot(chatId: number, trigger: TriggerKind, userId: number | null): CooldownSnapshot {
    return {
      lastBotMessageAt: this.lastBotMessage.get(chatId) ?? null,
      lastTriggerAt: this.lastTrigger.get(`${chatId}:${trigger}`) ?? null,
      lastUserAt: userId === null ? null : (this.lastUser.get(`${chatId}:${userId}`) ?? null),
    };
  }

  /** Records that a trigger fired; `postedMessage` is false for reactions. */
  register(chatId: number, trigger: TriggerKind, userId: number | null, at: number, postedMessage = true): void {
    if (postedMessage) this.lastBotMessage.set(chatId, at);
    this.lastTrigger.set(`${chatId}:${trigger}`, at);
    if (userId !== null) this.lastUser.set(`${chatId}:${userId}`, at);
  }

  forgetChat(chatId: number): void {
    this.lastBotMessage.delete(chatId);
    for (const map of [this.lastTrigger, this.lastUser]) {
      for (const key of map.keys()) if (key.startsWith(`${chatId}:`)) map.delete(key);
    }
  }
}
