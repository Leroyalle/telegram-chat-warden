import type { ActivityRepository } from '../../domain/activity/activity.repository.js';
import type { Chat } from '../../domain/chat/chat.js';
import type { MemberNoteRepository } from '../../domain/memory/member-note.js';
import { type Decision, decide, type TriggerKind, usesModel } from '../../domain/policy/response-policy.js';
import type { ChatLine, GenerationTask } from '../../domain/prompt/prompt-composer.js';
import type { Logger } from '../../shared/logger.js';
import { startOfZonedDay, startOfZonedMonth } from '../../shared/time.js';
import type { ChatGateway } from '../ports/chat-gateway.port.js';
import type { ImageInput } from '../ports/language-model.port.js';
import type { ChatHistory } from '../state/chat-history.js';
import type { CooldownTracker } from '../state/cooldown-tracker.js';
import type { DecisionLog } from '../state/decision-log.js';
import { KeyedLock } from '../state/keyed-lock.js';
import type { NotifierService } from './notifier.service.js';
import type { PersonaService } from './persona.service.js';
import type { ReplyGenerator } from './reply-generator.js';

export interface SpeakRequest {
  trigger: TriggerKind;
  /** Who caused it; used for per-user cooldowns and statistics. */
  userId: number | null;
  /** Who it's about; defaults to `userId`. */
  subjectId?: number | null;
  replyTo?: number;
  task: GenerationTask;
  /** Defaults to the chat's recent history. */
  history?: ChatLine[];
  image?: ImageInput;
}

export type SpeakOutcome = { status: 'sent'; text: string } | { status: 'busy' | 'failed' };

/** Reasons that are normal noise and not worth showing in diagnostics. */
const QUIET_REASONS = new Set(['chance', 'trigger_disabled']);

/**
 * The single path through which the bot posts: policy checks, per-chat locking,
 * cooldown bookkeeping, generation and delivery.
 */
export class SpeakerService {
  private readonly lock = new KeyedLock<number>();

  constructor(
    private readonly personas: PersonaService,
    private readonly activity: ActivityRepository,
    private readonly notes: MemberNoteRepository,
    private readonly generator: ReplyGenerator,
    private readonly gateway: ChatGateway,
    private readonly cooldowns: CooldownTracker,
    private readonly history: ChatHistory,
    private readonly decisions: DecisionLog,
    private readonly notifier: NotifierService,
    private readonly logger: Logger,
    private readonly now: () => number,
    private readonly random: () => number = Math.random,
  ) {}

  evaluate(chat: Chat, trigger: TriggerKind, userId: number | null): Decision {
    const now = this.now();
    const timezone = chat.settings.limits.timezone;
    const needsUsage = usesModel(trigger);
    const decision = decide({
      chat,
      trigger,
      userId,
      now,
      cooldowns: this.cooldowns.snapshot(chat.id, trigger, userId),
      messagesToday: needsUsage ? this.activity.countMessagesSince(chat.id, startOfZonedDay(now, timezone)) : 0,
      spentThisMonthUsd:
        needsUsage && chat.settings.limits.monthlyBudgetUsd > 0
          ? this.activity.spendSince(chat.id, startOfZonedMonth(now, timezone))
          : 0,
      random: this.random,
    });

    if (!decision.allowed && !QUIET_REASONS.has(decision.reason)) {
      this.decisions.record(chat.id, { at: now, trigger, reason: decision.reason, userId });
      if (decision.reason === 'daily_limit') void this.notifier.dailyLimitReached(chat);
      if (decision.reason === 'budget') void this.notifier.budgetReached(chat);
    }
    return decision;
  }

  isAllowed(chat: Chat, trigger: TriggerKind, userId: number | null): boolean {
    return this.evaluate(chat, trigger, userId).allowed;
  }

  /** Generates and posts a message. Policy must be checked by the caller (or deliberately skipped). */
  async speak(chat: Chat, request: SpeakRequest): Promise<SpeakOutcome> {
    const outcome = await this.lock.runExclusive(chat.id, async (): Promise<SpeakOutcome> => {
      const { trigger, userId } = request;
      const subjectId = request.subjectId === undefined ? userId : request.subjectId;
      // Registered up front so a burst of messages can't start several generations.
      this.cooldowns.register(chat.id, trigger, userId, this.now());
      const stopTyping = this.gateway.startTyping(chat.id);
      try {
        const text = await this.generator.generate({
          chatId: chat.id,
          chat,
          settings: chat.settings,
          persona: this.personas.resolveFor(chat),
          task: request.task,
          history: request.history ?? this.historyFor(chat),
          subjectId,
          subjectNotes: subjectId === null ? undefined : this.notesOf(chat, subjectId),
          userId,
          activityKind: trigger,
          image: request.image,
        });
        if (!text) return { status: 'failed' };
        await this.gateway.sendMessage(chat.id, text, { replyToMessageId: request.replyTo });
        this.cooldowns.register(chat.id, trigger, userId, this.now());
        return { status: 'sent', text };
      } catch (error) {
        this.logger.warn({ err: error, chatId: chat.id, trigger: request.trigger }, 'Failed to deliver message');
        return { status: 'failed' };
      } finally {
        stopTyping();
      }
    });
    return outcome ?? { status: 'busy' };
  }

  async react(chat: Chat, messageId: number, userId: number): Promise<void> {
    const emojis = chat.settings.triggers.reactions.emojis;
    const emoji = emojis[Math.floor(this.random() * emojis.length)];
    this.cooldowns.register(chat.id, 'reaction', userId, this.now(), false);
    try {
      await this.gateway.react(chat.id, messageId, emoji);
      this.recordNoModel(chat, 'reaction', userId);
    } catch (error) {
      this.logger.warn({ err: error, chatId: chat.id }, 'Failed to set reaction');
    }
  }

  async sendSticker(chat: Chat, replyTo: number, userId: number): Promise<void> {
    const items = chat.settings.triggers.stickers.items;
    const item = items[Math.floor(this.random() * items.length)];
    this.cooldowns.register(chat.id, 'sticker', userId, this.now());
    try {
      await this.gateway.sendMedia(chat.id, item.kind, item.fileId, { replyToMessageId: replyTo });
      this.recordNoModel(chat, 'sticker', userId);
    } catch (error) {
      // Usually a file_id from another bot or a deleted sticker set.
      this.logger.warn({ err: error, chatId: chat.id, fileId: item.fileId }, 'Failed to send sticker');
    }
  }

  historyFor(chat: Chat): ChatLine[] {
    return this.history.recent(chat.id, chat.settings.context.historySize).map(({ author, text }) => ({ author, text }));
  }

  notesOf(chat: Chat, userId: number): string[] {
    if (!chat.settings.memory.enabled) return [];
    return this.notes.list(chat.id, userId).map(note => note.text);
  }

  private recordNoModel(chat: Chat, kind: 'reaction' | 'sticker', userId: number): void {
    this.activity.record({
      chatId: chat.id,
      kind,
      userId,
      success: true,
      model: null,
      latencyMs: null,
      createdAt: this.now(),
    });
  }
}
