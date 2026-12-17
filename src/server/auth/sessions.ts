import { timingSafeEqual } from 'node:crypto';
import type { Options, Session } from './types';
import { AuthError, digest, hash, random } from './request';

const sessionAge = 7 * 86400;
const defaultMaxRateLimitBuckets = 4096;
const defaultPasswordLimit = 10;

export interface PasswordCheckOptions {
  scope?: string;
  limit?: number;
  bounded?: boolean;
  globalScope?: string;
  globalLimit?: number;
}

export function createSessions(
  options: Options,
  secure: boolean,
  maxRateLimitBuckets = defaultMaxRateLimitBuckets,
) {
  const sessions = new Map<string, Session>();
  const attempts = new Map<string, number[]>();
  const fixedAttempts = new Map<string, number[]>();
  const cookie = (name: string, value: string, age: number, strict = false) =>
    `${name}=${value}; Path=/; HttpOnly; SameSite=${strict ? 'Strict' : 'Lax'}; Max-Age=${age}${secure ? '; Secure' : ''}`;
  function cookieValue(req: Request, name: string) {
    return (
      req.headers
        .get('Cookie')
        ?.split(';')
        .map((v) => v.trim())
        .find((v) => v.startsWith(name + '='))
        ?.slice(name.length + 1) || ''
    );
  }
  const sessionKey = (req: Request) => hash(cookieValue(req, 'spoty_session'));
  function session(req: Request) {
    const key = sessionKey(req);
    const value = sessions.get(key);
    if (value && value.expires > Date.now()) return value;
    sessions.delete(key);
    return null;
  }
  const authorized = (req: Request) => !options.password || !!session(req);
  function requireSession(req: Request) {
    if (!options.password || !session(req))
      throw new AuthError('Sign in with your archive password first.', 401);
  }
  function checkLimit(
    store: Map<string, number[]>,
    key: string,
    limit: number,
    cutoff: number,
  ) {
    const recent = (store.get(key) || []).filter((t) => t > cutoff);
    if (recent.length >= limit) {
      store.delete(key);
      store.set(key, recent);
      throw new AuthError('Too many login attempts. Wait one minute.', 429);
    }
    return recent;
  }
  function commitLimit(
    store: Map<string, number[]>,
    key: string,
    recent: number[],
    now: number,
    cutoff: number,
    bounded: boolean,
  ) {
    recent.push(now);
    store.delete(key);
    if (bounded && store.size >= maxRateLimitBuckets) {
      for (const [entryKey, times] of store) {
        if (!times.some((t) => t > cutoff)) store.delete(entryKey);
      }
      while (store.size >= maxRateLimitBuckets) {
        const oldest = store.keys().next().value;
        if (oldest === undefined) break;
        store.delete(oldest);
      }
    }
    store.set(key, recent);
  }
  function rateLimit(
    bucket: string,
    limit: number,
    scope = 'default',
    bounded = true,
  ) {
    const now = Date.now();
    const cutoff = now - 60000;
    const store = bounded ? attempts : fixedAttempts;
    const key = `${bucket}:${scope}`;
    const recent = checkLimit(store, key, limit, cutoff);
    commitLimit(store, key, recent, now, cutoff, bounded);
  }
  function checkPassword(
    value: unknown,
    scopeOrOptions: string | PasswordCheckOptions = 'default',
  ) {
    const config: PasswordCheckOptions =
      typeof scopeOrOptions === 'string'
        ? { scope: scopeOrOptions }
        : scopeOrOptions;
    const scope = config.scope ?? 'default';
    const limit = config.limit ?? defaultPasswordLimit;
    const bounded = config.bounded ?? true;
    const now = Date.now();
    const cutoff = now - 60000;
    const primaryStore = bounded ? attempts : fixedAttempts;
    const primaryKey = `password:${scope}`;
    const primaryRecent = checkLimit(primaryStore, primaryKey, limit, cutoff);
    let globalKey: string | undefined;
    let globalRecent: number[] | undefined;
    if (config.globalScope && config.globalLimit) {
      globalKey = `password-global:${config.globalScope}`;
      globalRecent = checkLimit(
        fixedAttempts,
        globalKey,
        config.globalLimit,
        cutoff,
      );
    }
    commitLimit(primaryStore, primaryKey, primaryRecent, now, cutoff, bounded);
    if (globalKey && globalRecent) {
      commitLimit(fixedAttempts, globalKey, globalRecent, now, cutoff, false);
    }
    if (
      typeof value !== 'string' ||
      value.length > 4096 ||
      (options.password &&
        !timingSafeEqual(digest(value), digest(options.password)))
    )
      throw new AuthError('Incorrect password.', 401, 'invalid_password');
  }
  function newSession(req: Request, credentialId?: string) {
    for (const [key, value] of sessions)
      if (value.expires <= Date.now()) sessions.delete(key);
    sessions.delete(sessionKey(req));
    if (sessions.size >= 256) sessions.delete(sessions.keys().next().value!);
    const token = random();
    sessions.set(hash(token), {
      expires: Date.now() + sessionAge * 1000,
      credentialId,
    });
    return cookie('spoty_session', token, sessionAge);
  }
  return {
    sessions,
    cookie,
    cookieValue,
    sessionKey,
    authorized,
    requireSession,
    rateLimit,
    checkPassword,
    newSession,
  };
}
