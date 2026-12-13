export interface MemberNote {
  id: number;
  chatId: number;
  userId: number;
  text: string;
  createdAt: number;
}

export const MAX_NOTE_LENGTH = 160;

export interface MemberNoteRepository {
  list(chatId: number, userId: number): MemberNote[];
  /** Replaces all notes about a member atomically. */
  replace(chatId: number, userId: number, notes: string[], at: number): void;
  deleteAll(chatId: number, userId: number): void;
  countByUser(chatId: number): Map<number, number>;
}

/** Normalises free-form notes (from the model or an admin) into a clean, bounded list. */
export function normalizeNotes(lines: readonly string[], max: number): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const line of lines) {
    const text = line
      .replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_NOTE_LENGTH);
    const key = text.toLocaleLowerCase();
    if (text.length < 3 || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length >= max) break;
  }
  return result;
}
