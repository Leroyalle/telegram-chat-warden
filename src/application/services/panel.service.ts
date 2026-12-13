import type { ActivityStats } from '../../domain/activity/activity.js';
import type { ActivityRepository } from '../../domain/activity/activity.repository.js';
import type { Chat } from '../../domain/chat/chat.js';
import { type MediaItem, parseChatSettings } from '../../domain/chat/chat-settings.js';
import { pickTopic } from '../../domain/chat/topic-picker.js';
import { displayName, type Member } from '../../domain/member/member.js';
import type { MemberRepository } from '../../domain/member/member.repository.js';
import type { GenerationTask } from '../../domain/prompt/prompt-composer.js';
import type { MessageStatsRepository } from '../../domain/stats/message-stats.js';
import { DomainError, NotFoundError } from '../../shared/errors.js';
import type { Logger } from '../../shared/logger.js';
import { DAY, startOfZonedDay, startOfZonedMonth, zonedDayKey } from '../../shared/time.js';
import type { BotPermissions, ChatGateway } from '../ports/chat-gateway.port.js';
import type { DecisionEntry, DecisionLog, SilenceReason } from '../state/decision-log.js';
import type { Actor } from './actor.js';
import type { AuditService } from './audit.service.js';
import type { PersonaService } from './persona.service.js';
import type { ReplyGenerator } from './reply-generator.js';
import type { SpeakerService } from './speaker.service.js';

export const PREVIEW_SCENARIOS = ['mention', 'random', 'roast', 'verdict', 'join', 'leave', 'discussion', 'clown'] as const;
export type PreviewScenario = (typeof PREVIEW_SCENARIOS)[number];

export interface PreviewRequest {
  scenario: PreviewScenario;
  text: string;
  name: string;
  /** Unsaved settings from the editor; falls back to the stored ones. */
  settings?: unknown;
}

type NamedMember = Member & { displayName: string };

export interface ChatStats {
  messagesToday: number;
  dailyLimit: number;
  spentThisMonthUsd: number;
  monthlyBudgetUsd: number;
  membersTracked: number;
  week: ActivityStats;
  month: ActivityStats;
  topTalkers: NamedMember[];
  mostRoasted: (NamedMember & { roastCount: number })[];
  /** Human messages per local hour over the last 30 days; always 24 entries. */
  byHour: { hour: number; count: number }[];
}

export interface Diagnostics {
  permissions: BotPermissions | null;
  permissionsError: string | null;
  decisions: DecisionEntry[];
  counts: Partial<Record<SilenceReason, number>>;
}

/** Actions and read models for the admin mini app. */
export class PanelService {
  constructor(
    private readonly personas: PersonaService,
    private readonly members: MemberRepository,
    private readonly activity: ActivityRepository,
    private readonly messageStats: MessageStatsRepository,
    private readonly generator: ReplyGenerator,
    private readonly speaker: SpeakerService,
    private readonly gateway: ChatGateway,
    private readonly decisions: DecisionLog,
    private readonly audit: AuditService,
    private readonly logger: Logger,
    private readonly now: () => number,
    private readonly random: () => number = Math.random,
  ) {}

  async preview(chat: Chat, request: PreviewRequest, actor: Actor): Promise<string> {
    const settings = request.settings === undefined ? chat.settings : parseChatSettings(request.settings);
    if (!this.personas.isAvailable(settings.personaId, chat.id)) {
      throw new DomainError('Выбранная персона недоступна для этого чата', 'invalid_persona');
    }
    const name = request.name.trim() || 'Вася';
    const text = request.text.trim() || 'Ну и что ты мне сделаешь?';

    const reply = await this.generator.generate({
      chatId: chat.id,
      settings,
      persona: this.personas.resolve(settings.personaId, chat.id),
      task: this.previewTask(request.scenario, name, text, settings.topics),
      history: [],
      subjectId: null,
      userId: actor.id,
      activityKind: 'preview',
    });
    if (!reply) throw new DomainError('Модель не смогла сгенерировать ответ, попробуйте ещё раз', 'generation_failed');
    return reply;
  }

  async say(chat: Chat, text: string, actor: Actor): Promise<void> {
    this.assertActive(chat);
    const message = text.trim();
    if (!message || message.length > 4096) throw new DomainError('Сообщение должно быть от 1 до 4096 символов');
    await this.gateway.sendMessage(chat.id, message);
    this.activity.record({
      chatId: chat.id,
      kind: 'manual',
      userId: actor.id,
      success: true,
      model: null,
      latencyMs: null,
      createdAt: this.now(),
    });
    this.audit.log(actor, chat.id, 'panel.say', message.slice(0, 200));
  }

  async roastMember(chat: Chat, userId: number, actor: Actor): Promise<string> {
    this.assertActive(chat);
    const member = this.members.find(chat.id, userId);
    if (!member) throw new NotFoundError('Member');
    if (chat.settings.people.immune.includes(userId)) throw new DomainError('Этот участник под защитой', 'immune');

    const name = displayName(member);
    const text = await this.post(chat, actor, 'roast', userId, {
      kind: 'roast',
      target: member.username ? `${name} (@${member.username})` : name,
      requestedBy: 'админ чата',
      targetMessages: [],
    });
    this.audit.log(actor, chat.id, 'panel.roast', name);
    return text;
  }

  async startDiscussion(chat: Chat, topicId: string | null, actor: Actor): Promise<string> {
    this.assertActive(chat);
    const topic = topicId
      ? (chat.settings.topics.find(item => item.id === topicId) ?? null)
      : pickTopic(chat.settings.topics, this.random);
    if (topicId && !topic) throw new NotFoundError('Topic');
    const text = await this.post(chat, actor, 'discussion', null, { kind: 'discussion', topic });
    this.audit.log(actor, chat.id, 'panel.discussion', topic?.title ?? 'свободная тема');
    return text;
  }

  /** Checks a sticker/GIF by sending it to the chat; useful before adding it to the pool. */
  async testMedia(chat: Chat, item: MediaItem, actor: Actor): Promise<void> {
    this.assertActive(chat);
    await this.gateway.sendMedia(chat.id, item.kind, item.fileId);
    this.audit.log(actor, chat.id, 'panel.sticker');
  }

  stats(chat: Chat): ChatStats {
    const now = this.now();
    const timezone = chat.settings.limits.timezone;
    const today = startOfZonedDay(now, timezone);
    const monthAgo = today - 29 * DAY;
    const named = (member: Member): NamedMember => ({ ...member, displayName: displayName(member) });

    const hours = new Map(this.messageStats.byHour(chat.id, zonedDayKey(monthAgo, timezone)).map(row => [row.hour, row.count]));
    const mostRoasted = this.activity.topSubjects(chat.id, monthAgo, 10).flatMap(row => {
      const member = this.members.find(chat.id, row.userId);
      return member ? [{ ...named(member), roastCount: row.count }] : [];
    });

    return {
      messagesToday: this.activity.countMessagesSince(chat.id, today),
      dailyLimit: chat.settings.limits.dailyLimit,
      spentThisMonthUsd: this.activity.spendSince(chat.id, startOfZonedMonth(now, timezone)),
      monthlyBudgetUsd: chat.settings.limits.monthlyBudgetUsd,
      membersTracked: this.members.countActive(chat.id),
      week: this.activity.stats(chat.id, today - 6 * DAY, timezone),
      month: this.activity.stats(chat.id, monthAgo, timezone),
      topTalkers: this.members.topTalkers(chat.id, 10).map(named),
      mostRoasted,
      byHour: Array.from({ length: 24 }, (_, hour) => ({ hour, count: hours.get(hour) ?? 0 })),
    };
  }

  async diagnostics(chat: Chat): Promise<Diagnostics> {
    let permissions: BotPermissions | null = null;
    let permissionsError: string | null = null;
    if (chat.status === 'active') {
      try {
        permissions = await this.gateway.getBotPermissions(chat.id);
      } catch (error) {
        this.logger.warn({ err: error, chatId: chat.id }, 'Failed to load bot permissions');
        permissionsError = error instanceof Error ? error.message : 'Не удалось получить права бота';
      }
    } else {
      permissionsError = 'Бот не состоит в чате';
    }
    return { permissions, permissionsError, decisions: this.decisions.recent(chat.id), counts: this.decisions.counts(chat.id) };
  }

  private async post(
    chat: Chat,
    actor: Actor,
    trigger: 'roast' | 'discussion',
    subjectId: number | null,
    task: GenerationTask,
  ): Promise<string> {
    // Admin-initiated: limits and chance don't apply, but the per-chat lock and cooldowns do.
    const outcome = await this.speaker.speak(chat, { trigger, userId: actor.id, subjectId, task });
    if (outcome.status === 'sent') return outcome.text;
    if (outcome.status === 'busy') throw new DomainError('Бот сейчас занят другим ответом, попробуйте через пару секунд');
    throw new DomainError('Модель не смогла сгенерировать ответ, попробуйте ещё раз', 'generation_failed');
  }

  private previewTask(scenario: PreviewScenario, name: string, text: string, topics: Chat['settings']['topics']): GenerationTask {
    switch (scenario) {
      case 'mention':
      case 'random':
      case 'verdict':
        return { kind: scenario, author: name, text };
      case 'roast':
        return { kind: 'roast', target: name, requestedBy: 'админ', targetMessages: [text] };
      case 'join':
      case 'leave':
        return { kind: scenario, name };
      case 'clown':
        return { kind: 'clown', name };
      case 'discussion':
        return { kind: 'discussion', topic: pickTopic(topics, this.random) };
    }
  }

  private assertActive(chat: Chat): void {
    if (chat.status !== 'active') throw new DomainError('Бот не состоит в этом чате', 'chat_inactive');
  }
}
