import type { Chat } from '../chat/chat.js';
import type { ChatSettings } from '../chat/chat-settings.js';
import { isWithinClockRange, SECOND, zonedMinuteOfDay } from '../../shared/time.js';

export const COMMAND_TRIGGERS = ['roast', 'verdict', 'ask', 'battle', 'rate', 'clown', 'whoami'] as const;
export const DIRECT_TRIGGERS = ['mention', 'reply', ...COMMAND_TRIGGERS] as const;
export const AMBIENT_TRIGGERS = ['random', 'keyword', 'discussion', 'idle_revive', 'reaction', 'sticker'] as const;
export const LIFECYCLE_TRIGGERS = ['join', 'leave'] as const;
export const SCHEDULED_TRIGGERS = ['morning_roast', 'daily_summary', 'weekly_nomination'] as const;

export type CommandTrigger = (typeof COMMAND_TRIGGERS)[number];
export type DirectTrigger = (typeof DIRECT_TRIGGERS)[number];
export type ScheduledTrigger = (typeof SCHEDULED_TRIGGERS)[number];
export type TriggerKind =
  | DirectTrigger
  | (typeof AMBIENT_TRIGGERS)[number]
  | (typeof LIFECYCLE_TRIGGERS)[number]
  | ScheduledTrigger;

/** Triggers that post without calling the model: they skip the daily limit and budget. */
const NO_MODEL_TRIGGERS: readonly TriggerKind[] = ['reaction', 'sticker'];

export type DenyReason =
  | 'chat_inactive'
  | 'disabled'
  | 'paused'
  | 'trigger_disabled'
  | 'quiet_hours'
  | 'immune'
  | 'daily_limit'
  | 'budget'
  | 'global_cooldown'
  | 'trigger_cooldown'
  | 'user_cooldown'
  | 'chance';

export type Decision = { allowed: true } | { allowed: false; reason: DenyReason };

export interface CooldownSnapshot {
  /** Last time the bot posted anything in the chat. */
  lastBotMessageAt: number | null;
  /** Last time this particular trigger fired in the chat. */
  lastTriggerAt: number | null;
  /** Last time this user got a direct response or used a command. */
  lastUserAt: number | null;
}

export interface PolicyInput {
  chat: Chat;
  trigger: TriggerKind;
  /** The user who caused the trigger: message author, joining/leaving member. */
  userId: number | null;
  now: number;
  cooldowns: CooldownSnapshot;
  messagesToday: number;
  /** Model spend in USD since the start of the current month. */
  spentThisMonthUsd: number;
  /** Returns a float in [0, 1). Injected for deterministic tests. */
  random: () => number;
}

const allow: Decision = { allowed: true };
const deny = (reason: DenyReason): Decision => ({ allowed: false, reason });

export function isDirectTrigger(trigger: TriggerKind): trigger is DirectTrigger {
  return (DIRECT_TRIGGERS as readonly string[]).includes(trigger);
}

export const isCommandTrigger = (trigger: TriggerKind): trigger is CommandTrigger =>
  (COMMAND_TRIGGERS as readonly string[]).includes(trigger);

export const isScheduledTrigger = (trigger: TriggerKind): trigger is ScheduledTrigger =>
  (SCHEDULED_TRIGGERS as readonly string[]).includes(trigger);

export const usesModel = (trigger: TriggerKind) => !NO_MODEL_TRIGGERS.includes(trigger);

function isTriggerEnabled(settings: ChatSettings, trigger: TriggerKind): boolean {
  switch (trigger) {
    case 'roast':
    case 'verdict':
    case 'ask':
    case 'battle':
    case 'rate':
    case 'clown':
    case 'whoami':
      return settings.commands[trigger];
    case 'morning_roast':
      return settings.schedule.morningRoast.enabled;
    case 'daily_summary':
      return settings.schedule.dailySummary.enabled;
    case 'weekly_nomination':
      return settings.schedule.weeklyNomination.enabled;
    case 'sticker':
      return settings.triggers.stickers.enabled && settings.triggers.stickers.items.length > 0;
    case 'reaction':
      return settings.triggers.reactions.enabled;
    case 'idle_revive':
      return settings.triggers.idleRevive.enabled;
    case 'keyword':
      return settings.triggers.keywords.enabled && settings.triggers.keywords.words.length > 0;
    default:
      return settings.triggers[trigger].enabled;
  }
}

function triggerCooldownSec(settings: ChatSettings, trigger: TriggerKind): number {
  switch (trigger) {
    case 'mention':
      return settings.triggers.mention.cooldownSec;
    case 'reply':
      return settings.triggers.reply.cooldownSec;
    case 'random':
      return settings.triggers.random.cooldownSec;
    case 'keyword':
      return settings.triggers.keywords.cooldownSec;
    case 'discussion':
      return settings.triggers.discussion.cooldownSec;
    case 'reaction':
      return settings.triggers.reactions.cooldownSec;
    case 'sticker':
      return settings.triggers.stickers.cooldownSec;
    default:
      return 0;
  }
}

function triggerChance(settings: ChatSettings, trigger: TriggerKind): number | null {
  switch (trigger) {
    case 'random':
      return settings.triggers.random.chance;
    case 'keyword':
      return settings.triggers.keywords.chance;
    case 'discussion':
      return settings.triggers.discussion.chance;
    case 'reaction':
      return settings.triggers.reactions.chance;
    case 'sticker':
      return settings.triggers.stickers.chance;
    default:
      return null;
  }
}

function userCooldownSec(settings: ChatSettings, trigger: TriggerKind): number {
  if (isCommandTrigger(trigger)) return settings.commands.userCooldownSec;
  if (trigger === 'mention' || trigger === 'reply') return settings.limits.userCooldownSec;
  return 0;
}

const elapsedLessThan = (since: number | null, seconds: number, now: number) =>
  since !== null && seconds > 0 && now - since < seconds * SECOND;

export function isQuietHours(settings: ChatSettings, now: number): boolean {
  const { quietHours, timezone } = settings.limits;
  return quietHours.enabled && isWithinClockRange(zonedMinuteOfDay(now, timezone), quietHours.from, quietHours.to);
}

/**
 * Decides whether the bot may respond to a trigger. Pure: all state is passed in,
 * so the same rules can be unit tested and reused by every entry point.
 */
export function decide(input: PolicyInput): Decision {
  const { chat, trigger, userId, now, cooldowns } = input;
  const settings = chat.settings;
  const direct = isDirectTrigger(trigger);

  if (chat.status !== 'active') return deny('chat_inactive');
  if (!settings.enabled) return deny('disabled');
  if (chat.isPaused(now)) return deny('paused');
  if (!isTriggerEnabled(settings, trigger)) return deny('trigger_disabled');

  // Scheduled jobs run at a time the admins picked explicitly, so quiet hours don't apply to them.
  const scheduled = isScheduledTrigger(trigger);
  if (!scheduled && isQuietHours(settings, now) && !(direct && settings.limits.quietHours.allowDirect)) {
    return deny('quiet_hours');
  }

  // Immune users are never picked as an unsolicited target; they still get answers when they ask.
  if (!direct && userId !== null && settings.people.immune.includes(userId)) return deny('immune');

  const { dailyLimit, globalCooldownSec, monthlyBudgetUsd } = settings.limits;
  if (usesModel(trigger)) {
    if (dailyLimit > 0 && input.messagesToday >= dailyLimit) return deny('daily_limit');
    if (monthlyBudgetUsd > 0 && input.spentThisMonthUsd >= monthlyBudgetUsd) return deny('budget');
  }
  if (trigger !== 'reaction' && !scheduled && elapsedLessThan(cooldowns.lastBotMessageAt, globalCooldownSec, now)) {
    return deny('global_cooldown');
  }

  if (elapsedLessThan(cooldowns.lastTriggerAt, triggerCooldownSec(settings, trigger), now)) {
    return deny('trigger_cooldown');
  }
  if (elapsedLessThan(cooldowns.lastUserAt, userCooldownSec(settings, trigger), now)) {
    return deny('user_cooldown');
  }

  const chance = triggerChance(settings, trigger);
  if (chance !== null) {
    const isTarget = userId !== null && settings.people.targets.includes(userId);
    const effective = Math.min(100, isTarget ? chance * settings.people.targetChanceMultiplier : chance);
    if (input.random() * 100 >= effective) return deny('chance');
  }

  return allow;
}

/** Case-insensitive whole-word match of any configured phrase in the text. */
export function matchesAnyPhrase(text: string, phrases: readonly string[]): string | null {
  const haystack = text.toLocaleLowerCase();
  for (const phrase of phrases) {
    const needle = phrase.toLocaleLowerCase().trim();
    if (!needle) continue;
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}($|[^\\p{L}\\p{N}_])`, 'u').test(haystack)) return phrase;
  }
  return null;
}
