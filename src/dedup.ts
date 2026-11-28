export class NotificationDedup {
  private readonly seen = new Map<string, number>();
  private readonly windowMs: number;

  constructor(windowMs = 5000) {
    this.windowMs = windowMs;
  }

  claim(key: string, now = Date.now()): boolean {
    const previous = this.seen.get(key);
    if (previous !== undefined && now - previous < this.windowMs) return false;
    this.seen.set(key, now);
    if (this.seen.size > 1000) {
      for (const [candidate, timestamp] of this.seen) {
        if (now - timestamp >= this.windowMs) this.seen.delete(candidate);
      }
    }
    return true;
  }
}
