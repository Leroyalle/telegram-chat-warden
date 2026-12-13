import { randomUUID } from 'node:crypto';
import type { Chat } from '../../domain/chat/chat.js';
import { BUILTIN_PERSONAS, DEFAULT_PERSONA_ID, findBuiltinPersona } from '../../domain/persona/builtin-personas.js';
import { type Persona, type PersonaDraft, personaDraftSchema } from '../../domain/persona/persona.js';
import type { PersonaRepository } from '../../domain/persona/persona.repository.js';
import { DomainError, ForbiddenError, NotFoundError } from '../../shared/errors.js';
import type { Actor } from './actor.js';
import type { AuditService } from './audit.service.js';

const MAX_CUSTOM_PER_SCOPE = 30;

export class PersonaService {
  constructor(
    private readonly personas: PersonaRepository,
    private readonly audit: AuditService,
  ) {}

  /** Built-in, global and chat-owned personas; pass null for the global scope only. */
  listAvailable(chatId: number | null): Persona[] {
    return [...BUILTIN_PERSONAS, ...this.personas.findAvailableFor(chatId)];
  }

  isAvailable(personaId: string, chatId: number): boolean {
    return this.find(personaId, chatId) !== null;
  }

  /** The persona the chat should speak with; falls back to the default if the chosen one was deleted. */
  resolveFor(chat: Chat): Persona {
    return this.resolve(chat.settings.personaId, chat.id);
  }

  resolve(personaId: string, chatId: number): Persona {
    return this.find(personaId, chatId) ?? findBuiltinPersona(DEFAULT_PERSONA_ID)!;
  }

  create(scopeChatId: number | null, raw: unknown, actor: Actor): Persona {
    const draft = personaDraftSchema.parse(raw);
    if (this.personas.findAvailableFor(scopeChatId).filter(p => p.chatId === scopeChatId).length >= MAX_CUSTOM_PER_SCOPE) {
      throw new DomainError(`Нельзя создать больше ${MAX_CUSTOM_PER_SCOPE} персон`, 'limit_reached');
    }
    const persona: Persona = { ...draft, id: `custom_${randomUUID()}`, chatId: scopeChatId, builtin: false };
    this.personas.save(persona);
    this.audit.log(actor, scopeChatId, 'persona.create', persona.name);
    return persona;
  }

  update(scopeChatId: number | null, id: string, raw: unknown, actor: Actor): Persona {
    const existing = this.requireOwned(scopeChatId, id);
    const draft: PersonaDraft = personaDraftSchema.parse(raw);
    const updated: Persona = { ...existing, ...draft };
    this.personas.save(updated);
    this.audit.log(actor, scopeChatId, 'persona.update', updated.name);
    return updated;
  }

  delete(scopeChatId: number | null, id: string, actor: Actor): void {
    const existing = this.requireOwned(scopeChatId, id);
    this.personas.delete(id);
    this.audit.log(actor, scopeChatId, 'persona.delete', existing.name);
  }

  private find(personaId: string, chatId: number): Persona | null {
    const builtin = findBuiltinPersona(personaId);
    if (builtin) return builtin;
    const custom = this.personas.findById(personaId);
    return custom && (custom.chatId === null || custom.chatId === chatId) ? custom : null;
  }

  private requireOwned(scopeChatId: number | null, id: string): Persona {
    if (findBuiltinPersona(id)) throw new ForbiddenError('Встроенные персоны нельзя изменять');
    const persona = this.personas.findById(id);
    if (!persona) throw new NotFoundError('Persona');
    if (persona.chatId !== scopeChatId) throw new ForbiddenError('Персона принадлежит другому чату');
    return persona;
  }
}
