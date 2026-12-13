import { beforeEach, describe, expect, it } from 'vitest';
import { isAllowedLink } from '../src/application/services/moderation.service.js';
import { pollOptions } from '../src/application/services/games.service.js';
import { defaultChatSettings, parseChatSettings, type ChatSettingsInput } from '../src/domain/chat/chat-settings.js';
import { applyPatch, SETTINGS_PRESETS } from '../src/domain/chat/presets.js';
import { normalizeNotes } from '../src/domain/memory/member-note.js';
import { pickVictim } from '../src/domain/policy/victim-picker.js';
import { command, createHarness, GROUP, message, userA, userB } from './harness.js';

const admin = { id: 1, name: 'Admin' };
const MINUTE = 60_000;

describe('new features', () => {
  let h: ReturnType<typeof createHarness>;
  const configure = (settings: ChatSettingsInput) => {
    h.chats.ensure(GROUP);
    h.chats.updateSettings(GROUP.id, parseChatSettings(settings), admin);
  };

  beforeEach(() => {
    h = createHarness();
  });

  describe('token usage and budget', () => {
    it('records tokens and cost and stops at the monthly budget', async () => {
      configure({
        limits: { monthlyBudgetUsd: 0.002, globalCooldownSec: 0, userCooldownSec: 0 },
        triggers: { mention: { cooldownSec: 0 } },
        memory: { enabled: false },
      });
      for (let i = 0; i < 4; i++) await h.responder.onMessage(message(userA, 'бот', { mentionsBot: true }));

      expect(h.gateway.sent).toHaveLength(2);
      const stats = h.activity.stats(GROUP.id, 0, 'UTC');
      expect(stats.promptTokens).toBe(200);
      expect(stats.costUsd).toBeCloseTo(0.002);
      expect(h.state.decisions.counts(GROUP.id).budget).toBe(2);
    });
  });

  describe('memory', () => {
    it('learns notes every N messages and uses them in replies', async () => {
      configure({ memory: { enabled: true, learnEvery: 5, maxNotesPerUser: 3 } });
      h.llm.replyFor = request => (request.system.includes('заметки') ? '- фанат Шелли\n- вечно опаздывает\n- фанат Шелли' : undefined);
      for (let i = 0; i < 5; i++) await h.responder.onMessage(message(userA, `сообщение про шелли ${i}`));

      expect(h.memory.list(GROUP.id, userA.id).map(note => note.text)).toEqual(['фанат Шелли', 'вечно опаздывает']);

      h.llm.replyFor = null;
      await h.responder.onMessage(message(userA, 'эй бот', { mentionsBot: true }));
      expect(h.llm.requests.at(-1)?.system).toContain('фанат Шелли');
    });

    it('does not use notes when memory is disabled and forgets on request', async () => {
      configure({ memory: { enabled: false } });
      h.memory.replace(h.chats.require(GROUP.id), userA.id, ['любит пиццу'], admin);
      await h.responder.onMessage(message(userA, 'бот', { mentionsBot: true }));
      expect(h.llm.requests.at(-1)?.system).not.toContain('пиццу');

      const outcome = await h.games.run('forgetme', command(userA));
      expect(outcome.status).toBe('notice');
      expect(h.memory.list(GROUP.id, userA.id)).toEqual([]);
    });

    it('does not learn while the bot is paused', async () => {
      configure({ memory: { enabled: true, learnEvery: 5 } });
      h.chats.pause(GROUP.id, 60, admin);
      for (let i = 0; i < 5; i++) await h.responder.onMessage(message(userA, `сообщение ${i}`));
      expect(h.llm.requests).toHaveLength(0);
    });

    it('normalizes notes', () => {
      expect(normalizeNotes(['1. раз', '- два', '', 'раз', '  ок'], 5)).toEqual(['раз', 'два']);
    });
  });

  describe('games', () => {
    it('runs a battle and starts a poll', async () => {
      h.chats.ensure(GROUP);
      await h.responder.onMessage(message(userB, 'я тут'));
      const outcome = await h.games.run('battle', command(userA, '@petya'));
      expect(outcome).toEqual({ status: 'sent' });
      expect(h.llm.requests.at(-1)?.user).toContain('Петя');
      expect(h.gateway.polls[0].options).toEqual(['Вася', 'Петя', 'Оба проиграли']);
    });

    it('rejects battles with unknown or immune people', async () => {
      configure({ people: { immune: [userB.id] } });
      expect((await h.games.run('battle', command(userA, '@ghost'))).status).toBe('invalid');
      await h.responder.onMessage(message(userB, 'привет'));
      expect((await h.games.run('battle', command(userA, '@petya'))).status).toBe('invalid');
    });

    it('picks the clown of the day once', async () => {
      configure({ limits: { globalCooldownSec: 0 }, commands: { userCooldownSec: 0 } });
      await h.responder.onMessage(message(userB, 'привет'));
      expect((await h.games.run('clown', command(userA))).status).toBe('sent');
      const second = await h.games.run('clown', command(userA));
      expect(second).toEqual({ status: 'notice', message: expect.stringContaining('Петя') });
      expect(h.gateway.sent).toHaveLength(1);
    });

    it('rates pictures only when vision is available', async () => {
      h.chats.ensure(GROUP);
      const photo = command(userA, '', { author: userB, photoFileId: 'photo-1' });
      expect((await h.games.run('rate', photo)).status).toBe('notice');

      h.llm.supportsImages = true;
      expect((await h.games.run('rate', command(userA, '', { author: userB, photoFileId: 'photo-1' }))).status).toBe('sent');
      expect(h.llm.requests.at(-1)?.image?.mimeType).toBe('image/jpeg');
    });

    it('builds unique poll options', () => {
      expect(pollOptions('Вася', 'Вася')).toEqual(['Вася', 'Вася (2)']);
    });
  });

  describe('stickers', () => {
    it('sends a sticker from the pool instead of a reaction', async () => {
      configure({
        triggers: { stickers: { enabled: true, chance: 100, items: [{ kind: 'sticker', fileId: 'abc', emoji: '😂' }] } },
      });
      await h.responder.onMessage(message(userA, null));
      expect(h.gateway.media).toEqual([expect.objectContaining({ fileId: 'abc', kind: 'sticker' })]);
    });
  });

  describe('moderation', () => {
    it('mutes flooders and leaves admins alone', async () => {
      configure({ moderation: { enabled: true, flood: { maxMessages: 3, windowSec: 10, action: 'mute', muteMinutes: 5 } } });
      h.gateway.admins.set(GROUP.id, [userB.id]);
      for (let i = 0; i < 4; i++) {
        await h.responder.onMessage(message(userA, `спам ${i}`));
        await h.responder.onMessage(message(userB, `админ ${i}`));
      }
      expect(h.gateway.muted).toEqual([{ chatId: GROUP.id, userId: userA.id, until: h.clock.now + 5 * MINUTE }]);
      expect(h.gateway.sent.at(-1)?.text).toContain('Вася');
    });

    it('deletes disallowed links but keeps whitelisted ones', async () => {
      configure({ moderation: { enabled: true, flood: { enabled: false }, links: { enabled: true, allowedDomains: ['youtube.com'] } } });
      await h.responder.onMessage(message(userA, 'смотри', { links: ['https://www.youtube.com/watch?v=1'] }));
      await h.responder.onMessage(message(userA, 'а тут', { links: ['spam.example'] }));
      expect(h.gateway.deleted).toHaveLength(1);
    });

    it('logs missing rights for diagnostics', async () => {
      configure({ moderation: { enabled: true, flood: { enabled: false }, links: { enabled: true } } });
      h.gateway.failModeration = true;
      await h.responder.onMessage(message(userA, 'ссылка', { links: ['evil.example'] }));
      expect(h.state.decisions.counts(GROUP.id).no_rights).toBe(1);
    });

    it('matches allowed domains including subdomains', () => {
      expect(isAllowedLink('https://m.youtube.com/x', ['youtube.com'])).toBe(true);
      expect(isAllowedLink('https://notyoutube.com', ['youtube.com'])).toBe(false);
      expect(isAllowedLink('t.me/channel', ['t.me'])).toBe(true);
    });
  });

  describe('scheduler', () => {
    it('posts the daily summary once at the configured local time', async () => {
      // 12:00 UTC is 15:00 in Moscow.
      configure({ schedule: { dailySummary: { enabled: true, time: '15:00' } } });
      await h.responder.onMessage(message(userA, 'привет'));
      await h.scheduler.tick();
      await h.scheduler.tick();
      expect(h.gateway.sent).toHaveLength(1);
      expect(h.llm.requests.at(-1)?.user).toContain('Вася — 1');
    });

    it('does not fire before the time or too long after it', async () => {
      configure({ schedule: { morningRoast: { enabled: true, time: '16:00' }, dailySummary: { enabled: true, time: '10:00' } } });
      await h.responder.onMessage(message(userA, 'привет'));
      await h.scheduler.tick();
      expect(h.gateway.sent).toHaveLength(0);
    });

    it('runs the weekly nomination only on its weekday', async () => {
      // 2026-01-15 is a Thursday (4).
      configure({ schedule: { weeklyNomination: { enabled: true, weekday: 5, time: '15:00' } } });
      await h.responder.onMessage(message(userA, 'привет'));
      await h.scheduler.tick();
      expect(h.gateway.sent).toHaveLength(0);
      configure({ schedule: { weeklyNomination: { enabled: true, weekday: 4, time: '15:00', title: 'Болтун недели' } } });
      await h.scheduler.tick();
      expect(h.llm.requests.at(-1)?.user).toContain('Болтун недели');
    });
  });

  describe('notifications', () => {
    it('tells admins who started the bot once per day about the daily limit', async () => {
      configure({ limits: { dailyLimit: 1, globalCooldownSec: 0, userCooldownSec: 0 }, triggers: { mention: { cooldownSec: 0 } } });
      h.repositories.botUsers.markStarted(1, 0);
      for (let i = 0; i < 3; i++) await h.responder.onMessage(message(userA, 'бот', { mentionsBot: true }));
      await new Promise(resolve => setImmediate(resolve));
      const dms = h.gateway.sent.filter(entry => entry.chatId === 1);
      expect(dms).toHaveLength(1);
      expect(dms[0].text).toContain('лимит');
    });

    it('alerts super admins when the model keeps failing', async () => {
      configure({ limits: { globalCooldownSec: 0, userCooldownSec: 0 }, triggers: { mention: { cooldownSec: 0 } } });
      h.repositories.botUsers.markStarted(1, 0);
      h.llm.fail = true;
      for (let i = 0; i < 6; i++) await h.responder.onMessage(message(userA, 'бот', { mentionsBot: true }));
      expect(h.gateway.sent.filter(entry => entry.chatId === 1)).toHaveLength(1);
    });
  });

  describe('presets and picking', () => {
    it('applies presets without touching people or topics', () => {
      const base = parseChatSettings({ people: { targets: [5] }, topics: [{ id: 't', title: 'T' }] });
      for (const preset of SETTINGS_PRESETS) {
        const result = parseChatSettings(applyPatch(base, preset.patch));
        expect(result.people.targets).toEqual([5]);
        expect(result.topics).toHaveLength(1);
      }
      expect(parseChatSettings(applyPatch(defaultChatSettings(), SETTINGS_PRESETS[0].patch)).tone.toxicity).toBe(1);
    });

    it('never picks immune people and favours targets', () => {
      const settings = parseChatSettings({ people: { immune: [1], targets: [2], targetChanceMultiplier: 9 } });
      expect(pickVictim([1], settings, () => 0)).toBeNull();
      expect(pickVictim([1, 2, 3], settings, () => 0.85)).toBe(2);
      expect(pickVictim([1, 2, 3], settings, () => 0.95)).toBe(3);
    });
  });
});
