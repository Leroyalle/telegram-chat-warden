import type { ChatLine } from '../../domain/prompt/prompt-composer.js';

export interface HistoryEntry extends ChatLine {
  userId: number;
  at: number;
}

/** Rolling in-memory buffer of recent messages per chat, used as LLM context. Never persisted. */
export class ChatHistory {
  private readonly buffers = new Map<number, HistoryEntry[]>();
  private readonly lastActivity = new Map<number, number>();

  constructor(private readonly capacity = 50) {}

  push(chatId: number, entry: HistoryEntry): void {
    const buffer = this.buffers.get(chatId) ?? [];
    buffer.push({ ...entry, text: entry.text.slice(0, 500) });
    if (buffer.length > this.capacity) buffer.splice(0, buffer.length - this.capacity);
    this.buffers.set(chatId, buffer);
    this.lastActivity.set(chatId, entry.at);
  }

  recent(chatId: number, count: number): HistoryEntry[] {
    if (count <= 0) return [];
    return (this.buffers.get(chatId) ?? []).slice(-count);
  }

  recentByUser(chatId: number, userId: number, count: number): HistoryEntry[] {
    return (this.buffers.get(chatId) ?? []).filter(entry => entry.userId === userId).slice(-count);
  }

  /** Last time a human wrote in the chat (or the bot posted to revive it). */
  lastActivityAt(chatId: number): number | null {
    return this.lastActivity.get(chatId) ?? null;
  }

  markActivity(chatId: number, at: number): void {
    this.lastActivity.set(chatId, at);
  }

  trackedChats(): number[] {
    return [...this.lastActivity.keys()];
  }

  forgetChat(chatId: number): void {
    this.buffers.delete(chatId);
    this.lastActivity.delete(chatId);
  }
}
