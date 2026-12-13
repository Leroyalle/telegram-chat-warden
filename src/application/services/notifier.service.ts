import type { Chat } from '../../domain/chat/chat.js';
import { GLOBAL_SCOPE, type JobRunRepository } from '../../domain/jobs/job-runs.js';
import type { BotUserRepository } from '../../domain/member/bot-user.js';
import type { Logger } from '../../shared/logger.js';
import { HOUR, zonedParts } from '../../shared/time.js';
import type { ChatGateway } from '../ports/chat-gateway.port.js';

const FAILURE_THRESHOLD = 5;

/**
 * Sends direct messages to admins about things that need attention. Every notification is
 * de-duplicated through the job ledger, so admins get one message per event and period.
 */
export class NotifierService {
  private consecutiveFailures = 0;

  constructor(
    private readonly superAdminIds: readonly number[],
    private readonly gateway: ChatGateway,
    private readonly botUsers: BotUserRepository,
    private readonly jobs: JobRunRepository,
    private readonly logger: Logger,
    private readonly now: () => number,
  ) {}

  async dailyLimitReached(chat: Chat): Promise<void> {
    if (!chat.settings.notifications.limits) return;
    const p = zonedParts(this.now(), chat.settings.limits.timezone);
    await this.notifyChat(
      chat,
      `daily_limit:${p.year}-${p.month}-${p.day}`,
      `⏳ Чат «${chat.title}»: исчерпан суточный лимит (${chat.settings.limits.dailyLimit} сообщений). Бот молчит до полуночи. Лимит можно поднять в админ-панели.`,
    );
  }

  async budgetReached(chat: Chat): Promise<void> {
    if (!chat.settings.notifications.limits) return;
    const p = zonedParts(this.now(), chat.settings.limits.timezone);
    await this.notifyChat(
      chat,
      `budget:${p.year}-${p.month}`,
      `💸 Чат «${chat.title}»: исчерпан месячный бюджет $${chat.settings.limits.monthlyBudgetUsd}. Бот не будет обращаться к нейросети до конца месяца.`,
    );
  }

  async botRemoved(chatId: number, title: string): Promise<void> {
    await this.notifySuperAdmins(`chat_left:${chatId}:${Math.floor(this.now() / HOUR)}`, `👋 Бота удалили из чата «${title}» (${chatId}).`);
  }

  async botAdded(chatId: number, title: string): Promise<void> {
    await this.notifySuperAdmins(`chat_added:${chatId}:${Math.floor(this.now() / HOUR)}`, `🎉 Бота добавили в чат «${title}» (${chatId}).`);
  }

  reportGenerationSuccess(): void {
    this.consecutiveFailures = 0;
  }

  async reportGenerationFailure(chat: Chat | null, error: unknown): Promise<void> {
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures < FAILURE_THRESHOLD) return;
    if (chat && !chat.settings.notifications.errors) return;
    const message = error instanceof Error ? error.message : String(error);
    await this.notifySuperAdmins(
      `model_failing:${Math.floor(this.now() / HOUR)}`,
      `🚨 Нейросеть не отвечает: ${this.consecutiveFailures} ошибок подряд.\nПоследняя: ${message.slice(0, 300)}`,
    );
  }

  private async notifyChat(chat: Chat, key: string, text: string): Promise<void> {
    if (!this.jobs.claim(chat.id, 'notify', key, this.now())) return;
    let recipients = new Set(this.superAdminIds);
    try {
      const admins = await this.gateway.getAdministrators(chat.id);
      if (chat.settings.access.allowChatAdmins) recipients = new Set([...recipients, ...admins.map(admin => admin.userId)]);
    } catch (error) {
      this.logger.debug({ err: error, chatId: chat.id }, 'Could not load admins for notification');
    }
    await this.deliver([...recipients], text);
  }

  private async notifySuperAdmins(key: string, text: string): Promise<void> {
    if (!this.superAdminIds.length || !this.jobs.claim(GLOBAL_SCOPE, 'notify', key, this.now())) return;
    await this.deliver([...this.superAdminIds], text);
  }

  /** Only users who started the bot can receive messages; the rest are skipped silently. */
  private async deliver(userIds: number[], text: string): Promise<void> {
    for (const userId of userIds) {
      if (!this.botUsers.canMessage(userId)) continue;
      try {
        await this.gateway.sendMessage(userId, text);
      } catch (error) {
        this.logger.info({ err: error, userId }, 'Admin is unreachable, marking as blocked');
        this.botUsers.markBlocked(userId);
      }
    }
  }
}
