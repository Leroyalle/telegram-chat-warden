import type { DatabaseSync } from 'node:sqlite';
import { Chat, type ChatStatus, type ChatType } from '../../../domain/chat/chat.js';
import { defaultChatSettings, parseChatSettings } from '../../../domain/chat/chat-settings.js';
import type { ChatRepository } from '../../../domain/chat/chat.repository.js';
import type { Logger } from '../../../shared/logger.js';

interface ChatRow {
  id: number;
  title: string;
  type: ChatType;
  status: ChatStatus;
  settings: string;
  paused_until: number | null;
  created_at: number;
  updated_at: number;
}

export class SqliteChatRepository implements ChatRepository {
  constructor(
    private readonly db: DatabaseSync,
    private readonly logger: Logger,
  ) {}

  findById(id: number): Chat | null {
    const row = this.db.prepare('SELECT * FROM chats WHERE id = ?').get(id) as ChatRow | undefined;
    return row ? this.toDomain(row) : null;
  }

  findAll(filter: { status?: ChatStatus } = {}): Chat[] {
    const rows = filter.status
      ? this.db.prepare('SELECT * FROM chats WHERE status = ? ORDER BY title').all(filter.status)
      : this.db.prepare('SELECT * FROM chats ORDER BY status, title').all();
    return (rows as unknown as ChatRow[]).map(row => this.toDomain(row));
  }

  save(chat: Chat): void {
    const p = chat.toProps();
    this.db
      .prepare(
        `INSERT INTO chats (id, title, type, status, settings, paused_until, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title, type = excluded.type, status = excluded.status,
           settings = excluded.settings, paused_until = excluded.paused_until, updated_at = excluded.updated_at`,
      )
      .run(p.id, p.title, p.type, p.status, JSON.stringify(p.settings), p.pausedUntil, p.createdAt, p.updatedAt);
  }

  delete(id: number): void {
    this.db.prepare('DELETE FROM chats WHERE id = ?').run(id);
  }

  changeId(fromId: number, toId: number): void {
    this.db.prepare(`UPDATE chats SET id = ?, type = 'supergroup' WHERE id = ?`).run(toId, fromId);
  }

  private toDomain(row: ChatRow): Chat {
    return Chat.restore({
      id: row.id,
      title: row.title,
      type: row.type,
      status: row.status,
      settings: this.parseSettings(row),
      pausedUntil: row.paused_until,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  /** Corrupted settings must not take the bot down: fall back to defaults and keep going. */
  private parseSettings(row: ChatRow) {
    try {
      return parseChatSettings(JSON.parse(row.settings));
    } catch (error) {
      this.logger.error({ err: error, chatId: row.id }, 'Stored chat settings are invalid, using defaults');
      return defaultChatSettings();
    }
  }
}
