export const ACTIVITY_KINDS = [
  'mention',
  'reply',
  'random',
  'keyword',
  'discussion',
  'idle_revive',
  'join',
  'leave',
  'roast',
  'verdict',
  'ask',
  'battle',
  'rate',
  'clown',
  'whoami',
  'morning_roast',
  'daily_summary',
  'weekly_nomination',
  'reaction',
  'sticker',
  'moderation',
  'memory',
  'preview',
  'manual',
] as const;

export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** Kinds where the bot addressed a specific person; used for the "most roasted" chart. */
export const TARGETED_KINDS: readonly ActivityKind[] = [
  'mention',
  'reply',
  'random',
  'keyword',
  'roast',
  'verdict',
  'battle',
  'clown',
  'morning_roast',
  'leave',
];

/**
 * Kinds that don't put a bot message in the chat (or are bookkeeping) and therefore
 * don't count against the daily message limit. They still cost money if they call the model.
 */
export const NON_MESSAGE_KINDS: readonly ActivityKind[] = ['reaction', 'preview', 'memory', 'moderation'];

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  /** null when the price of the model is unknown. */
  costUsd: number | null;
}

export interface ActivityRecord {
  chatId: number;
  kind: ActivityKind;
  /** Who caused the activity. */
  userId: number | null;
  /** Who the bot was talking about, when different from the author (roast target, battle side…). */
  subjectId?: number | null;
  success: boolean;
  model: string | null;
  latencyMs: number | null;
  usage?: TokenUsage | null;
  createdAt: number;
}

export interface ActivityStats {
  total: number;
  failed: number;
  avgLatencyMs: number | null;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  byKind: Partial<Record<ActivityKind, number>>;
  byDay: { day: string; count: number }[];
}
