export interface AuditEntry {
  id?: number;
  chatId: number | null;
  actorId: number;
  actorName: string;
  action: string;
  details: string | null;
  createdAt: number;
}

export interface AuditRepository {
  record(entry: AuditEntry): void;
  list(chatId: number | null, limit: number): AuditEntry[];
}
