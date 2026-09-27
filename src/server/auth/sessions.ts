import { timingSafeEqual } from 'node:crypto';
import type { Options, Session } from './types';
import { AuthError, digest, hash, random } from './request';

const sessionAge = 7 * 86400;

export function createSessions(options: Options, secure: boolean) {
  const sessions = new Map<string, Session>();
  const attempts = new Map<string, number[]>();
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
  function rateLimit(bucket: string, limit: number) {
    const recent = (attempts.get(bucket) || []).filter(
      (t) => t > Date.now() - 60000,
    );
    if (recent.length >= limit)
      throw new AuthError('Too many login attempts. Wait one minute.', 429);
    recent.push(Date.now());
    attempts.set(bucket, recent);
  }
  function checkPassword(value: unknown) {
    rateLimit('password', 10);
    if (
      typeof value !== 'string' ||
      value.length > 4096 ||
      (options.password &&
        !timingSafeEqual(digest(value), digest(options.password)))
    )
      throw new AuthError('Incorrect password.', 401);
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
