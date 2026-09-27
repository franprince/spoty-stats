import type { Ceremony } from './types';
import type { createSessions } from './sessions';
import { AuthError, hash, random } from './request';

const lifetime = 5 * 60000;

export function createCeremonies(sessions: ReturnType<typeof createSessions>) {
  const { cookie, cookieValue, sessionKey } = sessions;
  const ceremonies = new Map<string, Ceremony>();
  function begin(req: Request, ceremony: Omit<Ceremony, 'expires'>) {
    for (const [key, value] of ceremonies)
      if (value.expires <= Date.now()) ceremonies.delete(key);
    const name = 'spoty_passkey_' + ceremony.kind;
    ceremonies.delete(hash(cookieValue(req, name)));
    if (ceremonies.size >= 128)
      throw new AuthError('Please retry in a few minutes.', 429);
    const token = random();
    ceremonies.set(hash(token), {
      ...ceremony,
      expires: Date.now() + lifetime,
    });
    return cookie(name, token, lifetime / 1000, true);
  }
  function take(req: Request, kind: Ceremony['kind'], origin: string) {
    const key = hash(cookieValue(req, 'spoty_passkey_' + kind));
    const value = ceremonies.get(key);
    ceremonies.delete(key); // Consume before parsing or any asynchronous verification.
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
  return { ceremonies, begin, take };
}
