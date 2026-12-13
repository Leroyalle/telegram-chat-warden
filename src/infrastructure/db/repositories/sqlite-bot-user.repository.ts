import type { DatabaseSync } from 'node:sqlite';
import type { BotUserRepository } from '../../../domain/member/bot-user.js';

export class SqliteBotUserRepository implements BotUserRepository {
  constructor(private readonly db: DatabaseSync) {}

  markStarted(userId: number, at: number): void {
    this.db
      .prepare(
        `INSERT INTO bot_users (user_id, started_at, blocked) VALUES (?, ?, 0)
         ON CONFLICT(user_id) DO UPDATE SET blocked = 0`,
      )
      .run(userId, at);
  }

  markBlocked(userId: number): void {
    this.db.prepare('UPDATE bot_users SET blocked = 1 WHERE user_id = ?').run(userId);
  }

  canMessage(userId: number): boolean {
    const row = this.db.prepare('SELECT blocked FROM bot_users WHERE user_id = ?').get(userId) as { blocked: number } | undefined;
    return row !== undefined && row.blocked === 0;
  }
}
