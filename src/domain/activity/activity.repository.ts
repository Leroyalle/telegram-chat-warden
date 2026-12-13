import type { ActivityKind, ActivityRecord, ActivityStats } from './activity.js';

export interface ActivityRepository {
  record(entry: ActivityRecord): void;
  /** Successful bot messages since the given moment; bookkeeping kinds excluded. */
  countMessagesSince(chatId: number, since: number): number;
  /** Model spend in USD since the given moment, across every kind. */
  spendSince(chatId: number | null, since: number): number;
  stats(chatId: number | null, since: number, timezone: string): ActivityStats;
  countByKindSince(chatId: number, kind: ActivityKind, since: number): number;
  /** Users the bot addressed most often since the given moment. */
  topSubjects(chatId: number, since: number, limit: number): { userId: number; count: number }[];
  purgeOlderThan(before: number): number;
}
