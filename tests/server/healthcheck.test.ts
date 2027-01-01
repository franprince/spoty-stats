import { afterEach, expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createApp } from '../../src/server/http';
import {
  closeDatabases,
  memory,
  onBeforeDatabaseClose,
} from './fixtures/database';

afterEach(closeDatabases);

async function probe(port: number, publicUrl = '') {
  const child = Bun.spawn([process.execPath, 'src/server/healthcheck.ts'], {
    cwd: new URL('../..', import.meta.url).pathname,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      PUBLIC_URL: publicUrl,
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return child.exited;
}

test.each([
  'https://stats.example.invalid',
  'https://stats.example.invalid:8443',
])(
  'container probe works behind HTTPS at %s without bypassing auth',
  async (publicUrl) => {
    const db = openDatabase(':memory:');
    const app = createApp(db, { publicUrl, password: 'test-only-password' });
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: app.handle,
    });
    try {
      const local = `http://127.0.0.1:${server.port}`;
      // Reproduce the old health check's failure with the loopback Host header.
      expect((await fetch(`${local}/api/health`)).status).toBe(403);
      expect(await probe(server.port!)).toBe(1);
      expect(await probe(server.port!, publicUrl)).toBe(0);
      expect(
        (
          await fetch(`${local}/api/archive`, {
            headers: { Host: new URL(publicUrl).host },
          })
        ).status,
      ).toBe(401);
    } finally {
      await server.stop(true);
      db.close();
    }
  },
);

test('probe uses the configured container port and default local origin', async () => {
  const db = openDatabase(':memory:');
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => new Response(null, { status: 503 }),
  });
  const app = createApp(db, {
    publicUrl: `http://127.0.0.1:${server.port}`,
    password: 'test-only-password',
  });
  server.reload({ fetch: app.handle });
  try {
    expect(await probe(server.port!)).toBe(0);
  } finally {
    await server.stop(true);
    db.close();
  }
});

test.each([
  { status: 503, body: '{"ok":true}' },
  { status: 200, body: '{"ok":false}' },
  { status: 200, body: '<html>Frontend fallback</html>' },
  { status: 302, body: '' },
])('probe fails on an unhealthy response: %j', async ({ status, body }) => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      new Response(body, {
        status,
        headers: { Location: '/api/health' },
      }),
  });
  try {
    expect(await probe(server.port!)).toBe(1);
  } finally {
    await server.stop(true);
  }
});

test('probe succeeds against a shared-fixture in-memory server and preserves host checks', async () => {
  const db = memory();
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => new Response(null, { status: 503 }),
  });
  onBeforeDatabaseClose(() => server.stop(true));
  const local = `http://127.0.0.1:${server.port}`;
  const app = createApp(db, { publicUrl: local });
  server.reload({ fetch: app.handle });
  expect(await probe(server.port!)).toBe(0);
  const health = await fetch(`${local}/api/health`);
  expect(health.status).toBe(200);
  expect(await health.json()).toEqual({ ok: true });
  expect(
    (
      await fetch(`${local}/api/health`, {
        headers: { Host: 'untrusted.example.invalid' },
      })
    ).status,
  ).toBe(403);
});
