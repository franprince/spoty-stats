import { afterEach, expect, test } from 'bun:test';
import { gunzipSync } from 'node:zlib';
import { openDatabase, bumpRevision } from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import { createApp } from '../../src/server/http';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import { createCalculator } from '../../src/server/analytics-cache/calculator';
import { createHomePage, homeTemplate } from '../../src/server/home-page';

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
  expect((await bootstrap('/?tab=home&month=2026-01')).month).toBe('2026-01');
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
