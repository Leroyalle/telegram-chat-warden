/** Non-blocking per-key mutex: a second caller is told the key is busy instead of queueing. */
export class KeyedLock<K> {
  private readonly held = new Set<K>();

  async runExclusive<T>(key: K, task: () => Promise<T>): Promise<T | undefined> {
    if (this.held.has(key)) return undefined;
    this.held.add(key);
    try {
      return await task();
    } finally {
      this.held.delete(key);
    }
  }
}
