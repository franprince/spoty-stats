import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDatabase, writeState } from '../../src/server/database';
import { createApp } from '../../src/server/http';
import { createExports } from '../../src/server/exporter';
import { importHistory } from '../../src/server/importer';

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});
const recent = (played_at: string) => ({
  played_at,
  track: {
    id: 'AAAAAAAAAAAAAAAAAAAAAA',
    uri: 'spotify:track:AAAAAAAAAAAAAAAAAAAAAA',
    name: 'Synthetic export fixture',
    duration_ms: 123456,
    artists: [{ name: 'Synthetic artist' }],
  },
});

test('prepared export HTTP protects frozen files and confirms only the captured arrival snapshot', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spotystats-export-http-'));
  const path = join(root, 'archive.db');
  const db = openDatabase(path);
  const exports = await createExports(db, path);
  cleanups.push(async () => {
    await exports.close();
    db.close();
    await rm(root, { recursive: true, force: true });
  });
  const origin = 'https://exports.test';
  const app = createApp(db, {
    publicUrl: origin,
    password: 'fixture-only',
    exports,
  });
  let cookie = '';
  const request = (
    path: string,
    method = 'GET',
    data?: unknown,
    override: Record<string, string> = {},
  ) =>
    app.handle(
      new Request(origin + path, {
        method,
        headers: {
          Origin: origin,
          ...(cookie ? { Cookie: cookie } : {}),
          ...override,
        },
        ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      }),
    );
  expect(
    (await request('/api/exports', 'POST', { source: 'recent' })).status,
  ).toBe(401);
  const login = await request('/api/session', 'POST', {
    password: 'fixture-only',
  });
  cookie = login.headers.get('set-cookie')!.split(';')[0];
  importHistory(db, 'recent.json', [recent('2026-09-12T00:00:00Z')]);
  writeState(db, 'spotify_tokens', 'fixture-secret-not-for-export');
  expect(
    (
      await request(
        '/api/exports',
        'POST',
        {},
        { Origin: 'https://foreign.test' },
      )
    ).status,
  ).toBe(403);
  expect(
    (await request('/api/exports', 'POST', { from: '2026-02-30' })).status,
  ).toBe(400);
  const prepared = await request('/api/exports', 'POST', {
    source: 'recent',
    incremental: true,
  });
  expect(prepared.status).toBe(200);
  const first = await prepared.json();
  expect(first.observations).toBe(1);
  const downloadPath = '/api/exports/' + first.id;
  expect(
    (await request(downloadPath, 'GET', undefined, { Cookie: '' })).status,
  ).toBe(401);
  const downloaded = await request(downloadPath);
  expect(downloaded.headers.get('cache-control')).toBe('no-store');
  const text = await downloaded.text();
  expect(Buffer.byteLength(text)).toBe(first.bytes);
  expect(text).not.toContain('fixture-secret-not-for-export');
  expect(JSON.parse(text).observations[0].ms_played).toBeNull();
  expect(JSON.parse(text).observations[0].track_duration_ms).toBe(123456);
  // Arrives later but has an older play time; it must not be skipped by confirmation.
  importHistory(db, 'late.json', [recent('2020-01-01T00:00:00Z')]);
  expect(await (await request(downloadPath)).text()).toBe(text);
  expect((await request(downloadPath + '/confirm', 'POST')).status).toBe(200);
  expect((await request(downloadPath, 'DELETE')).status).toBe(200);
  const next = await (
    await request('/api/exports', 'POST', {
      source: 'recent',
      incremental: true,
    })
  ).json();
  expect(next.observations).toBe(1);
  const remaining = await (await request('/api/exports/' + next.id)).json();
  expect(remaining.observations[0].occurred_at).toBe(
    Date.parse('2020-01-01T00:00:00Z'),
  );
  expect((await request('/api/exports/' + next.id, 'DELETE')).status).toBe(200);
  const again = await (
    await request('/api/exports', 'POST', {
      source: 'recent',
      incremental: true,
    })
  ).json();
  expect(again.observations).toBe(1); // Discard does not confirm.
  expect((await request('/api/export')).status).toBe(200); // Full backup remains available.
});
