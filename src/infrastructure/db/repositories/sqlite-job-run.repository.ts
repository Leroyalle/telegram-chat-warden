import type { DatabaseSync } from 'node:sqlite';
import type { JobRunRepository } from '../../../domain/jobs/job-runs.js';

export class SqliteJobRunRepository implements JobRunRepository {
  constructor(private readonly db: DatabaseSync) {}

  claim(chatId: number, job: string, runKey: string, at: number, payload?: string): boolean {
    const result = this.db
      .prepare('INSERT OR IGNORE INTO job_runs (chat_id, job, run_key, payload, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(chatId, job, runKey, payload ?? null, at);
    return Number(result.changes) === 1;
  }

  find(chatId: number, job: string, runKey: string) {
    const row = this.db
      .prepare('SELECT payload, created_at FROM job_runs WHERE chat_id = ? AND job = ? AND run_key = ?')
      .get(chatId, job, runKey) as { payload: string | null; created_at: number } | undefined;
    return row ? { payload: row.payload, createdAt: row.created_at } : null;
  }

  setPayload(chatId: number, job: string, runKey: string, payload: string): void {
    this.db.prepare('UPDATE job_runs SET payload = ? WHERE chat_id = ? AND job = ? AND run_key = ?').run(payload, chatId, job, runKey);
  }

  release(chatId: number, job: string, runKey: string): void {
    this.db.prepare('DELETE FROM job_runs WHERE chat_id = ? AND job = ? AND run_key = ?').run(chatId, job, runKey);
  }

  purgeOlderThan(before: number): void {
    this.db.prepare('DELETE FROM job_runs WHERE created_at < ?').run(before);
  }
}
