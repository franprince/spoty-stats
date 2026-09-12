import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { Database } from 'bun:sqlite';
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
import { readState, writeState } from './database';
import type { PasskeyStatus, SavedPasskey } from '../shared/auth';

interface Options {
  password?: string;
  publicUrl: string;
}
interface Credential extends SavedPasskey {
  user_id: string;
  public_key: Uint8Array;
  counter: number;
  transports: string;
  device_type: string;
  backed_up: number;
}
interface Session {
  expires: number;
  credentialId?: string;
}
interface Ceremony {
  kind: 'register' | 'authenticate';
  challenge: string;
  origin: string;
  expires: number;
  session?: string;
  name?: string;
}
const lifetime = 5 * 60000;
const sessionAge = 7 * 86400;
const maxPasskeys = 20;
const algorithms = [-7, -257]; // ES256 and RS256, supported by browsers and Bun.
const digest = (value: string) => createHash('sha256').update(value).digest();
const hash = (value: string) => digest(value).toString('hex');
const random = () => randomBytes(32).toString('base64url');
const json = (body: unknown, status = 200, cookies: string[] = []) => {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(JSON.stringify(body), { status, headers });
};
export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

// Auth bodies are small even though history uploads can be hundreds of MiB.
async function input(
  req: Request,
  requireJson = true,
): Promise<Record<string, unknown>> {
  if (
    requireJson &&
    req.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json'
  )
    throw new AuthError('Send an application/json request.', 415);
  const reader = req.body?.getReader();
  if (!reader) throw new AuthError('A request body is required.');
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 65536) {
        await reader.cancel();
        throw new AuthError('Authentication request is too large.', 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AuthError('Invalid authentication request.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new AuthError('Invalid authentication request.');
  return body as Record<string, unknown>;
}

export function createAuth(db: Database, options: Options) {
  const expected = new URL(options.publicUrl);
  const secure = expected.protocol === 'https:';
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(expected.hostname);
  // WebAuthn RP IDs cannot be IP addresses. Use the explicit localhost alias.
  const rpID = local ? 'localhost' : expected.hostname;
  const passkeyOrigin = new URL(expected.origin);
  if (local) passkeyOrigin.hostname = 'localhost';
  const passkeyOrigins = new Set([passkeyOrigin.origin]);
  if (local && !secure && process.env.NODE_ENV !== 'production')
    passkeyOrigins.add('http://localhost:5173');
  const sessions = new Map<string, Session>();
  const ceremonies = new Map<string, Ceremony>();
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
  function status(): PasskeyStatus {
    const reason = !options.password
      ? 'Set APP_PASSWORD on the server to enable passkeys.'
      : !(secure || (local && expected.protocol === 'http:')) ||
          isIP(rpID.replace(/^\[|\]$/g, ''))
        ? 'Passkeys require PUBLIC_URL to use HTTPS and a hostname (or localhost for development).'
        : null;
    return {
      enabled: !reason,
      available:
        !reason &&
        !!db.query('SELECT 1 FROM passkeys WHERE rp_id=? LIMIT 1').get(rpID),
      rp_id: rpID,
      reason,
    };
  }
  function requirePasskeyOrigin(req: Request) {
    const config = status();
    if (!config.enabled) throw new AuthError(config.reason!, 403);
    const origin = req.headers.get('Origin');
    if (!origin || !passkeyOrigins.has(origin))
      throw new AuthError(
        local
          ? 'Open this archive using localhost to use passkeys.'
          : 'Passkey requests must come from the configured site address.',
        403,
      );
    return origin;
  }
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
  async function handle(req: Request): Promise<Response | null> {
    const path = new URL(req.url).pathname;
    if (path === '/api/session' && req.method === 'GET')
      return json({
        authenticated: authorized(req),
        password_required: !!options.password,
        passkeys: status(),
      });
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
      checkPassword(body.password);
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
      checkPassword(body.password);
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
      rateLimit('register-verify', 20);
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
      rateLimit('authenticate-options', 20);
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
        }),
      ]);
    }
    if (path === '/api/passkeys/authenticate/verify') {
      rateLimit('authenticate-verify', 20);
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
  function originAllowed(origin: string | null) {
    if (!origin || origin === expected.origin) return true;
    if (local && origin === passkeyOrigin.origin) return true;
    return (
      local &&
      !secure &&
      process.env.NODE_ENV !== 'production' &&
      ['http://127.0.0.1:5173', 'http://localhost:5173'].includes(origin)
    );
  }
  return { handle, authorized, originAllowed };
}
