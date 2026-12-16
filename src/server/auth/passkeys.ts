import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type RegistrationResponseJSON,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
} from '@simplewebauthn/server';
import { decodeClientDataJSON } from '@simplewebauthn/server/helpers';
import type { Database } from 'bun:sqlite';
import { readState, writeState } from '../database';
import type { Credential, Options } from './types';
import type { createSessions } from './sessions';
import type { createOrigins } from './origins';
import type { createCeremonies } from './ceremonies';
import { AuthError, input, json, random } from './request';

const maxPasskeys = 20;
const algorithms = [-7, -257]; // ES256 and RS256, supported by browsers and Bun.

export function createPasskeys(
  db: Database,
  options: Options,
  sessionState: ReturnType<typeof createSessions>,
  originPolicy: ReturnType<typeof createOrigins>,
  ceremonyState: ReturnType<typeof createCeremonies>,
) {
  const {
    sessions,
    authorized,
    requireSession,
    checkPassword,
    rateLimit,
    sessionKey,
    newSession,
    cookie,
  } = sessionState;
  const { rpID, status, requirePasskeyOrigin, originAllowed } = originPolicy;
  const { begin, take } = ceremonyState;
  function ownerID() {
    let id = readState(db, 'passkey_user_id');
    if (!id) {
      id = random();
      writeState(db, 'passkey_user_id', id);
    }
    return id;
  }
  function checkCapacity() {
    if (
      db
        .query<{ count: number }, []>('SELECT COUNT(*) AS count FROM passkeys')
        .get()!.count >= maxPasskeys
    )
      throw new AuthError(
        'You can save up to 20 passkeys. Remove one before adding another.',
        409,
      );
  }
  function credentialResponse(body: Record<string, unknown>) {
    const response = body.response as
      RegistrationResponseJSON | AuthenticationResponseJSON;
    if (
      !response ||
      typeof response.id !== 'string' ||
      response.id.length > 2048 ||
      !/^[A-Za-z0-9_-]+$/.test(response.id) ||
      response.rawId !== response.id ||
      response.type !== 'public-key' ||
      typeof response.response?.clientDataJSON !== 'string'
    )
      throw new AuthError('Invalid passkey response.');
    const clientData = decodeClientDataJSON(response.response.clientDataJSON);
    if (clientData.crossOrigin || clientData.topOrigin)
      throw new AuthError('Open the archive directly to use passkeys.');
    return response;
  }
  async function handle(
    req: Request,
    client = 'default',
  ): Promise<Response | null> {
    const path = new URL(req.url).pathname;
    if (path !== '/api/passkeys' && !path.startsWith('/api/passkeys/'))
      return null;
    const authentication = path.startsWith('/api/passkeys/authenticate/');
    if (!authentication) {
      // Open local archives may inspect setup status, but never enroll implicitly.
      if (!authorized(req))
        throw new AuthError('Sign in to your archive.', 401);
      if (path === '/api/passkeys' && req.method === 'GET')
        return json({
          status: status(),
          passkeys: options.password
            ? db
                .query(
                  'SELECT id,name,rp_id,created_at,last_used_at FROM passkeys ORDER BY created_at,id',
                )
                .all()
            : [],
        });
      requireSession(req);
    }
    if (path === '/api/passkeys' && req.method === 'DELETE') {
      // Removal/recovery remains possible even if HTTPS is misconfigured.
      if (
        !originAllowed(req.headers.get('Origin')) ||
        !req.headers.has('Origin')
      )
        throw new AuthError('Cross-origin mutation rejected.', 403);
      const body = await input(req);
      checkPassword(body.password, { scope: 'owner', bounded: false });
      requireSession(req);
      if (typeof body.id !== 'string')
        throw new AuthError('Choose a passkey to remove.');
      const result = db.query('DELETE FROM passkeys WHERE id=?').run(body.id);
      if (!result.changes) throw new AuthError('Passkey not found.', 404);
      for (const [key, value] of sessions)
        if (value.credentialId === body.id) sessions.delete(key);
      return json({ removed: true });
    }
    if (req.method !== 'POST')
      throw new AuthError('Passkey route not found.', 404);
    const origin = requirePasskeyOrigin(req);
    if (path === '/api/passkeys/register/options') {
      const body = await input(req);
      checkPassword(body.password, { scope: 'owner', bounded: false });
      requireSession(req);
      if (
        typeof body.name !== 'string' ||
        !body.name.trim() ||
        body.name.trim().length > 80
      )
        throw new AuthError('Name your passkey using 1–80 characters.');
      checkCapacity();
      const userID = ownerID();
      const registration = await generateRegistrationOptions({
        rpName: 'Spoty Stats',
        rpID,
        userID: new Uint8Array(Buffer.from(userID, 'base64url')),
        userName: 'Your listening archive',
        userDisplayName: 'Spoty Stats',
        attestationType: 'none',
        supportedAlgorithmIDs: algorithms,
        timeout: 60000,
        authenticatorSelection: {
          residentKey: 'required',
          userVerification: 'required',
        },
        excludeCredentials: db
          .query<Credential, [string]>('SELECT * FROM passkeys WHERE rp_id=?')
          .all(rpID)
          .map((value) => ({
            id: value.id,
            transports: JSON.parse(
              value.transports,
            ) as AuthenticatorTransport[],
          })),
      });
      requireSession(req);
      return json(registration, 200, [
        begin(req, {
          kind: 'register',
          challenge: registration.challenge,
          origin,
          session: sessionKey(req),
          name: body.name.trim(),
        }),
      ]);
    }
    if (path === '/api/passkeys/register/verify') {
      rateLimit('register-verify', 20, 'session:' + sessionKey(req));
      const ceremony = take(req, 'register', origin);
      const response = credentialResponse(
        await input(req),
      ) as RegistrationResponseJSON;
      let result;
      try {
        result = await verifyRegistrationResponse({
          response,
          expectedChallenge: ceremony.challenge,
          expectedOrigin: ceremony.origin,
          expectedRPID: rpID,
          requireUserVerification: true,
          supportedAlgorithmIDs: algorithms,
        });
      } catch {
        throw new AuthError(
          'Could not verify this passkey. Try adding it again.',
        );
      }
      if (
        !result.verified ||
        result.registrationInfo.credential.id !== response.id
      )
        throw new AuthError('Could not verify this passkey.');
      requireSession(req);
      if (ceremony.expires <= Date.now())
        throw new AuthError('Passkey request expired. Try again.');
      const info = result.registrationInfo;
      db.transaction(() => {
        checkCapacity();
        if (
          db.query('SELECT 1 FROM passkeys WHERE id=?').get(info.credential.id)
        )
          throw new AuthError('This passkey is already registered.', 409);
        db.query('INSERT INTO passkeys VALUES (?,?,?,?,?,?,?,?,?,?,NULL)').run(
          info.credential.id,
          rpID,
          ownerID(),
          info.credential.publicKey,
          info.credential.counter,
          JSON.stringify(info.credential.transports || []),
          info.credentialDeviceType,
          Number(info.credentialBackedUp),
          ceremony.name!,
          new Date().toISOString(),
        );
      })();
      return json({ verified: true }, 200, [
        cookie('spoty_passkey_register', '', 0, true),
      ]);
    }
    if (path === '/api/passkeys/authenticate/options') {
      rateLimit('authenticate-options', 20, 'client:' + client);
      if (req.body) await input(req);
      const authentication = await generateAuthenticationOptions({
        rpID,
        userVerification: 'required',
        allowCredentials: [],
        timeout: 60000,
      });
      return json(authentication, 200, [
        begin(req, {
          kind: 'authenticate',
          origin,
          challenge: authentication.challenge,
          client,
        }),
      ]);
    }
    if (path === '/api/passkeys/authenticate/verify') {
      rateLimit('authenticate-verify', 20, 'client:' + client);
      const ceremony = take(req, 'authenticate', origin);
      const response = credentialResponse(
        await input(req),
      ) as AuthenticationResponseJSON;
      const saved = db
        .query<Credential, [string, string]>(
          'SELECT * FROM passkeys WHERE id=? AND rp_id=?',
        )
        .get(response.id, rpID);
      if (
        !saved ||
        response.response.userHandle !== saved.user_id ||
        saved.user_id !== readState(db, 'passkey_user_id')
      )
        throw new AuthError(
          'Passkey sign-in failed. Try again or use your archive password.',
          401,
        );
      let result;
      try {
        result = await verifyAuthenticationResponse({
          response,
          expectedChallenge: ceremony.challenge,
          expectedOrigin: ceremony.origin,
          expectedRPID: rpID,
          requireUserVerification: true,
          credential: {
            id: saved.id,
            publicKey: new Uint8Array(saved.public_key),
            counter: saved.counter,
          },
        });
      } catch {
        throw new AuthError(
          'Passkey sign-in failed. Try again or use your archive password.',
          401,
        );
      }
      if (
        !result.verified ||
        result.authenticationInfo.credentialDeviceType !== saved.device_type ||
        ceremony.expires <= Date.now()
      )
        throw new AuthError(
          'Passkey sign-in failed. Try again or use your archive password.',
          401,
        );
      // Compare-and-swap prevents stale concurrent verification from rolling back counters,
      // and prevents a credential removed during verification from granting a session.
      const changed = db
        .query(
          `UPDATE passkeys SET counter=?,backed_up=?,last_used_at=?
        WHERE id=? AND counter=? AND public_key=? AND created_at=?`,
        )
        .run(
          result.authenticationInfo.newCounter,
          Number(result.authenticationInfo.credentialBackedUp),
          new Date().toISOString(),
          saved.id,
          saved.counter,
          saved.public_key,
          saved.created_at,
        );
      if (!changed.changes)
        throw new AuthError('Passkey changed during sign-in. Try again.', 401);
      return json({ authenticated: true }, 200, [
        newSession(req, saved.id),
        cookie('spoty_passkey_authenticate', '', 0, true),
      ]);
    }
    throw new AuthError('Passkey route not found.', 404);
  }
  return { handle };
}
