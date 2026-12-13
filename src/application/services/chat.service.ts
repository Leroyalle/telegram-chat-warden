import { Chat, type ChatType } from '../../domain/chat/chat.js';
import { defaultChatSettings, parseChatSettings } from '../../domain/chat/chat-settings.js';
import type { ChatRepository } from '../../domain/chat/chat.repository.js';
import { DomainError, NotFoundError } from '../../shared/errors.js';
import { MINUTE } from '../../shared/time.js';
import type { Actor } from './actor.js';
import type { AuditService } from './audit.service.js';
import type { PersonaService } from './persona.service.js';

export interface ChatInfo {
  id: number;
  title: string;
  type: ChatType;
}

const MAX_PAUSE_MINUTES = 7 * 24 * 60;

export class ChatService {
  constructor(
    private readonly chats: ChatRepository,
    private readonly personas: PersonaService,
    private readonly audit: AuditService,
    private readonly now: () => number,
  ) {}

  /** Registers a chat on first sight and keeps its title/type in sync afterwards. */
  ensure(info: ChatInfo): Chat {
    const now = this.now();
    const existing = this.chats.findById(info.id);
    if (!existing) {
      const chat = Chat.create({ ...info, now });
      this.chats.save(chat);
      return chat;
    }
    if (existing.syncInfo(info.title, info.type, now)) this.chats.save(existing);
    return existing;
  }

  find(id: number): Chat | null {
    return this.chats.findById(id);
  }

  require(id: number): Chat {
    const chat = this.chats.findById(id);
    if (!chat) throw new NotFoundError('Chat');
    return chat;
  }

  list(): Chat[] {
    return this.chats.findAll();
  }

  listActive(): Chat[] {
    return this.chats.findAll({ status: 'active' });
  }

  updateSettings(chatId: number, raw: unknown, actor: Actor): Chat {
    const chat = this.require(chatId);
    const settings = parseChatSettings(raw);
    if (!this.personas.isAvailable(settings.personaId, chatId)) {
      throw new DomainError('Выбранная персона недоступна для этого чата', 'invalid_persona');
    }

    const changed = Object.keys(settings).filter(
      key =>
        JSON.stringify(settings[key as keyof typeof settings]) !==
        JSON.stringify(chat.settings[key as keyof typeof settings]),
    );
    chat.updateSettings(settings, this.now());
    this.chats.save(chat);
    if (changed.length) this.audit.log(actor, chatId, 'settings.update', changed.join(', '));
    return chat;
  }

  resetSettings(chatId: number, actor: Actor): Chat {
    const chat = this.require(chatId);
    chat.updateSettings(defaultChatSettings(), this.now());
    this.chats.save(chat);
    this.audit.log(actor, chatId, 'settings.reset');
    return chat;
  }

  pause(chatId: number, minutes: number, actor: Actor): Chat {
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_PAUSE_MINUTES) {
      throw new DomainError(`Пауза должна быть от 1 до ${MAX_PAUSE_MINUTES} минут`, 'invalid_pause');
    }
    const chat = this.require(chatId);
    const now = this.now();
    chat.pause(now + minutes * MINUTE, now);
    this.chats.save(chat);
    this.audit.log(actor, chatId, 'chat.pause', `${minutes} мин`);
    return chat;
  }

  resume(chatId: number, actor: Actor): Chat {
    const chat = this.require(chatId);
    chat.resume(this.now());
    this.chats.save(chat);
    this.audit.log(actor, chatId, 'chat.resume');
    return chat;
  }

  setEnabled(chatId: number, enabled: boolean, actor: Actor): Chat {
    const chat = this.require(chatId);
    chat.updateSettings({ ...chat.settings, enabled }, this.now());
    this.chats.save(chat);
    this.audit.log(actor, chatId, enabled ? 'chat.enable' : 'chat.disable');
    return chat;
  }

  markLeft(chatId: number): void {
    const chat = this.chats.findById(chatId);
    if (!chat) return;
    chat.markLeft(this.now());
    this.chats.save(chat);
  }

  /** Forgets a chat the bot is no longer in, along with everything recorded about it. */
  forget(chatId: number, actor: Actor): void {
    const chat = this.require(chatId);
    if (chat.status === 'active') throw new DomainError('Бот всё ещё состоит в этом чате', 'chat_active');
    this.chats.delete(chatId);
    this.audit.log(actor, null, 'chat.forget', `${chat.title} (${chatId})`);
  }

  /** Telegram moves a group to a new id when it becomes a supergroup. */
  migrate(fromId: number, toId: number): void {
    if (!this.chats.findById(fromId) || this.chats.findById(toId)) return;
    this.chats.changeId(fromId, toId);
  }
}
