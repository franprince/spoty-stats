import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../../src/api';
import { installAnalyticsFreshness } from '../../src/analytics-freshness';
import { createQueryClient, json } from './fixtures/app-harness';

const stops: (() => void)[] = [];
afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  vi.unstubAllGlobals();
});
function setup(bytes?: number) {
  const client = createQueryClient();
  stops.push(installAnalyticsFreshness(client, bytes));
  return client;
}
const revision = (r = 1, c = 0, day = '2026-09-28', instance = 'server-a') => ({
  revision: r,
  catalog_revision: c,
  version: 'redis-v1',
  instance,
  day,
});
function analytical(body: unknown, r = 1, c = 0, instance = 'server-a') {
  return json(body, 200, {
    'X-Analytics-Revision': String(r),
    'X-Analytics-Catalog-Revision': String(c),
    'X-Analytics-Instance': instance,
    'X-Analytics-Version': 'redis-v1',
    'X-Analytics-Bytes': String(JSON.stringify(body).length),
  });
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test('unchanged revision checks preserve fresh analytics and cached navigation', async () => {
  const client = setup();
  let reports = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) =>
      path.startsWith('/api/analytics/revision')
        ? json(revision())
        : (reports++, analytical({ events: 3 })),
    ),
  );
  await api('/api/analytics/revision?timezone=UTC');
  const options = {
    queryKey: ['report', 'range=all'],
    queryFn: () => api('/api/report'),
  };
  await client.fetchQuery(options);
  await api('/api/analytics/revision?timezone=UTC');
  await api('/api/analytics/revision?timezone=UTC');
  await settle();
  await client.fetchQuery(options);
  expect(reports).toBe(1);
});

test('catalog changes invalidate decorated queries; local midnight invalidates relative queries only', async () => {
  const client = setup();
  let stamp = revision();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json(stamp)),
  );
  await api('/api/analytics/revision?timezone=UTC');
  const historic = ['report', 'range=all&timezone=UTC'];
  const relative = ['report', 'range=28d&timezone=UTC'];
  const weeklyHistoric = [
    'weekly-favorites',
    'section',
    'range=all&timezone=UTC',
  ];
  const weeklyRelative = [
    'weekly-favorites',
    'section',
    'range=28d&timezone=UTC',
  ];
  const coverage = ['explore-coverage', 'timezone=UTC&year=2026'];
  const exploreArtwork = [
    'explore-compare',
    'explore-rediscovery',
    'explore-journeys',
  ].map((name) => [name, 'timezone=UTC']);
  const context = ['explore-context', 'timezone=UTC'];
  for (const key of [
    historic,
    relative,
    weeklyHistoric,
    weeklyRelative,
    coverage,
    context,
    ...exploreArtwork,
  ])
    client.setQueryData(key, { events: 1 });
  stamp = revision(1, 1);
  await api('/api/analytics/revision?timezone=UTC');
  await settle();
  expect(client.getQueryState(historic)?.isInvalidated).toBe(true);
  expect(client.getQueryState(weeklyHistoric)?.isInvalidated).toBe(true);
  expect(client.getQueryState(weeklyRelative)?.isInvalidated).toBe(true);
  expect(client.getQueryState(coverage)?.isInvalidated).toBe(false);
  expect(client.getQueryState(context)?.isInvalidated).toBe(false);
  for (const key of exploreArtwork)
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  for (const key of [historic, relative, weeklyHistoric, weeklyRelative])
    client.setQueryData(key, { events: 1 });
  stamp = revision(1, 1, '2026-09-29');
  await api('/api/analytics/revision?timezone=UTC');
  await settle();
  expect(client.getQueryState(historic)?.isInvalidated).toBe(false);
  expect(client.getQueryState(relative)?.isInvalidated).toBe(true);
  expect(client.getQueryState(weeklyHistoric)?.isInvalidated).toBe(false);
  expect(client.getQueryState(weeklyRelative)?.isInvalidated).toBe(true);
});

test('midnight refreshes today and anniversaries even before a response supplies clock headers', async () => {
  const client = setup();
  let stamp = revision();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json(stamp)),
  );
  await api('/api/analytics/revision?timezone=UTC');
  const today = ['on-this-day', 'range=all&timezone=UTC'];
  const fixed = ['on-this-day', 'range=all&timezone=UTC&day=2026-09-20'];
  const upcoming = ['milestones', 'range=all&timezone=UTC'];
  const entity = ['entity', 'artist', 'beta', 'range=all&timezone=UTC'];
  const compare = ['explore-compare', 'range=28d&timezone=UTC'];
  for (const key of [today, fixed, upcoming, entity, compare])
    client.setQueryData(key, { events: 1 });
  stamp = revision(1, 0, '2026-09-29');
  await api('/api/analytics/revision?timezone=UTC');
  await settle();
  for (const key of [today, upcoming, entity])
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  for (const key of [fixed, compare])
    expect(client.getQueryState(key)?.isInvalidated).toBe(false);
});

test('an older response cannot become fresh after a newer revision or server instance', async () => {
  setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) =>
      path.startsWith('/api/analytics/revision')
        ? json(revision(2))
        : analytical({ old: true }, 1),
    ),
  );
  await api('/api/analytics/revision?timezone=UTC');
  await expect(api('/api/report')).rejects.toThrow('archive changed');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) =>
      path.startsWith('/api/analytics/revision')
        ? json(revision(1, 0, '2026-09-28', 'server-b'))
        : analytical({ old: true }, 2),
    ),
  );
  await api('/api/analytics/revision?timezone=UTC');
  await expect(api('/api/report')).rejects.toThrow('archive changed');
});

test('a completed mutation rejects already-running analytical responses', async () => {
  setup();
  let release!: (response: Response) => void;
  const deferred = new Promise<Response>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) =>
      path === '/api/report' ? deferred : json({ saved: true }),
    ),
  );
  const response = api('/api/report');
  await api('/api/listening-era-names', { method: 'POST', body: '{}' });
  release(analytical({ old: true }));
  await expect(response).rejects.toThrow('archive changed');
});

test('inactive payloads are evicted to their byte budget', async () => {
  const client = setup(100);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => analytical({ content: 'x'.repeat(60) })),
  );
  for (let i = 0; i < 3; i++) {
    await client.fetchQuery({
      queryKey: ['entity', i],
      queryFn: () => api('/api/entity?kind=track&key=' + i),
    });
    await settle();
  }
  expect(client.getQueryCache().findAll({ queryKey: ['entity'] })).toHaveLength(
    1,
  );
  expect(client.getQueryData(['entity', 2])).toBeDefined();
});

test('session loss removes private cached queries', async () => {
  const client = setup();
  client.setQueryData(['report'], { private: true });
  client.setQueryData(['listening-stories'], { private: true });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json({ error: 'Sign in' }, 401)),
  );
  await expect(api('/api/report')).rejects.toThrow('Sign in');
  await settle();
  expect(client.getQueryData(['report'])).toBeUndefined();
  expect(client.getQueryData(['listening-stories'])).toBeUndefined();
  expect(client.getQueryData(['session'])).toEqual({ authenticated: false });
});

test('an expired session response clears private data and preserves sign-in capabilities', async () => {
  const client = setup();
  client.setQueryData(['report'], { private: true });
  const session = {
    authenticated: false,
    password_required: true,
    passkeys_available: true,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json(session)),
  );
  expect(await api('/api/session')).toEqual(session);
  await settle();
  expect(client.getQueryData(['report'])).toBeUndefined();
  expect(client.getQueryData(['session'])).toEqual(session);
});

test('forwards session-end reasons while ignoring password-confirmation 401 failures', async () => {
  const reasons: unknown[] = [];
  const client = createQueryClient();
  stops.push(
    installAnalyticsFreshness(client, undefined, (reason) => {
      reasons.push(reason);
    }),
  );
  client.setQueryData(['session'], { authenticated: true });
  client.setQueryData(['report'], { private: true });

  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      json({ error: 'Incorrect password.', code: 'invalid_password' }, 401),
    ),
  );
  await expect(
    api('/api/passkeys', {
      method: 'DELETE',
      body: JSON.stringify({ id: 'k1', password: 'wrong' }),
    }),
  ).rejects.toThrow('Incorrect password.');
  await expect(
    api('/api/passkeys/register/options', {
      method: 'POST',
      body: JSON.stringify({ name: 'Laptop', password: 'wrong' }),
    }),
  ).rejects.toThrow('Incorrect password.');
  await expect(
    api('/api/session', {
      method: 'POST',
      body: JSON.stringify({ password: 'wrong' }),
    }),
  ).rejects.toThrow('Incorrect password.');
  await settle();
  expect(reasons).toEqual([]);
  expect(client.getQueryData(['report'])).toEqual({ private: true });
  expect(client.getQueryData(['session'])).toEqual({ authenticated: true });

  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json({ error: 'Sign in to your archive.' }, 401)),
  );
  await expect(api('/api/report')).rejects.toThrow('Sign in to your archive.');
  await settle();
  expect(reasons).toEqual([{ kind: 'expired' }]);
  expect(client.getQueryData(['report'])).toBeUndefined();

  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json({ authenticated: false })),
  );
  await api('/api/session', { method: 'DELETE' });
  await settle();
  expect(reasons).toEqual([{ kind: 'expired' }, { kind: 'signed-out' }]);
});

test('soundtrack query uses registered policy for catalog and revision invalidation while ignoring local midnight', async () => {
  const client = setup();
  let stamp = revision();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json(stamp)),
  );
  await api('/api/analytics/revision?timezone=UTC');
  const soundtrack = ['soundtrack', 'UTC'];
  expect(client.getQueryDefaults(['soundtrack'])).toMatchObject({
    staleTime: Infinity,
    gcTime: 300000,
  });
  client.setQueryData(soundtrack, { revision: 1 });

  // Local midnight does not invalidate soundtrack (clock: 'ignore-period').
  stamp = revision(1, 0, '2026-09-29');
  await api('/api/analytics/revision?timezone=UTC');
  await settle();
  expect(client.getQueryState(soundtrack)?.isInvalidated).toBe(false);

  // Catalog revision change invalidates soundtrack (catalog: true).
  stamp = revision(1, 1, '2026-09-29');
  await api('/api/analytics/revision?timezone=UTC');
  await settle();
  expect(client.getQueryState(soundtrack)?.isInvalidated).toBe(true);

  // Archive revision change also invalidates soundtrack.
  client.setQueryData(soundtrack, { revision: 1 });
  stamp = revision(2, 1, '2026-09-29');
  await api('/api/analytics/revision?timezone=UTC');
  await settle();
  expect(client.getQueryState(soundtrack)?.isInvalidated).toBe(true);
});
