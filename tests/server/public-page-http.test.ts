import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importHistory } from '../../src/server/importer';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import {
  createPublicPage,
  PublicPageError,
} from '../../src/server/public-page';
import { openDatabase } from '../../src/server/database';
import { createApp } from '../../src/server/http';
import { createFetch } from '../../src/server/fetch';
import type { PublicPageState } from '../../src/shared/public-page';

const dbs: ReturnType<typeof openDatabase>[] = [];
afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
});
const base = 'http://127.0.0.1:3005';

function fakePage(available = true) {
  let state: PublicPageState = {
    available,
    enabled: false,
    path: null,
    built_at: null,
    empty: false,
  };
  const calls: string[] = [];
  return {
    calls,
    state: () => state,
    async setEnabled(enabled: boolean) {
      calls.push(`enabled:${enabled}`);
      state = {
        ...state,
        enabled,
        path: enabled ? '/share/' + 'a'.repeat(22) : null,
      };
      return state;
    },
    async replaceLink() {
      calls.push('link');
      return state;
    },
    async rebuild() {
      calls.push('refresh');
      state = { ...state, built_at: '2026-01-01T12:05:00.000Z' };
      return state;
    },
  };
}

async function fixture(
  options: { page?: ReturnType<typeof fakePage>; busy?: boolean } = {},
) {
  const db = openDatabase(':memory:');
  dbs.push(db);
  const page = options.page ?? fakePage();
  const app = createApp(db, {
    publicUrl: base,
    password: 'owner',
    publicPage: page,
    importJobs: options.busy ? ({ busy: () => true } as never) : undefined,
  });
  const request = (
    path: string,
    method = 'GET',
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    new Request(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const login = await app.handle(
    request('/api/session', 'POST', { password: 'owner' }),
  );
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  return { app, page, request, cookie };
}

test('the owner routes answer 401 without a session', async () => {
  const { app, request, page } = await fixture();
  for (const [path, method, body] of [
    ['/api/public-page', 'GET'],
    ['/api/public-page', 'PUT', { enabled: true }],
    ['/api/public-page/link', 'POST'],
    ['/api/public-page/refresh', 'POST'],
  ] as const)
    expect((await app.handle(request(path, method, body))).status).toBe(401);
  expect(page.calls).toEqual([]);
});

test('every session-only GET route still answers 401 without a session with the public page on', async () => {
  const { app, request } = await fixture();
  for (const path of [
    '/api/home-timeline',
    '/api/report',
    '/api/entity',
    '/api/chapters',
    '/api/preferences',
    '/api/public-page',
    '/api/export',
    '/api/backups',
  ])
    expect((await app.handle(request(path))).status).toBe(401);
});

test('signed-in owner reads, enables and replaces the link', async () => {
  const { app, request, cookie } = await fixture();
  const get = await app.handle(
    request('/api/public-page', 'GET', undefined, { cookie }),
  );
  expect(get.status).toBe(200);
  expect((await get.json()).enabled).toBe(false);
  const put = await app.handle(
    request('/api/public-page', 'PUT', { enabled: true }, { cookie }),
  );
  expect((await put.json()).enabled).toBe(true);
  const link = await app.handle(
    request('/api/public-page/link', 'POST', undefined, { cookie }),
  );
  expect(link.status).toBe(200);
  const refresh = await app.handle(
    request('/api/public-page/refresh', 'POST', undefined, { cookie }),
  );
  expect(refresh.status).toBe(200);
  expect((await refresh.json()).built_at).toBe('2026-01-01T12:05:00.000Z');
});

test('owner mutations answer 503 when the page is unavailable', async () => {
  const { app, request, cookie } = await fixture({ page: fakePage(false) });
  const get = await app.handle(
    request('/api/public-page', 'GET', undefined, { cookie }),
  );
  expect((await get.json()).available).toBe(false);
  for (const response of [
    await app.handle(
      request('/api/public-page', 'PUT', { enabled: true }, { cookie }),
    ),
    await app.handle(
      request('/api/public-page/link', 'POST', undefined, { cookie }),
    ),
    await app.handle(
      request('/api/public-page/refresh', 'POST', undefined, { cookie }),
    ),
  ]) {
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: 'The public page needs a production build.',
    });
  }
});

test('PUT with an extra key or a non-boolean answers 400', async () => {
  const { app, request, cookie, page } = await fixture();
  for (const body of [
    { enabled: true, extra: 1 },
    { enabled: 'yes' },
    { enabled: 1 },
    {},
    { other: true },
    [true],
    null,
    'enabled',
  ])
    expect(
      (await app.handle(request('/api/public-page', 'PUT', body, { cookie })))
        .status,
    ).toBe(400);
  const broken = new Request(base + '/api/public-page', {
    method: 'PUT',
    headers: { cookie },
    body: '{',
  });
  expect((await app.handle(broken)).status).toBe(400);
  expect(page.calls).toEqual([]);
});

test('a cross-site PUT is rejected with 403', async () => {
  const { app, request, cookie, page } = await fixture();
  const response = await app.handle(
    request(
      '/api/public-page',
      'PUT',
      { enabled: true },
      {
        cookie,
        Origin: 'https://other.example',
      },
    ),
  );
  expect(response.status).toBe(403);
  expect(page.calls).toEqual([]);
});

test('owner changes answer 409 while an import is running', async () => {
  const { app, request, cookie, page } = await fixture({ busy: true });
  expect(
    (
      await app.handle(
        request('/api/public-page', 'PUT', { enabled: true }, { cookie }),
      )
    ).status,
  ).toBe(409);
  expect(
    (
      await app.handle(
        request('/api/public-page/link', 'POST', undefined, { cookie }),
      )
    ).status,
  ).toBe(409);
  expect(
    (
      await app.handle(
        request('/api/public-page/refresh', 'POST', undefined, { cookie }),
      )
    ).status,
  ).toBe(409);
  expect(page.calls).toEqual([]);
});

test('POST /api/public-page/refresh answers 409 when disabled and 403 cross-site', async () => {
  const { app, request, cookie, page } = await fixture();
  const crossSite = await app.handle(
    request('/api/public-page/refresh', 'POST', undefined, {
      cookie,
      Origin: 'https://other.example',
    }),
  );
  expect(crossSite.status).toBe(403);
  const disabled = await app.handle(
    request('/api/public-page/refresh', 'POST', undefined, { cookie }),
  );
  expect(disabled.status).toBe(409);
  expect(await disabled.json()).toEqual({
    error: 'Turn on the public page before refreshing it.',
  });
  expect(page.calls).toEqual([]);
});

test('the page is answered before the API and before signed-in Home', async () => {
  const handled: string[] = [];
  const answer = new Response('shared');
  const fetch = createFetch({
    publicPage: {
      handle: (_req, url) =>
        url.pathname.startsWith('/share/') ? answer : null,
    },
    app: {
      handle: async (req) => {
        handled.push('app:' + new URL(req.url).pathname);
        return new Response('api');
      },
    },
    homePage: async (_req, url) => {
      handled.push('home:' + url.pathname);
      return null;
    },
    staticFiles: {
      handle: async () => {
        handled.push('static');
        return new Response('static');
      },
    },
  });
  const token = 'a'.repeat(22);
  expect(await fetch(new Request(`${base}/share/${token}`))).toBe(answer);
  expect(handled).toEqual([]);
  expect(await (await fetch(new Request(base + '/api/report'))).text()).toBe(
    'api',
  );
  expect(await (await fetch(new Request(base + '/'))).text()).toBe('static');
  expect(handled).toEqual(['app:/api/report', 'home:/', 'static']);
});

test('switching on through the route builds the copy in the same request', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'spotystats-public-http-'));
  const db = openDatabase(':memory:');
  dbs.push(db);
  importHistory(db, 'one.json', [
    {
      ts: '2026-01-01T00:30:00Z',
      ms_played: 60000,
      master_metadata_track_name: 'Song',
      master_metadata_album_artist_name: 'Test Artist',
      master_metadata_album_album_name: 'Album',
    },
  ]);
  const analytics = createAnalyticsService(db);
  const publicPage = await createPublicPage(db, {
    directory,
    analytics,
    rendering: { template: () => '<head></head><p>public</p>', build: 'b1' },
    origin: 'https://share.test',
    timezone: () => 'UTC',
    hosts: (url) => app.acceptsHost(url),
    busy: () => app.backgroundBusy(),
  });
  const app: ReturnType<typeof createApp> = createApp(db, {
    publicUrl: base,
    password: 'owner',
    analyticsService: analytics,
    publicPage,
  });
  try {
    const login = await app.handle(
      new Request(base + '/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'owner' }),
      }),
    );
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    const put = await app.handle(
      new Request(base + '/api/public-page', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', cookie },
        body: JSON.stringify({ enabled: true }),
      }),
    );
    const state = await put.json();
    expect(state.built_at).not.toBeNull();
    const url = new URL(state.path, base);
    const visit = await publicPage.handle(new Request(url), url);
    expect(visit?.status).toBe(200);
    importHistory(db, 'two.json', [
      {
        ts: '2026-01-01T01:30:00Z',
        ms_played: 60000,
        master_metadata_track_name: 'Song 2',
        master_metadata_album_artist_name: 'Test Artist',
        master_metadata_album_album_name: 'Album',
      },
    ]);
    const refreshed = await app.handle(
      new Request(base + '/api/public-page/refresh', {
        method: 'POST',
        headers: { cookie },
      }),
    );
    expect(refreshed.status).toBe(200);
    const nextState = await refreshed.json();
    expect(nextState.built_at).not.toBeNull();
  } finally {
    analytics.close?.();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('POST /api/public-page/refresh answers 500 with a message when the build fails', async () => {
  const page = fakePage();
  await page.setEnabled(true);
  page.calls.length = 0;
  page.rebuild = async () => {
    page.calls.push('refresh');
    throw new PublicPageError("Couldn't rebuild the public page.", 500);
  };
  const { app, request, cookie } = await fixture({ page });
  const response = await app.handle(
    request('/api/public-page/refresh', 'POST', undefined, { cookie }),
  );
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({
    error: "Couldn't rebuild the public page.",
  });
  expect(page.calls).toEqual(['refresh']);
});

test('refreshing or switching on the public page turns off the idle timeout; other public page routes keep it', async () => {
  const calls: [string, number][] = [];
  const server = {
    requestIP: () => null,
    timeout: (req: Request, seconds: number) => {
      calls.push([new URL(req.url).pathname, seconds]);
    },
  };
  const fetch = createFetch({
    app: { handle: async () => new Response('ok') },
    staticFiles: { handle: async () => new Response('static') },
  });
  await fetch(
    new Request(base + '/api/public-page/refresh', { method: 'POST' }),
    server,
  );
  await fetch(new Request(base + '/api/public-page'), server);
  await fetch(
    new Request(base + '/api/public-page', { method: 'PUT' }),
    server,
  );
  await fetch(
    new Request(base + '/api/public-page/link', { method: 'POST' }),
    server,
  );
  expect(calls).toEqual([
    ['/api/public-page/refresh', 0],
    ['/api/public-page', 0],
  ]);
});
