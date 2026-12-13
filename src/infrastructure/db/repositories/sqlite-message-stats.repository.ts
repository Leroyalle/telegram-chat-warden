import type { DatabaseSync } from 'node:sqlite';
import type { MessageStatsRepository } from '../../../domain/stats/message-stats.js';

export class SqliteMessageStatsRepository implements MessageStatsRepository {
  constructor(private readonly db: DatabaseSync) {}

  record(chatId: number, userId: number, day: string, hour: number): void {
    this.db
      .prepare(
        `INSERT INTO message_stats (chat_id, user_id, day, hour, count) VALUES (?, ?, ?, ?, 1)
         ON CONFLICT(chat_id, day, user_id, hour) DO UPDATE SET count = count + 1`,
      )
      .run(chatId, userId, day, hour);
  }

  topUsers(chatId: number, fromDay: string, toDay: string, limit: number) {
    return this.db
      .prepare(
        `SELECT user_id AS userId, SUM(count) AS count FROM message_stats
         WHERE chat_id = ? AND day >= ? AND day <= ? GROUP BY user_id ORDER BY count DESC LIMIT ?`,
      )
      .all(chatId, fromDay, toDay, limit) as unknown as { userId: number; count: number }[];
  }

  byHour(chatId: number, fromDay: string) {
    return this.db
      .prepare(
        `SELECT hour, SUM(count) AS count FROM message_stats WHERE chat_id = ? AND day >= ? GROUP BY hour ORDER BY hour`,
      )
      .all(chatId, fromDay) as unknown as { hour: number; count: number }[];
  }

  activeUsers(chatId: number, fromDay: string): number[] {
    const rows = this.db
      .prepare('SELECT DISTINCT user_id FROM message_stats WHERE chat_id = ? AND day >= ?')
      .all(chatId, fromDay) as unknown as { user_id: number }[];
    return rows.map(row => row.user_id);
  }
}
