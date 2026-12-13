import type { Telegram } from 'telegraf';
import { TelegramError } from 'telegraf';
import type { TelegramEmoji } from 'telegraf/types';
import type {
  BotPermissions,
  ChatAdministrator,
  ChatGateway,
  SendOptions,
} from '../../application/ports/chat-gateway.port.js';
import type { MediaKind } from '../../domain/chat/chat-options.js';
import type { Logger } from '../../shared/logger.js';

const TYPING_REFRESH_MS = 4500;

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

const replyParameters = (options: SendOptions) =>
  options.replyToMessageId
    ? { reply_parameters: { message_id: options.replyToMessageId, allow_sending_without_reply: true } }
    : {};
const MAX_RETRY_AFTER_SEC = 30;

export class TelegramGateway implements ChatGateway {
  private botInfo: Promise<{ id: number; seesAllMessages: boolean }> | null = null;

  constructor(
    private readonly telegram: Telegram,
    private readonly logger: Logger,
  ) {}

  async sendMessage(chatId: number, text: string, options: SendOptions = {}): Promise<void> {
    await this.withFloodRetry(() =>
      this.telegram.sendMessage(chatId, text, { ...replyParameters(options), link_preview_options: { is_disabled: true } }),
    );
  }

  async sendMedia(chatId: number, kind: MediaKind, fileId: string, options: SendOptions = {}): Promise<void> {
    await this.withFloodRetry<unknown>(() =>
      kind === 'sticker'
        ? this.telegram.sendSticker(chatId, fileId, replyParameters(options))
        : this.telegram.sendAnimation(chatId, fileId, replyParameters(options)),
    );
  }

  async sendPoll(chatId: number, question: string, options: string[]): Promise<void> {
    await this.withFloodRetry(() => this.telegram.sendPoll(chatId, question, options, { is_anonymous: false }));
  }

  async deleteMessage(chatId: number, messageId: number): Promise<void> {
    await this.telegram.deleteMessage(chatId, messageId);
  }

  async mute(chatId: number, userId: number, until: number): Promise<void> {
    await this.telegram.restrictChatMember(chatId, userId, {
      permissions: {
        can_send_messages: false,
        can_send_audios: false,
        can_send_documents: false,
        can_send_photos: false,
        can_send_videos: false,
        can_send_video_notes: false,
        can_send_voice_notes: false,
        can_send_polls: false,
        can_send_other_messages: false,
        can_add_web_page_previews: false,
      },
      use_independent_chat_permissions: true,
      until_date: Math.floor(until / 1000),
    });
  }

  async getBotPermissions(chatId: number): Promise<BotPermissions> {
    const bot = await this.me();
    const member = await this.telegram.getChatMember(chatId, bot.id);
    const isAdmin = member.status === 'administrator' || member.status === 'creator';
    const admin = member.status === 'administrator' ? member : null;
    return {
      isAdmin,
      canDeleteMessages: member.status === 'creator' || !!admin?.can_delete_messages,
      canRestrictMembers: member.status === 'creator' || !!admin?.can_restrict_members,
      seesAllMessages: isAdmin || bot.seesAllMessages,
    };
  }

  async downloadFile(fileId: string, maxBytes: number): Promise<{ data: Buffer; mimeType: string }> {
    const file = await this.telegram.getFile(fileId);
    if (file.file_size && file.file_size > maxBytes) throw new Error(`File is too large: ${file.file_size} bytes`);
    // The link embeds the bot token: it must never leave this process.
    const url = await this.telegram.getFileLink(file);
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`File download failed: HTTP ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length > maxBytes) throw new Error(`File is too large: ${data.length} bytes`);
    const extension = file.file_path?.split('.').pop()?.toLowerCase() ?? '';
    return { data, mimeType: MIME_BY_EXTENSION[extension] ?? 'image/jpeg' };
  }

  async react(chatId: number, messageId: number, emoji: string): Promise<void> {
    await this.telegram.setMessageReaction(chatId, messageId, [{ type: 'emoji', emoji: emoji as TelegramEmoji }]);
  }

  startTyping(chatId: number): () => void {
    const ping = () =>
      this.telegram.sendChatAction(chatId, 'typing').catch(error => {
        this.logger.debug({ err: error, chatId }, 'sendChatAction failed');
      });
    void ping();
    const timer = setInterval(ping, TYPING_REFRESH_MS);
    return () => clearInterval(timer);
  }

  async getAdministrators(chatId: number): Promise<ChatAdministrator[]> {
    const admins = await this.telegram.getChatAdministrators(chatId);
    return admins
      .filter(admin => !admin.user.is_bot)
      .map(admin => ({ userId: admin.user.id, isOwner: admin.status === 'creator' }));
  }

  private me() {
    this.botInfo ??= this.telegram.getMe().then(
      me => ({ id: me.id, seesAllMessages: !!me.can_read_all_group_messages }),
      error => {
        this.botInfo = null;
        throw error;
      },
    );
    return this.botInfo;
  }

  /** Telegram answers 429 with retry_after; honour it once for short waits. */
  private async withFloodRetry<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      const retryAfter = error instanceof TelegramError ? error.parameters?.retry_after : undefined;
      if (!retryAfter || retryAfter > MAX_RETRY_AFTER_SEC) throw error;
      this.logger.warn({ retryAfter }, 'Hit Telegram flood limit, retrying');
      await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
      return call();
    }
  }
}
