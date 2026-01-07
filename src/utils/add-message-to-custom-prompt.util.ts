import {
  baseCustomBrawlSystemPrompt,
  baseCustomSystemPrompt,
  brawlStarsDiscussionPrompt,
} from '../constants/prompts.constant.js';
import { Prompt } from '../types/prompt.type.js';

export function addMessageToCustomPrompt(message: string): Prompt {
  return {
    system: brawlStarsDiscussionPrompt.system,
    user: `Сообщение оппонента:${message}`,
  };
}
