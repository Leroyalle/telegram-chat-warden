import { leaveHatePersonPrompt } from '../constants/prompts.constant.js';
import { Prompt } from '../types/prompt.type.js';

export function addNameToHatePersonPrompt(name: string | undefined): Prompt {
  if (!name) return leaveHatePersonPrompt;
  return {
    system: leaveHatePersonPrompt.system.replace('{{name}}', name),
    user: leaveHatePersonPrompt.user,
  };
}
