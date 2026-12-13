import type { DenyReason } from '../../domain/policy/response-policy.js';
import type { ChatInfo } from './chat.service.js';

export interface Author {
  id: number;
  username: string | null;
  firstName: string;
  lastName: string | null;
  isBot: boolean;
}

export interface RepliedMessage {
  messageId: number;
  author: Author;
  text: string | null;
  /** Largest photo size that fits the download limit, if the message has a picture. */
  photoFileId: string | null;
}

export interface CommandRequest {
  chat: ChatInfo;
  messageId: number;
  author: Author;
  /** Free text after the command. */
  argument: string;
  /** The message the command was sent in reply to, if any. */
  repliedTo: RepliedMessage | null;
}

export type CommandOutcome =
  | { status: 'sent' }
  | { status: 'denied'; reason: DenyReason }
  /** The command can't run as asked; the message explains why. */
  | { status: 'invalid'; message: string }
  /** Handled without the model; the message is the whole answer. */
  | { status: 'notice'; message: string }
  | { status: 'busy' | 'failed' };

/** Telegram usernames as typed in commands: @name, 5–32 chars. */
export function extractUsernames(text: string): string[] {
  return [...text.matchAll(/@([A-Za-z0-9_]{3,32})/g)].map(match => match[1]);
}
