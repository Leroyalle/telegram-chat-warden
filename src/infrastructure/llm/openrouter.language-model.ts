import { OpenRouter } from '@openrouter/sdk';
import type { TokenUsage } from '../../domain/activity/activity.js';
import type { Completion, CompletionRequest, LanguageModel } from '../../application/ports/language-model.port.js';
import type { Logger } from '../../shared/logger.js';
import type { OpenRouterPricing } from './openrouter-pricing.js';

export interface OpenRouterOptions {
  apiKey: string;
  model: string;
  fallbackModels: string[];
  /** Model used for requests with an image; images are unsupported when empty. */
  visionModel?: string;
  timeoutMs: number;
}

export class OpenRouterLanguageModel implements LanguageModel {
  private readonly client: OpenRouter;

  constructor(
    private readonly options: OpenRouterOptions,
    private readonly pricing: OpenRouterPricing,
    private readonly logger: Logger,
  ) {
    this.client = new OpenRouter({ apiKey: options.apiKey });
  }

  get defaultModel(): string {
    return this.options.model;
  }

  get supportsImages(): boolean {
    return !!this.options.visionModel;
  }

  /** Tries the requested model, then each fallback in order, returning the first non-empty answer. */
  async complete(request: CompletionRequest): Promise<Completion> {
    const models = request.image
      ? [this.options.visionModel ?? request.model ?? this.options.model]
      : [...new Set([request.model || this.options.model, ...this.options.fallbackModels])];
    let lastError: unknown;

    for (const model of models) {
      const startedAt = Date.now();
      try {
        const { text, usage } = await this.send(model, request);
        if (text.trim()) return { text, model, latencyMs: Date.now() - startedAt, usage };
        lastError = new Error(`Model ${model} returned an empty response`);
      } catch (error) {
        lastError = error;
      }
      this.logger.warn({ err: lastError, model }, 'LLM request failed, trying next model');
    }
    throw lastError ?? new Error('No models configured');
  }

  private async send(model: string, request: CompletionRequest): Promise<{ text: string; usage: TokenUsage | null }> {
    const userContent = request.image
      ? [
          { type: 'text' as const, text: request.user },
          {
            type: 'image_url' as const,
            imageUrl: { url: `data:${request.image.mimeType};base64,${request.image.base64}` },
          },
        ]
      : request.user;

    const response = await this.client.chat.send(
      {
        model,
        maxTokens: request.maxTokens,
        temperature: request.temperature,
        messages: [
          { role: 'system', content: request.system },
          { role: 'user', content: userContent },
        ],
      },
      { timeoutMs: this.options.timeoutMs },
    );

    const content = response.choices[0]?.message?.content;
    const text =
      typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content.map(part => ('text' in part && typeof part.text === 'string' ? part.text : '')).join('')
          : '';

    const usage = response.usage
      ? {
          promptTokens: response.usage.promptTokens,
          completionTokens: response.usage.completionTokens,
          costUsd: await this.pricing.costOf(model, response.usage.promptTokens, response.usage.completionTokens),
        }
      : null;
    return { text, usage };
  }
}
