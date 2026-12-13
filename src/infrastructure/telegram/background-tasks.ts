import type { Logger } from '../../shared/logger.js';

/**
 * Runs slow work (LLM calls) outside the update handler so polling isn't blocked,
 * while keeping track of it for graceful shutdown.
 */
export class BackgroundTasks {
  private readonly pending = new Set<Promise<unknown>>();

  constructor(private readonly logger: Logger) {}

  run(name: string, task: () => Promise<unknown>): void {
    const promise = task()
      .catch(error => this.logger.error({ err: error, task: name }, 'Background task failed'))
      .finally(() => this.pending.delete(promise));
    this.pending.add(promise);
  }

  async drain(timeoutMs: number): Promise<void> {
    if (this.pending.size === 0) return;
    this.logger.info({ pending: this.pending.size }, 'Waiting for background tasks');
    await Promise.race([
      Promise.allSettled([...this.pending]),
      new Promise(resolve => setTimeout(resolve, timeoutMs).unref()),
    ]);
  }
}
