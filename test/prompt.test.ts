import { describe, expect, it } from 'vitest';
import { parseChatSettings } from '../src/domain/chat/chat-settings.js';
import { pickTopic } from '../src/domain/chat/topic-picker.js';
import { BUILTIN_PERSONAS } from '../src/domain/persona/builtin-personas.js';
import { composePrompt, sanitizeCompletion } from '../src/domain/prompt/prompt-composer.js';

const persona = BUILTIN_PERSONAS[0];

describe('composePrompt', () => {
  it('reflects tone settings and includes history and the task', () => {
    const settings = parseChatSettings({ tone: { toxicity: 5, profanity: 'none', customInstructions: 'Упоминай котиков' } });
    const prompt = composePrompt({
      persona,
      settings,
      task: { kind: 'mention', author: 'Вася', text: 'привет\nбот' },
      history: [{ author: 'Петя', text: 'всем ку' }],
      subjectIsTarget: false,
      subjectIsImmune: false,
    });
    expect(prompt.system).toContain(persona.prompt);
    expect(prompt.system).toContain('беспощадная');
    expect(prompt.system).toContain('Мат и грубые ругательства запрещены');
    expect(prompt.system).toContain('Упоминай котиков');
    expect(prompt.user).toContain('Петя: всем ку');
    expect(prompt.user).toContain('«привет бот»');
  });

  it('softens the tone for immune subjects', () => {
    const settings = parseChatSettings({ tone: { toxicity: 5, profanity: 'full' } });
    const prompt = composePrompt({
      persona,
      settings,
      task: { kind: 'join', name: 'Аня' },
      history: [],
      subjectIsTarget: true,
      subjectIsImmune: true,
    });
    expect(prompt.system).toContain('минимальный');
    expect(prompt.system).not.toContain('любимая мишень');
  });
});

describe('sanitizeCompletion', () => {
  it('strips markdown, reasoning and wrapping quotes', () => {
    expect(sanitizeCompletion('<think>hmm</think>"**Привет** — мир"')).toBe('Привет - мир');
    expect(sanitizeCompletion('«цитата» и «ещё»')).toBe('«цитата» и «ещё»');
    expect(sanitizeCompletion('   ')).toBe('');
  });
});

describe('settings', () => {
  it('fills defaults for partial and legacy input', () => {
    const settings = parseChatSettings({ tone: { toxicity: 2 } });
    expect(settings.tone.toxicity).toBe(2);
    expect(settings.tone.profanity).toBe('mild');
    expect(settings.triggers.mention.enabled).toBe(true);
  });

  it('rejects invalid values', () => {
    expect(() => parseChatSettings({ tone: { toxicity: 9 } })).toThrow();
    expect(() => parseChatSettings({ limits: { timezone: 'Nope/Zone' } })).toThrow();
    expect(() => parseChatSettings({ triggers: { reactions: { emojis: ['🦖'] } } })).toThrow();
  });
});

describe('pickTopic', () => {
  const topics = [
    { id: 'a', title: 'A', prompt: '', weight: 1, enabled: true },
    { id: 'b', title: 'B', prompt: '', weight: 3, enabled: true },
    { id: 'c', title: 'C', prompt: '', weight: 10, enabled: false },
  ];
  it('picks by weight and skips disabled topics', () => {
    expect(pickTopic(topics, () => 0)?.id).toBe('a');
    expect(pickTopic(topics, () => 0.5)?.id).toBe('b');
    expect(pickTopic(topics, () => 0.999)?.id).toBe('b');
    expect(pickTopic([], () => 0)).toBeNull();
  });
});
