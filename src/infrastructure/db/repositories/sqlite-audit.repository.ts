import type { DatabaseSync } from 'node:sqlite';
import type { AuditEntry, AuditRepository } from '../../../domain/audit/audit.js';

interface AuditRow {
  id: number;
  chat_id: number | null;
  actor_id: number;
  actor_name: string;
  action: string;
  details: string | null;
  created_at: number;
}

export class SqliteAuditRepository implements AuditRepository {
  constructor(private readonly db: DatabaseSync) {}

  record(entry: AuditEntry): void {
    this.db
      .prepare(
        'INSERT INTO audit_log (chat_id, actor_id, actor_name, action, details, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(entry.chatId, entry.actorId, entry.actorName, entry.action, entry.details, entry.createdAt);
  }

  list(chatId: number | null, limit: number): AuditEntry[] {
    const rows =
      chatId === null
        ? this.db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit)
        : this.db.prepare('SELECT * FROM audit_log WHERE chat_id = ? ORDER BY id DESC LIMIT ?').all(chatId, limit);
    return (rows as unknown as AuditRow[]).map(row => ({
      id: row.id,
      chatId: row.chat_id,
      actorId: row.actor_id,
      actorName: row.actor_name,
      action: row.action,
      details: row.details,
      createdAt: row.created_at,
    }));
  }
}
