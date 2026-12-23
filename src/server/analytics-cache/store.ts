import { RedisClient } from 'bun';
import { MemoryCache } from './memory';

export interface ResultStore {
  get(key: string): Promise<Uint8Array | null>;
  set(key: string, bytes: Uint8Array): Promise<boolean>;
  close(): void;
  diagnostics?(): unknown;
}
export const MAX_RESULT_BYTES = 16 * 1024 * 1024;
const MAX_PENDING_COMMANDS = 8;
const MAX_PENDING_BYTES = 32 * 1024 * 1024;
const UNSUPPORTED_COMMAND = Symbol('unsupported');

function isUnsupportedCommandError(error: unknown) {
  return (
    error instanceof Error && /\bNOPERM\b|unknown command/i.test(error.message)
  );
}

/** Optional Redis storage. Every failure degrades to a small, bounded local cache. */
export function createResultStore(
  options: {
    url?: string;
    timeoutMs?: number;
    cooldownMs?: number;
    ttlSeconds?: number;
    memoryBytes?: number;
  } = {},
) {
  const timeoutMs = options.timeoutMs ?? 200;
  const cooldownMs = options.cooldownMs ?? 5000;
  const ttl = options.ttlSeconds ?? 7 * 24 * 60 * 60;
  const memory = new MemoryCache<Uint8Array>(
    options.memoryBytes ?? MAX_RESULT_BYTES,
    32,
  );
  let client: RedisClient | undefined;
  let connecting: Promise<void> | undefined;
  let retryAt = 0;
  let pending = 0;
  let pendingBytes = 0;
  let strlenSupported = true;
  let closed = false;
  const stats = {
    redisHits: 0,
    memoryHits: 0,
    misses: 0,
    failures: 0,
    bypasses: 0,
    writes: 0,
  };
  if (options.url) {
    let url: URL;
    try {
      url = new URL(options.url);
    } catch {
      throw new Error('REDIS_URL is invalid.');
    }
    if (!['redis:', 'rediss:'].includes(url.protocol))
      throw new Error('REDIS_URL must use redis:// or rediss://.');
  }
  function retire(current: RedisClient) {
    if (client !== current) return;
    client = undefined;
    connecting = undefined;
    retryAt = Date.now() + cooldownMs;
    current.close();
  }
  async function run<T>(
    bytes: number,
    operation: (connection: RedisClient) => Promise<T>,
    stepTimeoutMs = timeoutMs,
  ): Promise<T | null> {
    if (
      closed ||
      !options.url ||
      Date.now() < retryAt ||
      (retryAt > 0 && pending > 0)
    )
      return null;
    if (
      pending >= MAX_PENDING_COMMANDS ||
      pendingBytes + bytes > MAX_PENDING_BYTES ||
      (bytes === 0 && pendingBytes >= MAX_PENDING_BYTES)
    ) {
      stats.bypasses++;
      return null;
    }
    if (stepTimeoutMs <= 0) {
      stats.failures++;
      if (client) retire(client);
      else retryAt = Date.now() + cooldownMs;
      return null;
    }
    let current: RedisClient | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    pending++;
    pendingBytes += bytes;
    try {
      if (!client) {
        client = new RedisClient(options.url, {
          connectionTimeout: stepTimeoutMs,
          enableOfflineQueue: false,
          autoReconnect: false,
          maxRetries: 0,
        });
        connecting = client.connect();
      }
      current = client;
      const connection = current;
      const result = await Promise.race([
        (async () => {
          await connecting;
          return operation(connection);
        })(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Cache deadline exceeded.')),
            stepTimeoutMs,
          );
        }),
      ]);
      if (client === current) retryAt = 0;
      return result;
    } catch {
      stats.failures++;
      if (current) retire(current);
      else retryAt = Date.now() + cooldownMs;
      return null;
    } finally {
      clearTimeout(timer);
      pending--;
      pendingBytes -= bytes;
    }
  }
  return {
    stats,
    memory,
    diagnostics() {
      return {
        ...stats,
        backend: options.url ? 'redis' : 'memory',
        connected: client?.connected ?? false,
        pending_commands: pending,
        reserved_bytes: pendingBytes,
        memory_bytes: memory.bytes,
        memory_entries: memory.size,
        memory_evictions: memory.evictions,
      };
    },
    async get(key: string) {
      if (closed) return null;
      const local = memory.get(key);
      if (local) {
        stats.memoryHits++;
        return local;
      }
      const deadline = Date.now() + timeoutMs;
      let reservation = MAX_RESULT_BYTES;
      if (strlenSupported) {
        const size = await run(
          0,
          async (connection) => {
            try {
              return await connection.strlen(key);
            } catch (error) {
              if (isUnsupportedCommandError(error)) {
                strlenSupported = false;
                return UNSUPPORTED_COMMAND;
              }
              throw error;
            }
          },
          timeoutMs,
        );
        if (size === null) {
          stats.misses++;
          return null;
        }
        if (size !== UNSUPPORTED_COMMAND) {
          if (size <= 0 || size > MAX_RESULT_BYTES) {
            stats.misses++;
            return null;
          }
          reservation = size;
        }
      }
      const value = await run(
        reservation,
        (connection) => connection.getBuffer(key),
        deadline - Date.now(),
      );
      if (value && value.byteLength <= MAX_RESULT_BYTES) {
        stats.redisHits++;
        return value;
      }
      stats.misses++;
      return null;
    },
    async set(key: string, bytes: Uint8Array) {
      if (closed || bytes.byteLength > MAX_RESULT_BYTES) {
        stats.bypasses++;
        return false;
      }
      const saved = await run(bytes.byteLength, (connection) =>
        connection.set(key, bytes, 'EX', ttl),
      );
      if (closed) return false;
      stats.writes++;
      if (saved === 'OK') {
        memory.delete(key);
        return true;
      }
      return memory.set(key, bytes, bytes.byteLength, ttl * 1000);
    },
    close() {
      closed = true;
      client?.close();
      client = undefined;
      connecting = undefined;
      memory.clear();
    },
  } satisfies ResultStore & { stats: typeof stats; memory: typeof memory };
}
