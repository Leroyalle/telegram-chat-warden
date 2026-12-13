import type { MediaKind } from '../../domain/chat/chat-options.js';

export interface SendOptions {
  replyToMessageId?: number;
}

export interface ChatAdministrator {
  userId: number;
  isOwner: boolean;
}

export interface BotPermissions {
  isAdmin: boolean;
  canDeleteMessages: boolean;
  canRestrictMembers: boolean;
  /** False when privacy mode is on and the bot isn't an admin: it only sees commands and mentions. */
  seesAllMessages: boolean;
}

/** Outbound side of the messenger, implemented by the Telegram adapter. */
export interface ChatGateway {
  sendMessage(chatId: number, text: string, options?: SendOptions): Promise<void>;
  sendMedia(chatId: number, kind: MediaKind, fileId: string, options?: SendOptions): Promise<void>;
  sendPoll(chatId: number, question: string, options: string[]): Promise<void>;
  react(chatId: number, messageId: number, emoji: string): Promise<void>;
  deleteMessage(chatId: number, messageId: number): Promise<void>;
  /** Forbids sending messages until the given moment. */
  mute(chatId: number, userId: number, until: number): Promise<void>;
  /** Shows "typing…" until the returned function is called. */
  startTyping(chatId: number): () => void;
  getAdministrators(chatId: number): Promise<ChatAdministrator[]>;
  getBotPermissions(chatId: number): Promise<BotPermissions>;
  /** Downloads a file the bot received; rejects files above the size limit. */
  downloadFile(fileId: string, maxBytes: number): Promise<{ data: Buffer; mimeType: string }>;
}
