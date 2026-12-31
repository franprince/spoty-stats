import { afterEach, expect, test } from 'bun:test';
import { gunzipSync, gzipSync } from 'node:zlib';
import { openDatabase, bumpRevision } from '../../src/server/database';
import { bumpCatalogRevision } from '../../src/server/catalog/storage';
import { importHistory } from '../../src/server/importer';
import { createApp } from '../../src/server/http';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import { createCalculator } from '../../src/server/analytics-cache/calculator';
import {
  createHomePage,
  homeTemplate,
  type HomePageCacheOptions,
} from '../../src/server/home-page';

const origin = 'http://127.0.0.1:3005';
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const close of cleanups.splice(0)) close();
});

async function fixture(wait?: Promise<void>) {
  const db = openDatabase(':memory:');
  const title = 'Track </script><script>oops()</script> $&';
  importHistory(db, 'home.json', [
    {
      ts: '2026-01-01T00:30:00Z',
      ms_played: 1000,
      master_metadata_track_name: title,
      master_metadata_album_artist_name: 'Test Artist',
      master_metadata_album_album_name: 'Album',
    },
  ]);
  const calculate = createCalculator(db);
  const analytics = createAnalyticsService(db, {
    execute: async (request, now) => {
      await wait;
      return calculate(request, now);
    },
  });
  const password = 'fixture-password';
  const app = createApp(db, {
    analyticsService: analytics,
    password,
    publicUrl: origin,
  });
  cleanups.push(() => {
    app.close();
    db.close();
  });
  const template = homeTemplate(
    '<head></head><div id="root"></div>',
    {
      'src/components/home/Home.tsx': {
        file: 'home.js',
        imports: ['art'],
        css: ['home.css'],
      },
      art: { file: 'art.js', css: ['art.css'] },
    },
    ({ timeline }) => '<p>' + timeline.summary.events + '</p>',
  );
  const page = createHomePage(db, app, analytics, template, 'UTC');
  const login = await app.handle(
    new Request(origin + '/api/session', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  );
  const cookie = login.headers.getSetCookie()[0].split(';')[0];
  const load = (
    path = '/',
    headers: HeadersInit = { cookie },
    method = 'GET',
  ) => {
    const url = new URL(path, origin);
    return page(new Request(url, { method, headers }), url);
  };
  return { db, app, cookie, load, analytics, title };
}

test('only authorized Home requests receive private HTML with escaped data, saved timezone and styles', async () => {
  const { app, cookie, load, analytics, title } = await fixture();
  expect(await load('/', {})).toBeNull();
  expect(await load('http://untrusted.example/')).toBeNull();
  expect(await load('/?tab=favorites')).toBeNull();
  expect(await load('/assets/unknown.js')).toBeNull();
  expect(await load('/', { cookie }, 'HEAD')).toBeNull();
  expect(analytics.stats.computations).toBe(0);
  await app.handle(
    new Request(origin + '/api/preferences', {
      method: 'PATCH',
      headers: { cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ timezone: 'America/Argentina/Buenos_Aires' }),
    }),
  );
  const response = await load('/?tab=home', {
    cookie,
    'Accept-Encoding': 'gzip',
  });
  expect(response?.headers.get('Cache-Control')).toBe('private, no-store');
  expect(response?.headers.get('Vary')).toContain('Cookie');
  const html = gunzipSync(await response!.bytes()).toString();
  expect(html).toContain('<p>1</p>');
  expect(html).toContain('/art.css');
  expect(html).toContain('/home.css');
  expect(html).not.toContain('<script>oops()');
  expect(html).not.toContain(cookie);
  const data = JSON.parse(
    html.match(/type="application\/json">(.+)<\/script>/)![1],
  );
  expect(data.timeline.view).toBe('overview');
  expect(data.timeline.detail_month).toBeUndefined();
  expect(data.timeline.months[0].songs).toEqual([]);
  expect(data.timeline.summary.songs[0].name).toBe(title);
  expect(data.timeline.from).toBe('2025-12-31');
  expect(data.session.authenticated).toBe(true);
  expect(data.timeline.revision).toBe(
    data.revision.revision + ':' + data.revision.catalog_revision,
  );
  expect((await load('/index.html'))?.status).toBe(200);
  expect(analytics.stats.computations).toBe(1);
});

test('passes a valid ?month= to the server render and drops an invalid one', async () => {
  const { load } = await fixture();
  const bootstrap = async (path: string) => {
    const html = await load(path)!.then((response) => response!.text());
    return JSON.parse(
      html.match(/type="application\/json">(.+)<\/script>/)![1],
    );
  };
  const withMonth = await bootstrap('/?tab=home&month=2026-01');
  expect(withMonth.month).toBe('2026-01');
  expect(withMonth.timeline.view).toBe('overview');
  expect(withMonth.timeline.detail_month).toBe('2026-01');
  expect(withMonth.timeline.months[0].songs).toHaveLength(1);
  // The client reads these as the summary, so the server must too.
  for (const month of ['2026-1', '2026-01x', 'latest', ''])
    expect(
      (await bootstrap('/?tab=home&month=' + month)).month,
    ).toBeUndefined();
  expect((await bootstrap('/?tab=home')).month).toBeUndefined();
});

test('leaves a Home link that carries filters to the browser', async () => {
  const { load } = await fixture();
  // The server renders only the default filters, so hydrating any other
  // selection would mismatch; the shell opens instead.
  for (const query of [
    'range=28d',
    'range=28d&anchor=today',
    'range=custom&from=2026-01-01&to=2026-01-31',
    'content=podcast',
    'minimum_ms=30000',
  ])
    expect(await load('/?tab=home&' + query)).toBeNull();
  expect((await load('/?tab=home&month=2026-01'))?.status).toBe(200);
  expect((await load('/?tab=home'))?.status).toBe(200);
});

test('logout or a new revision during rendering prevents delivery', async () => {
  for (const action of ['logout', 'revision']) {
    const gate = Promise.withResolvers<void>();
    const { db, app, cookie, load } = await fixture(gate.promise);
    const response = load();
    if (action === 'logout')
      await app.handle(
        new Request(origin + '/api/session', {
          method: 'DELETE',
          headers: { cookie },
        }),
      );
    else bumpRevision(db);
    gate.resolve();
    expect(await response).toBeNull();
  }
});

test('a slow Home returns control to the shell while the same calculation remains available', async () => {
  const gate = Promise.withResolvers<void>();
  const { load, analytics } = await fixture(gate.promise);
  expect(await load()).toBeNull();
  const next = load();
  gate.resolve();
  expect((await next)?.status).toBe(200);
  expect(analytics.stats.computations).toBe(1);
  expect(analytics.stats.joined).toBe(1);
});

async function instrumentedFixture(
  options: {
    wait?: Promise<void>;
    now?: () => number;
    cache?: HomePageCacheOptions;
    passkeysOverride?: () => {
      enabled: boolean;
      available: boolean;
      rp_id: string;
      reason: string | null;
    };
  } = {},
) {
  const db = openDatabase(':memory:');
  importHistory(db, 'home.json', [
    {
      ts: '2026-01-01T00:30:00Z',
      ms_played: 1000,
      master_metadata_track_name: 'Track One',
      master_metadata_album_artist_name: 'Test Artist',
      master_metadata_album_album_name: 'Album',
    },
  ]);
  const calculate = createCalculator(db);
  const analytics = createAnalyticsService(db, {
    now: options.now,
    execute: async (request, now) => {
      await options.wait;
      return calculate(request, now);
    },
  });
  const counts = {
    analyticsHandle: 0,
    template: 0,
    compress: 0,
  };
  const wrappedAnalytics: typeof analytics = {
    ...analytics,
    handle(req, url) {
      counts.analyticsHandle++;
      return analytics.handle(req, url);
    },
  };
  const authInput = crypto.randomUUID();
  const app = createApp(db, {
    analyticsService: analytics,
    password: authInput,
    publicUrl: origin,
  });
  cleanups.push(() => {
    app.close();
    db.close();
  });
  const wrappedApp: Pick<typeof app, 'pageSession'> = {
    pageSession(req) {
      const session = app.pageSession(req);
      if (!session || !options.passkeysOverride) return session;
      return { ...session, passkeys: options.passkeysOverride() };
    },
  };
  const baseTemplate = homeTemplate(
    '<head></head><div id="root"></div>',
    {
      'src/components/home/Home.tsx': {
        file: 'home.js',
        imports: ['art'],
        css: ['home.css'],
      },
      art: { file: 'art.js', css: ['art.css'] },
    },
    ({ timeline, session, month }) =>
      `<p>${timeline.summary.events}:${session.preferences?.theme ?? 'default'}:${month ?? ''}</p>`,
  );
  const wrappedTemplate: typeof baseTemplate = (initial, head) => {
    counts.template++;
    return baseTemplate(initial, head);
  };
  const page = createHomePage(
    db,
    wrappedApp,
    wrappedAnalytics,
    wrappedTemplate,
    'UTC',
    {
      ...options.cache,
      compress: async (input) => {
        counts.compress++;
        if (options.cache?.compress) return options.cache.compress(input);
        const zipped = gzipSync(input, { level: 4 });
        return new Uint8Array(
          zipped.buffer,
          zipped.byteOffset,
          zipped.byteLength,
        );
      },
    },
  );
  const login = async () => {
    const res = await app.handle(
      new Request(origin + '/api/session', {
        method: 'POST',
        body: JSON.stringify({ password: authInput }),
      }),
    );
    return res.headers.getSetCookie()[0].split(';')[0];
  };
  const cookie = await login();
  const load = (
    path = '/',
    headers: HeadersInit = { cookie },
    method = 'GET',
    signal?: AbortSignal,
  ) => {
    const url = new URL(path, origin);
    return page(new Request(url, { method, headers, signal }), url);
  };
  return { db, app, cookie, login, load, analytics, counts };
}

test('repeated authenticated GET / serves identical gzip and raw HTML from cache without re-rendering', async () => {
  const { load, cookie, counts } = await instrumentedFixture();
  const first = await load('/', { cookie, 'Accept-Encoding': 'gzip' });
  expect(first?.status).toBe(200);
  expect(first?.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
  expect(first?.headers.get('Cache-Control')).toBe('private, no-store');
  expect(first?.headers.get('Vary')).toBe('Cookie, Accept-Encoding');
  expect(first?.headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(first?.headers.get('Content-Encoding')).toBe('gzip');
  const firstBytes = await first!.bytes();
  expect(counts).toEqual({ analyticsHandle: 1, template: 1, compress: 1 });

  const second = await load('/', { cookie, 'Accept-Encoding': 'gzip' });
  expect(second?.status).toBe(200);
  expect(second?.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
  expect(second?.headers.get('Cache-Control')).toBe('private, no-store');
  expect(second?.headers.get('Vary')).toBe('Cookie, Accept-Encoding');
  expect(second?.headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(second?.headers.get('Content-Encoding')).toBe('gzip');
  expect(await second!.bytes()).toEqual(firstBytes);
  expect(counts).toEqual({ analyticsHandle: 1, template: 1, compress: 1 });

  const plain = await load('/index.html', { cookie });
  expect(plain?.status).toBe(200);
  expect(plain?.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
  expect(plain?.headers.get('Cache-Control')).toBe('private, no-store');
  expect(plain?.headers.get('Vary')).toBe('Cookie, Accept-Encoding');
  expect(plain?.headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(plain?.headers.get('Content-Encoding')).toBeNull();
  expect(await plain!.text()).toBe(gunzipSync(firstBytes).toString());
  expect(counts).toEqual({ analyticsHandle: 1, template: 1, compress: 1 });
});

test('cache invalidates on archive revision, catalog revision, local day, month, preferences, and passkey status', async () => {
  let currentNow = Date.parse('2026-06-15T12:00:00Z');
  let passkeyStatus = {
    enabled: false,
    available: false,
    rp_id: '127.0.0.1',
    reason: null as string | null,
  };
  const { db, app, cookie, load, counts } = await instrumentedFixture({
    now: () => currentNow,
    passkeysOverride: () => ({ ...passkeyStatus }),
  });

  // Initial miss
  expect((await load('/', { cookie }))?.status).toBe(200);
  expect(counts.template).toBe(1);

  // Archive revision bump -> miss
  bumpRevision(db);
  expect((await load('/', { cookie }))?.status).toBe(200);
  expect(counts.template).toBe(2);

  // Catalog revision bump -> miss
  bumpCatalogRevision(db);
  expect((await load('/', { cookie }))?.status).toBe(200);
  expect(counts.template).toBe(3);

  // Local day rollover -> miss
  currentNow = Date.parse('2026-06-16T12:00:00Z');
  expect((await load('/', { cookie }))?.status).toBe(200);
  expect(counts.template).toBe(4);

  // Month query parameter -> miss
  const monthRes = await load('/?month=2026-01', { cookie });
  expect(monthRes?.status).toBe(200);
  expect(await monthRes!.text()).toContain(':2026-01</p>');
  expect(counts.template).toBe(5);

  // Preference changes (theme, timezone, reducedMotion) -> miss each time
  for (const patch of [
    { theme: 'dark' },
    { timezone: 'America/New_York' },
    { reducedMotion: true },
  ]) {
    await app.handle(
      new Request(origin + '/api/preferences', {
        method: 'PATCH',
        headers: { cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      }),
    );
    const before = counts.template;
    const res = await load('/', { cookie });
    expect(res?.status).toBe(200);
    expect(counts.template).toBe(before + 1);
  }

  // Passkey status change -> miss
  const beforePasskey = counts.template;
  passkeyStatus = { ...passkeyStatus, enabled: true, available: true };
  expect((await load('/', { cookie }))?.status).toBe(200);
  expect(counts.template).toBe(beforePasskey + 1);
});

test('unauthenticated and logged-out requests return null even when cache is warm', async () => {
  const { app, cookie, load, counts } = await instrumentedFixture();
  expect((await load('/', { cookie }))?.status).toBe(200);
  expect(counts.template).toBe(1);

  // Unauthenticated request must never read from cache
  expect(await load('/', {})).toBeNull();

  // Logout invalidates the session; cached entry must not be served
  await app.handle(
    new Request(origin + '/api/session', {
      method: 'DELETE',
      headers: { cookie },
    }),
  );
  expect(await load('/', { cookie })).toBeNull();
  expect(counts.template).toBe(1);
});

test('concurrent GET / requests on a cold cache key coalesce into one render and compression', async () => {
  const gate = Promise.withResolvers<void>();
  const { app, cookie, login, load, counts } = await instrumentedFixture({
    wait: gate.promise,
  });
  const secondCookie = await login();

  const p1 = load('/', { cookie, 'Accept-Encoding': 'gzip' });
  const p2 = load('/index.html', { cookie: secondCookie });
  const p3 = load('/?tab=home', { cookie, 'Accept-Encoding': 'gzip' });

  // Log out secondCookie mid-flight while cookie stays authenticated
  await app.handle(
    new Request(origin + '/api/session', {
      method: 'DELETE',
      headers: { cookie: secondCookie },
    }),
  );
  gate.resolve();

  const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
  expect(r1?.status).toBe(200);
  expect(r1?.headers.get('Content-Encoding')).toBe('gzip');
  expect(r2).toBeNull();
  expect(r3?.status).toBe(200);
  expect(r3?.headers.get('Content-Encoding')).toBe('gzip');
  expect(await r1!.bytes()).toEqual(await r3!.bytes());
  expect(counts).toEqual({ analyticsHandle: 1, template: 1, compress: 1 });

  // Follow-up request hits the populated cache
  expect((await load('/', { cookie }))?.status).toBe(200);
  expect(counts).toEqual({ analyticsHandle: 1, template: 1, compress: 1 });
});

test('Home SSR cache evicts entries under MemoryCache entry and byte limits', async () => {
  // Entry limit = 2
  const entryLimited = await instrumentedFixture({
    cache: { maxEntries: 2, maxBytes: 8 * 1024 * 1024 },
  });
  expect((await entryLimited.load('/?month=2026-01'))?.status).toBe(200);
  expect((await entryLimited.load('/?month=2026-02'))?.status).toBe(200);
  expect(entryLimited.counts.template).toBe(2);
  // Both 2026-01 and 2026-02 are cached
  expect((await entryLimited.load('/?month=2026-01'))?.status).toBe(200);
  expect(entryLimited.counts.template).toBe(2);
  // Adding 2026-03 evicts LRU (2026-02)
  expect((await entryLimited.load('/?month=2026-03'))?.status).toBe(200);
  expect(entryLimited.counts.template).toBe(3);
  // 2026-01 is still cached, 2026-02 was evicted
  expect((await entryLimited.load('/?month=2026-01'))?.status).toBe(200);
  expect(entryLimited.counts.template).toBe(3);
  expect((await entryLimited.load('/?month=2026-02'))?.status).toBe(200);
  expect(entryLimited.counts.template).toBe(4);

  // Byte limit smaller than a single entry prevents caching
  const byteLimited = await instrumentedFixture({
    cache: { maxEntries: 16, maxBytes: 64 },
  });
  expect((await byteLimited.load('/?month=2026-01'))?.status).toBe(200);
  expect((await byteLimited.load('/?month=2026-01'))?.status).toBe(200);
  expect(byteLimited.counts.template).toBe(2);
});

test('single-flight map bounds concurrent distinct cold keys', async () => {
  const gate = Promise.withResolvers<void>();
  const { load } = await instrumentedFixture({
    wait: gate.promise,
    cache: { maxInFlight: 1 },
  });
  const first = load('/?month=2026-01');
  const overflow = load('/?month=2026-02');
  expect(await overflow).toBeNull();
  gate.resolve();
  expect((await first)?.status).toBe(200);
});

test('aborted caller signal returns null without cancelling a coalesced peer or reading analytics when pre-aborted', async () => {
  const preAborted = new AbortController();
  preAborted.abort();
  const gate = Promise.withResolvers<void>();
  const { load, cookie, counts } = await instrumentedFixture({
    wait: gate.promise,
  });

  // Already-aborted request exits before analytics or rendering
  expect(await load('/', { cookie }, 'GET', preAborted.signal)).toBeNull();
  expect(counts).toEqual({ analyticsHandle: 0, template: 0, compress: 0 });

  // Mid-flight abort only cancels the aborted caller, not the coalesced peer
  const callerAbort = new AbortController();
  const cancelled = load('/', { cookie }, 'GET', callerAbort.signal);
  const peer = load('/index.html', { cookie });
  callerAbort.abort();
  expect(await cancelled).toBeNull();

  gate.resolve();
  expect((await peer)?.status).toBe(200);
  expect(counts).toEqual({ analyticsHandle: 1, template: 1, compress: 1 });

  // Subsequent request hits the cache populated by the surviving peer
  expect((await load('/', { cookie }))?.status).toBe(200);
  expect(counts).toEqual({ analyticsHandle: 1, template: 1, compress: 1 });
});

test('mid-flight logout does not populate the SSR cache for subsequent sessions', async () => {
  const gate = Promise.withResolvers<void>();
  const { app, cookie, login, load, counts } = await instrumentedFixture({
    wait: gate.promise,
  });

  const pending = load('/', { cookie });
  await app.handle(
    new Request(origin + '/api/session', {
      method: 'DELETE',
      headers: { cookie },
    }),
  );
  gate.resolve();
  expect(await pending).toBeNull();
  expect(counts.template).toBe(1);

  // Fresh authenticated session must not observe a cached entry from the logged-out flight
  const freshCookie = await login();
  expect((await load('/', { cookie: freshCookie }))?.status).toBe(200);
  expect(counts.template).toBe(2);
});

test('compression failure preserves uncompressed HTML response and caches it safely', async () => {
  const { cookie, load, counts } = await instrumentedFixture({
    cache: {
      compress: async () => {
        throw new Error('forced gzip failure');
      },
    },
  });

  const plain = await load('/', { cookie });
  expect(plain?.status).toBe(200);
  expect(plain?.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
  expect(plain?.headers.get('Cache-Control')).toBe('private, no-store');
  expect(plain?.headers.get('Vary')).toBe('Cookie, Accept-Encoding');
  expect(plain?.headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(plain?.headers.get('Content-Encoding')).toBeNull();
  const html = await plain!.text();
  expect(html).toContain('<p>1:default:</p>');
  expect(html).toContain('id="home-bootstrap"');
  expect(counts).toEqual({ analyticsHandle: 1, template: 1, compress: 1 });

  // Subsequent non-gzip and gzip-accepting requests serve cached uncompressed HTML
  const cachedPlain = await load('/index.html', { cookie });
  expect(cachedPlain?.status).toBe(200);
  expect(cachedPlain?.headers.get('Content-Encoding')).toBeNull();
  expect(await cachedPlain!.text()).toBe(html);

  const gzipFallback = await load('/', { cookie, 'Accept-Encoding': 'gzip' });
  expect(gzipFallback?.status).toBe(200);
  expect(gzipFallback?.headers.get('Content-Encoding')).toBeNull();
  expect(await gzipFallback!.text()).toBe(html);
  expect(counts).toEqual({ analyticsHandle: 1, template: 1, compress: 1 });
});
