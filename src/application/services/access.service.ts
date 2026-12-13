import type { Chat } from '../../domain/chat/chat.js';
import { ForbiddenError } from '../../shared/errors.js';
import type { Logger } from '../../shared/logger.js';
import { MINUTE } from '../../shared/time.js';
import { TtlCache } from '../../shared/ttl-cache.js';
import type { ChatGateway } from '../ports/chat-gateway.port.js';
import type { ChatService } from './chat.service.js';

const ADMIN_LOOKUP_CONCURRENCY = 5;

/**
 * Who may manage what: global super admins (from config) manage everything;
 * Telegram chat administrators manage their own chats unless the chat opted out.
 */
export class AccessService {
  private readonly adminCache = new TtlCache<number, Set<number>>(2 * MINUTE);

  constructor(
    private readonly superAdminIds: readonly number[],
    private readonly chats: ChatService,
    private readonly gateway: ChatGateway,
    private readonly logger: Logger,
  ) {}

  isSuperAdmin(userId: number): boolean {
    return this.superAdminIds.includes(userId);
  }

  async canManage(userId: number, chat: Chat): Promise<boolean> {
    if (this.isSuperAdmin(userId)) return true;
    if (chat.status !== 'active' || !chat.settings.access.allowChatAdmins) return false;
    return (await this.chatAdmins(chat.id)).has(userId);
  }

  async isChatAdmin(userId: number, chatId: number): Promise<boolean> {
    return (await this.chatAdmins(chatId)).has(userId);
  }

  async requireChat(userId: number, chatId: number): Promise<Chat> {
    const chat = this.chats.require(chatId);
    if (!(await this.canManage(userId, chat))) throw new ForbiddenError('Нет прав на управление этим чатом');
    return chat;
  }

  requireSuperAdmin(userId: number): void {
    if (!this.isSuperAdmin(userId)) throw new ForbiddenError('Доступно только глобальным администраторам');
  }

  async manageableChats(userId: number): Promise<Chat[]> {
    if (this.isSuperAdmin(userId)) return this.chats.list();

    const candidates = this.chats.listActive();
    const allowed: Chat[] = [];
    for (let i = 0; i < candidates.length; i += ADMIN_LOOKUP_CONCURRENCY) {
      const batch = candidates.slice(i, i + ADMIN_LOOKUP_CONCURRENCY);
      const checks = await Promise.all(batch.map(chat => this.canManage(userId, chat)));
      allowed.push(...batch.filter((_, index) => checks[index]));
    }
    return allowed;
  }

  invalidate(chatId: number): void {
    this.adminCache.invalidate(chatId);
  }

  private async chatAdmins(chatId: number): Promise<Set<number>> {
    try {
      return await this.adminCache.getOrLoad(chatId, async () => {
        const admins = await this.gateway.getAdministrators(chatId);
        return new Set(admins.map(admin => admin.userId));
      });
    } catch (error) {
      this.logger.warn({ err: error, chatId }, 'Failed to load chat administrators');
      return new Set();
    }
  }
}
