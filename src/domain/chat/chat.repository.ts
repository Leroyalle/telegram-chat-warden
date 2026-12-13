import type { Chat, ChatStatus } from './chat.js';

export interface ChatRepository {
  findById(id: number): Chat | null;
  findAll(filter?: { status?: ChatStatus }): Chat[];
  save(chat: Chat): void;
  delete(id: number): void;
  /** Re-keys a chat and everything that references it. */
  changeId(fromId: number, toId: number): void;
}
