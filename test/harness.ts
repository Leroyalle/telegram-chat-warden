import { pino } from 'pino';
import type {
  BotPermissions,
  ChatAdministrator,
  ChatGateway,
  SendOptions,
} from '../src/application/ports/chat-gateway.port.js';
import type { Completion, CompletionRequest, LanguageModel } from '../src/application/ports/language-model.port.js';
import { createApplication } from '../src/composition.js';
import type { MediaKind } from '../src/domain/chat/chat-options.js';
import { openDatabase } from '../src/infrastructure/db/database.js';

export class FakeLlm implements LanguageModel {
  readonly defaultModel = 'fake/model';
  supportsImages = false;
  readonly requests: CompletionRequest[] = [];
  reply = 'ответочка';
  /** Per-request override, e.g. for the memory prompt. */
  replyFor: ((request: CompletionRequest) => string | undefined) | null = null;
  fail = false;
  costPerCall = 0.001;

  async complete(request: CompletionRequest): Promise<Completion> {
    this.requests.push(request);
    if (this.fail) throw new Error('boom');
    return {
      text: this.replyFor?.(request) ?? this.reply,
      model: request.model ?? this.defaultModel,
      latencyMs: 5,
      usage: { promptTokens: 100, completionTokens: 20, costUsd: this.costPerCall },
    };
  }
}

export class FakeGateway implements ChatGateway {
  readonly sent: { chatId: number; text: string; options?: SendOptions }[] = [];
  readonly media: { chatId: number; kind: MediaKind; fileId: string }[] = [];
  readonly polls: { chatId: number; question: string; options: string[] }[] = [];
  readonly reactions: { chatId: number; messageId: number; emoji: string }[] = [];
  readonly deleted: { chatId: number; messageId: number }[] = [];
  readonly muted: { chatId: number; userId: number; until: number }[] = [];
  admins = new Map<number, number[]>();
  permissions: BotPermissions = { isAdmin: true, canDeleteMessages: true, canRestrictMembers: true, seesAllMessages: true };
  failModeration = false;

  async sendMessage(chatId: number, text: string, options?: SendOptions) {
    this.sent.push({ chatId, text, options });
  }
  async sendMedia(chatId: number, kind: MediaKind, fileId: string) {
    this.media.push({ chatId, kind, fileId });
  }
  async sendPoll(chatId: number, question: string, options: string[]) {
    this.polls.push({ chatId, question, options });
  }
  async react(chatId: number, messageId: number, emoji: string) {
    this.reactions.push({ chatId, messageId, emoji });
  }
  async deleteMessage(chatId: number, messageId: number) {
    if (this.failModeration) throw new Error('not enough rights');
    this.deleted.push({ chatId, messageId });
  }
  async mute(chatId: number, userId: number, until: number) {
    if (this.failModeration) throw new Error('not enough rights');
    this.muted.push({ chatId, userId, until });
  }
  startTyping() {
    return () => {};
  }
  async getAdministrators(chatId: number): Promise<ChatAdministrator[]> {
    return (this.admins.get(chatId) ?? []).map(userId => ({ userId, isOwner: false }));
  }
  async getBotPermissions() {
    return this.permissions;
  }
  async downloadFile() {
    return { data: Buffer.from('fake-image'), mimeType: 'image/jpeg' };
  }
}

export function createHarness(superAdmins: number[] = [1]) {
  const logger = pino({ level: 'silent' });
  const clock = { now: Date.UTC(2026, 0, 15, 12, 0) };
  const now = () => clock.now;
  let randomValue = 0;
  const random = () => randomValue;

  const db = openDatabase(':memory:', logger);
  const llm = new FakeLlm();
  const gateway = new FakeGateway();
  const app = createApplication({ db, gateway, llm, superAdminIds: superAdmins, logger, now, random });

  return {
    ...app,
    app,
    db,
    clock,
    llm,
    gateway,
    logger,
    members: app.repositories.members,
    activity: app.repositories.activity,
    setRandom: (value: number) => (randomValue = value),
  };
}

export const GROUP = { id: -1001, title: 'Тестовый чат', type: 'supergroup' as const };
export const userA = { id: 10, username: 'vasya', firstName: 'Вася', lastName: null, isBot: false };
export const userB = { id: 20, username: 'petya', firstName: 'Петя', lastName: null, isBot: false };

let messageId = 1;
export function message(
  author = userA,
  text: string | null = 'привет',
  extra: { mentionsBot?: boolean; repliesToBot?: boolean; at?: number; links?: string[] } = {},
) {
  return {
    chat: GROUP,
    messageId: messageId++,
    author,
    text,
    links: extra.links ?? [],
    mentionsBot: extra.mentionsBot ?? false,
    repliesToBot: extra.repliesToBot ?? false,
    at: extra.at ?? Date.UTC(2026, 0, 15, 12, 0),
  };
}

export function command(author = userA, argument = '', repliedTo: { author: typeof userA; text?: string | null; photoFileId?: string | null } | null = null) {
  return {
    chat: GROUP,
    messageId: messageId++,
    author,
    argument,
    repliedTo: repliedTo
      ? { messageId: messageId++, author: repliedTo.author, text: repliedTo.text ?? null, photoFileId: repliedTo.photoFileId ?? null }
      : null,
  };
}
