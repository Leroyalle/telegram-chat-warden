import type { Persona } from './persona.js';

export interface PersonaRepository {
  findById(id: string): Persona | null;
  /** Global custom personas plus the ones owned by the given chat. */
  findAvailableFor(chatId: number | null): Persona[];
  save(persona: Persona): void;
  delete(id: string): void;
}
