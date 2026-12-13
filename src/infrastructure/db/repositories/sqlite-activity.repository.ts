import type { DatabaseSync } from 'node:sqlite';
import {
  type ActivityKind,
  type ActivityRecord,
  type ActivityStats,
  NON_MESSAGE_KINDS,
  TARGETED_KINDS,
} from '../../../domain/activity/activity.js';
import type { ActivityRepository } from '../../../domain/activity/activity.repository.js';
import { zoneOffsetMs } from '../../../shared/time.js';

const sqlList = (values: readonly string[]) => `(${values.map(value => `'${value}'`).join(', ')})`;
const NON_MESSAGE = sqlList(NON_MESSAGE_KINDS);
const TARGETED = sqlList(TARGETED_KINDS);

export class SqliteActivityRepository implements ActivityRepository {
  constructor(private readonly db: DatabaseSync) {}

  record(entry: ActivityRecord): void {
    this.db
      .prepare(
        `INSERT INTO activity
           (chat_id, kind, user_id, subject_id, success, model, latency_ms, prompt_tokens, completion_tokens, cost_usd, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.chatId,
        entry.kind,
        entry.userId,
        entry.subjectId ?? null,
        entry.success ? 1 : 0,
        entry.model,
        entry.latencyMs,
        entry.usage?.promptTokens ?? null,
        entry.usage?.completionTokens ?? null,
        entry.usage?.costUsd ?? null,
        entry.createdAt,
      );
  }

  countMessagesSince(chatId: number, since: number): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS count FROM activity
         WHERE chat_id = ? AND created_at >= ? AND success = 1 AND kind NOT IN ${NON_MESSAGE}`,
      )
      .get(chatId, since) as { count: number };
    return row.count;
  }

  spendSince(chatId: number | null, since: number): number {
    const row = (
      chatId === null
        ? this.db.prepare('SELECT SUM(cost_usd) AS spent FROM activity WHERE created_at >= ?').get(since)
        : this.db.prepare('SELECT SUM(cost_usd) AS spent FROM activity WHERE chat_id = ? AND created_at >= ?').get(chatId, since)
    ) as { spent: number | null };
    return row.spent ?? 0;
  }

  topSubjects(chatId: number, since: number, limit: number): { userId: number; count: number }[] {
    return this.db
      .prepare(
        `SELECT subject_id AS userId, COUNT(*) AS count FROM activity
         WHERE chat_id = ? AND created_at >= ? AND success = 1 AND subject_id IS NOT NULL AND kind IN ${TARGETED}
         GROUP BY subject_id ORDER BY count DESC LIMIT ?`,
      )
      .all(chatId, since, limit) as unknown as { userId: number; count: number }[];
  }

  countByKindSince(chatId: number, kind: ActivityKind, since: number): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM activity WHERE chat_id = ? AND kind = ? AND created_at >= ?')
      .get(chatId, kind, since) as { count: number };
    return row.count;
  }

  stats(chatId: number | null, since: number, timezone: string): ActivityStats {
    const scope = chatId === null ? '' : 'AND chat_id = ?';
    const params = chatId === null ? [since] : [since, chatId];

    const totals = this.db
      .prepare(
        `SELECT COUNT(*) AS total, SUM(success = 0) AS failed, AVG(latency_ms) AS avg_latency,
                SUM(prompt_tokens) AS prompt_tokens, SUM(completion_tokens) AS completion_tokens, SUM(cost_usd) AS cost
         FROM activity WHERE created_at >= ? ${scope}`,
      )
      .get(...params) as {
      total: number;
      failed: number | null;
      avg_latency: number | null;
      prompt_tokens: number | null;
      completion_tokens: number | null;
      cost: number | null;
    };

    const kinds = this.db
      .prepare(
        `SELECT kind, COUNT(*) AS count FROM activity
         WHERE created_at >= ? ${scope} AND success = 1 GROUP BY kind`,
      )
      .all(...params) as unknown as { kind: ActivityKind; count: number }[];

    // Bucket by local day using the zone's current offset; exact enough for a chart.
    const offsetMs = zoneOffsetMs(Date.now(), timezone);
    const days = this.db
      .prepare(
        `SELECT date((created_at + ?) / 1000, 'unixepoch') AS day, COUNT(*) AS count FROM activity
         WHERE created_at >= ? ${scope} AND success = 1 AND kind NOT IN ${NON_MESSAGE}
         GROUP BY day ORDER BY day`,
      )
      .all(offsetMs, ...params) as unknown as { day: string; count: number }[];

    return {
      total: totals.total,
      failed: totals.failed ?? 0,
      avgLatencyMs: totals.avg_latency === null ? null : Math.round(totals.avg_latency),
      promptTokens: totals.prompt_tokens ?? 0,
      completionTokens: totals.completion_tokens ?? 0,
      costUsd: totals.cost ?? 0,
      byKind: Object.fromEntries(kinds.map(row => [row.kind, row.count])),
      byDay: days.map(row => ({ day: row.day, count: row.count })),
    };
  }

  purgeOlderThan(before: number): number {
    return Number(this.db.prepare('DELETE FROM activity WHERE created_at < ?').run(before).changes);
  }
}
