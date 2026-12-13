import type { AuditEntry, AuditRepository } from '../../domain/audit/audit.js';
import type { Actor } from './actor.js';

export class AuditService {
  constructor(
    private readonly audit: AuditRepository,
    private readonly now: () => number,
  ) {}

  log(actor: Actor, chatId: number | null, action: string, details?: string): void {
    this.audit.record({
      chatId,
      actorId: actor.id,
      actorName: actor.name,
      action,
      details: details ?? null,
      createdAt: this.now(),
    });
  }

  list(chatId: number | null, limit = 100): AuditEntry[] {
    return this.audit.list(chatId, limit);
  }
}
