import { afterEach, expect, test } from 'bun:test';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDatabase } from '../../src/server/database';
import { createApp } from '../../src/server/http';
import { createStaticHandler } from '../../src/server/static';

const base = 'http://127.0.0.1:3005';
const root = join(import.meta.dir, '../..');
const html = readFileSync(join(root, 'index.html'), 'utf8');
const manifest = JSON.parse(
  readFileSync(join(root, 'public/manifest.webmanifest'), 'utf8'),
) as {
  name: string;
  short_name: string;
  start_url: string;
  scope: string;
  display: string;
  theme_color: string;
  background_color: string;
  icons: { src: string; sizes: string; type: string; purpose: string }[];
};
/** Width and height from a PNG's IHDR chunk. */
function pngSize(path: string) {
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, 8).toString('latin1')).toBe('\x89PNG\r\n\x1a\n');
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}
const cleanups: (() => void)[] = [];
afterEach(() =>
  cleanups
    .splice(0)
    .reverse()
    .forEach((close) => close()),
);
/** The built site as the server sees it: `public/` copied beside index.html. */
function site() {
  const dir = mkdtempSync(join(tmpdir(), 'spoty-installable-'));
  cpSync(join(root, 'public'), dir, { recursive: true });
  cpSync(join(root, 'index.html'), join(dir, 'index.html'));
  const handler = createStaticHandler(dir);
  cleanups.push(() => {
    handler.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return (path: string, method = 'GET') =>
    handler.handle(new Request('http://local' + path, { method }));
}

test('the manifest describes a standalone Music Stats app in the default (dark) theme colors', () => {
  expect(manifest).toMatchObject({
    name: 'Music Stats',
    start_url: '/',
    scope: '/',
    display: 'standalone',
  });
  // Launcher labels are cut at about twelve characters.
  expect(manifest.short_name.length).toBeLessThanOrEqual(12);
  const initial = /<meta name="theme-color" content="(#[0-9a-f]{6})"/.exec(
    html,
  )![1];
  expect(manifest.theme_color).toBe(initial);
  expect(manifest.background_color).toBe(initial);
});

test('every manifest icon exists at its declared size, including a maskable one', () => {
  expect(
    manifest.icons.map((icon) => `${icon.sizes} ${icon.purpose}`).sort(),
  ).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
  for (const icon of manifest.icons) {
    expect(icon.type).toBe('image/png');
    expect(icon.src.startsWith('/')).toBe(true);
    expect(pngSize(join(root, 'public', icon.src))).toBe(icon.sizes);
  }
});

test('index.html links the manifest and a 180px touch icon before the theme script', () => {
  expect(html).toContain(
    '<link rel="manifest" href="/manifest.webmanifest" />',
  );
  const touch =
    /<link rel="apple-touch-icon" sizes="180x180" href="(\/[^"]+)" \/>/.exec(
      html,
    );
  expect(touch).not.toBeNull();
  expect(pngSize(join(root, 'public', touch![1]))).toBe('180x180');
  // The inline script still finds the theme-color meta it updates for dark mode.
  expect(html.indexOf('<meta name="theme-color"')).toBeGreaterThan(-1);
  expect(html.indexOf('<meta name="theme-color"')).toBeLessThan(
    html.indexOf('<script>'),
  );
});

test('no service worker is shipped: private data is never cached offline', () => {
  expect(html).not.toMatch(/serviceWorker/i);
  expect(readFileSync(join(root, 'src/main.tsx'), 'utf8')).not.toMatch(
    /serviceWorker/i,
  );
  for (const file of ['sw.js', 'service-worker.js'])
    expect(existsSync(join(root, 'public', file))).toBe(false);
  expect(manifest).not.toHaveProperty('serviceworker');
});

test('unused template and attribution assets are absent from public/', async () => {
  const request = site();
  for (const path of [
    '/vite.svg',
    '/spotify-logo.svg',
    '/spotify-logo-source.md',
  ]) {
    expect(existsSync(join(root, 'public', path))).toBe(false);
    expect((await request(path)).headers.get('Content-Type')).toStartWith(
      'text/html',
    );
  }
});

test('the manifest and icons are served without a session and with correct types', async () => {
  const request = site();
  const served = await request('/manifest.webmanifest');
  expect(served.status).toBe(200);
  expect(served.headers.get('Content-Type')).toBe('application/manifest+json');
  expect(served.headers.get('X-Content-Type-Options')).toBe('nosniff');
  // Never long-lived: a changed manifest or icon is picked up on the next visit.
  expect(served.headers.get('Cache-Control')).toBe('no-cache');
  expect(served.headers.get('Set-Cookie')).toBeNull();
  expect(await served.json()).toEqual(manifest);
  const head = await request('/manifest.webmanifest', 'HEAD');
  expect(head.headers.get('Content-Type')).toBe('application/manifest+json');
  expect(await head.text()).toBe('');
  for (const path of [
    ...manifest.icons.map((icon) => icon.src),
    '/apple-touch-icon.png',
  ]) {
    const icon = await request(path);
    expect(icon.status).toBe(200);
    expect(icon.headers.get('Content-Type')).toBe('image/png');
    expect(icon.headers.get('Cache-Control')).toBe('no-cache');
    expect((await icon.bytes()).byteLength).toBe(
      readFileSync(join(root, 'public', path)).byteLength,
    );
  }
  // A missing file falls back to the app page; it never borrows the manifest type.
  expect(
    (await request('/missing.webmanifest')).headers.get('Content-Type'),
  ).toStartWith('text/html');
  expect((await request('/manifest.webmanifest', 'POST')).status).toBe(405);
});

test('public install files do not open any API route', async () => {
  const db = openDatabase(':memory:');
  const app = createApp(db, { publicUrl: base, password: 'test-only' });
  cleanups.push(() => {
    app.close();
    db.close();
  });
  for (const path of [
    '/api/report',
    '/api/analytics/revision',
    '/api/manifest.webmanifest',
    '/api/icons/icon-192.png',
    '/api/apple-touch-icon.png',
  ]) {
    const response = await app.handle(new Request(base + path));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: 'Sign in to your archive.',
    });
  }
});
