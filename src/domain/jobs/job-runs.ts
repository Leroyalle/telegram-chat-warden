/**
 * Persistent "did this already happen" ledger: scheduled posts, clown of the day,
 * notification throttling. Claiming is atomic, so a job runs once even across restarts.
 */
export interface JobRunRepository {
  /** Returns true if this call claimed the key (i.e. it wasn't claimed before). */
  claim(chatId: number, job: string, runKey: string, at: number, payload?: string): boolean;
  find(chatId: number, job: string, runKey: string): { payload: string | null; createdAt: number } | null;
  setPayload(chatId: number, job: string, runKey: string, payload: string): void;
  release(chatId: number, job: string, runKey: string): void;
  purgeOlderThan(before: number): void;
}

/** Use for jobs and throttles that are not tied to a chat. */
export const GLOBAL_SCOPE = 0;
