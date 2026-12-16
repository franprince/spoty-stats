import type { Database } from 'bun:sqlite';
import type { Options } from './auth/types';
import { input, json } from './auth/request';
import { createClientKeyResolver } from './auth/client';
import { createSessions } from './auth/sessions';
import { readPreferences } from './preferences';
import { createOrigins } from './auth/origins';
import { createCeremonies } from './auth/ceremonies';
import { createPasskeys } from './auth/passkeys';

export { AuthError } from './auth/request';

export function createAuth(db: Database, options: Options) {
  const resolveClientKey = createClientKeyResolver(options);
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
    sessionKey,
    authorized,
    checkPassword,
    newSession,
  } = sessionState;
  const { clearForLogout } = ceremonyState;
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
  async function handle(
    req: Request,
    clientIp?: string,
  ): Promise<Response | null> {
    const path = new URL(req.url).pathname;
    if (path === '/api/session' && req.method === 'GET') {
      return json(sessionStatus(req));
    }
    const client = resolveClientKey(req, clientIp);
    if (path === '/api/session' && req.method === 'POST') {
      // Preserve the existing CLI/password endpoint's JSON-without-a-header contract.
      checkPassword((await input(req, false)).password, {
        scope: 'client:' + client,
        globalScope: 'unauthenticated',
        globalLimit: 60,
      });
      return json({ authenticated: true }, 200, [newSession(req)]);
    }
    if (path === '/api/session' && req.method === 'DELETE') {
      sessions.delete(sessionKey(req));
      clearForLogout(req);
      return json({ authenticated: false }, 200, [
        cookie('spoty_session', '', 0),
        cookie('spoty_passkey_register', '', 0, true),
        cookie('spoty_passkey_authenticate', '', 0, true),
      ]);
    }
    return passkeys.handle(req, client);
  }
  return { handle, authorized, sessionStatus, originAllowed };
}
