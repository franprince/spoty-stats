/** Byte-weighted LRU. Callers account for retained payloads, not total process RSS. */
export class MemoryCache<T> {
  private entries = new Map<
    string,
    { value: T; bytes: number; expires: number }
  >();
  bytes = 0;
  evictions = 0;
  readonly maxBytes: number;
  readonly maxEntries: number;
  private now: () => number;
  constructor(maxBytes: number, maxEntries: number, now = Date.now) {
    this.maxBytes = maxBytes;
    this.maxEntries = maxEntries;
    this.now = now;
  }
  get size() {
    return this.entries.size;
  }
  get(key: string): T | undefined {
    const item = this.entries.get(key);
    if (!item) return;
    this.entries.delete(key);
    if (item.expires <= this.now()) {
      this.bytes -= item.bytes;
      return;
    }
    this.entries.set(key, item);
    return item.value;
  }
  delete(key: string) {
    const item = this.entries.get(key);
    if (item) this.bytes -= item.bytes;
    this.entries.delete(key);
  }
  set(key: string, value: T, bytes: number, ttlMs = Infinity) {
    this.delete(key);
    if (bytes > this.maxBytes || this.maxEntries < 1) return false;
    while (
      this.entries.size >= this.maxEntries ||
      this.bytes + bytes > this.maxBytes
    ) {
      this.delete(this.entries.keys().next().value!);
      this.evictions++;
    }
    this.entries.set(key, { value, bytes, expires: this.now() + ttlMs });
    this.bytes += bytes;
    return true;
  }
  clear() {
    this.entries.clear();
    this.bytes = 0;
  }
}
