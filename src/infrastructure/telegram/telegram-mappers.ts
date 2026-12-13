import type { Chat as TgChat, Message, MessageEntity, User } from 'telegraf/types';
import type { ChatInfo } from '../../application/services/chat.service.js';
import type { Author } from '../../application/services/command.js';
import type { Actor } from '../../application/services/actor.js';
import type { MediaItem } from '../../domain/chat/chat-settings.js';
import type { DenyReason } from '../../domain/policy/response-policy.js';

export function toChatInfo(chat: TgChat): ChatInfo {
  const title =
    'title' in chat ? chat.title : [chat.first_name, 'last_name' in chat ? chat.last_name : ''].filter(Boolean).join(' ');
  return { id: chat.id, title: title || String(chat.id), type: chat.type };
}

export function toAuthor(user: User): Author {
  return {
    id: user.id,
    username: user.username ?? null,
    firstName: user.first_name,
    lastName: user.last_name ?? null,
    isBot: user.is_bot,
  };
}

export function toActor(user: User): Actor {
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ');
  return { id: user.id, name: user.username ? `${name} (@${user.username})` : name };
}

export function messageText(message: Message): string | null {
  if ('text' in message) return message.text;
  if ('caption' in message && message.caption) return message.caption;
  return null;
}

function messageEntities(message: Message): MessageEntity[] {
  if ('entities' in message && message.entities) return message.entities;
  if ('caption_entities' in message && message.caption_entities) return message.caption_entities;
  return [];
}

/** URLs from message entities (Telegram detects bare domains too). */
export function extractLinks(message: Message): string[] {
  const text = messageText(message) ?? '';
  return messageEntities(message).flatMap(entity => {
    if (entity.type === 'text_link') return [entity.url];
    if (entity.type === 'url') return [text.slice(entity.offset, entity.offset + entity.length)];
    return [];
  });
}

/** A sticker or GIF the bot can resend by file_id. */
export function mediaItemOf(message: Message): MediaItem | null {
  if ('sticker' in message) return { kind: 'sticker', fileId: message.sticker.file_id, emoji: message.sticker.emoji ?? '' };
  if ('animation' in message) return { kind: 'animation', fileId: message.animation.file_id, emoji: '' };
  return null;
}

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/** The largest photo size under the download limit, or null if the message has no photo. */
export function photoFileId(message: Message): string | null {
  if (!('photo' in message) || !message.photo.length) return null;
  const fitting = message.photo.filter(size => !size.file_size || size.file_size <= MAX_PHOTO_BYTES);
  return (fitting.at(-1) ?? message.photo[0]).file_id;
}

export function mentionsUser(message: Message, bot: { id: number; username: string }): boolean {
  const text = messageText(message) ?? '';
  const handle = `@${bot.username}`.toLowerCase();
  return messageEntities(message).some(entity => {
    if (entity.type === 'text_mention') return entity.user.id === bot.id;
    if (entity.type !== 'mention') return false;
    return text.slice(entity.offset, entity.offset + entity.length).toLowerCase() === handle;
  });
}

export function isGroup(chat: TgChat): boolean {
  return chat.type === 'group' || chat.type === 'supergroup';
}

const DENY_MESSAGES: Partial<Record<DenyReason, string>> = {
  budget: 'Бюджет на этот месяц кончился. Я теперь только молча осуждаю.',
  disabled: 'Я выключен в этом чате.',
  paused: 'Я на паузе, не беспокоить.',
  trigger_disabled: 'Эту команду админы отключили.',
  quiet_hours: 'Тихий час, я сплю.',
  daily_limit: 'На сегодня я своё отговорил. Приходите завтра.',
  global_cooldown: 'Не так быстро, дай отдышаться.',
  trigger_cooldown: 'Не так быстро, дай отдышаться.',
  user_cooldown: 'Остынь, попробуй чуть позже.',
};

export function denyMessage(reason: DenyReason): string | null {
  return DENY_MESSAGES[reason] ?? null;
}
