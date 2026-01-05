import { OpenRouter } from '@openrouter/sdk';
import { Prompt } from '../constants/prompts/math-hate.constant.js';

export async function sendPrompt(openrouter: OpenRouter, prompt: Prompt): Promise<string> {
  const response = await openrouter.chat.send({
    model: 'xiaomi/mimo-v2-flash:free',
    messages: [
      {
        role: 'system',
        content: prompt.system,
      },
      {
        role: 'user',
        content: prompt.user,
      },
    ],
  });
  const text = response.choices[0]?.message?.content;
  if (!text || typeof text !== 'string') return '';
  return text;
}
