import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Database } from 'bun:sqlite';
import { createAnalytics, getCoverage, parseFilters } from './analytics';
import { exportBackup, importHistory } from './importer';
import { createSpotify, SpotifyError } from './spotify';
import { createCatalog, catalogStats, setImageOverride } from './catalog';
import { createMetadata } from './metadata';
import type { CatalogKind, TrackGroupSet } from '../shared/types';
import { createTrackGroups } from './track-groups';
import { ImportJobError, type ImportJobs } from './import-jobs';
import type { createExports } from './exporter';

interface Options {
  password?: string;
  publicUrl: string;
  clientId?: string;
  spotifyFetch?: typeof fetch;
  metadataFetch?: typeof fetch;
  intervalMs?: number;
  importJobs?: ImportJobs;
  exports?: Awaited<ReturnType<typeof createExports>>;
}
const digest = (value: string) => createHash('sha256').update(value).digest();
const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });

export function createApp(db: Database, options: Options) {
  const analytics = createAnalytics(db);
  const catalog = createCatalog(db);
  const trackGroups = createTrackGroups(db);
  const decorateGroup = (group: TrackGroupSet): TrackGroupSet => ({
    ...group,
    members: group.members.map((member) => ({
      ...member,
      catalog: catalog.find('track', member.name, member.artist, member.uri),
    })),
  });
  const spotify = createSpotify(db, {
    clientId: options.clientId,
    redirectUri: options.publicUrl + '/api/spotify/callback',
    fetch: options.spotifyFetch,
    intervalMs: options.intervalMs,
    paused: () => options.importJobs?.busy() ?? false,
  });
  const metadata = createMetadata(db, spotify, {
    fetch: options.metadataFetch,
  });
  const sessions = new Map<string, number>();
  let attempts: number[] = [];
  let mutations = 0;
  const secure = new URL(options.publicUrl).protocol === 'https:';
  const cookie = (value: string, age: number) =>
    `spoty_session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
  const sessionKey = (req: Request) =>
    req.headers.get('Cookie')?.match(/(?:^|;\s*)spoty_session=([^;]+)/)?.[1] ||
    '';
  function authorized(req: Request) {
    if (!options.password) return true;
    const key = digest(sessionKey(req)).toString('hex');
    const expires = sessions.get(key);
    if (expires && expires > Date.now()) return true;
    sessions.delete(key);
    return false;
  }
  async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    let writing = false;
    try {
      // The expected public origin is configuration, never an untrusted forwarded header.
      const expected = new URL(options.publicUrl);
      const requestHostname = url.hostname;
      const permittedHosts = new Set([expected.host]);
      const loopbackHosts = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
      const expectedLoopback = loopbackHosts.has(expected.hostname);
      if (expectedLoopback) {
        permittedHosts.add('127.0.0.1:' + expected.port);
        permittedHosts.add('localhost:' + expected.port);
      }
      if (!(
        permittedHosts.has(url.host) ||
        (expectedLoopback &&
          !options.password &&
          loopbackHosts.has(requestHostname))
      ))
        return json({ error: 'Unexpected host.' }, 403);
      if (!['GET', 'HEAD'].includes(req.method)) {
        const origin = req.headers.get('Origin');
        const localDev =
          origin === 'http://127.0.0.1:5173' ||
          origin === 'http://localhost:5173';
        if (
          (origin &&
            origin !== expected.origin &&
            !(
              process.env.NODE_ENV !== 'production' &&
              localDev &&
              expected.hostname === '127.0.0.1'
            )) ||
          req.headers.get('Sec-Fetch-Site') === 'cross-site'
        )
          return json({ error: 'Cross-origin mutation rejected.' }, 403);
      }
      if (path === '/api/health') return json({ ok: true });
      if (path === '/api/session' && req.method === 'GET')
        return json({
          authenticated: authorized(req),
          password_required: !!options.password,
        });
      if (path === '/api/session' && req.method === 'POST') {
        attempts = attempts.filter((t) => t > Date.now() - 60000);
        if (attempts.length >= 10)
          return json(
            { error: 'Too many login attempts. Wait one minute.' },
            429,
          );
        attempts.push(Date.now());
        const input = (await req.json()) as { password?: unknown };
        if (
          typeof input.password !== 'string' ||
          (options.password &&
            !timingSafeEqual(digest(input.password), digest(options.password)))
        )
          return json({ error: 'Incorrect password.' }, 401);
        const token = randomBytes(32).toString('hex');
        for (const [key, expiry] of sessions)
          if (expiry < Date.now()) sessions.delete(key);
        sessions.set(digest(token).toString('hex'), Date.now() + 7 * 86400000);
        return json({ authenticated: true }, 200, {
          'Set-Cookie': cookie(token, 7 * 86400),
        });
      }
      if (!authorized(req))
        return json({ error: 'Sign in to your archive.' }, 401);
      if (path === '/api/session' && req.method === 'DELETE') {
        sessions.delete(digest(sessionKey(req)).toString('hex'));
        return json({ authenticated: false }, 200, {
          'Set-Cookie': cookie('', 0),
        });
      }
      if (path === '/api/import-jobs' || path.startsWith('/api/import-jobs/')) {
        const jobs = options.importJobs;
        if (!jobs)
          return json(
            { error: 'Background imports require a file-backed server.' },
            503,
          );
        if (path === '/api/import-jobs' && req.method === 'GET')
          return json({ jobs: jobs.list() });
        if (path === '/api/import-jobs' && req.method === 'POST')
          return json(
            await jobs.enqueue(req, url.searchParams.get('name') || ''),
            202,
          );
        const match = path.match(
          /^\/api\/import-jobs\/([a-f0-9-]{36})(\/retry)?$/,
        );
        if (match && !match[2] && req.method === 'GET')
          return json(jobs.get(match[1]));
        if (match && match[2] && req.method === 'POST')
          return json(await jobs.retry(match[1]), 202);
        return json({ error: 'Import job route not found.' }, 404);
      }
      // Legacy clients still receive a final result, but parsing/writes are off-thread.
      if (
        path === '/api/import' &&
        req.method === 'POST' &&
        options.importJobs
      ) {
        const job = await options.importJobs.enqueue(
          req,
          'history.json',
          'envelope',
        );
        return json(await options.importJobs.wait(job.id));
      }
      if (
        !['GET', 'HEAD'].includes(req.method) ||
        path === '/api/spotify/callback'
      ) {
        if (options.importJobs?.busy())
          return json(
            {
              error:
                'History import is running. Retry this change after it finishes.',
            },
            409,
          );
        writing = true;
        mutations++;
      }
      if (path === '/api/exports' || path.startsWith('/api/exports/')) {
        const exports = options.exports;
        if (!exports)
          return json(
            { error: 'Prepared exports require a file-backed server.' },
            503,
          );
        if (path === '/api/exports' && req.method === 'POST')
          return json(await exports.prepare(await req.json()));
        const match = path.match(
          /^\/api\/exports\/([a-f0-9-]{36})(\/confirm)?$/,
        );
        if (match && !match[2] && req.method === 'GET')
          return await exports.download(match[1]);
        if (match && !match[2] && req.method === 'DELETE')
          return json(await exports.release(match[1]));
        if (match && match[2] && req.method === 'POST')
          return json(await exports.confirm(match[1]));
        return json({ error: 'Prepared export not found.' }, 404);
      }
      if (path === '/api/report' && req.method === 'GET') {
        const report = analytics.report(parseFilters(url.searchParams));
        return json({
          ...report,
          tracks: catalog.decorate('track', report.tracks),
          artists: catalog.decorate('artist', report.artists),
          albums: catalog.decorate('album', report.albums),
        });
      }
      if (path === '/api/track-groups' && req.method === 'GET') {
        const review = trackGroups.review();
        const uri = url.searchParams.get('uri');
        const relevant = (group: TrackGroupSet) =>
          !uri || group.members.some((member) => member.uri === uri);
        return json({
          ...review,
          suggestions: review.suggestions.filter(relevant).map(decorateGroup),
          groups: review.groups.filter(relevant).map(decorateGroup),
        });
      }
      if (path === '/api/track-groups' && req.method === 'POST')
        return json(trackGroups.join(await req.json()));
      if (path === '/api/track-groups' && req.method === 'DELETE')
        return json(trackGroups.undo(await req.json()));
      if (path === '/api/entity' && req.method === 'GET') {
        const kind = url.searchParams.get('kind') || '';
        if (!['track', 'artist', 'album'].includes(kind))
          throw new Error('Invalid entity kind.');
        const detail = analytics.details(
          parseFilters(url.searchParams),
          kind as CatalogKind,
          url.searchParams.get('key') || '',
        );
        if (!detail)
          return json(
            { error: 'No events for this entity in the selected period.' },
            404,
          );
        return json({
          ...detail,
          grouping:
            detail.kind === 'track'
              ? (() => {
                  const group = trackGroups
                    .review()
                    .groups.find((group) => group.key === detail.key);
                  return group ? decorateGroup(group) : null;
                })()
              : null,
          catalog: catalog.find(
            detail.kind,
            detail.name,
            detail.artist,
            detail.kind === 'track' ? detail.key : null,
          ),
          candidates:
            detail.kind === 'track' && detail.key.startsWith('local:music:')
              ? catalog.candidates(detail.name, detail.artist)
              : [],
          association:
            detail.kind === 'track' && detail.key.startsWith('local:music:')
              ? catalog.association(detail.name, detail.artist)
              : null,
          tracks: catalog.decorate('track', detail.tracks),
          albums: catalog.decorate('album', detail.albums),
        });
      }
      if (path === '/api/history' && req.method === 'GET') {
        const offset = Number(url.searchParams.get('offset') || 0);
        const limit = Number(url.searchParams.get('limit') || 50);
        if (
          !Number.isSafeInteger(offset) ||
          offset < 0 ||
          !Number.isSafeInteger(limit) ||
          limit < 1 ||
          limit > 200
        )
          throw new Error('Invalid pagination.');
        const history = analytics.history(
          parseFilters(url.searchParams),
          offset,
          limit,
          url.searchParams.get('search') || '',
        );
        return json({
          ...history,
          items: history.items.map((row) => ({
            ...row,
            catalog:
              row.content_type === 'music'
                ? catalog.find('track', row.title, row.artist, row.uri)
                : null,
          })),
        });
      }
      if (path === '/api/archive' && req.method === 'GET')
        return json({
          coverage: getCoverage(db),
          imports: db
            .query('SELECT * FROM imports ORDER BY imported_at DESC,id DESC')
            .all(),
          spotify: spotify.status(),
          catalog: catalogStats(db),
        });
      if (path === '/api/metadata' && req.method === 'GET')
        return json(metadata.status());
      if (path === '/api/metadata/resolve' && req.method === 'POST') {
        const body = await req.json();
        return json(
          await metadata.resolve(
            body.kind,
            body.id,
            body.provider,
            body.force === true,
          ),
        );
      }
      if (path === '/api/metadata/backlog' && req.method === 'POST') {
        const body = await req.json();
        return json(metadata.startBacklog(body.limit ?? 100));
      }
      if (path === '/api/metadata/settings' && req.method === 'POST') {
        const body = await req.json();
        if (typeof body.enabled !== 'boolean')
          throw new Error('An enabled flag is required.');
        metadata.configure(body.enabled, body.daily_limit);
        return json(metadata.status());
      }
      if (
        path === '/api/metadata/artwork' &&
        ['POST', 'DELETE'].includes(req.method)
      ) {
        const body = await req.json();
        setImageOverride(
          db,
          body.kind,
          body.id,
          body.image,
          req.method === 'DELETE',
        );
        return json({ updated: true });
      }
      if (
        path === '/api/metadata/association' &&
        ['POST', 'DELETE'].includes(req.method)
      ) {
        const body = await req.json();
        catalog.select(
          body.name,
          body.artist,
          body.id,
          req.method === 'DELETE',
        );
        return json({ updated: true });
      }
      if (path === '/api/import' && req.method === 'POST') {
        const body = (await req.json()) as { name?: unknown; data?: unknown };
        if (typeof body.name !== 'string')
          throw new Error('A filename is required.');
        return json(importHistory(db, body.name, body.data));
      }
      if (path === '/api/export' && req.method === 'GET')
        return json(exportBackup(db), 200, {
          'Content-Disposition':
            'attachment; filename="spoty-stats-archive.json"',
        });
      if (path === '/api/review' && req.method === 'GET')
        return json({
          ambiguous: db
            .query(
              `SELECT o.title,o.artist,o.occurred_at,o.ms_played,r.reason FROM reconciliation r JOIN observations o ON r.observation_id=o.id WHERE r.status='review' ORDER BY o.occurred_at DESC LIMIT 100`,
            )
            .all(),
          rejected: db
            .query(
              'SELECT i.name,r.row_number,r.reason FROM rejected_records r JOIN imports i ON i.id=r.import_id LIMIT 100',
            )
            .all(),
        });
      if (path === '/api/spotify/connect' && req.method === 'POST')
        return json({ url: spotify.authorize() });
      if (path === '/api/spotify/callback' && req.method === 'GET') {
        if (url.searchParams.has('error'))
          throw new Error('Spotify connection was declined.');
        await spotify.callback(
          url.searchParams.get('code') || '',
          url.searchParams.get('state') || '',
        );
        return Response.redirect(options.publicUrl + '/?tab=data', 303);
      }
      if (path === '/api/spotify/sync' && req.method === 'POST')
        return json(await spotify.sync());
      if (path === '/api/spotify/disconnect' && req.method === 'POST') {
        spotify.disconnect();
        return json({ connected: false });
      }
      if (path === '/api/spotify/polling' && req.method === 'POST') {
        const body = await req.json();
        if (typeof body.enabled !== 'boolean')
          throw new Error('An enabled flag is required.');
        spotify.setPolling(body.enabled);
        return json(spotify.status());
      }
      return json({ error: 'Not found.' }, 404);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Request failed.';
      return json(
        { error: message },
        error instanceof SpotifyError || error instanceof ImportJobError
          ? error.status
          : 400,
      );
    } finally {
      if (writing) mutations--;
    }
  }
  return {
    handle,
    spotify,
    metadata,
    backgroundBusy: () =>
      mutations > 0 || spotify.isBusy() || metadata.isBusy(),
  };
}
