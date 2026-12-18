import { brotliCompress, constants, gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { MemoryCache } from './analytics-cache/memory';

const compress = promisify(gzip);
const brotli = promisify(brotliCompress);

export { acceptsBrotli, acceptsGzip } from './accept-encoding';

export const createGzipCache = () =>
  createCompressionCache((bytes) => compress(bytes, { level: 4 }));
/**
 * Quality 5 costs about what gzip does and is ~15% smaller on the built app.
 * Higher qualities take up to 50 times longer, and a hashed asset is mostly
 * downloaded once, right after the restart that emptied this cache.
 */
export const createBrotliCache = () =>
  createCompressionCache((bytes) =>
    brotli(bytes, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 5,
        [constants.BROTLI_PARAM_SIZE_HINT]: bytes.byteLength,
      },
    }),
  );

export type CompressionSource =
  | Uint8Array
  | {
      readonly size: number;
      readonly load: () => Promise<Uint8Array>;
    };

/** Compress off the HTTP thread; retain only bounded encoded representations. */
function createCompressionCache(
  encode: (bytes: Uint8Array) => Promise<Uint8Array>,
) {
  const cache = new MemoryCache<Uint8Array>(8 * 1024 * 1024, 32);
  const pending = new Map<string, Promise<Uint8Array | undefined>>();
  let pendingBytes = 0;
  let closed = false;
  return {
    async get(
      key: string,
      source: CompressionSource,
    ): Promise<Uint8Array | undefined> {
      const size =
        source instanceof Uint8Array ? source.byteLength : source.size;
      if (closed || !(size >= 1024)) return;
      const cached = cache.get(key);
      if (cached) return cached;
      const existing = pending.get(key);
      if (existing) return existing;
      if (pending.size >= 2 || pendingBytes + size > 32 * 1024 * 1024) return;
      pendingBytes += size;
      const work = (
        source instanceof Uint8Array
          ? encode(source).then((result) => ({ bytes: source, result }))
          : Promise.resolve()
              .then(() => source.load())
              .then(async (bytes) => {
                if (closed || bytes.byteLength < 1024) return;
                return { bytes, result: await encode(bytes) };
              })
      )
        .then((encoded) => {
          if (!encoded || encoded.result.byteLength >= encoded.bytes.byteLength)
            return;
          if (!closed)
            cache.set(key, encoded.result, encoded.result.byteLength);
          return encoded.result;
        })
        .catch(() => undefined)
        .finally(() => {
          pending.delete(key);
          pendingBytes -= size;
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
