import { z } from 'zod';

export const personaDraftSchema = z.object({
  name: z.string().trim().min(1).max(60),
  emoji: z.string().trim().max(8).default('🎭'),
  description: z.string().trim().max(200).default(''),
  prompt: z.string().trim().min(10).max(3000),
});

export type PersonaDraft = z.infer<typeof personaDraftSchema>;

export interface Persona extends PersonaDraft {
  id: string;
  /** null for built-in and global personas, otherwise the owning chat. */
  chatId: number | null;
  builtin: boolean;
}
