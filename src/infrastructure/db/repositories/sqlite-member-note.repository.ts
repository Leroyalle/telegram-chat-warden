import type { DatabaseSync } from 'node:sqlite';
import type { MemberNote, MemberNoteRepository } from '../../../domain/memory/member-note.js';
import { transaction } from '../database.js';

interface NoteRow {
  id: number;
  chat_id: number;
  user_id: number;
  note: string;
  created_at: number;
}

export class SqliteMemberNoteRepository implements MemberNoteRepository {
  constructor(private readonly db: DatabaseSync) {}

  list(chatId: number, userId: number): MemberNote[] {
    const rows = this.db
      .prepare('SELECT * FROM member_notes WHERE chat_id = ? AND user_id = ? ORDER BY id')
      .all(chatId, userId) as unknown as NoteRow[];
    return rows.map(row => ({ id: row.id, chatId: row.chat_id, userId: row.user_id, text: row.note, createdAt: row.created_at }));
  }

  replace(chatId: number, userId: number, notes: string[], at: number): void {
    transaction(this.db, () => {
      this.deleteAll(chatId, userId);
      const insert = this.db.prepare('INSERT INTO member_notes (chat_id, user_id, note, created_at) VALUES (?, ?, ?, ?)');
      for (const note of notes) insert.run(chatId, userId, note, at);
    });
  }

  deleteAll(chatId: number, userId: number): void {
    this.db.prepare('DELETE FROM member_notes WHERE chat_id = ? AND user_id = ?').run(chatId, userId);
  }

  countByUser(chatId: number): Map<number, number> {
    const rows = this.db
      .prepare('SELECT user_id, COUNT(*) AS count FROM member_notes WHERE chat_id = ? GROUP BY user_id')
      .all(chatId) as unknown as { user_id: number; count: number }[];
    return new Map(rows.map(row => [row.user_id, row.count]));
  }
}
