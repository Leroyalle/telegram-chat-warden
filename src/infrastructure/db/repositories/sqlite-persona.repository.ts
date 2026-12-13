import type { DatabaseSync } from 'node:sqlite';
import type { Persona } from '../../../domain/persona/persona.js';
import type { PersonaRepository } from '../../../domain/persona/persona.repository.js';

interface PersonaRow {
  id: string;
  chat_id: number | null;
  name: string;
  emoji: string;
  description: string;
  prompt: string;
}

const toDomain = (row: PersonaRow): Persona => ({
  id: row.id,
  chatId: row.chat_id,
  name: row.name,
  emoji: row.emoji,
  description: row.description,
  prompt: row.prompt,
  builtin: false,
});

export class SqlitePersonaRepository implements PersonaRepository {
  constructor(private readonly db: DatabaseSync) {}

  findById(id: string): Persona | null {
    const row = this.db.prepare('SELECT * FROM personas WHERE id = ?').get(id) as PersonaRow | undefined;
    return row ? toDomain(row) : null;
  }

  findAvailableFor(chatId: number | null): Persona[] {
    const rows = this.db
      .prepare('SELECT * FROM personas WHERE chat_id IS NULL OR chat_id = ? ORDER BY chat_id IS NOT NULL, name')
      .all(chatId);
    return (rows as unknown as PersonaRow[]).map(toDomain);
  }

  save(persona: Persona): void {
    this.db
      .prepare(
        `INSERT INTO personas (id, chat_id, name, emoji, description, prompt) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name, emoji = excluded.emoji, description = excluded.description, prompt = excluded.prompt`,
      )
      .run(persona.id, persona.chatId, persona.name, persona.emoji, persona.description, persona.prompt);
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM personas WHERE id = ?').run(id);
  }
}
