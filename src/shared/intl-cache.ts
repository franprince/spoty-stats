const MAX_FORMATTER_CACHE_SIZE = 32;

/**
 * Bounded FIFO cache for dynamic Intl formatter instances (for example,
 * keyed by IANA timezone or locale). Failed constructions throw without
 * caching an entry.
 */
export function createFormatterCache<K, V>(
  create: (key: K) => V,
  maxSize = MAX_FORMATTER_CACHE_SIZE,
) {
  const cache = new Map<K, V>();
  return {
    get(key: K): V {
      const cached = cache.get(key);
      if (cached !== undefined) return cached;
      const value = create(key);
      if (cache.size >= maxSize) {
        const oldest = cache.keys().next();
        if (!oldest.done) cache.delete(oldest.value);
      }
      cache.set(key, value);
      return value;
    },
    clear() {
      cache.clear();
    },
    get size() {
      return cache.size;
    },
  };
}
