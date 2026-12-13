import { z } from 'zod';
import { isValidTimeZone } from '../../shared/time.js';
import {
  ALLOWED_REACTIONS,
  FLOOD_ACTIONS,
  HUMOR_STYLES,
  LANGUAGES,
  LINK_ACTIONS,
  MEDIA_KINDS,
  PROFANITY_MODES,
  RESPONSE_LENGTHS,
} from './chat-options.js';

/**
 * Chat settings are a single value object persisted as JSON. Every field has a default,
 * so settings written by older versions are upgraded transparently on read.
 * This module is shared with the admin web app — keep it free of Node-only imports.
 */

export {
  ALLOWED_REACTIONS,
  FLOOD_ACTIONS,
  LINK_ACTIONS,
  MEDIA_KINDS,
  WEEKDAYS,
  type FloodAction,
  type LinkAction,
  type MediaKind,
  HUMOR_STYLES,
  LANGUAGES,
  PROFANITY_MODES,
  RESPONSE_LENGTHS,
  TOXICITY_LEVELS,
  type HumorStyle,
  type Language,
  type Profanity,
  type ResponseLength,
} from './chat-options.js';

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:MM');
const seconds = (max: number, fallback: number) => z.number().int().min(0).max(max).default(fallback);
const percent = (fallback: number) => z.number().min(0).max(100).default(fallback);
const userIdList = z.array(z.number().int()).max(200).default([]);
const shortText = (max: number) => z.string().trim().max(max);

export const topicSchema = z.object({
  id: z.string().min(1).max(64),
  title: shortText(80).min(1),
  prompt: shortText(1000).default(''),
  weight: z.number().int().min(1).max(10).default(1),
  enabled: z.boolean().default(true),
});

export const mediaItemSchema = z.object({
  fileId: z.string().min(1).max(256),
  kind: z.enum(MEDIA_KINDS),
  /** Telegram's emoji for stickers, shown in the panel since stickers can't be previewed. */
  emoji: z.string().max(16).default(''),
});

const scheduledJob = (time: string) =>
  z.object({ enabled: z.boolean().default(false), time: clock.default(time) }).default({});

export const chatSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  personaId: z.string().min(1).max(64).default('gopnik'),

  tone: z
    .object({
      toxicity: z.number().int().min(1).max(5).default(3),
      profanity: z.enum(PROFANITY_MODES).default('mild'),
      humor: z.enum(HUMOR_STYLES).default('sarcastic'),
      length: z.enum(RESPONSE_LENGTHS).default('short'),
      language: z.enum(LANGUAGES).default('auto'),
      emoji: z.boolean().default(false),
      customInstructions: shortText(1500).default(''),
    })
    .default({}),

  triggers: z
    .object({
      mention: z
        .object({
          enabled: z.boolean().default(true),
          cooldownSec: seconds(3600, 2),
          aliases: z.array(shortText(32).min(2)).max(20).default([]),
        })
        .default({}),
      reply: z.object({ enabled: z.boolean().default(true), cooldownSec: seconds(3600, 2) }).default({}),
      random: z
        .object({
          enabled: z.boolean().default(false),
          chance: percent(5),
          cooldownSec: seconds(86_400, 120),
        })
        .default({}),
      keywords: z
        .object({
          enabled: z.boolean().default(false),
          words: z.array(shortText(48).min(1)).max(100).default([]),
          chance: percent(50),
          cooldownSec: seconds(86_400, 60),
        })
        .default({}),
      discussion: z
        .object({
          enabled: z.boolean().default(false),
          chance: percent(3),
          cooldownSec: seconds(86_400, 1800),
        })
        .default({}),
      idleRevive: z
        .object({
          enabled: z.boolean().default(false),
          idleMinutes: z.number().int().min(5).max(10_080).default(180),
        })
        .default({}),
      join: z.object({ enabled: z.boolean().default(true) }).default({}),
      leave: z.object({ enabled: z.boolean().default(true) }).default({}),
      reactions: z
        .object({
          enabled: z.boolean().default(false),
          chance: percent(5),
          cooldownSec: seconds(3600, 30),
          emojis: z.array(z.enum(ALLOWED_REACTIONS)).min(1).max(30).default(['🤡', '💩', '🗿', '🤣', '🥱']),
        })
        .default({}),
      stickers: z
        .object({
          enabled: z.boolean().default(false),
          chance: percent(3),
          cooldownSec: seconds(86_400, 300),
          items: z.array(mediaItemSchema).max(50).default([]),
        })
        .default({}),
    })
    .default({}),

  commands: z
    .object({
      roast: z.boolean().default(true),
      verdict: z.boolean().default(true),
      ask: z.boolean().default(true),
      battle: z.boolean().default(true),
      rate: z.boolean().default(true),
      clown: z.boolean().default(true),
      whoami: z.boolean().default(true),
      userCooldownSec: seconds(3600, 30),
    })
    .default({}),

  limits: z
    .object({
      globalCooldownSec: seconds(600, 3),
      userCooldownSec: seconds(3600, 5),
      dailyLimit: z.number().int().min(0).max(10_000).default(300),
      /** Monthly spend cap for model calls in USD; 0 disables the cap. */
      monthlyBudgetUsd: z.number().min(0).max(10_000).default(0),
      timezone: z.string().refine(isValidTimeZone, 'Unknown time zone').default('Europe/Moscow'),
      quietHours: z
        .object({
          enabled: z.boolean().default(false),
          from: clock.default('00:00'),
          to: clock.default('08:00'),
          allowDirect: z.boolean().default(true),
        })
        .default({}),
    })
    .default({}),

  people: z
    .object({
      targets: userIdList,
      immune: userIdList,
      targetChanceMultiplier: z.number().min(1).max(10).default(3),
    })
    .default({}),

  memory: z
    .object({
      enabled: z.boolean().default(true),
      /** Re-summarise a member after this many of their messages. */
      learnEvery: z.number().int().min(5).max(200).default(25),
      maxNotesPerUser: z.number().int().min(1).max(20).default(8),
    })
    .default({}),

  schedule: z
    .object({
      morningRoast: scheduledJob('10:00'),
      dailySummary: scheduledJob('22:00'),
      weeklyNomination: z
        .object({
          enabled: z.boolean().default(false),
          weekday: z.number().int().min(0).max(6).default(5),
          time: clock.default('19:00'),
          title: shortText(60).min(1).default('Душнила недели'),
        })
        .default({}),
    })
    .default({}),

  moderation: z
    .object({
      enabled: z.boolean().default(false),
      flood: z
        .object({
          enabled: z.boolean().default(true),
          maxMessages: z.number().int().min(3).max(50).default(7),
          windowSec: z.number().int().min(3).max(120).default(10),
          action: z.enum(FLOOD_ACTIONS).default('mute'),
          muteMinutes: z.number().int().min(1).max(1440).default(10),
        })
        .default({}),
      links: z
        .object({
          enabled: z.boolean().default(false),
          action: z.enum(LINK_ACTIONS).default('delete'),
          allowedDomains: z.array(shortText(100).min(3)).max(100).default([]),
        })
        .default({}),
      /** Post a snarky comment when moderating, instead of acting silently. */
      comment: z.boolean().default(true),
    })
    .default({}),

  notifications: z
    .object({
      limits: z.boolean().default(true),
      errors: z.boolean().default(true),
    })
    .default({}),

  context: z
    .object({
      historySize: z.number().int().min(0).max(30).default(10),
    })
    .default({}),

  model: z
    .object({
      override: shortText(120).default(''),
      temperature: z.number().min(0).max(2).default(1),
    })
    .default({}),

  access: z
    .object({
      allowChatAdmins: z.boolean().default(true),
    })
    .default({}),

  topics: z.array(topicSchema).max(50).default([]),
});

export type ChatSettings = z.infer<typeof chatSettingsSchema>;
export type ChatSettingsInput = z.input<typeof chatSettingsSchema>;
export type Topic = z.infer<typeof topicSchema>;
export type MediaItem = z.infer<typeof mediaItemSchema>;

export function defaultChatSettings(): ChatSettings {
  return chatSettingsSchema.parse({});
}

/** Parses stored or user-supplied settings, filling in defaults for any missing field. */
export function parseChatSettings(raw: unknown): ChatSettings {
  return chatSettingsSchema.parse(raw ?? {});
}
