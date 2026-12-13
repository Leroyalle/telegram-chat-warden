import type { Chat } from '../../domain/chat/chat.js';
import type { JobRunRepository } from '../../domain/jobs/job-runs.js';
import { displayName } from '../../domain/member/member.js';
import type { MemberRepository } from '../../domain/member/member.repository.js';
import type { CommandTrigger } from '../../domain/policy/response-policy.js';
import { pickVictim } from '../../domain/policy/victim-picker.js';
import type { BattleSide } from '../../domain/prompt/prompt-composer.js';
import type { MessageStatsRepository } from '../../domain/stats/message-stats.js';
import type { Logger } from '../../shared/logger.js';
import { DAY, zonedDayKey } from '../../shared/time.js';
import type { ChatGateway } from '../ports/chat-gateway.port.js';
import type { ImageInput, LanguageModel } from '../ports/language-model.port.js';
import type { ChatHistory } from '../state/chat-history.js';
import type { ChatService } from './chat.service.js';
import { type Author, type CommandOutcome, type CommandRequest, extractUsernames } from './command.js';
import type { MemoryService } from './memory.service.js';
import type { SpeakerService } from './speaker.service.js';

export type GameCommand = 'battle' | 'rate' | 'clown' | 'whoami' | 'forgetme';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const POLL_OPTION_LIMIT = 100;

/** Party games: battles with a poll, ratings, clown of the day, "what do you know about me". */
export class GamesService {
  constructor(
    private readonly chats: ChatService,
    private readonly members: MemberRepository,
    private readonly messageStats: MessageStatsRepository,
    private readonly speaker: SpeakerService,
    private readonly memory: MemoryService,
    private readonly jobs: JobRunRepository,
    private readonly gateway: ChatGateway,
    private readonly llm: LanguageModel,
    private readonly history: ChatHistory,
    private readonly logger: Logger,
    private readonly now: () => number,
    private readonly random: () => number = Math.random,
  ) {}

  async run(command: GameCommand, request: CommandRequest): Promise<CommandOutcome> {
    const chat = this.chats.ensure(request.chat);
    switch (command) {
      case 'battle':
        return this.battle(chat, request);
      case 'rate':
        return this.rate(chat, request);
      case 'clown':
        return this.clown(chat, request);
      case 'whoami':
        return this.whoami(chat, request);
      case 'forgetme':
        this.memory.forget(chat.id, request.author.id);
        return { status: 'notice', message: 'Ладно, забыл всё, что о тебе знал. Но осадочек остался.' };
    }
  }

  private async battle(chat: Chat, request: CommandRequest): Promise<CommandOutcome> {
    const sides = this.resolveBattleSides(chat, request);
    if (typeof sides === 'string') return { status: 'invalid', message: sides };

    const [first, second] = sides;
    const blocked = await this.guard(chat, 'battle', request);
    if (blocked) return blocked;

    const outcome = await this.speaker.speak(chat, {
      trigger: 'battle',
      userId: request.author.id,
      subjectId: first.id,
      replyTo: request.messageId,
      task: { kind: 'battle', first: this.battleSide(chat, first), second: this.battleSide(chat, second) },
    });
    if (outcome.status !== 'sent') return { status: outcome.status };

    const [a, b] = pollOptions(displayName(first), displayName(second));
    try {
      await this.gateway.sendPoll(chat.id, 'Кто победил в баттле?', [a, b, 'Оба проиграли']);
    } catch (error) {
      this.logger.warn({ err: error, chatId: chat.id }, 'Failed to start battle poll');
    }
    return { status: 'sent' };
  }

  private async rate(chat: Chat, request: CommandRequest): Promise<CommandOutcome> {
    const target = request.repliedTo;
    const ownText = request.argument.trim();
    if (!target && !ownText) {
      return { status: 'invalid', message: 'Ответь командой на картинку или сообщение, которое нужно оценить.' };
    }
    if (target?.photoFileId && !this.llm.supportsImages && !target.text) {
      return { status: 'notice', message: 'Картинки я пока не вижу: админ бота не подключил модель со зрением.' };
    }

    const blocked = await this.guard(chat, 'rate', request);
    if (blocked) return blocked;

    let image: ImageInput | undefined;
    if (target?.photoFileId && this.llm.supportsImages) {
      try {
        const file = await this.gateway.downloadFile(target.photoFileId, MAX_IMAGE_BYTES);
        image = { mimeType: file.mimeType, base64: file.data.toString('base64') };
      } catch (error) {
        this.logger.warn({ err: error, chatId: chat.id }, 'Failed to download picture for rating');
        if (!target.text) return { status: 'failed' };
      }
    }

    const subject = target?.author ?? request.author;
    const outcome = await this.speaker.speak(chat, {
      trigger: 'rate',
      userId: request.author.id,
      subjectId: subject.id,
      replyTo: target?.messageId ?? request.messageId,
      task: { kind: 'rate', author: displayName(subject), text: target?.text ?? ownText, hasImage: !!image },
      image,
    });
    return outcome.status === 'sent' ? { status: 'sent' } : { status: outcome.status };
  }

  private async clown(chat: Chat, request: CommandRequest): Promise<CommandOutcome> {
    const day = zonedDayKey(this.now(), chat.settings.limits.timezone);
    const existing = this.jobs.find(chat.id, 'clown', day);
    if (existing?.payload) return { status: 'notice', message: `Клоун дня уже назначен: ${existing.payload} 🤡` };
    if (existing) return { status: 'notice', message: 'Клоуна как раз выбирают, подожди секунду.' };

    const candidates = this.messageStats.activeUsers(chat.id, zonedDayKey(this.now() - 7 * DAY, chat.settings.limits.timezone));
    const victimId = pickVictim(candidates, chat.settings, this.random);
    const victim = victimId === null ? null : this.members.find(chat.id, victimId);
    if (!victim || victim.leftAt) return { status: 'notice', message: 'Клоунов не нашлось: в чате слишком тихо.' };

    const blocked = await this.guard(chat, 'clown', request);
    if (blocked) return blocked;
    if (!this.jobs.claim(chat.id, 'clown', day, this.now())) {
      return { status: 'notice', message: 'Клоуна как раз выбирают, подожди секунду.' };
    }

    const name = displayName(victim);
    const outcome = await this.speaker.speak(chat, {
      trigger: 'clown',
      userId: request.author.id,
      subjectId: victim.userId,
      task: { kind: 'clown', name: victim.username ? `${name} (@${victim.username})` : name },
    });
    if (outcome.status !== 'sent') {
      this.jobs.release(chat.id, 'clown', day);
      return { status: outcome.status };
    }
    this.jobs.setPayload(chat.id, 'clown', day, name);
    return { status: 'sent' };
  }

  private async whoami(chat: Chat, request: CommandRequest): Promise<CommandOutcome> {
    if (!chat.settings.memory.enabled) return { status: 'notice', message: 'Память в этом чате выключена, я никого не запоминаю.' };
    const notes = this.memory.list(chat.id, request.author.id).map(note => note.text);
    if (!notes.length) {
      return { status: 'notice', message: 'Я про тебя пока ничего не знаю. Пиши больше, разберусь. Забыть всё: /forgetme' };
    }
    const blocked = await this.guard(chat, 'whoami', request);
    if (blocked) return blocked;
    const outcome = await this.speaker.speak(chat, {
      trigger: 'whoami',
      userId: request.author.id,
      replyTo: request.messageId,
      task: { kind: 'whoami', name: displayName(request.author), notes },
    });
    return outcome.status === 'sent' ? { status: 'sent' } : { status: outcome.status };
  }

  private async guard(chat: Chat, trigger: CommandTrigger, request: CommandRequest): Promise<CommandOutcome | null> {
    const decision = this.speaker.evaluate(chat, trigger, request.author.id);
    return decision.allowed ? null : { status: 'denied', reason: decision.reason };
  }

  private resolveBattleSides(chat: Chat, request: CommandRequest): [Author, Author] | string {
    const fromUsernames = extractUsernames(request.argument).map(username => {
      const member = this.members.findByUsername(chat.id, username);
      return member
        ? { id: member.userId, username: member.username, firstName: member.firstName, lastName: member.lastName, isBot: false }
        : username;
    });
    const unknown = fromUsernames.find(item => typeof item === 'string');
    if (unknown) return `Не знаю такого: @${unknown}. Он должен хоть раз написать в чат при мне.`;

    const people = fromUsernames as Author[];
    const replied = request.repliedTo?.author;
    if (replied && !replied.isBot) people.push(replied);
    // "/battle @x" or a reply alone means the author challenges that person.
    if (people.length === 1) people.unshift(request.author);
    if (people.length < 2) return 'Нужны двое: /battle @первый @второй, или ответь командой на сообщение соперника.';

    const [first, second] = people;
    if (first.id === second.id) return 'Баттл с самим собой? Даже я так низко не пал.';
    const immune = chat.settings.people.immune;
    if (immune.includes(first.id) || immune.includes(second.id)) return 'Кто-то из участников под защитой, баттл отменяется.';
    return [first, second];
  }

  private battleSide(chat: Chat, author: Author): BattleSide {
    return {
      name: displayName(author),
      notes: this.speaker.notesOf(chat, author.id),
      messages: this.history.recentByUser(chat.id, author.id, 3).map(entry => entry.text),
    };
  }
}

/** Poll options must be non-empty, unique and at most 100 characters. */
export function pollOptions(first: string, second: string): [string, string] {
  const a = first.slice(0, POLL_OPTION_LIMIT) || 'Первый';
  let b = second.slice(0, POLL_OPTION_LIMIT) || 'Второй';
  if (a === b) b = `${b.slice(0, POLL_OPTION_LIMIT - 4)} (2)`;
  return [a, b];
}

