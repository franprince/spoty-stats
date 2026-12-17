import { afterEach, expect, spyOn, test } from 'bun:test';
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
} from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { openDatabase, readState } from '../../src/server/database';
import { createApp } from '../../src/server/http';
import { exportBackup, importHistory } from '../../src/server/importer';
import { createExports } from '../../src/server/exporter';

const base = 'https://stats.example.com';
const password = 'test-only-archive-password';
const databases: ReturnType<typeof openDatabase>[] = [];
const directories: string[] = [];
afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  for (const path of directories.splice(0))
    rmSync(path, { recursive: true, force: true });
});
const sha = (value: string | Uint8Array) =>
  createHash('sha256').update(value).digest();
const b64 = (value: Uint8Array) => Buffer.from(value).toString('base64url');
const encoded = (value: unknown) => b64(Buffer.from(JSON.stringify(value)));
const cookies = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
function fixture(
  path = ':memory:',
  publicUrl = base,
  configuredPassword: string | undefined = password,
) {
  const db = openDatabase(path);
  databases.push(db);
  const app = createApp(db, { publicUrl, password: configuredPassword });
  const request = (
    route: string,
    method = 'GET',
    body?: unknown,
    cookie = '',
    headers: Record<string, string> = {},
  ) =>
    app.handle(
      new Request(publicUrl + route, {
        method,
        headers: {
          Origin: publicUrl,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          Cookie: cookie,
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  const login = async () =>
    cookies(await request('/api/session', 'POST', { password }));
  return { db, app, request, login };
}

// A software authenticator with fresh keys. Verification is never mocked.
function authenticator() {
  const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = keys.publicKey.export({ format: 'jwk' });
  const id = randomBytes(32);
  const publicKey = isoCBOR.encode(
    new Map<number, number | Uint8Array>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, new Uint8Array(Buffer.from(jwk.x!, 'base64url'))],
      [-3, new Uint8Array(Buffer.from(jwk.y!, 'base64url'))],
    ]),
  );
  let userID = '';
  const authData = (rpID: string, flags: number, counter: number) => {
    const data = Buffer.alloc(37);
    sha(rpID).copy(data);
    data[32] = flags;
    data.writeUInt32BE(counter, 33);
    return data;
  };
  type Overrides = {
    origin?: string;
    rpID?: string;
    challenge?: string;
    flags?: number;
    counter?: number;
    type?: string;
    crossOrigin?: boolean;
    userHandle?: string;
    badSignature?: boolean;
  };
  function register(
    options: PublicKeyCredentialCreationOptionsJSON,
    changes: Overrides = {},
  ): RegistrationResponseJSON {
    userID = options.user.id;
    const length = Buffer.alloc(2);
    length.writeUInt16BE(id.length);
    const data = Buffer.concat([
      authData(
        changes.rpID ?? options.rp.id!,
        changes.flags ?? 0x45,
        changes.counter ?? 0,
      ),
      Buffer.alloc(16),
      length,
      id,
      publicKey,
    ]);
    const attestation = isoCBOR.encode(
      new Map<string, string | Uint8Array | Map<string, string>>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', new Uint8Array(data)],
      ]),
    );
    return {
      id: b64(id),
      rawId: b64(id),
      type: 'public-key',
      clientExtensionResults: { credProps: { rk: true } },
      response: {
        clientDataJSON: encoded({
          type: changes.type ?? 'webauthn.create',
          challenge: changes.challenge ?? options.challenge,
          origin: changes.origin ?? base,
          crossOrigin: changes.crossOrigin ?? false,
        }),
        attestationObject: b64(attestation),
        transports: ['internal'],
      },
    };
  }
  function authenticate(
    options: PublicKeyCredentialRequestOptionsJSON,
    changes: Overrides = {},
  ): AuthenticationResponseJSON {
    const clientDataJSON = encoded({
      type: changes.type ?? 'webauthn.get',
      challenge: changes.challenge ?? options.challenge,
      origin: changes.origin ?? base,
      crossOrigin: changes.crossOrigin ?? false,
    });
    const data = authData(
      changes.rpID ?? options.rpId!,
      changes.flags ?? 5,
      changes.counter ?? 1,
    );
    const signature = sign(
      'sha256',
      Buffer.concat([data, sha(Buffer.from(clientDataJSON, 'base64url'))]),
      keys.privateKey,
    );
    if (changes.badSignature) signature[signature.length - 1] ^= 1;
    return {
      id: b64(id),
      rawId: b64(id),
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON,
        authenticatorData: b64(data),
        signature: b64(signature),
        userHandle: changes.userHandle ?? userID,
      },
    };
  }
  return { register, authenticate, id: b64(id) };
}
type Fixture = ReturnType<typeof fixture>;
async function registration(f: Fixture, session: string, name = 'My phone') {
  const response = await f.request(
    '/api/passkeys/register/options',
    'POST',
    { name, password },
    session,
  );
  expect(response.status).toBe(200);
  return {
    options: (await response.json()) as PublicKeyCredentialCreationOptionsJSON,
    cookie: session + '; ' + cookies(response),
  };
}
async function enrollment(
  f: Fixture,
  session: string,
  device = authenticator(),
  flags?: number,
) {
  const begin = await registration(f, session);
  const response = await f.request(
    '/api/passkeys/register/verify',
    'POST',
    { response: device.register(begin.options, { flags }) },
    begin.cookie,
  );
  expect(await response.json()).toEqual({ verified: true });
  expect(response.status).toBe(200);
  return device;
}
async function challenge(f: Fixture) {
  const response = await f.request(
    '/api/passkeys/authenticate/options',
    'POST',
  );
  expect(response.status).toBe(200);
  return {
    options: (await response.json()) as PublicKeyCredentialRequestOptionsJSON,
    cookie: cookies(response),
  };
}

test('registers a discoverable passkey, verifies a real signature, updates its counter, and signs out', async () => {
  const f = fixture();
  expect(
    (await (await f.request('/api/session')).json()).passkeys.available,
  ).toBe(false);
  const session = await f.login();
  const begin = await registration(f, session);
  expect(begin.options.authenticatorSelection).toMatchObject({
    residentKey: 'required',
    userVerification: 'required',
  });
  expect(begin.options.rp.id).toBe('stats.example.com');
  const device = authenticator();
  expect(
    (
      await f.request(
        '/api/passkeys/register/verify',
        'POST',
        { response: device.register(begin.options) },
        begin.cookie,
      )
    ).status,
  ).toBe(200);
  const list = await (
    await f.request('/api/passkeys', 'GET', undefined, session)
  ).json();
  expect(list.passkeys[0]).toMatchObject({
    name: 'My phone',
    last_used_at: null,
  });
  expect(JSON.stringify(list)).not.toContain('public_key');
  const next = await registration(f, session, 'Another device');
  expect(next.options.user.id).toBe(begin.options.user.id);
  expect(next.options.excludeCredentials?.[0].id).toBe(device.id);
  const auth = await challenge(f);
  expect(auth.options.allowCredentials).toEqual([]);
  expect(auth.options.userVerification).toBe('required');
  const login = await f.request(
    '/api/passkeys/authenticate/verify',
    'POST',
    { response: device.authenticate(auth.options) },
    auth.cookie,
  );
  expect(login.status).toBe(200);
  const header = login.headers
    .getSetCookie()
    .find((v) => v.startsWith('spoty_session='))!;
  expect(header).toContain('HttpOnly; SameSite=Lax; Max-Age=604800; Secure');
  const cookie = cookies(login);
  expect(
    (await f.request('/api/archive', 'GET', undefined, cookie)).status,
  ).toBe(200);
  expect(
    f.db.query('SELECT counter,last_used_at FROM passkeys').get(),
  ).toMatchObject({ counter: 1, last_used_at: expect.any(String) });
  await f.request('/api/session', 'DELETE', undefined, cookie);
  expect(
    (await f.request('/api/archive', 'GET', undefined, cookie)).status,
  ).toBe(401);
});

test('enrollment and removal require a session plus the password, even with a valid passkey session', async () => {
  const f = fixture();
  expect(
    (
      await f.request('/api/passkeys/register/options', 'POST', {
        password,
        name: 'Attacker',
      })
    ).status,
  ).toBe(401);
  expect((await f.request('/api/passkeys', 'GET')).status).toBe(401);
  const owner = await f.login();
  const device = await enrollment(f, owner);
  const auth = await challenge(f);
  const login = await f.request(
    '/api/passkeys/authenticate/verify',
    'POST',
    { response: device.authenticate(auth.options) },
    auth.cookie,
  );
  for (const cookie of [owner, cookies(login)]) {
    expect(
      (
        await f.request(
          '/api/passkeys/register/options',
          'POST',
          { name: 'New', password: 'wrong' },
          cookie,
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await f.request(
          '/api/passkeys',
          'DELETE',
          { id: device.id, password: 'wrong' },
          cookie,
        )
      ).status,
    ).toBe(401);
  }
  expect(
    (await f.request('/api/passkeys', 'DELETE', { id: device.id, password }))
      .status,
  ).toBe(401);
  expect(f.db.query('SELECT id FROM passkeys').all()).toHaveLength(1);
});

test.each([
  ['wrong challenge', { challenge: 'wrong' }],
  ['wrong origin', { origin: 'https://evil.example' }],
  ['wrong RP ID', { rpID: 'evil.example' }],
  ['missing user verification', { flags: 0x41 }],
  ['missing user presence', { flags: 0x44 }],
  ['wrong ceremony', { type: 'webauthn.get' }],
  ['embedded ceremony', { crossOrigin: true }],
])(
  'rejects registration with %s and consumes its challenge',
  async (_label, changes) => {
    const f = fixture();
    const session = await f.login();
    const begin = await registration(f, session);
    const device = authenticator();
    expect(
      (
        await f.request(
          '/api/passkeys/register/verify',
          'POST',
          { response: device.register(begin.options, changes) },
          begin.cookie,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await f.request(
          '/api/passkeys/register/verify',
          'POST',
          { response: device.register(begin.options) },
          begin.cookie,
        )
      ).status,
    ).toBe(400);
    expect(f.db.query('SELECT id FROM passkeys').all()).toHaveLength(0);
  },
);

test.each([
  ['wrong challenge', { challenge: 'wrong' }],
  ['wrong origin', { origin: 'https://evil.example' }],
  ['wrong RP ID', { rpID: 'evil.example' }],
  ['missing user verification', { flags: 1 }],
  ['missing user presence', { flags: 4 }],
  ['wrong ceremony', { type: 'webauthn.create' }],
  ['wrong owner', { userHandle: 'another-account' }],
  ['invalid signature', { badSignature: true }],
])(
  'rejects authentication with %s without granting a session',
  async (_label, changes) => {
    const f = fixture();
    const device = await enrollment(f, await f.login());
    const auth = await challenge(f);
    const response = await f.request(
      '/api/passkeys/authenticate/verify',
      'POST',
      { response: device.authenticate(auth.options, changes) },
      auth.cookie,
    );
    expect(response.status).toBe(401);
    expect(response.headers.has('Set-Cookie')).toBe(false);
    expect(
      (
        await f.request(
          '/api/passkeys/authenticate/verify',
          'POST',
          { response: device.authenticate(auth.options) },
          auth.cookie,
        )
      ).status,
    ).toBe(400);
    expect(f.db.query('SELECT counter FROM passkeys').get()).toEqual({
      counter: 0,
    });
  },
);

test('rejects replay, cross-browser verification, ceremony swapping and unknown credentials', async () => {
  const f = fixture();
  const device = await enrollment(f, await f.login());
  const auth = await challenge(f);
  const response = device.authenticate(auth.options);
  expect(
    (await f.request('/api/passkeys/authenticate/verify', 'POST', { response }))
      .status,
  ).toBe(400);
  expect(
    (
      await f.request(
        '/api/passkeys/authenticate/verify',
        'POST',
        { response },
        auth.cookie,
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await f.request(
        '/api/passkeys/authenticate/verify',
        'POST',
        { response },
        auth.cookie,
      )
    ).status,
  ).toBe(400);
  const unknown = await challenge(f);
  const bad = {
    ...device.authenticate(unknown.options),
    id: encoded('unknown'),
    rawId: encoded('unknown'),
  };
  expect(
    (
      await f.request(
        '/api/passkeys/authenticate/verify',
        'POST',
        { response: bad },
        unknown.cookie,
      )
    ).status,
  ).toBe(401);
  const begin = await registration(f, await f.login());
  expect(
    (
      await f.request(
        '/api/passkeys/authenticate/verify',
        'POST',
        { response },
        begin.cookie,
      )
    ).status,
  ).toBe(400);
});

test('binds enrollment to the initiating session and invalidates it on logout', async () => {
  const f = fixture();
  const session = await f.login();
  const begin = await registration(f, session);
  const secondSession = await f.login();
  const device = authenticator();
  const pendingCookie = begin.cookie.split('; ').slice(1).join('; ');
  expect(
    (
      await f.request(
        '/api/passkeys/register/verify',
        'POST',
        { response: device.register(begin.options) },
        secondSession + '; ' + pendingCookie,
      )
    ).status,
  ).toBe(400);
  const next = await registration(f, session);
  await f.request('/api/session', 'DELETE', undefined, session);
  expect(
    (
      await f.request(
        '/api/passkeys/register/verify',
        'POST',
        { response: device.register(next.options) },
        next.cookie,
      )
    ).status,
  ).toBe(401);
});

test('expires pending ceremonies after five minutes and sessions after seven days', async () => {
  const f = fixture();
  const session = await f.login();
  const device = await enrollment(f, session);
  const auth = await challenge(f);
  const time = Date.now();
  const clock = spyOn(Date, 'now').mockReturnValue(time + 300001);
  try {
    expect(
      (
        await f.request(
          '/api/passkeys/authenticate/verify',
          'POST',
          { response: device.authenticate(auth.options) },
          auth.cookie,
        )
      ).status,
    ).toBe(400);
    clock.mockReturnValue(time + 7 * 86400000 + 1);
    expect(
      (await f.request('/api/archive', 'GET', undefined, session)).status,
    ).toBe(401);
  } finally {
    clock.mockRestore();
  }
});

test('persists credentials across restart but not sessions or pending ceremonies', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spoty-passkeys-'));
  directories.push(dir);
  const path = join(dir, 'archive.db');
  const f = fixture(path);
  const session = await f.login();
  const device = await enrollment(f, session);
  const pending = await challenge(f);
  const ownerID = readState(f.db, 'passkey_user_id');
  f.db.close();
  databases.splice(databases.indexOf(f.db), 1);
  const restarted = fixture(path);
  expect(readState(restarted.db, 'passkey_user_id')).toBe(ownerID);
  expect(
    (await restarted.request('/api/archive', 'GET', undefined, session)).status,
  ).toBe(401);
  expect(
    (
      await restarted.request(
        '/api/passkeys/authenticate/verify',
        'POST',
        { response: device.authenticate(pending.options) },
        pending.cookie,
      )
    ).status,
  ).toBe(400);
  const auth = await challenge(restarted);
  expect(
    (
      await restarted.request(
        '/api/passkeys/authenticate/verify',
        'POST',
        { response: device.authenticate(auth.options) },
        auth.cookie,
      )
    ).status,
  ).toBe(200);
});

test('removal revokes only that passkey and its sessions, including a pending login', async () => {
  const f = fixture();
  const session = await f.login();
  const device = await enrollment(f, session);
  const other = await enrollment(f, session);
  const auth = await challenge(f);
  const login = await f.request(
    '/api/passkeys/authenticate/verify',
    'POST',
    { response: device.authenticate(auth.options) },
    auth.cookie,
  );
  const pending = await challenge(f);
  expect(
    (
      await f.request(
        '/api/passkeys',
        'DELETE',
        { id: device.id, password },
        session,
      )
    ).status,
  ).toBe(200);
  expect(
    (await f.request('/api/archive', 'GET', undefined, cookies(login))).status,
  ).toBe(401);
  expect(
    (await f.request('/api/archive', 'GET', undefined, session)).status,
  ).toBe(200);
  expect(
    (
      await f.request(
        '/api/passkeys/authenticate/verify',
        'POST',
        { response: device.authenticate(pending.options, { counter: 2 }) },
        pending.cookie,
      )
    ).status,
  ).toBe(401);
  const remaining = await challenge(f);
  expect(
    (
      await f.request(
        '/api/passkeys/authenticate/verify',
        'POST',
        { response: other.authenticate(remaining.options) },
        remaining.cookie,
      )
    ).status,
  ).toBe(200);
  await f.request(
    '/api/passkeys',
    'DELETE',
    { id: other.id, password },
    session,
  );
  expect((await f.request('/api/session', 'POST', { password })).status).toBe(
    200,
  );
  expect(
    (await (await f.request('/api/session')).json()).passkeys.available,
  ).toBe(false);
});

test('checks counters for device keys while allowing zero-counter synced passkeys', async () => {
  const f = fixture();
  const device = await enrollment(f, await f.login());
  for (const [counter, expected] of [
    [2, 200],
    [1, 401],
    [2, 401],
    [3, 200],
  ]) {
    const auth = await challenge(f);
    expect(
      (
        await f.request(
          '/api/passkeys/authenticate/verify',
          'POST',
          { response: device.authenticate(auth.options, { counter }) },
          auth.cookie,
        )
      ).status,
    ).toBe(expected);
  }
  const synced = fixture();
  const syncedDevice = await enrollment(
    synced,
    await synced.login(),
    authenticator(),
    0x5d,
  );
  for (let i = 0; i < 2; i++) {
    const auth = await challenge(synced);
    expect(
      (
        await synced.request(
          '/api/passkeys/authenticate/verify',
          'POST',
          {
            response: syncedDevice.authenticate(auth.options, {
              flags: 0x1d,
              counter: 0,
            }),
          },
          auth.cookie,
        )
      ).status,
    ).toBe(200);
  }
});

test('portable backup and restore cannot carry passkey authority', async () => {
  const f = fixture();
  await enrollment(f, await f.login());
  const backup = exportBackup(f.db);
  const data = JSON.stringify(backup);
  expect(data).not.toContain('passkeys');
  expect(data).not.toContain('My phone');
  expect(data).not.toContain(readState(f.db, 'passkey_user_id')!);
  const target = fixture();
  importHistory(target.db, 'backup.json', {
    ...backup,
    passkeys: f.db.query('SELECT * FROM passkeys').all(),
    state: [
      { key: 'passkey_user_id', value: readState(f.db, 'passkey_user_id') },
    ],
  });
  expect(target.db.query('SELECT id FROM passkeys').all()).toEqual([]);
  expect(readState(target.db, 'passkey_user_id')).toBeNull();
});

test('rejects missing or untrusted origins and ignores forwarded identity headers', async () => {
  const f = fixture();
  for (const origin of [
    '',
    'null',
    'https://evil.example',
    'http://localhost:5173',
  ]) {
    const response = await f.request(
      '/api/passkeys/authenticate/options',
      'POST',
      undefined,
      '',
      {
        Origin: origin,
        'X-Forwarded-Host': 'stats.example.com',
        'X-Forwarded-Proto': 'https',
      },
    );
    expect(response.status).toBe(403);
  }
  expect(
    (
      await f.request(
        '/api/passkeys/authenticate/options',
        'POST',
        undefined,
        '',
        { 'Sec-Fetch-Site': 'cross-site' },
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await f.app.handle(
        new Request('https://evil.example/api/passkeys/authenticate/options', {
          method: 'POST',
          headers: { Origin: base },
        }),
      )
    ).status,
  ).toBe(403);
});

test('disables passkeys for unprotected or public HTTP archives and supports localhost development', async () => {
  const open = fixture(':memory:', 'http://127.0.0.1:3005', '');
  expect(
    (await (await open.request('/api/session')).json()).authenticated,
  ).toBe(true);
  expect(
    (
      await open.request('/api/passkeys/register/options', 'POST', {
        name: 'New',
        password: '',
      })
    ).status,
  ).toBe(401);
  const http = fixture(':memory:', 'http://stats.example.com');
  expect(
    (await (await http.request('/api/session')).json()).passkeys.enabled,
  ).toBe(false);
  expect(
    (await http.request('/api/passkeys/authenticate/options', 'POST')).status,
  ).toBe(403);
  const local = fixture(':memory:', 'http://127.0.0.1:3005');
  const begin = await local.request(
    '/api/passkeys/authenticate/options',
    'POST',
    undefined,
    '',
    { Origin: 'http://localhost:5173' },
  );
  expect(begin.status).toBe(200);
  expect((await begin.json()).rpId).toBe('localhost');
  expect(begin.headers.get('Set-Cookie')).not.toContain('Secure');
});

test('bounds attempts and request bodies while keeping password recovery available', async () => {
  const f = fixture();
  for (let i = 0; i < 20; i++)
    expect(
      (await f.request('/api/passkeys/authenticate/options', 'POST')).status,
    ).toBe(200);
  expect(
    (await f.request('/api/passkeys/authenticate/options', 'POST')).status,
  ).toBe(429);
  expect((await f.request('/api/session', 'POST', { password })).status).toBe(
    200,
  );
  const session = await f.login();
  expect(
    (
      await f.request(
        '/api/passkeys/register/options',
        'POST',
        { password, name: 'x'.repeat(65536) },
        session,
      )
    ).status,
  ).toBe(413);
  expect(
    (await f.request('/api/passkeys/register/options', 'POST', null, session))
      .status,
  ).toBe(400);
  expect(
    (
      await f.request(
        '/api/passkeys/register/options',
        'POST',
        { password, name: ' ' },
        session,
      )
    ).status,
  ).toBe(400);
});

test('concurrent assertions cannot reuse a nonzero counter', async () => {
  const f = fixture();
  const device = await enrollment(f, await f.login());
  const a = await challenge(f);
  const b = await challenge(f);
  const results = await Promise.all(
    [a, b].map((auth) =>
      f.request(
        '/api/passkeys/authenticate/verify',
        'POST',
        { response: device.authenticate(auth.options) },
        auth.cookie,
      ),
    ),
  );
  expect(results.map((response) => response.status).sort()).toEqual([200, 401]);
  expect(f.db.query('SELECT counter FROM passkeys').get()).toEqual({
    counter: 1,
  });
});

test('a passkey removed while its signature is being checked cannot create a session', async () => {
  const f = fixture();
  const session = await f.login();
  const device = await enrollment(f, session);
  const auth = await challenge(f);
  const original = crypto.subtle.verify.bind(crypto.subtle);
  let entered!: () => void;
  let release!: () => void;
  const checking = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const verify = spyOn(crypto.subtle, 'verify').mockImplementation(
    async (...args: Parameters<SubtleCrypto['verify']>) => {
      const valid = await original(...args);
      entered();
      await released;
      return valid;
    },
  );
  const pending = f.request(
    '/api/passkeys/authenticate/verify',
    'POST',
    { response: device.authenticate(auth.options) },
    auth.cookie,
  );
  try {
    await checking;
    expect(
      (
        await f.request(
          '/api/passkeys',
          'DELETE',
          { id: device.id, password },
          session,
        )
      ).status,
    ).toBe(200);
    release();
    const response = await pending;
    expect(response.status).toBe(401);
    expect(response.headers.has('Set-Cookie')).toBe(false);
  } finally {
    release();
    verify.mockRestore();
    await pending;
  }
});

test('rejects duplicate credentials and enforces the limit both before and after a ceremony', async () => {
  const f = fixture();
  const session = await f.login();
  const device = await enrollment(f, session);
  const duplicate = await registration(f, session);
  expect(
    (
      await f.request(
        '/api/passkeys/register/verify',
        'POST',
        { response: device.register(duplicate.options) },
        duplicate.cookie,
      )
    ).status,
  ).toBe(409);
  const pending = await registration(f, session);
  for (let i = 1; i < 20; i++)
    f.db
      .query(
        `INSERT INTO passkeys SELECT ?,rp_id,user_id,public_key,counter,transports,device_type,backed_up,name,created_at,last_used_at FROM passkeys WHERE id=?`,
      )
      .run('seed-' + i, device.id);
  expect(
    (
      await f.request(
        '/api/passkeys/register/options',
        'POST',
        { name: 'Over limit', password },
        session,
      )
    ).status,
  ).toBe(409);
  expect(
    (
      await f.request(
        '/api/passkeys/register/verify',
        'POST',
        { response: authenticator().register(pending.options) },
        pending.cookie,
      )
    ).status,
  ).toBe(409);
  expect(f.db.query('SELECT id FROM passkeys').all()).toHaveLength(20);
});

test('a production server rejects Vite origins and credentials from another hostname', async () => {
  const mode = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const f = fixture(':memory:', 'http://localhost:3005');
    expect(
      (
        await f.request(
          '/api/passkeys/authenticate/options',
          'POST',
          undefined,
          '',
          { Origin: 'http://localhost:5173' },
        )
      ).status,
    ).toBe(403);
  } finally {
    process.env.NODE_ENV = mode;
  }
  const f = fixture();
  const session = await f.login();
  const device = await enrollment(f, session);
  f.db.query('UPDATE passkeys SET rp_id=?').run('previous.example.com');
  expect(
    (await (await f.request('/api/session')).json()).passkeys.available,
  ).toBe(false);
  const auth = await challenge(f);
  expect(
    (
      await f.request(
        '/api/passkeys/authenticate/verify',
        'POST',
        { response: device.authenticate(auth.options) },
        auth.cookie,
      )
    ).status,
  ).toBe(401);
});

test('prepared archive exports also exclude passkey credentials and owner handles', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spoty-passkey-export-'));
  directories.push(dir);
  const path = join(dir, 'archive.db');
  const f = fixture(path);
  const device = await enrollment(f, await f.login());
  const exports = await createExports(f.db, path);
  try {
    const prepared = await exports.prepare({});
    const response = await exports.download(prepared.id);
    const content = await response.text();
    expect(content).not.toContain(device.id);
    expect(content).not.toContain(readState(f.db, 'passkey_user_id')!);
    expect(content).not.toContain('My phone');
  } finally {
    await exports.close();
  }
});

test('unauthenticated login exhaustion does not block authenticated passkey management', async () => {
  const f = fixture();
  const session = await f.login();
  const device = await enrollment(f, session);

  // Exhaust unauthenticated password login attempts from the exact same IP and another IP.
  for (const ip of ['203.0.113.10', '198.51.100.5']) {
    for (let i = 0; i < 10; i++) {
      const response = await f.app.handle(
        new Request(base + '/api/session', {
          method: 'POST',
          headers: {
            Origin: base,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ password: 'wrong-password' }),
        }),
        ip,
      );
      expect(response.status).toBe(401);
    }
    const blocked = await f.app.handle(
      new Request(base + '/api/session', {
        method: 'POST',
        headers: {
          Origin: base,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password }),
      }),
      ip,
    );
    expect(blocked.status).toBe(429);
  }

  // Authenticated owner on the same IP can still register and remove passkeys.
  const registerOptions = await f.app.handle(
    new Request(base + '/api/passkeys/register/options', {
      method: 'POST',
      headers: {
        Origin: base,
        'Content-Type': 'application/json',
        Cookie: session,
      },
      body: JSON.stringify({ password, name: 'Backup key' }),
    }),
    '198.51.100.5',
  );
  expect(registerOptions.status).toBe(200);

  const remove = await f.app.handle(
    new Request(base + '/api/passkeys', {
      method: 'DELETE',
      headers: {
        Origin: base,
        'Content-Type': 'application/json',
        Cookie: session,
      },
      body: JSON.stringify({ password, id: device.id }),
    }),
    '198.51.100.5',
  );
  expect(remove.status).toBe(200);
});

test('partitions unauthenticated passkey rate limits per client and isolates registration ceremonies', async () => {
  const f = fixture();
  const session = await f.login();
  const device = await enrollment(f, session);

  // Client A exhausts authenticate/options (20 attempts).
  for (let i = 0; i < 20; i++) {
    const res = await f.app.handle(
      new Request(base + '/api/passkeys/authenticate/options', {
        method: 'POST',
        headers: { Origin: base },
      }),
      '203.0.113.10',
    );
    expect(res.status).toBe(200);
  }
  expect(
    (
      await f.app.handle(
        new Request(base + '/api/passkeys/authenticate/options', {
          method: 'POST',
          headers: { Origin: base },
        }),
        '203.0.113.10',
      )
    ).status,
  ).toBe(429);

  // Client B is unaffected and can start and complete passkey authentication.
  const clientBOptions = await f.app.handle(
    new Request(base + '/api/passkeys/authenticate/options', {
      method: 'POST',
      headers: { Origin: base },
    }),
    '198.51.100.5',
  );
  expect(clientBOptions.status).toBe(200);
  const authCookie = cookies(clientBOptions);
  const authOpts =
    (await clientBOptions.json()) as PublicKeyCredentialRequestOptionsJSON;

  // Client A exhausts authenticate/verify (20 attempts) without blocking Client B.
  for (let i = 0; i < 20; i++) {
    const res = await f.app.handle(
      new Request(base + '/api/passkeys/authenticate/verify', {
        method: 'POST',
        headers: {
          Origin: base,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ response: {} }),
      }),
      '203.0.113.10',
    );
    expect(res.status).toBe(400);
  }
  expect(
    (
      await f.app.handle(
        new Request(base + '/api/passkeys/authenticate/verify', {
          method: 'POST',
          headers: {
            Origin: base,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ response: {} }),
        }),
        '203.0.113.10',
      )
    ).status,
  ).toBe(429);

  const clientBVerify = await f.app.handle(
    new Request(base + '/api/passkeys/authenticate/verify', {
      method: 'POST',
      headers: {
        Origin: base,
        'Content-Type': 'application/json',
        Cookie: authCookie,
      },
      body: JSON.stringify({ response: device.authenticate(authOpts) }),
    }),
    '198.51.100.5',
  );
  expect(clientBVerify.status).toBe(200);

  // Flood >128 authentication ceremonies across many IPs.
  for (let i = 0; i < 140; i++) {
    const res = await f.app.handle(
      new Request(base + '/api/passkeys/authenticate/options', {
        method: 'POST',
        headers: { Origin: base },
      }),
      `198.51.101.${(i % 200) + 1}`,
    );
    expect(res.status).toBe(200);
  }

  // Owner registration ceremony pool is isolated and succeeds end-to-end.
  const secondDevice = await enrollment(f, session);
  expect(secondDevice.id).toBeTruthy();
});

test('minting fresh passkey sessions cannot multiply authenticated password re-check guesses', async () => {
  const f = fixture();
  const ownerSession = await f.login();
  const device = await enrollment(f, ownerSession);

  const passkeyLogin = async (counter: number) => {
    const auth = await challenge(f);
    const res = await f.request(
      '/api/passkeys/authenticate/verify',
      'POST',
      { response: device.authenticate(auth.options, { counter }) },
      auth.cookie,
    );
    expect(res.status).toBe(200);
    return cookies(res);
  };

  // Session 1 from passkey sign-in spends 5 wrong password guesses on register/options.
  const session1 = await passkeyLogin(1);
  for (let i = 0; i < 5; i++) {
    expect(
      (
        await f.request(
          '/api/passkeys/register/options',
          'POST',
          { name: 'Extra', password: `wrong-${i}` },
          session1,
        )
      ).status,
    ).toBe(401);
  }

  // Fresh Session 2 from another passkey sign-in spends the remaining 4 guesses on DELETE /api/passkeys
  // (enrollment above used 1 + session1 used 5 + session2 uses 4 = 10).
  const session2 = await passkeyLogin(2);
  for (let i = 0; i < 4; i++) {
    expect(
      (
        await f.request(
          '/api/passkeys',
          'DELETE',
          { id: device.id, password: `wrong-del-${i}` },
          session2,
        )
      ).status,
    ).toBe(401);
  }

  // Fresh Session 3 shares the same owner password-recheck bucket and is rate-limited.
  const session3 = await passkeyLogin(3);
  expect(
    (
      await f.request(
        '/api/passkeys/register/options',
        'POST',
        { name: 'Extra', password },
        session3,
      )
    ).status,
  ).toBe(429);
  expect(
    (
      await f.request(
        '/api/passkeys',
        'DELETE',
        { id: device.id, password },
        session3,
      )
    ).status,
  ).toBe(429);
});

test('exhausting the global unauthenticated password cap does not block authenticated passkey management', async () => {
  const f = fixture();
  const session = await f.login();
  const device = await enrollment(f, session);

  // Exhaust the 60/min global unauthenticated password cap across 60 distinct IPs.
  // (f.login() above used 1 unauthenticated guess, so 59 more reach 60.)
  for (let i = 0; i < 59; i++) {
    const res = await f.app.handle(
      new Request(base + '/api/session', {
        method: 'POST',
        headers: {
          Origin: base,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password: 'wrong-password' }),
      }),
      `192.0.2.${i + 1}`,
    );
    expect(res.status).toBe(401);
  }
  const blocked = await f.app.handle(
    new Request(base + '/api/session', {
      method: 'POST',
      headers: {
        Origin: base,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ password }),
    }),
    '198.51.100.77',
  );
  expect(blocked.status).toBe(429);

  // Authenticated owner password re-checks remain isolated and succeed.
  expect(
    (
      await f.request(
        '/api/passkeys/register/options',
        'POST',
        { name: 'Recovery key', password },
        session,
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await f.request(
        '/api/passkeys',
        'DELETE',
        { id: device.id, password },
        session,
      )
    ).status,
  ).toBe(200);
});

test('password confirmation failures tag 401 responses with invalid_password while missing sessions do not', async () => {
  const f = fixture();
  const session = await f.login();
  const device = await enrollment(f, session);

  const badRegister = await f.request(
    '/api/passkeys/register/options',
    'POST',
    { name: 'Second key', password: 'wrong-password' },
    session,
  );
  expect(badRegister.status).toBe(401);
  expect(await badRegister.json()).toEqual({
    error: 'Incorrect password.',
    code: 'invalid_password',
  });

  const badDelete = await f.request(
    '/api/passkeys',
    'DELETE',
    { id: device.id, password: 'wrong-password' },
    session,
  );
  expect(badDelete.status).toBe(401);
  expect(await badDelete.json()).toEqual({
    error: 'Incorrect password.',
    code: 'invalid_password',
  });

  const expiredDelete = await f.request('/api/passkeys', 'DELETE', {
    id: device.id,
    password,
  });
  expect(expiredDelete.status).toBe(401);
  const expiredBody = (await expiredDelete.json()) as {
    error: string;
    code?: string;
  };
  expect(expiredBody.code).toBeUndefined();
});
