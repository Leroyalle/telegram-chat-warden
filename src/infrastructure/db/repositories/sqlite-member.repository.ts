import type { DatabaseSync } from 'node:sqlite';
import type { Member } from '../../../domain/member/member.js';
import type { MemberActivity, MemberRepository } from '../../../domain/member/member.repository.js';

interface MemberRow {
  chat_id: number;
  user_id: number;
  username: string | null;
  first_name: string;
  last_name: string | null;
  message_count: number;
  last_seen_at: number;
  left_at: number | null;
}

const toDomain = (row: MemberRow): Member => ({
  chatId: row.chat_id,
  userId: row.user_id,
  username: row.username,
  firstName: row.first_name,
  lastName: row.last_name,
  messageCount: row.message_count,
  lastSeenAt: row.last_seen_at,
  leftAt: row.left_at,
});

export class SqliteMemberRepository implements MemberRepository {
  constructor(private readonly db: DatabaseSync) {}

  recordMessage(activity: MemberActivity): void {
    this.upsert(activity, 1);
  }

  touch(activity: MemberActivity): void {
    this.upsert(activity, 0);
  }

  markLeft(chatId: number, userId: number, at: number): void {
    this.db.prepare('UPDATE members SET left_at = ? WHERE chat_id = ? AND user_id = ?').run(at, chatId, userId);
  }

  find(chatId: number, userId: number): Member | null {
    const row = this.db.prepare('SELECT * FROM members WHERE chat_id = ? AND user_id = ?').get(chatId, userId);
    return row ? toDomain(row as unknown as MemberRow) : null;
  }

  findByUsername(chatId: number, username: string): Member | null {
    const row = this.db
      .prepare('SELECT * FROM members WHERE chat_id = ? AND username = ? COLLATE NOCASE')
      .get(chatId, username.replace(/^@/, ''));
    return row ? toDomain(row as unknown as MemberRow) : null;
  }

  search(chatId: number, query: string, limit: number): Member[] {
    const pattern = `%${query.trim().replace(/[\\%_]/g, char => `\\${char}`)}%`;
    const rows = this.db
      .prepare(
        `SELECT * FROM members
         WHERE chat_id = ? AND (? = '%%' OR username LIKE ? ESCAPE '\\' OR first_name LIKE ? ESCAPE '\\'
                               OR last_name LIKE ? ESCAPE '\\' OR CAST(user_id AS TEXT) = ?)
         ORDER BY left_at IS NOT NULL, message_count DESC LIMIT ?`,
      )
      .all(chatId, pattern, pattern, pattern, pattern, query.trim(), limit);
    return (rows as unknown as MemberRow[]).map(toDomain);
  }

  topTalkers(chatId: number, limit: number): Member[] {
    const rows = this.db
      .prepare('SELECT * FROM members WHERE chat_id = ? AND left_at IS NULL ORDER BY message_count DESC LIMIT ?')
      .all(chatId, limit);
    return (rows as unknown as MemberRow[]).map(toDomain);
  }

  countActive(chatId: number): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM members WHERE chat_id = ? AND left_at IS NULL')
      .get(chatId) as { count: number };
    return row.count;
  }

  private upsert(activity: MemberActivity, messages: number): void {
    this.db
      .prepare(
        `INSERT INTO members (chat_id, user_id, username, first_name, last_name, message_count, last_seen_at, left_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
         ON CONFLICT(chat_id, user_id) DO UPDATE SET
           username = excluded.username, first_name = excluded.first_name, last_name = excluded.last_name,
           message_count = message_count + excluded.message_count, last_seen_at = excluded.last_seen_at, left_at = NULL`,
      )
      .run(
        activity.chatId,
        activity.userId,
        activity.username,
        activity.firstName,
        activity.lastName,
        messages,
        activity.at,
      );
  }
}
