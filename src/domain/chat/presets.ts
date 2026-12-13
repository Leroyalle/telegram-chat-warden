import type { ChatSettings } from './chat-settings.js';

/**
 * Ready-made settings bundles. A preset only touches personality and behaviour —
 * never people lists, topics, stickers, access or the model — so applying one
 * keeps everything the admins configured by hand.
 */

type DeepPartial<T> = T extends readonly unknown[] ? T : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

export type SettingsPatch = DeepPartial<ChatSettings>;

export interface SettingsPreset {
  id: string;
  emoji: string;
  name: string;
  description: string;
  patch: SettingsPatch;
}

export const SETTINGS_PRESETS: readonly SettingsPreset[] = [
  {
    id: 'family',
    emoji: '🏡',
    name: 'Семейный чат',
    description: 'Добрые шутки без мата, редкие вмешательства, тихие ночи',
    patch: {
      personaId: 'friendly',
      tone: { toxicity: 1, profanity: 'none', humor: 'wholesome', length: 'short', emoji: true },
      triggers: {
        random: { enabled: true, chance: 2, cooldownSec: 3600 },
        discussion: { enabled: false },
        reactions: { enabled: true, chance: 5, emojis: ['❤', '👍', '🥰', '😁', '🔥'] },
        join: { enabled: true },
        leave: { enabled: false },
      },
      commands: { roast: false, battle: false },
      limits: { dailyLimit: 50, quietHours: { enabled: true, from: '22:00', to: '09:00', allowDirect: true } },
      moderation: { enabled: false },
    },
  },
  {
    id: 'friends',
    emoji: '🍻',
    name: 'Чат друзей',
    description: 'Язвительно, с умеренным матом, иногда сам начинает движ',
    patch: {
      personaId: 'gopnik',
      tone: { toxicity: 3, profanity: 'mild', humor: 'sarcastic', length: 'short' },
      triggers: {
        random: { enabled: true, chance: 4, cooldownSec: 900 },
        discussion: { enabled: true, chance: 1, cooldownSec: 7200 },
        reactions: { enabled: true, chance: 7 },
        join: { enabled: true },
        leave: { enabled: true },
      },
      commands: { roast: true, verdict: true, battle: true, clown: true },
      schedule: { dailySummary: { enabled: true, time: '22:00' } },
      limits: { dailyLimit: 200 },
    },
  },
  {
    id: 'roast',
    emoji: '🔥',
    name: 'Жёсткая прожарка',
    description: 'Максимальная токсичность, мат без цензуры, бот лезет везде',
    patch: {
      personaId: 'gopnik',
      tone: { toxicity: 5, profanity: 'full', humor: 'dark', length: 'short' },
      triggers: {
        random: { enabled: true, chance: 10, cooldownSec: 300 },
        discussion: { enabled: true, chance: 3, cooldownSec: 1800 },
        reactions: { enabled: true, chance: 15, emojis: ['🤡', '💩', '🗿', '🤣', '🥱', '🖕', '🤮'] },
        stickers: { enabled: true, chance: 3 },
        join: { enabled: true },
        leave: { enabled: true },
        idleRevive: { enabled: true, idleMinutes: 120 },
      },
      commands: { roast: true, verdict: true, battle: true, clown: true, rate: true },
      schedule: {
        morningRoast: { enabled: true, time: '10:00' },
        dailySummary: { enabled: true, time: '23:00' },
        weeklyNomination: { enabled: true },
      },
      limits: { dailyLimit: 400, quietHours: { enabled: false } },
    },
  },
  {
    id: 'gamers',
    emoji: '🎮',
    name: 'Геймеры',
    description: 'Задрот Brawl Stars, споры о мете и скилле, вердикты на скриншоты',
    patch: {
      personaId: 'brawl_tryhard',
      tone: { toxicity: 4, profanity: 'mild', humor: 'sarcastic', length: 'short' },
      triggers: {
        keywords: { enabled: true, chance: 60, cooldownSec: 120 },
        discussion: { enabled: true, chance: 2, cooldownSec: 3600 },
        reactions: { enabled: true, chance: 8, emojis: ['🗿', '🤡', '🏆', '💯', '🤓', '👾'] },
      },
      commands: { rate: true, battle: true, verdict: true },
      schedule: { weeklyNomination: { enabled: true, title: 'Нуб недели' } },
    },
  },
  {
    id: 'work',
    emoji: '💼',
    name: 'Рабочий чат',
    description: 'Пассивно-агрессивный HR, без мата, только по делу, ночью молчит',
    patch: {
      personaId: 'hr',
      tone: { toxicity: 2, profanity: 'none', humor: 'dry', length: 'short', emoji: false },
      triggers: {
        random: { enabled: false },
        discussion: { enabled: false },
        reactions: { enabled: true, chance: 3, emojis: ['👍', '🫡', '✍', '🤝', '👀'] },
        stickers: { enabled: false },
        leave: { enabled: false },
      },
      commands: { roast: false, battle: false, clown: false },
      limits: { dailyLimit: 60, quietHours: { enabled: true, from: '20:00', to: '09:00', allowDirect: false } },
    },
  },
  {
    id: 'guard',
    emoji: '🛡',
    name: 'Тихий модератор',
    description: 'Почти не шутит, но режет флуд и ссылки',
    patch: {
      tone: { toxicity: 2, profanity: 'none' },
      triggers: {
        mention: { enabled: true },
        random: { enabled: false },
        keywords: { enabled: false },
        discussion: { enabled: false },
        idleRevive: { enabled: false },
        reactions: { enabled: false },
        stickers: { enabled: false },
        join: { enabled: true },
        leave: { enabled: false },
      },
      moderation: {
        enabled: true,
        flood: { enabled: true, action: 'mute' },
        links: { enabled: true, action: 'delete' },
        comment: true,
      },
    },
  },
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Recursively applies a patch; arrays and scalars replace, objects merge. Never mutates its inputs. */
export function applyPatch<T>(base: T, patch: DeepPartial<T>): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) return (patch === undefined ? base : patch) as T;
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    result[key] = isPlainObject(value) && isPlainObject(result[key]) ? applyPatch(result[key], value) : value;
  }
  return result as T;
}
