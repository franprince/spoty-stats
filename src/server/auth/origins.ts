import { isIP } from 'node:net';
import type { Database } from 'bun:sqlite';
import type { PasskeyStatus } from '../../shared/auth';
import type { Options } from './types';
import { AuthError } from './request';

export function createOrigins(db: Database, options: Options) {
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
  return { secure, rpID, status, requirePasskeyOrigin, originAllowed };
}
