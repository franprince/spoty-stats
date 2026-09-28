import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { MemoryCache } from './analytics-cache/memory';

const compress = promisify(gzip);

export function acceptsGzip(header: string | null) {
  const encodings = new Map(
    (header || '')
      .toLowerCase()
      .split(',')
      .map((part) => {
        const [name, ...parameters] = part.trim().split(';');
        const weight = parameters
          .map((p) => p.trim())
          .find((p) => p.startsWith('q='));
        const q = weight ? Number(weight.slice(2)) : 1;
        return [name.trim(), Number.isFinite(q) && q >= 0 && q <= 1 ? q : 0];
      }),
  );
  return (encodings.get('gzip') ?? encodings.get('*') ?? 0) > 0;
}

/** Compress off the HTTP thread; retain only bounded encoded representations. */
export function createGzipCache() {
  const cache = new MemoryCache<Uint8Array>(8 * 1024 * 1024, 32);
  const pending = new Map<string, Promise<Uint8Array | undefined>>();
  let pendingBytes = 0;
  let closed = false;
  return {
    async get(key: string, bytes: Uint8Array): Promise<Uint8Array | undefined> {
      if (closed || bytes.byteLength < 1024) return;
      const cached = cache.get(key);
      if (cached) return cached;
      const existing = pending.get(key);
      if (existing) return existing;
      if (
        pending.size >= 2 ||
        pendingBytes + bytes.byteLength > 32 * 1024 * 1024
      )
        return;
      pendingBytes += bytes.byteLength;
      const work = compress(bytes, { level: 4 })
        .then((result) => {
          if (result.byteLength >= bytes.byteLength) return;
          if (!closed) cache.set(key, result, result.byteLength);
          return result;
        })
        .catch(() => undefined)
        .finally(() => {
          pending.delete(key);
          pendingBytes -= bytes.byteLength;
        });
      pending.set(key, work);
      return work;
    },
    close() {
      closed = true;
      cache.clear();
    },
  };
}
