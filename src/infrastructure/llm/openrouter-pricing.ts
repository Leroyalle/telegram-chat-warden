import type { Logger } from '../../shared/logger.js';
import { HOUR } from '../../shared/time.js';

interface ModelPrice {
  /** USD per token. */
  prompt: number;
  completion: number;
}

const MODELS_URL = 'https://openrouter.ai/api/v1/models';
const REFRESH_MS = 6 * HOUR;

/**
 * Model prices from OpenRouter's public catalogue, used to turn token usage into dollars.
 * The SDK doesn't expose the per-request cost, so we compute it ourselves.
 */
export class OpenRouterPricing {
  private prices = new Map<string, ModelPrice>();
  private loadedAt = 0;
  private loading: Promise<void> | null = null;

  constructor(
    private readonly logger: Logger,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async costOf(model: string, promptTokens: number, completionTokens: number): Promise<number | null> {
    await this.refreshIfStale();
    const price = this.prices.get(model) ?? this.prices.get(model.replace(/:.*$/, ''));
    if (!price) return model.endsWith(':free') ? 0 : null;
    return promptTokens * price.prompt + completionTokens * price.completion;
  }

  private async refreshIfStale(): Promise<void> {
    if (Date.now() - this.loadedAt < REFRESH_MS) return;
    this.loading ??= this.load().finally(() => (this.loading = null));
    await this.loading;
  }

  private async load(): Promise<void> {
    try {
      const response = await this.fetchImpl(MODELS_URL, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = (await response.json()) as { data?: { id: string; pricing?: { prompt?: string; completion?: string } }[] };
      const prices = new Map<string, ModelPrice>();
      for (const model of body.data ?? []) {
        const prompt = Number(model.pricing?.prompt);
        const completion = Number(model.pricing?.completion);
        if (Number.isFinite(prompt) && Number.isFinite(completion)) prices.set(model.id, { prompt, completion });
      }
      this.prices = prices;
      this.loadedAt = Date.now();
    } catch (error) {
      // Retry in a few minutes rather than hammering the endpoint on every request.
      this.loadedAt = Date.now() - REFRESH_MS + 5 * 60_000;
      this.logger.warn({ err: error }, 'Failed to load OpenRouter model prices');
    }
  }
}
