import { type Context, Markup, Telegraf } from 'telegraf';
import type { InlineKeyboardButton, Message, Update } from 'telegraf/types';
import type { AccessService } from '../../application/services/access.service.js';
import type { ChatService } from '../../application/services/chat.service.js';
import type { PanelService } from '../../application/services/panel.service.js';
import type { PersonaService } from '../../application/services/persona.service.js';
import type { CommandOutcome, CommandRequest } from '../../application/services/command.js';
import type { GameCommand, GamesService } from '../../application/services/games.service.js';
import type { NotifierService } from '../../application/services/notifier.service.js';
import type { ConversationCommand, ResponderService } from '../../application/services/responder.service.js';
import type { BotUserRepository } from '../../domain/member/bot-user.js';
import { isQuietHours } from '../../domain/policy/response-policy.js';
import type { Logger } from '../../shared/logger.js';
import type { BackgroundTasks } from './background-tasks.js';
import {
  denyMessage,
  extractLinks,
  isGroup,
  mediaItemOf,
  mentionsUser,
  messageText,
  photoFileId,
  toActor,
  toAuthor,
  toChatInfo,
} from './telegram-mappers.js';

export interface PanelConfig {
  service: PanelService;
  webAppUrl?: string;
  webAppShortName?: string;
}

export interface TelegramBotDeps {
  bot: Telegraf;
  chats: ChatService;
  responder: ResponderService;
  games: GamesService;
  notifier: NotifierService;
  botUsers: BotUserRepository;
  access: AccessService;
  personas: PersonaService;
  tasks: BackgroundTasks;
  panel: PanelConfig;
  logger: Logger;
  now: () => number;
}

const ALLOWED_UPDATES = ['message', 'edited_message', 'my_chat_member', 'chat_member'] as const;

const GROUP_HELP = `Я местный тролль. Что умею:

/roast — прожарить участника (ответом на его сообщение или /roast @username)
/battle @a @b — баттл двух участников с голосованием
/verdict — оценить сообщение (ответом на него)
/rate — оценить картинку или сообщение (ответом на него)
/clown — выбрать клоуна дня
/ask вопрос — спросить моё экспертное мнение
/whoami — что я о тебе знаю, /forgetme — забыть всё
/status — мои текущие настройки
/stats — кто тут самый болтливый
/panel — админ-панель

Для админов: /pause [минуты], /resume, /on, /off, /addsticker (ответом на стикер или гифку)

Ещё я отвечаю, когда меня упоминают или отвечают на мои сообщения. А если включено в настройках, сам влезаю в разговоры, реагирую на ключевые слова, встречаю новичков и провожаю ушедших.`;

const PRIVATE_HELP = `Привет! Я бот-тролль для групповых чатов.

1. Добавь меня в группу.
2. Чтобы я видел все сообщения, выдай мне права администратора или отключи privacy mode в @BotFather.
3. Открой админ-панель кнопкой ниже и настрой персону, тон, триггеры и лимиты.

Панелью могут пользоваться администраторы чата.`;

export class TelegramBot {
  private readonly bot: Telegraf;
  private botUser: { id: number; username: string } | null = null;

  constructor(private readonly deps: TelegramBotDeps) {
    this.bot = deps.bot;
    this.register();
  }

  async start(): Promise<void> {
    const me = await this.bot.telegram.getMe();
    this.botUser = { id: me.id, username: me.username };
    await this.configureProfile();
    // launch() resolves only when polling stops, so don't await it.
    void this.bot.launch({ allowedUpdates: [...ALLOWED_UPDATES], dropPendingUpdates: false }).catch(error => {
      this.deps.logger.fatal({ err: error }, 'Telegram polling crashed');
      process.exitCode = 1;
      process.kill(process.pid, 'SIGTERM');
    });
    this.deps.logger.info({ username: me.username }, 'Telegram bot started');
  }

  stop(reason: string): void {
    try {
      this.bot.stop(reason);
    } catch {
      // Already stopped.
    }
  }

  private register(): void {
    const { bot } = this;
    const { logger } = this.deps;

    bot.catch((error, ctx) => logger.error({ err: error, updateId: ctx.update.update_id }, 'Unhandled bot error'));

    bot.start(ctx => this.onStart(ctx, ctx.payload));
    bot.help(ctx => ctx.reply(isGroup(ctx.chat) ? GROUP_HELP : PRIVATE_HELP));
    bot.command(['panel', 'settings', 'admin'], ctx => this.onPanel(ctx));
    bot.command('status', ctx => this.onStatus(ctx));
    bot.command('pause', ctx => this.onPause(ctx, ctx.payload));
    bot.command('resume', ctx => this.onAdminToggle(ctx, 'resume'));
    bot.command('on', ctx => this.onAdminToggle(ctx, 'on'));
    bot.command('off', ctx => this.onAdminToggle(ctx, 'off'));
    bot.command(['top', 'stats'], ctx => this.onStats(ctx));
    bot.command('addsticker', ctx => this.onAddSticker(ctx));
    for (const kind of ['roast', 'verdict', 'ask'] as const) {
      bot.command(kind, ctx =>
        this.onFunCommand(ctx, ctx.payload, request => this.deps.responder.onCommand(kind satisfies ConversationCommand, request)),
      );
    }
    for (const kind of ['battle', 'rate', 'clown', 'whoami', 'forgetme'] as const) {
      bot.command(kind, ctx =>
        this.onFunCommand(ctx, ctx.payload, request => this.deps.games.run(kind satisfies GameCommand, request)),
      );
    }

    bot.on('my_chat_member', ctx => this.onMyChatMember(ctx));
    bot.on('chat_member', ctx => this.onChatMember(ctx));
    bot.on('message', ctx => this.onMessage(ctx, ctx.message));
  }

  // ---- Commands -------------------------------------------------------------

  private async onStart(ctx: Context, payload: string): Promise<void> {
    if (!ctx.chat || isGroup(ctx.chat)) {
      await ctx.reply(GROUP_HELP);
      return;
    }
    if (ctx.from) this.deps.botUsers.markStarted(ctx.from.id, this.deps.now());
    const chatId = /^panel(-?\d+)$/.exec(payload)?.[1];
    await ctx.reply(PRIVATE_HELP, this.panelKeyboard(chatId ? Number(chatId) : undefined, true));
  }

  private async onPanel(ctx: Context): Promise<void> {
    if (!ctx.chat) return;
    if (!this.deps.panel.webAppUrl) {
      await ctx.reply('Админ-панель не настроена: администратор бота должен указать WEBAPP_URL.');
      return;
    }
    if (!isGroup(ctx.chat)) {
      await ctx.reply('Админ-панель:', this.panelKeyboard(undefined, true));
      return;
    }
    await ctx.reply('Настройки этого чата — в админ-панели (доступна только администраторам):', {
      ...this.panelKeyboard(ctx.chat.id, false),
      reply_parameters: ctx.message ? { message_id: ctx.message.message_id } : undefined,
    });
  }

  private async onStatus(ctx: Context): Promise<void> {
    if (!ctx.chat || !isGroup(ctx.chat)) {
      await ctx.reply('Команда работает в группах.');
      return;
    }
    const chat = this.deps.chats.ensure(toChatInfo(ctx.chat));
    const now = this.deps.now();
    const s = chat.settings;
    const persona = this.deps.personas.resolveFor(chat);
    const state = !s.enabled
      ? 'выключен'
      : chat.isPaused(now)
        ? `на паузе до ${new Date(chat.pausedUntil!).toLocaleTimeString('ru-RU', { timeZone: s.limits.timezone, hour: '2-digit', minute: '2-digit' })}`
        : isQuietHours(s, now)
          ? 'тихий час'
          : 'работаю';
    const flag = (on: boolean) => (on ? 'вкл' : 'выкл');
    const lines = [
      `Статус: ${state}`,
      `Персона: ${persona.emoji} ${persona.name}`,
      `Токсичность: ${s.tone.toxicity}/5, мат: ${{ none: 'нет', mild: 'умеренно', full: 'без цензуры' }[s.tone.profanity]}`,
      `Ответы на упоминания: ${flag(s.triggers.mention.enabled)}, на реплаи: ${flag(s.triggers.reply.enabled)}`,
      `Случайные вбросы: ${s.triggers.random.enabled ? `${s.triggers.random.chance}%` : 'выкл'}`,
      `Ключевые слова: ${s.triggers.keywords.enabled ? s.triggers.keywords.words.length : 'выкл'}`,
      `Споры на темы: ${s.triggers.discussion.enabled ? `${s.triggers.discussion.chance}%` : 'выкл'}`,
      `Реакции: ${s.triggers.reactions.enabled ? `${s.triggers.reactions.chance}%` : 'выкл'}`,
      `Новички / ушедшие: ${flag(s.triggers.join.enabled)} / ${flag(s.triggers.leave.enabled)}`,
      `Лимит в день: ${s.limits.dailyLimit || 'без лимита'}`,
    ];
    await ctx.reply(lines.join('\n'));
  }

  private async onStats(ctx: Context): Promise<void> {
    if (!ctx.chat || !isGroup(ctx.chat)) return;
    const chat = this.deps.chats.ensure(toChatInfo(ctx.chat));
    const stats = this.deps.panel.service.stats(chat);
    if (!stats.topTalkers.length) {
      await ctx.reply('Пока никто ничего не написал. Позорище.');
      return;
    }
    const medals = ['🥇', '🥈', '🥉'];
    const board = stats.topTalkers.map(
      (member, index) => `${medals[index] ?? `${index + 1}.`} ${member.displayName} — ${member.messageCount}`,
    );
    const limit = stats.dailyLimit ? ` из ${stats.dailyLimit}` : '';
    await ctx.reply(
      `Самые болтливые:\n${board.join('\n')}\n\nЯ сегодня написал ${stats.messagesToday}${limit} сообщений.`,
    );
  }

  private async onPause(ctx: Context, payload: string): Promise<void> {
    const chat = await this.requireGroupAdmin(ctx);
    if (!chat || !ctx.from) return;
    const minutes = payload.trim() ? Number.parseInt(payload, 10) : 60;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 10_080) {
      await ctx.reply('Укажи паузу в минутах от 1 до 10080, например: /pause 30');
      return;
    }
    this.deps.chats.pause(chat.id, minutes, toActor(ctx.from));
    await ctx.reply(`Ладно, молчу ${minutes} мин.`);
  }

  private async onAdminToggle(ctx: Context, action: 'resume' | 'on' | 'off'): Promise<void> {
    const chat = await this.requireGroupAdmin(ctx);
    if (!chat || !ctx.from) return;
    const actor = toActor(ctx.from);
    if (action === 'resume') this.deps.chats.resume(chat.id, actor);
    else this.deps.chats.setEnabled(chat.id, action === 'on', actor);
    await ctx.reply({ resume: 'Я снова с вами.', on: 'Включился. Держитесь.', off: 'Выключаюсь. Скучайте.' }[action]);
  }

  private async onFunCommand(
    ctx: Context,
    payload: string,
    execute: (request: CommandRequest) => Promise<CommandOutcome>,
  ): Promise<void> {
    if (!ctx.chat || !ctx.from || !ctx.message) return;
    if (!isGroup(ctx.chat)) {
      await ctx.reply('Эта команда работает в групповых чатах.');
      return;
    }
    const message = ctx.message;
    const replied = 'reply_to_message' in message ? message.reply_to_message : undefined;
    const request: CommandRequest = {
      chat: toChatInfo(ctx.chat),
      messageId: message.message_id,
      author: toAuthor(ctx.from),
      argument: payload,
      repliedTo:
        replied?.from && replied.from.id !== this.botUser?.id
          ? {
              messageId: replied.message_id,
              author: toAuthor(replied.from),
              text: messageText(replied),
              photoFileId: photoFileId(replied),
            }
          : null,
    };

    this.deps.tasks.run('command', async () => {
      const outcome = await execute(request);
      const feedback =
        outcome.status === 'invalid' || outcome.status === 'notice'
          ? outcome.message
          : outcome.status === 'denied'
            ? denyMessage(outcome.reason)
            : outcome.status === 'failed'
              ? 'Что-то я завис. Попробуй позже.'
              : null;
      if (feedback) await ctx.reply(feedback, { reply_parameters: { message_id: message.message_id } });
    });
  }

  private async onAddSticker(ctx: Context): Promise<void> {
    const chat = await this.requireGroupAdmin(ctx);
    if (!chat || !ctx.from || !ctx.message) return;
    const replied = 'reply_to_message' in ctx.message ? ctx.message.reply_to_message : undefined;
    const item = replied ? mediaItemOf(replied as Message) : null;
    if (!item) {
      await ctx.reply('Ответь этой командой на стикер или гифку, которую мне можно присылать.');
      return;
    }

    const { stickers } = chat.settings.triggers;
    if (stickers.items.some(existing => existing.fileId === item.fileId)) {
      await ctx.reply('Этот уже есть в моей коллекции.');
      return;
    }
    if (stickers.items.length >= 50) {
      await ctx.reply('Коллекция забита (50 штук). Удали лишнее в админ-панели.');
      return;
    }
    const settings = { ...chat.settings, triggers: { ...chat.settings.triggers, stickers: { ...stickers, items: [...stickers.items, item] } } };
    this.deps.chats.updateSettings(chat.id, settings, toActor(ctx.from));
    const hint = stickers.enabled ? '' : ' Включи стикеры в админ-панели, чтобы я начал их присылать.';
    await ctx.reply(`Добавил в коллекцию, теперь их ${stickers.items.length + 1}.${hint}`);
  }

  // ---- Membership & messages ------------------------------------------------

  private async onMyChatMember(ctx: Context<Update.MyChatMemberUpdate>): Promise<void> {
    const update = ctx.myChatMember;
    const info = toChatInfo(update.chat);
    const status = update.new_chat_member.status;
    this.deps.access.invalidate(info.id);

    if (!isGroup(update.chat)) {
      // In a private chat this means the user blocked or unblocked the bot.
      if (status === 'kicked') this.deps.botUsers.markBlocked(update.from.id);
      else this.deps.botUsers.markStarted(update.from.id, this.deps.now());
      return;
    }

    if (status === 'left' || status === 'kicked') {
      this.deps.chats.markLeft(info.id);
      this.deps.responder.forgetChat(info.id);
      this.deps.logger.info({ chatId: info.id }, 'Bot removed from chat');
      this.deps.tasks.run('notify', () => this.deps.notifier.botRemoved(info.id, info.title));
      return;
    }

    const wasOutside = ['left', 'kicked'].includes(update.old_chat_member.status);
    this.deps.chats.ensure(info);
    if (wasOutside) {
      this.deps.logger.info({ chatId: info.id, title: info.title }, 'Bot added to chat');
      this.deps.tasks.run('notify', () => this.deps.notifier.botAdded(info.id, info.title));
      await ctx.telegram.sendMessage(
        info.id,
        'Всем привет, я тут теперь главный по подколам. Админы, настройте меня через /panel. ' +
          'Чтобы я видел весь чат, а не только упоминания, дайте мне права администратора.',
      );
    }
  }

  private async onChatMember(ctx: Context<Update.ChatMemberUpdate>): Promise<void> {
    const update = ctx.chatMember;
    const before = update.old_chat_member.status;
    const after = update.new_chat_member.status;
    const info = toChatInfo(update.chat);
    const member = toAuthor(update.new_chat_member.user);

    if (['administrator', 'creator'].includes(before) || ['administrator', 'creator'].includes(after)) {
      this.deps.access.invalidate(info.id);
    }

    const wasIn = ['member', 'administrator', 'creator', 'restricted'].includes(before);
    const isIn = ['member', 'administrator', 'creator', 'restricted'].includes(after);
    if (!wasIn && isIn) this.deps.tasks.run('join', () => this.deps.responder.onMemberJoined(info, member));
    if (wasIn && !isIn) this.deps.tasks.run('leave', () => this.deps.responder.onMemberLeft(info, member));
  }

  private async onMessage(ctx: Context, message: Message): Promise<void> {
    if (!ctx.chat) return;

    if (!isGroup(ctx.chat)) {
      if (message.from) this.deps.botUsers.markStarted(message.from.id, this.deps.now());
      if ('text' in message && !message.text.startsWith('/')) {
        await ctx.reply(PRIVATE_HELP, this.panelKeyboard(undefined, true));
      }
      return;
    }

    if ('migrate_to_chat_id' in message) {
      this.deps.chats.migrate(ctx.chat.id, message.migrate_to_chat_id);
      this.deps.responder.forgetChat(ctx.chat.id);
      this.deps.logger.info({ from: ctx.chat.id, to: message.migrate_to_chat_id }, 'Chat migrated');
      return;
    }

    const info = toChatInfo(ctx.chat);
    if ('new_chat_members' in message) {
      for (const user of message.new_chat_members) {
        if (user.id === this.botUser?.id) continue;
        this.deps.tasks.run('join', () => this.deps.responder.onMemberJoined(info, toAuthor(user)));
      }
      return;
    }
    if ('left_chat_member' in message) {
      const user = message.left_chat_member;
      if (user.id !== this.botUser?.id) {
        this.deps.tasks.run('leave', () => this.deps.responder.onMemberLeft(info, toAuthor(user)));
      }
      return;
    }

    if (!message.from || !this.botUser) return;
    const bot = this.botUser;
    const replyTo = 'reply_to_message' in message ? message.reply_to_message : undefined;
    // Messages from a linked channel or anonymous admins arrive "from" service accounts.
    if (message.sender_chat) return;

    this.deps.tasks.run('message', () =>
      this.deps.responder.onMessage({
        chat: info,
        messageId: message.message_id,
        author: toAuthor(message.from!),
        text: messageText(message),
        links: extractLinks(message),
        mentionsBot: mentionsUser(message, bot),
        repliesToBot: replyTo?.from?.id === bot.id,
        at: message.date * 1000,
      }),
    );
  }

  // ---- Helpers --------------------------------------------------------------

  private async requireGroupAdmin(ctx: Context) {
    if (!ctx.chat || !ctx.from) return null;
    if (!isGroup(ctx.chat)) {
      await ctx.reply('Команда работает в групповых чатах.');
      return null;
    }
    const chat = this.deps.chats.ensure(toChatInfo(ctx.chat));
    if (!(await this.deps.access.canManage(ctx.from.id, chat))) {
      await ctx.reply('Это могут только админы. А ты не админ.');
      return null;
    }
    return chat;
  }

  private panelKeyboard(chatId: number | undefined, privateChat: boolean) {
    const { webAppUrl, webAppShortName } = this.deps.panel;
    if (!webAppUrl || !this.botUser) return {};

    let button: InlineKeyboardButton;
    if (privateChat) {
      const url = new URL(webAppUrl);
      if (chatId !== undefined) url.searchParams.set('chat', String(chatId));
      button = Markup.button.webApp('Открыть админ-панель', url.toString());
    } else if (webAppShortName) {
      // Direct Mini App links work in groups; web_app buttons don't.
      button = Markup.button.url(
        'Открыть админ-панель',
        `https://t.me/${this.botUser.username}/${webAppShortName}?startapp=${chatId ?? ''}`,
      );
    } else {
      button = Markup.button.url('Открыть админ-панель', `https://t.me/${this.botUser.username}?start=panel${chatId ?? ''}`);
    }
    return Markup.inlineKeyboard([button]);
  }

  private async configureProfile(): Promise<void> {
    const { telegram } = this.bot;
    try {
      await telegram.setMyCommands(
        [
          { command: 'roast', description: 'Прожарить участника' },
          { command: 'battle', description: 'Баттл двух участников' },
          { command: 'verdict', description: 'Оценить сообщение' },
          { command: 'rate', description: 'Оценить картинку или сообщение' },
          { command: 'clown', description: 'Клоун дня' },
          { command: 'ask', description: 'Задать вопрос' },
          { command: 'whoami', description: 'Что бот о тебе знает' },
          { command: 'stats', description: 'Самые болтливые' },
          { command: 'status', description: 'Текущие настройки' },
          { command: 'panel', description: 'Админ-панель' },
          { command: 'pause', description: 'Пауза (админы)' },
          { command: 'resume', description: 'Снять паузу (админы)' },
          { command: 'help', description: 'Помощь' },
        ],
        { scope: { type: 'all_group_chats' } },
      );
      await telegram.setMyCommands(
        [
          { command: 'start', description: 'Начать' },
          { command: 'panel', description: 'Админ-панель' },
        ],
        { scope: { type: 'all_private_chats' } },
      );
      if (this.deps.panel.webAppUrl) {
        await telegram.setChatMenuButton({
          menuButton: { type: 'web_app', text: 'Админка', web_app: { url: this.deps.panel.webAppUrl } },
        });
      }
    } catch (error) {
      this.deps.logger.warn({ err: error }, 'Failed to configure bot profile');
    }
  }
}
