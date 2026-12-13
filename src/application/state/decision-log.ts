import type { DenyReason, TriggerKind } from '../../domain/policy/response-policy.js';

/** Policy denials plus problems found while acting, such as missing admin rights. */
export type SilenceReason = DenyReason | 'no_rights';

export interface DecisionEntry {
  at: number;
  trigger: TriggerKind | 'moderation';
  reason: SilenceReason;
  userId: number | null;
}

const CAPACITY = 100;

/**
 * Remembers why the bot stayed silent, per chat, so admins can answer "why doesn't it reply?".
 * In memory only: it's a diagnostic aid, not an audit trail.
 */
export class DecisionLog {
  private readonly entries = new Map<number, DecisionEntry[]>();
  private readonly counters = new Map<number, Map<SilenceReason, number>>();

  record(chatId: number, entry: DecisionEntry): void {
    const list = this.entries.get(chatId) ?? [];
    list.push(entry);
    if (list.length > CAPACITY) list.splice(0, list.length - CAPACITY);
    this.entries.set(chatId, list);

    const counts = this.counters.get(chatId) ?? new Map<SilenceReason, number>();
    counts.set(entry.reason, (counts.get(entry.reason) ?? 0) + 1);
    this.counters.set(chatId, counts);
  }

  recent(chatId: number): DecisionEntry[] {
    return [...(this.entries.get(chatId) ?? [])].reverse();
  }

  counts(chatId: number): Partial<Record<SilenceReason, number>> {
    return Object.fromEntries(this.counters.get(chatId) ?? []);
  }

  forgetChat(chatId: number): void {
    this.entries.delete(chatId);
    this.counters.delete(chatId);
  }
}
