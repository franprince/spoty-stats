#!/usr/bin/env bun
// The running server owns OAuth state, refreshes, polling and disconnects.
// This client never opens SQLite or creates a second Spotify worker.
async function main() {
  const server = new URL(
    process.env.SPOTY_STATS_SERVER_URL ||
      `http://127.0.0.1:${process.env.PORT || '3005'}`,
  );
  if (
    server.username ||
    server.password ||
    server.pathname !== '/' ||
    server.search ||
    server.hash ||
    !['http:', 'https:'].includes(server.protocol) ||
    (server.protocol === 'http:' &&
      !['127.0.0.1', 'localhost', '[::1]'].includes(server.hostname))
  )
    throw new Error(
      'SPOTY_STATS_SERVER_URL must be a loopback HTTP or HTTPS origin.',
    );
  const publicOrigin = new URL(process.env.PUBLIC_URL || server.origin);
  let cookie = '';

  async function request(path: string, method: string, body?: unknown) {
    const response = await fetch(new URL(path, server), {
      method,
      headers: {
        Host: publicOrigin.host,
        Origin: publicOrigin.origin,
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: 'error',
      signal: AbortSignal.timeout(
        path === '/api/spotify/sync' ? 300000 : 10000,
      ),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(
        result.error || `Server returned HTTP ${response.status}.`,
      );
    return { response, result };
  }

  try {
    const { result: session } = await request('/api/session', 'GET');
    if (!session.authenticated) {
      if (!process.env.APP_PASSWORD)
        throw new Error(
          'Set APP_PASSWORD to authenticate with the running server.',
        );
      const { response } = await request('/api/session', 'POST', {
        password: process.env.APP_PASSWORD,
      });
      cookie = response.headers.get('Set-Cookie')?.split(';')[0] || '';
      if (!cookie)
        throw new Error('The server did not issue an archive session.');
    }
    const { result } = await request('/api/spotify/sync', 'POST');
    console.log(JSON.stringify(result));
  } finally {
    if (cookie) await request('/api/session', 'DELETE').catch(() => {});
  }
}

await main().catch((error: unknown) => {
  console.error(
    `Recent Spotify sync failed: ${error instanceof Error ? error.message : 'Request failed.'} Ensure the web server is running.`,
  );
  process.exitCode = 1;
});
