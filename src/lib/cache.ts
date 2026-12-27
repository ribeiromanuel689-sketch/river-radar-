interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class MemoryTtlCache {
  private store = new Map<string, CacheEntry<unknown>>();
  private maxEntries = 200;

  get<T>(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs: number): T {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
    return value;
  }

  invalidatePrefix(prefix: string): void {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }

  clear(): void {
    this.store.clear();
  }
}

export const appCache = new MemoryTtlCache();

export function invalidateOpportunityCaches(): void {
  appCache.invalidatePrefix('opps:');
  appCache.invalidatePrefix('sources:');
}

export function invalidateReferenceCaches(): void {
  appCache.invalidatePrefix('sources:');
  appCache.invalidatePrefix('media:');
  appCache.invalidatePrefix('categories:');
}

export function invalidateAllPublicCaches(): void {
  appCache.clear();
}
