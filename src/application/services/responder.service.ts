import type { Chat } from '../../domain/chat/chat.js';
import { pickTopic } from '../../domain/chat/topic-picker.js';
import { displayName } from '../../domain/member/member.js';
import type { MemberRepository } from '../../domain/member/member.repository.js';
import { matchesAnyPhrase, type TriggerKind } from '../../domain/policy/response-policy.js';
import type { ChatLine, GenerationTask } from '../../domain/prompt/prompt-composer.js';
import type { MessageStatsRepository } from '../../domain/stats/message-stats.js';
import type { Logger } from '../../shared/logger.js';
import { MINUTE, zonedDayKey, zonedParts } from '../../shared/time.js';
import type { ChatHistory } from '../state/chat-history.js';
import type { CooldownTracker } from '../state/cooldown-tracker.js';
import type { DecisionLog } from '../state/decision-log.js';
import type { ChatInfo, ChatService } from './chat.service.js';
import { type Author, type CommandOutcome, type CommandRequest, extractUsernames } from './command.js';
import type { MemoryService } from './memory.service.js';
import type { ModerationService } from './moderation.service.js';
import type { SpeakerService } from './speaker.service.js';

export type { Author, CommandOutcome, CommandRequest };

export interface IncomingMessage {
  chat: ChatInfo;
  messageId: number;
  author: Author;
  /** Text or caption; null for stickers, media without caption, etc. */
  text: string | null;
  /** URLs found in the message entities, for the link filter. */
  links: string[];
  mentionsBot: boolean;
  repliesToBot: boolean;
  at: number;
}

export type ConversationCommand = 'roast' | 'verdict' | 'ask';

const LIFECYCLE_DEDUP_MS = MINUTE;

/** Reacts to what happens in chats: messages, joins and leaves, conversational commands, silence. */
export class ResponderService {
  private readonly recentLifecycle = new Map<string, number>();
  private readonly revivedAt = new Map<number, number>();

  constructor(
    private readonly chats: ChatService,
    private readonly members: MemberRepository,
    private readonly messageStats: MessageStatsRepository,
    private readonly speaker: SpeakerService,
    private readonly memory: MemoryService,
    private readonly moderation: ModerationService,
    private readonly cooldowns: CooldownTracker,
    private readonly history: ChatHistory,
    private readonly decisions: DecisionLog,
    private readonly logger: Logger,
    private readonly now: () => number,
    private readonly random: () => number = Math.random,
  ) {}

  async onMessage(message: IncomingMessage): Promise<void> {
    if (message.author.isBot) return;
    const chat = this.chats.ensure(message.chat);
    const { author } = message;

    this.members.recordMessage({ chatId: chat.id, userId: author.id, ...this.profile(author), at: message.at });
    this.recordStats(chat, author.id, message.at);

    const verdict = await this.moderation.inspect({ chat, messageId: message.messageId, author, links: message.links });
    if (verdict !== 'ok') return;

    if (!message.text) {
      await this.reactWithoutWords(chat, message);
      return;
    }

    const authorName = displayName(author);
    const text = message.text;
    // Context is taken before the new message so the model doesn't see it twice.
    const history = this.speaker.historyFor(chat);
    this.history.push(chat.id, { userId: author.id, author: authorName, text, at: message.at });

    await this.respondTo(chat, message, authorName, text, history);

    try {
      await this.memory.observe(chat, author.id, authorName);
    } catch (error) {
      this.logger.warn({ err: error, chatId: chat.id }, 'Memory update failed');
    }
  }

  async onMemberJoined(chatInfo: ChatInfo, member: Author): Promise<void> {
    if (member.isBot) return;
    const chat = this.chats.ensure(chatInfo);
    this.members.touch({ chatId: chat.id, userId: member.id, ...this.profile(member), at: this.now() });
    if (this.isDuplicateLifecycle(chat.id, member.id, 'join')) return;
    await this.respond(chat, 'join', member.id, undefined, [], { kind: 'join', name: displayName(member) });
  }

  async onMemberLeft(chatInfo: ChatInfo, member: Author): Promise<void> {
    if (member.isBot) return;
    const chat = this.chats.ensure(chatInfo);
    this.members.markLeft(chat.id, member.id, this.now());
    if (this.isDuplicateLifecycle(chat.id, member.id, 'leave')) return;
    await this.respond(chat, 'leave', member.id, undefined, [], { kind: 'leave', name: displayName(member) });
  }

  async onCommand(kind: ConversationCommand, request: CommandRequest): Promise<CommandOutcome> {
    const chat = this.chats.ensure(request.chat);
    const author = displayName(request.author);

    if (kind === 'roast') {
      const target = this.resolveRoastTarget(chat, request);
      if (!target) {
        return { status: 'invalid', message: 'Кого жарить? Ответь командой на сообщение жертвы или укажи @username.' };
      }
      if (chat.settings.people.immune.includes(target.id)) {
        return { status: 'invalid', message: 'Этот человек под защитой, его не трогаем.' };
      }
      return this.runCommand(chat, kind, request, target.id, {
        kind: 'roast',
        target: displayName(target),
        requestedBy: author,
        targetMessages: this.history.recentByUser(chat.id, target.id, 5).map(entry => entry.text),
      });
    }

    if (kind === 'verdict') {
      const subject = request.repliedTo;
      if (!subject?.text) return { status: 'invalid', message: 'Ответь командой на сообщение, которое нужно оценить.' };
      return this.runCommand(chat, kind, request, subject.author.id, {
        kind: 'verdict',
        author: displayName(subject.author),
        text: subject.text,
      });
    }

    const question = request.argument.trim() || request.repliedTo?.text?.trim() || '';
    if (!question) return { status: 'invalid', message: 'Задай вопрос после команды, например: /ask почему небо синее' };
    return this.runCommand(chat, kind, request, request.author.id, { kind: 'ask', author, text: question });
  }

  /** Called periodically: wakes up chats that have been silent for too long. */
  async reviveIdleChats(): Promise<void> {
    const now = this.now();
    for (const chatId of this.history.trackedChats()) {
      const chat = this.chats.find(chatId);
      const lastActivity = this.history.lastActivityAt(chatId);
      if (!chat || lastActivity === null) continue;

      const { idleRevive } = chat.settings.triggers;
      const alreadyRevived = (this.revivedAt.get(chatId) ?? 0) >= lastActivity;
      if (!idleRevive.enabled || alreadyRevived || now - lastActivity < idleRevive.idleMinutes * MINUTE) continue;

      this.revivedAt.set(chatId, now);
      await this.respond(chat, 'idle_revive', null, undefined, this.speaker.historyFor(chat), {
        kind: 'idle_revive',
        topic: pickTopic(chat.settings.topics, this.random),
        idleMinutes: Math.round((now - lastActivity) / MINUTE),
      });
    }
  }

  forgetChat(chatId: number): void {
    this.cooldowns.forgetChat(chatId);
    this.history.forgetChat(chatId);
    this.decisions.forgetChat(chatId);
    this.moderation.forgetChat(chatId);
    this.revivedAt.delete(chatId);
  }

  private async respondTo(chat: Chat, message: IncomingMessage, authorName: string, text: string, history: ChatLine[]) {
    const { author } = message;
    const addressed = message.repliesToBot
      ? 'reply'
      : message.mentionsBot || matchesAnyPhrase(text, chat.settings.triggers.mention.aliases)
        ? 'mention'
        : null;
    if (addressed) {
      await this.respond(chat, addressed, author.id, message.messageId, history, { kind: addressed, author: authorName, text });
      return;
    }

    const keyword = matchesAnyPhrase(text, chat.settings.triggers.keywords.words);
    const ambient: [TriggerKind, () => GenerationTask][] = [];
    if (keyword) ambient.push(['keyword', () => ({ kind: 'keyword', author: authorName, text, keyword })]);
    ambient.push(['random', () => ({ kind: 'random', author: authorName, text })]);
    ambient.push(['discussion', () => ({ kind: 'discussion', topic: pickTopic(chat.settings.topics, this.random) })]);

    for (const [trigger, buildTask] of ambient) {
      if (!this.speaker.isAllowed(chat, trigger, author.id)) continue;
      const replyTo = trigger === 'discussion' ? undefined : message.messageId;
      await this.speaker.speak(chat, { trigger, userId: author.id, replyTo, history, task: buildTask() });
      return;
    }

    await this.reactWithoutWords(chat, message);
  }

  /** Cheap, model-free responses: a sticker or GIF in reply, otherwise an emoji reaction. */
  private async reactWithoutWords(chat: Chat, message: IncomingMessage): Promise<void> {
    if (this.speaker.isAllowed(chat, 'sticker', message.author.id)) {
      await this.speaker.sendSticker(chat, message.messageId, message.author.id);
      return;
    }
    if (this.speaker.isAllowed(chat, 'reaction', message.author.id)) {
      await this.speaker.react(chat, message.messageId, message.author.id);
    }
  }

  private async runCommand(
    chat: Chat,
    trigger: ConversationCommand,
    request: CommandRequest,
    subjectId: number,
    task: GenerationTask,
  ): Promise<CommandOutcome> {
    const decision = this.speaker.evaluate(chat, trigger, request.author.id);
    if (!decision.allowed) return { status: 'denied', reason: decision.reason };
    const outcome = await this.speaker.speak(chat, {
      trigger,
      userId: request.author.id,
      subjectId,
      replyTo: request.repliedTo?.messageId ?? request.messageId,
      task,
    });
    return outcome.status === 'sent' ? { status: 'sent' } : { status: outcome.status };
  }

  private async respond(
    chat: Chat,
    trigger: TriggerKind,
    userId: number | null,
    replyTo: number | undefined,
    history: ChatLine[],
    task: GenerationTask,
  ): Promise<void> {
    if (!this.speaker.isAllowed(chat, trigger, userId)) return;
    await this.speaker.speak(chat, { trigger, userId, replyTo, history, task });
  }

  private recordStats(chat: Chat, userId: number, at: number): void {
    const timezone = chat.settings.limits.timezone;
    this.messageStats.record(chat.id, userId, zonedDayKey(at, timezone), zonedParts(at, timezone).hour);
  }

  private resolveRoastTarget(chat: Chat, request: CommandRequest): Author | null {
    const [username] = extractUsernames(request.argument);
    if (username) {
      const member = this.members.findByUsername(chat.id, username);
      return member
        ? { id: member.userId, username: member.username, firstName: member.firstName, lastName: member.lastName, isBot: false }
        : null;
    }
    const replied = request.repliedTo?.author;
    return replied && !replied.isBot ? replied : null;
  }

  private isDuplicateLifecycle(chatId: number, userId: number, kind: 'join' | 'leave'): boolean {
    const now = this.now();
    const key = `${chatId}:${userId}:${kind}`;
    const seenAt = this.recentLifecycle.get(key);
    this.recentLifecycle.set(key, now);
    for (const [entry, at] of this.recentLifecycle) {
      if (now - at > LIFECYCLE_DEDUP_MS) this.recentLifecycle.delete(entry);
    }
    return seenAt !== undefined && now - seenAt < LIFECYCLE_DEDUP_MS;
  }

  private profile(author: Author) {
    return { username: author.username, firstName: author.firstName, lastName: author.lastName };
  }
}
