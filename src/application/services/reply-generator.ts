import type { ActivityKind } from '../../domain/activity/activity.js';
import type { ActivityRepository } from '../../domain/activity/activity.repository.js';
import type { Chat } from '../../domain/chat/chat.js';
import type { ChatSettings } from '../../domain/chat/chat-settings.js';
import type { Persona } from '../../domain/persona/persona.js';
import {
  type ChatLine,
  composePrompt,
  type GenerationTask,
  sanitizeCompletion,
} from '../../domain/prompt/prompt-composer.js';
import type { Logger } from '../../shared/logger.js';
import type { ImageInput, LanguageModel } from '../ports/language-model.port.js';
import type { NotifierService } from './notifier.service.js';

export interface GenerationRequest {
  chatId: number;
  settings: ChatSettings;
  persona: Persona;
  task: GenerationTask;
  history: ChatLine[];
  /** The person the reply is about; drives target/immune tone adjustments. */
  subjectId: number | null;
  /** What the bot remembers about the subject. */
  subjectNotes?: string[];
  /** Who triggered the generation, for statistics. */
  userId: number | null;
  activityKind: ActivityKind;
  image?: ImageInput;
  /** Used for failure notifications; omitted for previews of unsaved settings. */
  chat?: Chat;
}

export class ReplyGenerator {
  constructor(
    private readonly llm: LanguageModel,
    private readonly activity: ActivityRepository,
    private readonly notifier: NotifierService,
    private readonly logger: Logger,
    private readonly now: () => number,
  ) {}

  /** Returns cleaned text, or null if the model failed or produced nothing usable. */
  async generate(request: GenerationRequest): Promise<string | null> {
    const { settings, subjectId } = request;
    const prompt = composePrompt({
      persona: request.persona,
      settings,
      task: request.task,
      history: request.history,
      subjectIsTarget: subjectId !== null && settings.people.targets.includes(subjectId),
      subjectIsImmune: subjectId !== null && settings.people.immune.includes(subjectId),
      subjectNotes: request.subjectNotes,
    });

    const base = {
      chatId: request.chatId,
      kind: request.activityKind,
      userId: request.userId,
      subjectId,
    };

    try {
      const completion = await this.llm.complete({
        system: prompt.system,
        user: prompt.user,
        maxTokens: prompt.maxTokens,
        temperature: settings.model.temperature,
        model: settings.model.override || undefined,
        image: request.image,
      });
      const text = sanitizeCompletion(completion.text);
      this.activity.record({
        ...base,
        success: text.length > 0,
        model: completion.model,
        latencyMs: completion.latencyMs,
        usage: completion.usage,
        createdAt: this.now(),
      });
      this.notifier.reportGenerationSuccess();
      if (!text) this.logger.warn({ chatId: request.chatId, model: completion.model }, 'Model returned empty text');
      return text || null;
    } catch (error) {
      this.activity.record({
        ...base,
        success: false,
        model: settings.model.override || this.llm.defaultModel,
        latencyMs: null,
        createdAt: this.now(),
      });
      this.logger.error({ err: error, chatId: request.chatId, kind: request.activityKind }, 'Generation failed');
      await this.notifier.reportGenerationFailure(request.chat ?? null, error);
      return null;
    }
  }
}
