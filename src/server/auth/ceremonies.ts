import type { Ceremony } from './types';
import type { createSessions } from './sessions';
import { AuthError, hash, random } from './request';

const lifetime = 5 * 60000;
const maxRegisterCeremonies = 64;
const maxAuthenticateCeremonies = 128;
const maxAuthenticatePerClient = 16;

export function createCeremonies(sessions: ReturnType<typeof createSessions>) {
  const { cookie, cookieValue, sessionKey } = sessions;
  const pools: Record<Ceremony['kind'], Map<string, Ceremony>> = {
    register: new Map(),
    authenticate: new Map(),
  };
  function begin(req: Request, ceremony: Omit<Ceremony, 'expires'>) {
    const now = Date.now();
    const pool = pools[ceremony.kind];
    for (const [key, value] of pool) if (value.expires <= now) pool.delete(key);
    const name = 'spoty_passkey_' + ceremony.kind;
    pool.delete(hash(cookieValue(req, name)));
    if (ceremony.kind === 'authenticate') {
      const client = ceremony.client ?? 'default';
      let clientCount = 0;
      let oldestClientKey: string | undefined;
      for (const [key, value] of pool) {
        if ((value.client ?? 'default') === client) {
          if (oldestClientKey === undefined) oldestClientKey = key;
          clientCount++;
        }
      }
      if (clientCount >= maxAuthenticatePerClient && oldestClientKey) {
        pool.delete(oldestClientKey);
      }
      while (pool.size >= maxAuthenticateCeremonies) {
        const oldest = pool.keys().next().value;
        if (oldest === undefined) break;
        pool.delete(oldest);
      }
    } else {
      while (pool.size >= maxRegisterCeremonies) {
        const oldest = pool.keys().next().value;
        if (oldest === undefined) break;
        pool.delete(oldest);
      }
    }
    const token = random();
    pool.set(hash(token), {
      ...ceremony,
      expires: now + lifetime,
    });
    return cookie(name, token, lifetime / 1000, true);
  }
  function take(req: Request, kind: Ceremony['kind'], origin: string) {
    const pool = pools[kind];
    const key = hash(cookieValue(req, 'spoty_passkey_' + kind));
    const value = pool.get(key);
    pool.delete(key); // Consume before parsing or any asynchronous verification.
    if (
      !value ||
      value.kind !== kind ||
      value.expires <= Date.now() ||
      value.origin !== origin ||
      (kind === 'register' && value.session !== sessionKey(req))
    )
      throw new AuthError(
        'Passkey request expired or was already used. Try again.',
      );
    return value;
  }
  function clearForLogout(req: Request) {
    const key = sessionKey(req);
    for (const [ceremonyKey, value] of pools.register)
      if (value.session === key) pools.register.delete(ceremonyKey);
    pools.authenticate.delete(
      hash(cookieValue(req, 'spoty_passkey_authenticate')),
    );
  }
  return { begin, take, clearForLogout };
}
