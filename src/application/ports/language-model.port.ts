import type { TokenUsage } from '../../domain/activity/activity.js';

export interface ImageInput {
  mimeType: string;
  base64: string;
}

export interface CompletionRequest {
  system: string;
  user: string;
  maxTokens: number;
  temperature: number;
  /** Overrides the default model for this request. */
  model?: string;
  /** Attached picture; routed to the vision model when one is configured. */
  image?: ImageInput;
}

export interface Completion {
  text: string;
  model: string;
  latencyMs: number;
  usage: TokenUsage | null;
}

export interface LanguageModel {
  readonly defaultModel: string;
  /** Whether requests with an image attached can be served. */
  readonly supportsImages: boolean;
  complete(request: CompletionRequest): Promise<Completion>;
}
