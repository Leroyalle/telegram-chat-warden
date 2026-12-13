import { beforeEach, describe, expect, it } from 'vitest';
import { parseChatSettings, type ChatSettingsInput } from '../src/domain/chat/chat-settings.js';
import { command, createHarness, GROUP, message, userA, userB } from './harness.js';

const admin = { id: 1, name: 'Admin' };

describe('ResponderService', () => {
  let h: ReturnType<typeof createHarness>;
  const configure = (settings: ChatSettingsInput) => {
    h.chats.ensure(GROUP);
    h.chats.updateSettings(GROUP.id, parseChatSettings(settings), admin);
  };

  beforeEach(() => {
    h = createHarness();
  });

  it('registers the chat and member, and replies to mentions', async () => {
    await h.responder.onMessage(message(userA, 'эй бот', { mentionsBot: true }));
    expect(h.chats.find(GROUP.id)?.title).toBe(GROUP.title);
    expect(h.members.find(GROUP.id, userA.id)?.messageCount).toBe(1);
    expect(h.gateway.sent).toHaveLength(1);
    expect(h.gateway.sent[0].options?.replyToMessageId).toBeDefined();
    expect(h.llm.requests[0].user).toContain('эй бот');
  });

  it('stays silent for ordinary messages with default settings', async () => {
    await h.responder.onMessage(message(userA, 'просто болтаю'));
    expect(h.gateway.sent).toHaveLength(0);
    expect(h.gateway.reactions).toHaveLength(0);
  });

  it('answers to aliases and applies per-user cooldown', async () => {
    configure({ triggers: { mention: { aliases: ['варден'], cooldownSec: 0 } }, limits: { globalCooldownSec: 0, userCooldownSec: 60 } });
    await h.responder.onMessage(message(userA, 'Варден, ты где'));
    await h.responder.onMessage(message(userA, 'варден ау'));
    expect(h.gateway.sent).toHaveLength(1);
    await h.responder.onMessage(message(userB, 'варден ау'));
    expect(h.gateway.sent).toHaveLength(2);
  });

  it('reacts to keywords and passes recent history as context', async () => {
    configure({ triggers: { keywords: { enabled: true, words: ['brawl stars'], chance: 100, cooldownSec: 0 } } });
    await h.responder.onMessage(message(userB, 'первое сообщение'));
    await h.responder.onMessage(message(userA, 'кто топ в Brawl Stars'));
    expect(h.gateway.sent).toHaveLength(1);
    expect(h.llm.requests[0].user).toContain('Петя: первое сообщение');
    expect(h.llm.requests[0].user).not.toContain('Вася: кто топ');
  });

  it('greets joiners once even if Telegram reports the join twice', async () => {
    h.chats.ensure(GROUP);
    await h.responder.onMemberJoined(GROUP, userB);
    await h.responder.onMemberJoined(GROUP, userB);
    expect(h.gateway.sent).toHaveLength(1);
    expect(h.llm.requests[0].user).toContain('Петя');
  });

  it('does not roast immune members on leave', async () => {
    configure({ people: { immune: [userB.id] } });
    await h.responder.onMemberLeft(GROUP, userB);
    expect(h.gateway.sent).toHaveLength(0);
    expect(h.members.find(GROUP.id, userB.id)).toBeNull();
  });

  it('roasts the replied-to user and refuses immune targets', async () => {
    await h.responder.onMessage(message(userB, 'я лучший игрок'));
    const roast = await h.responder.onCommand('roast', command(userA, '', { author: userB, text: 'я лучший игрок' }));
    expect(roast).toEqual({ status: 'sent' });
    expect(h.llm.requests.at(-1)?.user).toContain('я лучший игрок');

    configure({ people: { immune: [userB.id] } });
    const refused = await h.responder.onCommand('roast', command(userA, '@petya'));
    expect(refused.status).toBe('invalid');
  });

  it('enforces the daily limit using recorded activity', async () => {
    configure({ limits: { dailyLimit: 2, globalCooldownSec: 0, userCooldownSec: 0 }, triggers: { mention: { cooldownSec: 0 } } });
    for (let i = 0; i < 4; i++) await h.responder.onMessage(message(userA, 'бот', { mentionsBot: true }));
    expect(h.gateway.sent).toHaveLength(2);
  });

  it('records failures and does not send anything when the model fails', async () => {
    h.llm.fail = true;
    await h.responder.onMessage(message(userA, 'бот', { mentionsBot: true }));
    expect(h.gateway.sent).toHaveLength(0);
    expect(h.activity.stats(GROUP.id, 0, 'UTC').failed).toBe(1);
  });

  it('revives an idle chat once per silence period', async () => {
    configure({ triggers: { idleRevive: { enabled: true, idleMinutes: 30 } } });
    await h.responder.onMessage(message(userA, 'алло', { at: h.clock.now }));
    h.clock.now += 31 * 60_000;
    await h.responder.reviveIdleChats();
    await h.responder.reviveIdleChats();
    expect(h.gateway.sent).toHaveLength(1);
  });

  it('sets reactions on media without text', async () => {
    configure({ triggers: { reactions: { enabled: true, chance: 100, emojis: ['🗿'] } } });
    await h.responder.onMessage(message(userA, null));
    expect(h.gateway.reactions).toEqual([expect.objectContaining({ emoji: '🗿' })]);
  });
});

describe('ChatService', () => {
  it('migrates a group to a supergroup keeping settings, members and personas', () => {
    const h = createHarness();
    const oldId = -5;
    h.chats.ensure({ id: oldId, title: 'Old', type: 'group' });
    const persona = h.personas.create(oldId, { name: 'Кот', prompt: 'Ты кот, мяукаешь и презираешь людей' }, admin);
    h.chats.updateSettings(oldId, parseChatSettings({ personaId: persona.id, tone: { toxicity: 5 } }), admin);
    h.members.recordMessage({ chatId: oldId, userId: 7, username: null, firstName: 'X', lastName: null, at: 1 });

    h.chats.migrate(oldId, -1009);

    expect(h.chats.find(oldId)).toBeNull();
    const migrated = h.chats.find(-1009)!;
    expect(migrated.type).toBe('supergroup');
    expect(migrated.settings.tone.toxicity).toBe(5);
    expect(h.personas.resolveFor(migrated).id).toBe(persona.id);
    expect(h.members.find(-1009, 7)).not.toBeNull();
  });

  it('rejects personas that belong to another chat', () => {
    const h = createHarness();
    h.chats.ensure(GROUP);
    h.chats.ensure({ id: -2, title: 'Other', type: 'group' });
    const foreign = h.personas.create(-2, { name: 'Чужой', prompt: 'Чужая персона для другого чата' }, admin);
    expect(() => h.chats.updateSettings(GROUP.id, { personaId: foreign.id }, admin)).toThrow(/персона/);
  });
});
