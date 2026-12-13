import type { ActivityRepository } from '../../domain/activity/activity.repository.js';
import type { Chat } from '../../domain/chat/chat.js';
import { type MemberNote, type MemberNoteRepository, normalizeNotes } from '../../domain/memory/member-note.js';
import { composeMemoryPrompt } from '../../domain/prompt/prompt-composer.js';
import type { Logger } from '../../shared/logger.js';
import { startOfZonedMonth } from '../../shared/time.js';
import type { LanguageModel } from '../ports/language-model.port.js';
import type { ChatHistory } from '../state/chat-history.js';
import type { Actor } from './actor.js';
import type { AuditService } from './audit.service.js';

const MIN_MESSAGES_TO_LEARN = 5;
const MESSAGES_PER_LEARN = 20;

/** Builds and keeps short notes about members, which the bot later uses in its jokes. */
export class MemoryService {
  private readonly counters = new Map<string, number>();
  private readonly learning = new Set<string>();

  constructor(
    private readonly llm: LanguageModel,
    private readonly notes: MemberNoteRepository,
    private readonly activity: ActivityRepository,
    private readonly history: ChatHistory,
    private readonly audit: AuditService,
    private readonly logger: Logger,
    private readonly now: () => number,
  ) {}

  /** Counts a member's message and refreshes their notes every `learnEvery` messages. */
  async observe(chat: Chat, userId: number, name: string): Promise<void> {
    const { memory } = chat.settings;
    // A disabled or paused bot shouldn't keep spending money on the model.
    if (!memory.enabled || !chat.isOperational(this.now())) return;
    const key = `${chat.id}:${userId}`;
    const count = (this.counters.get(key) ?? 0) + 1;
    this.counters.set(key, count);
    if (count < memory.learnEvery) return;
    this.counters.set(key, 0);
    await this.learn(chat, userId, name);
  }

  async learn(chat: Chat, userId: number, name: string): Promise<void> {
    const key = `${chat.id}:${userId}`;
    const messages = this.history.recentByUser(chat.id, userId, MESSAGES_PER_LEARN).map(entry => entry.text);
    if (messages.length < MIN_MESSAGES_TO_LEARN || this.learning.has(key) || this.overBudget(chat)) return;

    this.learning.add(key);
    try {
      const existing = this.notes.list(chat.id, userId).map(note => note.text);
      const max = chat.settings.memory.maxNotesPerUser;
      const prompt = composeMemoryPrompt({ name, existing, messages, maxNotes: max });
      const completion = await this.llm.complete({
        system: prompt.system,
        user: prompt.user,
        maxTokens: prompt.maxTokens,
        temperature: 0.3,
        model: chat.settings.model.override || undefined,
      });
      this.activity.record({
        chatId: chat.id,
        kind: 'memory',
        userId,
        subjectId: userId,
        success: true,
        model: completion.model,
        latencyMs: completion.latencyMs,
        usage: completion.usage,
        createdAt: this.now(),
      });
      const updated = normalizeNotes(completion.text.split('\n'), max);
      // An empty answer means "nothing to say"; never wipe what we knew because of it.
      if (updated.length) this.notes.replace(chat.id, userId, updated, this.now());
    } catch (error) {
      this.logger.warn({ err: error, chatId: chat.id, userId }, 'Failed to update member notes');
    } finally {
      this.learning.delete(key);
    }
  }

  list(chatId: number, userId: number): MemberNote[] {
    return this.notes.list(chatId, userId);
  }

  replace(chat: Chat, userId: number, lines: string[], actor: Actor): MemberNote[] {
    const notes = normalizeNotes(lines, chat.settings.memory.maxNotesPerUser);
    this.notes.replace(chat.id, userId, notes, this.now());
    this.audit.log(actor, chat.id, 'memory.update', `user ${userId}: ${notes.length} заметок`);
    return this.notes.list(chat.id, userId);
  }

  forget(chatId: number, userId: number): void {
    this.notes.deleteAll(chatId, userId);
    this.counters.delete(`${chatId}:${userId}`);
  }

  countsByUser(chatId: number): Map<number, number> {
    return this.notes.countByUser(chatId);
  }

  private overBudget(chat: Chat): boolean {
    const budget = chat.settings.limits.monthlyBudgetUsd;
    if (budget <= 0) return false;
    return this.activity.spendSince(chat.id, startOfZonedMonth(this.now(), chat.settings.limits.timezone)) >= budget;
  }
}
