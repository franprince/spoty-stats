import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../../src/api';
import { installAnalyticsFreshness } from '../../src/analytics-freshness';
import {
  analyticsQueryNames,
  queryPolicy,
} from '../../src/shared/analytics-cache';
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
const revision = (
  r = 1,
  c = 0,
  day = '2026-09-28',
  instance = 'server-a',
  s = 0,
) => ({
  revision: r,
  catalog_revision: c,
  stories_revision: s,
  version: 'redis-v1',
  instance,
  day,
});
function analytical(
  body: unknown,
  r = 1,
  c = 0,
  instance = 'server-a',
  s?: number,
) {
  return json(body, 200, {
    'X-Analytics-Revision': String(r),
    'X-Analytics-Catalog-Revision': String(c),
    ...(s !== undefined ? { 'X-Analytics-Stories-Revision': String(s) } : {}),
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
  await api('/api/track-groups', { method: 'POST', body: '{}' });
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

test('soundtrack and soundtrack-choices queries follow their registered catalog, revision, and midnight policies', async () => {
  const client = setup();
  let stamp = revision();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json(stamp)),
  );
  await api('/api/analytics/revision?timezone=UTC');
  const soundtrack = ['soundtrack', 'UTC'];
  const soundtrackChoices = ['soundtrack-choices'];
  expect(client.getQueryDefaults(['soundtrack'])).toMatchObject({
    staleTime: Infinity,
    gcTime: 300000,
  });
  expect(client.getQueryDefaults(['soundtrack-choices'])).toMatchObject({
    staleTime: Infinity,
    gcTime: 300000,
  });
  client.setQueryData(soundtrack, { revision: 1 });
  client.setQueryData(soundtrackChoices, { genres: [], artists: [] });

  // Local midnight does not invalidate soundtrack or soundtrack-choices (clock: 'ignore-period').
  stamp = revision(1, 0, '2026-09-29');
  await api('/api/analytics/revision?timezone=UTC');
  await settle();
  expect(client.getQueryState(soundtrack)?.isInvalidated).toBe(false);
  expect(client.getQueryState(soundtrackChoices)?.isInvalidated).toBe(false);

  // Catalog revision change does not invalidate soundtrack (catalog: false),
  // but does invalidate soundtrack-choices (catalog: true).
  stamp = revision(1, 1, '2026-09-29');
  await api('/api/analytics/revision?timezone=UTC');
  await settle();
  expect(client.getQueryState(soundtrack)?.isInvalidated).toBe(false);
  expect(client.getQueryState(soundtrackChoices)?.isInvalidated).toBe(true);

  // Archive revision change invalidates both soundtrack and soundtrack-choices.
  client.setQueryData(soundtrack, { revision: 1 });
  client.setQueryData(soundtrackChoices, { genres: [], artists: [] });
  stamp = revision(2, 1, '2026-09-29');
  await api('/api/analytics/revision?timezone=UTC');
  await settle();
  expect(client.getQueryState(soundtrack)?.isInvalidated).toBe(true);
  expect(client.getQueryState(soundtrackChoices)?.isInvalidated).toBe(true);
});

test('non-archive mutations preserve all 24 analytical query families and allow concurrent analytical GETs', async () => {
  const client = setup();
  const nonArchiveMutations: [string, string][] = [
    ['/api/chapters', 'POST'],
    ['/api/chapters', 'DELETE'],
    ['/api/metadata/settings', 'POST'],
    ['/api/metadata/backlog', 'POST'],
    ['/api/spotify/polling', 'POST'],
    ['/api/spotify/connect', 'POST'],
    ['/api/spotify/disconnect', 'POST'],
    ['/api/soundtrack/previews', 'POST'],
    ['/api/soundtrack/jobs', 'POST'],
    ['/api/soundtrack/jobs/11111111-1111-1111-1111-111111111111', 'DELETE'],
    ['/api/exports', 'POST'],
    ['/api/exports/11111111-1111-1111-1111-111111111111', 'DELETE'],
    ['/api/exports/11111111-1111-1111-1111-111111111111/confirm', 'POST'],
    ['/api/backups/run', 'POST'],
  ];

  for (const name of analyticsQueryNames)
    client.setQueryData([name, 'range=all'], { ok: true });
  client.setQueryData(['analytics-revision', 'UTC'], revision());

  let releaseReport!: (response: Response) => void;
  const deferredReport = new Promise<Response>((resolve) => {
    releaseReport = resolve;
  });

  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) =>
      path === '/api/report' ? deferredReport : json({ ok: true }),
    ),
  );

  const inFlightReport = api<{ events: number }>('/api/report');

  for (const [path, method] of nonArchiveMutations) {
    await api(path, { method, body: method === 'POST' ? '{}' : undefined });
  }
  await settle();

  for (const name of analyticsQueryNames) {
    expect(
      client.getQueryState([name, 'range=all'])?.isInvalidated,
      `${name} should remain fresh`,
    ).toBe(false);
  }
  expect(
    client.getQueryState(['analytics-revision', 'UTC'])?.isInvalidated,
  ).toBe(false);

  releaseReport(analytical({ events: 42 }));
  await expect(inFlightReport).resolves.toEqual({ events: 42 });
});

test('archive mutations reject concurrent analytical GETs and invalidate all 24 analytical query families', async () => {
  const client = setup();
  const archiveMutations: [string, string][] = [
    ['/api/track-groups', 'POST'],
    ['/api/spotify/sync', 'POST'],
    ['/api/import-jobs?name=history.json', 'POST'],
    ['/api/import-jobs/11111111-1111-1111-1111-111111111111/retry', 'POST'],
    ['/api/exclusions', 'POST'],
  ];

  for (const [mutationPath, method] of archiveMutations) {
    for (const name of analyticsQueryNames)
      client.setQueryData([name, 'range=all'], { ok: true });
    client.setQueryData(['analytics-revision', 'UTC'], revision());

    let releaseReport!: (response: Response) => void;
    const deferredReport = new Promise<Response>((resolve) => {
      releaseReport = resolve;
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) =>
        path === '/api/report' ? deferredReport : json({ ok: true }),
      ),
    );

    const inFlightReport = api('/api/report');
    await api(mutationPath, { method, body: '{}' });
    await settle();

    releaseReport(analytical({ old: true }));
    await expect(inFlightReport).rejects.toThrow(
      'Your archive changed. Retrying this view.',
    );

    for (const name of analyticsQueryNames) {
      expect(
        client.getQueryState([name, 'range=all'])?.isInvalidated,
        `${name} should be invalidated by ${mutationPath}`,
      ).toBe(true);
    }
    expect(
      client.getQueryState(['analytics-revision', 'UTC'])?.isInvalidated,
    ).toBe(true);
  }
});

test('catalog mutations invalidate decorated analytical queries and revision without wiping non-decorated queries', async () => {
  const client = setup();
  const catalogMutations: [string, string][] = [
    ['/api/metadata/resolve', 'POST'],
    ['/api/metadata/artwork', 'POST'],
    ['/api/metadata/artwork', 'DELETE'],
    ['/api/metadata/association', 'POST'],
    ['/api/metadata/association', 'DELETE'],
  ];

  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json({ updated: true })),
  );

  for (const [path, method] of catalogMutations) {
    for (const name of analyticsQueryNames)
      client.setQueryData([name, 'range=all'], { ok: true });
    client.setQueryData(['analytics-revision', 'UTC'], revision());

    await api(path, { method, body: '{}' });
    await settle();

    for (const name of analyticsQueryNames) {
      const expected = Boolean(queryPolicy(name)?.catalog);
      expect(
        client.getQueryState([name, 'range=all'])?.isInvalidated,
        `${name} invalidation for ${method} ${path}`,
      ).toBe(expected);
    }
    expect(
      client.getQueryState(['analytics-revision', 'UTC'])?.isInvalidated,
    ).toBe(true);
  }
});

test('stories mutations invalidate only listening-stories and revision without rejecting concurrent analytical GETs', async () => {
  const client = setup();
  const storiesMutations: [string, string][] = [
    ['/api/listening-era-names', 'POST'],
    ['/api/listening-era-names', 'DELETE'],
    ['/api/artist-origins', 'POST'],
    ['/api/artist-origins', 'DELETE'],
  ];

  for (const [path, method] of storiesMutations) {
    for (const name of analyticsQueryNames)
      client.setQueryData([name, 'range=all'], { ok: true });
    client.setQueryData(['analytics-revision', 'UTC'], revision());

    let releaseReport!: (response: Response) => void;
    const deferredReport = new Promise<Response>((resolve) => {
      releaseReport = resolve;
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (reqPath: string) =>
        reqPath === '/api/report' ? deferredReport : json({ saved: true }),
      ),
    );

    const inFlightReport = api<{ events: number }>('/api/report');
    await api(path, { method, body: '{}' });
    await settle();

    releaseReport(analytical({ events: 7 }));
    await expect(inFlightReport).resolves.toEqual({ events: 7 });

    for (const name of analyticsQueryNames) {
      expect(
        client.getQueryState([name, 'range=all'])?.isInvalidated,
        `${name} invalidation for ${method} ${path}`,
      ).toBe(name === 'listening-stories');
    }
    expect(
      client.getQueryState(['analytics-revision', 'UTC'])?.isInvalidated,
    ).toBe(true);
  }
});

test('stories_revision polls and response headers invalidate only listening-stories and reject regressed stories headers', async () => {
  const client = setup();
  let stamp = revision(1, 0, '2026-09-28', 'server-a', 1);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      if (path.startsWith('/api/analytics/revision')) return json(stamp);
      if (path === '/api/listening-stories')
        return analytical({ stories: true }, 1, 0, 'server-a', 3);
      if (path === '/api/listening-stories/eras')
        return analytical({ stale: true }, 1, 0, 'server-a', 2);
      return analytical({ events: 1 }, 1, 0, 'server-a');
    }),
  );

  await api('/api/analytics/revision?timezone=UTC');
  for (const name of analyticsQueryNames)
    client.setQueryData([name, 'range=all'], { ok: true });

  // Multi-tab poll detects stories_revision bump: only listening-stories invalidates.
  stamp = revision(1, 0, '2026-09-28', 'server-a', 2);
  await api('/api/analytics/revision?timezone=UTC');
  await settle();
  for (const name of analyticsQueryNames) {
    expect(
      client.getQueryState([name, 'range=all'])?.isInvalidated,
      `${name} invalidation on stories_revision poll`,
    ).toBe(name === 'listening-stories');
  }

  // Response header advancing stories_revision invalidates only listening-stories.
  for (const name of analyticsQueryNames)
    client.setQueryData([name, 'range=all'], { ok: true });
  await api('/api/listening-stories');
  await settle();
  for (const name of analyticsQueryNames) {
    expect(
      client.getQueryState([name, 'range=all'])?.isInvalidated,
      `${name} invalidation on X-Analytics-Stories-Revision advance`,
    ).toBe(name === 'listening-stories');
  }

  // Regressed X-Analytics-Stories-Revision header is rejected as stale.
  await expect(api('/api/listening-stories/eras')).rejects.toThrow(
    'archive changed',
  );
  // Unaffected endpoint without X-Analytics-Stories-Revision header still succeeds.
  await expect(api('/api/report')).resolves.toEqual({ events: 1 });
});

test('stories mutations reject already-running stories responses before a new revision arrives without affecting concurrent reports', async () => {
  setup();
  const cases: [string, string, string][] = [
    ['/api/listening-era-names', 'POST', '/api/listening-stories'],
    ['/api/listening-era-names', 'DELETE', '/api/listening-stories/eras'],
    ['/api/artist-origins', 'POST', '/api/listening-stories/origins'],
    ['/api/artist-origins', 'DELETE', '/api/artist-origins/artists'],
  ];

  let baseStoriesRev = 1;
  for (const [mutationPath, method, storiesPath] of cases) {
    const currentStoriesRev = baseStoriesRev;
    const nextStoriesRev = baseStoriesRev + 1;
    let releaseStories!: (response: Response) => void;
    const deferredStories = new Promise<Response>((resolve) => {
      releaseStories = resolve;
    });
    let releaseReport!: (response: Response) => void;
    const deferredReport = new Promise<Response>((resolve) => {
      releaseReport = resolve;
    });
    let storiesCalls = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (reqPath: string) => {
        if (reqPath.startsWith('/api/analytics/revision'))
          return json(
            revision(1, 0, '2026-09-28', 'server-a', currentStoriesRev),
          );
        if (reqPath === storiesPath) {
          storiesCalls++;
          return storiesCalls === 1
            ? deferredStories
            : analytical({ fresh: true }, 1, 0, 'server-a', nextStoriesRev);
        }
        if (reqPath === '/api/report') return deferredReport;
        return json({ saved: true });
      }),
    );

    if (currentStoriesRev > 1)
      await api('/api/analytics/revision?timezone=UTC');
    const inFlightStories = api(storiesPath);
    const inFlightReport = api<{ events: number }>('/api/report');

    await api(mutationPath, { method, body: '{}' });

    // Even before a new /api/analytics/revision poll arrives, the pre-mutation
    // stories response carrying the old stories_revision must be rejected.
    releaseStories(
      analytical({ stale: true }, 1, 0, 'server-a', currentStoriesRev),
    );
    await expect(inFlightStories).rejects.toThrow(
      'Your archive changed. Retrying this view.',
    );

    // Concurrent non-stories analytical GETs remain unaffected.
    releaseReport(analytical({ events: 11 }, 1, 0, 'server-a'));
    await expect(inFlightReport).resolves.toEqual({ events: 11 });

    // A stories GET started after the mutation completes is accepted.
    await expect(api(storiesPath)).resolves.toEqual({ fresh: true });
    baseStoriesRev = nextStoriesRev;
  }
});
