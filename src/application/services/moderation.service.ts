import type { ActivityRepository } from '../../domain/activity/activity.repository.js';
import type { Chat } from '../../domain/chat/chat.js';
import { displayName } from '../../domain/member/member.js';
import type { Logger } from '../../shared/logger.js';
import { MINUTE, SECOND } from '../../shared/time.js';
import type { ChatGateway } from '../ports/chat-gateway.port.js';
import type { DecisionLog } from '../state/decision-log.js';
import type { AccessService } from './access.service.js';
import type { Author } from './command.js';

export interface ModerationInput {
  chat: Chat;
  messageId: number;
  author: Author;
  /** URLs found in the message entities. */
  links: string[];
}

export type ModerationVerdict = 'ok' | 'removed' | 'flagged';

const FLOOD_COMMENTS = [
  '{name}, притормози, клавиатура дымится. Посиди в тишине {minutes} мин.',
  '{name}, это чат, а не пулемёт. Отдохни {minutes} мин.',
  '{name}, твой поток сознания временно перекрыт на {minutes} мин.',
];
const FLOOD_WARNINGS = ['{name}, сбавь обороты, ты тут не один.', '{name}, хватит спамить, всех уже утомил.'];
const LINK_COMMENTS = [
  '{name}, ссылочки тут не приветствуются. Удалил.',
  '{name}, свою рекламу неси в другое место.',
  '{name}, ссылки без разрешения админов не канают.',
];

const COMMENT_COOLDOWN_MS = 30 * SECOND;

function hostOf(url: string): string | null {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isAllowedLink(url: string, allowedDomains: readonly string[]): boolean {
  const host = hostOf(url);
  if (!host) return true;
  return allowedDomains.some(domain => {
    const allowed = domain.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
    return host === allowed || host.endsWith(`.${allowed}`);
  });
}

/**
 * Light-weight moderation: anti-flood and a link filter. Chat admins are exempt.
 * Needs the bot to be an admin with "delete messages" / "ban users" rights to act.
 */
export class ModerationService {
  private readonly floodWindows = new Map<string, number[]>();
  private readonly lastComment = new Map<number, number>();

  constructor(
    private readonly gateway: ChatGateway,
    private readonly access: AccessService,
    private readonly activity: ActivityRepository,
    private readonly decisions: DecisionLog,
    private readonly logger: Logger,
    private readonly now: () => number,
    private readonly random: () => number = Math.random,
  ) {}

  async inspect(input: ModerationInput): Promise<ModerationVerdict> {
    const { chat, author } = input;
    const { moderation } = chat.settings;
    if (!moderation.enabled || chat.status !== 'active' || author.isBot) return 'ok';

    const badLink = moderation.links.enabled && input.links.some(link => !isAllowedLink(link, moderation.links.allowedDomains));
    const flooding = moderation.flood.enabled && this.registerAndCheckFlood(chat, author.id);
    if (!badLink && !flooding) return 'ok';
    if (await this.access.isChatAdmin(author.id, chat.id)) return 'ok';

    if (badLink) return this.handleLink(input);
    return this.handleFlood(input);
  }

  forgetChat(chatId: number): void {
    for (const key of this.floodWindows.keys()) if (key.startsWith(`${chatId}:`)) this.floodWindows.delete(key);
    this.lastComment.delete(chatId);
  }

  private registerAndCheckFlood(chat: Chat, userId: number): boolean {
    const { maxMessages, windowSec } = chat.settings.moderation.flood;
    const key = `${chat.id}:${userId}`;
    const now = this.now();
    const window = (this.floodWindows.get(key) ?? []).filter(at => now - at < windowSec * SECOND);
    window.push(now);
    this.floodWindows.set(key, window);
    if (window.length <= maxMessages) return false;
    // Start counting afresh so one burst triggers one action, not one per message.
    this.floodWindows.delete(key);
    return true;
  }

  private async handleLink(input: ModerationInput): Promise<ModerationVerdict> {
    const { chat } = input;
    const action = chat.settings.moderation.links.action;
    if (action === 'delete' && !(await this.tryDelete(input))) return 'flagged';
    await this.comment(input, LINK_COMMENTS, {}, action === 'warn');
    this.record(input);
    return action === 'delete' ? 'removed' : 'flagged';
  }

  private async handleFlood(input: ModerationInput): Promise<ModerationVerdict> {
    const { chat, author } = input;
    const { action, muteMinutes } = chat.settings.moderation.flood;
    let verdict: ModerationVerdict = 'flagged';

    if (action === 'mute') {
      try {
        await this.gateway.mute(chat.id, author.id, this.now() + muteMinutes * MINUTE);
        await this.comment(input, FLOOD_COMMENTS, { minutes: String(muteMinutes) }, true);
      } catch (error) {
        this.noRights(chat, error);
        await this.comment(input, FLOOD_WARNINGS, {}, true);
      }
    } else if (action === 'delete') {
      if (await this.tryDelete(input)) verdict = 'removed';
      await this.comment(input, FLOOD_WARNINGS, {}, false);
    } else {
      await this.comment(input, FLOOD_WARNINGS, {}, true);
    }
    this.record(input);
    return verdict;
  }

  private async tryDelete(input: ModerationInput): Promise<boolean> {
    try {
      await this.gateway.deleteMessage(input.chat.id, input.messageId);
      return true;
    } catch (error) {
      this.noRights(input.chat, error);
      return false;
    }
  }

  private async comment(input: ModerationInput, templates: string[], vars: Record<string, string>, reply: boolean) {
    const { chat } = input;
    if (!chat.settings.moderation.comment) return;
    const now = this.now();
    if (now - (this.lastComment.get(chat.id) ?? 0) < COMMENT_COOLDOWN_MS) return;
    this.lastComment.set(chat.id, now);

    const template = templates[Math.floor(this.random() * templates.length)];
    const text = Object.entries({ name: displayName(input.author), ...vars }).reduce(
      (result, [key, value]) => result.replaceAll(`{${key}}`, value),
      template,
    );
    try {
      await this.gateway.sendMessage(chat.id, text, reply ? { replyToMessageId: input.messageId } : undefined);
    } catch (error) {
      this.logger.warn({ err: error, chatId: chat.id }, 'Failed to post moderation comment');
    }
  }

  private noRights(chat: Chat, error: unknown): void {
    this.logger.warn({ err: error, chatId: chat.id }, 'Moderation action failed, the bot probably lacks admin rights');
    this.decisions.record(chat.id, { at: this.now(), trigger: 'moderation', reason: 'no_rights', userId: null });
  }

  private record(input: ModerationInput): void {
    this.activity.record({
      chatId: input.chat.id,
      kind: 'moderation',
      userId: input.author.id,
      subjectId: input.author.id,
      success: true,
      model: null,
      latencyMs: null,
      createdAt: this.now(),
    });
  }
}
