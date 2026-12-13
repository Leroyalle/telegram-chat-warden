import { describe, expect, it } from 'vitest';
import { Chat } from '../src/domain/chat/chat.js';
import { parseChatSettings, type ChatSettingsInput } from '../src/domain/chat/chat-settings.js';
import { decide, matchesAnyPhrase, type PolicyInput } from '../src/domain/policy/response-policy.js';

const NOW = Date.UTC(2026, 0, 15, 12, 0); // 15:00 in Moscow

function chatWith(settings: ChatSettingsInput = {}): Chat {
  const chat = Chat.create({ id: -100, title: 'Test', type: 'supergroup', now: 0 });
  chat.updateSettings(parseChatSettings(settings), 0);
  return chat;
}

function input(overrides: Partial<PolicyInput> = {}): PolicyInput {
  return {
    chat: chatWith(),
    trigger: 'mention',
    userId: 1,
    now: NOW,
    cooldowns: { lastBotMessageAt: null, lastTriggerAt: null, lastUserAt: null },
    messagesToday: 0,
    spentThisMonthUsd: 0,
    random: () => 0,
    ...overrides,
  };
}

describe('response policy', () => {
  it('allows a mention with default settings', () => {
    expect(decide(input())).toEqual({ allowed: true });
  });

  it('respects the master switch, pause and left status', () => {
    expect(decide(input({ chat: chatWith({ enabled: false }) }))).toMatchObject({ reason: 'disabled' });

    const paused = chatWith();
    paused.pause(NOW + 1000, NOW);
    expect(decide(input({ chat: paused }))).toMatchObject({ reason: 'paused' });

    const left = chatWith();
    left.markLeft(NOW);
    expect(decide(input({ chat: left }))).toMatchObject({ reason: 'chat_inactive' });
  });

  it('keeps ambient triggers off by default', () => {
    expect(decide(input({ trigger: 'random' }))).toMatchObject({ reason: 'trigger_disabled' });
    expect(decide(input({ trigger: 'keyword', chat: chatWith({ triggers: { keywords: { enabled: true } } }) })))
      .toMatchObject({ reason: 'trigger_disabled' }); // enabled but no words configured
  });

  it('blocks ambient triggers during quiet hours but lets direct ones through', () => {
    const chat = chatWith({
      triggers: { random: { enabled: true, chance: 100 } },
      limits: { timezone: 'Europe/Moscow', quietHours: { enabled: true, from: '14:00', to: '16:00' } },
    });
    expect(decide(input({ chat, trigger: 'random' }))).toMatchObject({ reason: 'quiet_hours' });
    expect(decide(input({ chat, trigger: 'mention' }))).toEqual({ allowed: true });
  });

  it('handles quiet hours wrapping past midnight', () => {
    const chat = chatWith({ limits: { timezone: 'UTC', quietHours: { enabled: true, from: '23:00', to: '07:00', allowDirect: false } } });
    expect(decide(input({ chat, now: Date.UTC(2026, 0, 15, 2, 0) }))).toMatchObject({ reason: 'quiet_hours' });
    expect(decide(input({ chat, now: Date.UTC(2026, 0, 15, 8, 0) }))).toEqual({ allowed: true });
  });

  it('never picks immune users for unsolicited replies, but answers them directly', () => {
    const chat = chatWith({ people: { immune: [1] }, triggers: { random: { enabled: true, chance: 100 } } });
    expect(decide(input({ chat, trigger: 'random' }))).toMatchObject({ reason: 'immune' });
    expect(decide(input({ chat, trigger: 'leave' }))).toMatchObject({ reason: 'immune' });
    expect(decide(input({ chat, trigger: 'mention' }))).toEqual({ allowed: true });
  });

  it('enforces the daily limit, with 0 meaning unlimited', () => {
    expect(decide(input({ chat: chatWith({ limits: { dailyLimit: 5 } }), messagesToday: 5 }))).toMatchObject({
      reason: 'daily_limit',
    });
    expect(decide(input({ chat: chatWith({ limits: { dailyLimit: 0 } }), messagesToday: 10_000 }))).toEqual({
      allowed: true,
    });
  });

  it('applies global, trigger and per-user cooldowns', () => {
    const chat = chatWith({ limits: { globalCooldownSec: 10, userCooldownSec: 60 }, triggers: { mention: { cooldownSec: 30 } } });
    expect(decide(input({ chat, cooldowns: { lastBotMessageAt: NOW - 5000, lastTriggerAt: null, lastUserAt: null } })))
      .toMatchObject({ reason: 'global_cooldown' });
    expect(decide(input({ chat, cooldowns: { lastBotMessageAt: null, lastTriggerAt: NOW - 20_000, lastUserAt: null } })))
      .toMatchObject({ reason: 'trigger_cooldown' });
    expect(decide(input({ chat, cooldowns: { lastBotMessageAt: null, lastTriggerAt: null, lastUserAt: NOW - 30_000 } })))
      .toMatchObject({ reason: 'user_cooldown' });
    expect(decide(input({ chat, cooldowns: { lastBotMessageAt: NOW - 60_000, lastTriggerAt: NOW - 60_000, lastUserAt: NOW - 61_000 } })))
      .toEqual({ allowed: true });
  });

  it('rolls the chance and boosts it for targets', () => {
    const chat = chatWith({ triggers: { random: { enabled: true, chance: 10 } }, people: { targets: [2], targetChanceMultiplier: 5 } });
    expect(decide(input({ chat, trigger: 'random', random: () => 0.2 }))).toMatchObject({ reason: 'chance' });
    expect(decide(input({ chat, trigger: 'random', userId: 2, random: () => 0.2 }))).toEqual({ allowed: true });
  });

  it('does not let reactions consume the daily limit or global cooldown', () => {
    const chat = chatWith({ triggers: { reactions: { enabled: true, chance: 100 } }, limits: { dailyLimit: 1 } });
    expect(
      decide(input({ chat, trigger: 'reaction', messagesToday: 1, cooldowns: { lastBotMessageAt: NOW, lastTriggerAt: null, lastUserAt: null } })),
    ).toEqual({ allowed: true });
  });

  it('respects command toggles', () => {
    expect(decide(input({ chat: chatWith({ commands: { roast: false } }), trigger: 'roast' }))).toMatchObject({
      reason: 'trigger_disabled',
    });
  });
});

describe('matchesAnyPhrase', () => {
  it('matches whole words case-insensitively, including Cyrillic', () => {
    expect(matchesAnyPhrase('Кто играет в Brawl Stars?', ['brawl stars'])).toBe('brawl stars');
    expect(matchesAnyPhrase('МАТЕМАТИКА это боль', ['математика'])).toBe('математика');
    expect(matchesAnyPhrase('математикам привет', ['математика'])).toBeNull();
    expect(matchesAnyPhrase('цена 3.5 евро', ['3.5'])).toBe('3.5');
    expect(matchesAnyPhrase('цена 305 евро', ['3.5'])).toBeNull();
  });
});
