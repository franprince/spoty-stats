import type { Database } from 'bun:sqlite';
import type { Options } from './auth/types';
import { hash, input, json } from './auth/request';
import { createSessions } from './auth/sessions';
import { readPreferences } from './preferences';
import { createOrigins } from './auth/origins';
import { createCeremonies } from './auth/ceremonies';
import { createPasskeys } from './auth/passkeys';

export { AuthError } from './auth/request';

export function createAuth(db: Database, options: Options) {
  const origins = createOrigins(db, options);
  const sessionState = createSessions(options, origins.secure);
  const ceremonyState = createCeremonies(sessionState);
  const passkeys = createPasskeys(
    db,
    options,
    sessionState,
    origins,
    ceremonyState,
  );
  const {
    sessions,
    cookie,
    cookieValue,
    sessionKey,
    authorized,
    checkPassword,
    newSession,
  } = sessionState;
  const { ceremonies } = ceremonyState;
  const { status, originAllowed } = origins;
  function sessionStatus(req: Request) {
    const authenticated = authorized(req);
    return {
      authenticated,
      ...(authenticated && { preferences: readPreferences(db) }),
      password_required: !!options.password,
      passkeys: status(),
    };
  }
  async function handle(req: Request): Promise<Response | null> {
    const path = new URL(req.url).pathname;
    if (path === '/api/session' && req.method === 'GET') {
      return json(sessionStatus(req));
    }
    if (path === '/api/session' && req.method === 'POST') {
      // Preserve the existing CLI/password endpoint's JSON-without-a-header contract.
      checkPassword((await input(req, false)).password);
      return json({ authenticated: true }, 200, [newSession(req)]);
    }
    if (path === '/api/session' && req.method === 'DELETE') {
      sessions.delete(sessionKey(req));
      for (const [key, value] of ceremonies)
        if (value.session === sessionKey(req)) ceremonies.delete(key);
      ceremonies.delete(hash(cookieValue(req, 'spoty_passkey_authenticate')));
      return json({ authenticated: false }, 200, [
        cookie('spoty_session', '', 0),
        cookie('spoty_passkey_register', '', 0, true),
        cookie('spoty_passkey_authenticate', '', 0, true),
      ]);
    }
    return passkeys.handle(req);
  }
  return { handle, authorized, sessionStatus, originAllowed };
}
