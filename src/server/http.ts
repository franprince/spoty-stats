import type { Database } from 'bun:sqlite';
import { createAnalytics, getCoverage, parseFilters } from './analytics';
import { exportBackup, importHistory } from './importer';
import { createSpotify, SpotifyError } from './spotify';
import { createCatalog, catalogStats, setImageOverride } from './catalog';
import { createMetadata } from './metadata';
import type { CatalogKind, TrackGroupSet } from '../shared/types';
import { createTrackGroups } from './track-groups';
import { createArtists } from './artists';
import { ImportJobError, type ImportJobs } from './import-jobs';
import type { createExports } from './exporter';
import { createAuth, AuthError } from './auth';
import { soundtrackBounds } from './soundtrack';
import { VideoError, type createVideos } from './videos';

interface Options {
  password?: string;
  publicUrl: string;
  clientId?: string;
  spotifyFetch?: typeof fetch;
  metadataFetch?: typeof fetch;
  intervalMs?: number;
  importJobs?: ImportJobs;
  exports?: Awaited<ReturnType<typeof createExports>>;
  videos?: Awaited<ReturnType<typeof createVideos>>;
}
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
  const artists = createArtists(db);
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
  const auth = createAuth(db, options);
  let mutations = 0;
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
        if (
          !auth.originAllowed(req.headers.get('Origin')) ||
          req.headers.get('Sec-Fetch-Site') === 'cross-site'
        )
          return json({ error: 'Cross-origin mutation rejected.' }, 403);
      }
      if (path === '/api/health') return json({ ok: true });
      const authResponse = await auth.handle(req);
      if (authResponse) return authResponse;
      if (!auth.authorized(req))
        return json({ error: 'Sign in to your archive.' }, 401);
      if (path === '/api/soundtrack' && req.method === 'GET')
        return json(
          soundtrackBounds(db, url.searchParams.get('timezone') || 'UTC'),
        );
      if (path === '/api/soundtrack/jobs' && req.method === 'GET')
        return json({ jobs: options.videos?.list() ?? [] });
      // Cancellation must remain available while a history import is running.
      if (
        path.startsWith('/api/soundtrack/jobs/') &&
        ['GET', 'DELETE'].includes(req.method)
      ) {
        if (!options.videos)
          throw new VideoError(
            'Video exports require a running file-backed server.',
            503,
          );
        const match = path.match(
          /^\/api\/soundtrack\/jobs\/([a-f0-9-]{36})(\/download)?$/,
        );
        if (!match) throw new VideoError('Video not found.', 404);
        if (req.method === 'DELETE' && !match[2])
          return json(await options.videos.cancel(match[1]));
        if (req.method === 'GET')
          return match[2]
            ? await options.videos.download(match[1])
            : json(options.videos.get(match[1]));
        throw new VideoError('Video route not found.', 404);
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
      if (path.startsWith('/api/soundtrack/') && req.method === 'POST') {
        if (!options.videos)
          throw new VideoError(
            'Video exports require a running file-backed server.',
            503,
          );
        if (path === '/api/soundtrack/previews')
          return json(await options.videos.preview(await req.json()));
        if (path === '/api/soundtrack/jobs') {
          const body = await req.json();
          if (
            !body ||
            typeof body !== 'object' ||
            Object.keys(body).some((key) => key !== 'preview_id')
          )
            throw new VideoError('A preview ID is required.');
          return json(await options.videos.start(body.preview_id), 202);
        }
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
          artists: report.artists.map((item) => ({
            ...item,
            artist_names:
              item.music_artist && artists.has(item.key)
                ? (() => {
                    const config = artists.configuration(item.key);
                    return config.group
                      ? config.members.map((member) => member.name)
                      : undefined;
                  })()
                : undefined,
            catalog:
              item.music_artist && artists.has(item.key)
                ? artists.find(item.key)
                : catalog.find('artist', item.name, item.artist),
          })),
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
      if (path === '/api/artists' && req.method === 'GET')
        return json(artists.list(url.searchParams.get('search') || ''));
      if (
        path === '/api/artists/profile' &&
        ['POST', 'DELETE'].includes(req.method)
      )
        return json(artists.profile(await req.json(), req.method === 'DELETE'));
      if (path === '/api/artist-groups' && req.method === 'POST')
        return json(artists.group(await req.json()));
      if (path === '/api/artist-groups' && req.method === 'DELETE')
        return json(artists.undo(await req.json()));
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
        const artistConfig =
          detail.kind === 'artist' &&
          detail.music_artist &&
          artists.has(detail.key)
            ? artists.configuration(detail.key)
            : null;
        return json({
          ...detail,
          artist_config: artistConfig,
          grouping:
            detail.kind === 'track'
              ? (() => {
                  const group = trackGroups
                    .review()
                    .groups.find((group) => group.key === detail.key);
                  return group ? decorateGroup(group) : null;
                })()
              : null,
          catalog: artistConfig
            ? artists.find(detail.key)
            : catalog.find(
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
          items: history.items.map((row) => {
            const { neighbor_interval_ms, ...observation } = row;
            const trackCatalog =
              row.content_type === 'music'
                ? catalog.find('track', row.title, row.artist, row.uri)
                : null;
            const trackDuration =
              row.track_duration_ms ?? trackCatalog?.duration_ms ?? null;
            let activity_listen_ms: number | null = null;
            let activity_time_source:
              'measured' | 'estimated' | 'track-duration' | 'unknown' =
              'unknown';
            if (row.ms_played !== null) {
              activity_listen_ms = row.ms_played;
              activity_time_source = 'measured';
            } else if (
              row.content_type === 'music' &&
              trackDuration !== null &&
              trackDuration > 0 &&
              neighbor_interval_ms !== null
            ) {
              activity_listen_ms = Math.min(
                neighbor_interval_ms,
                trackDuration,
              );
              activity_time_source = 'estimated';
            } else if (
              row.source === 'recent' &&
              row.content_type === 'music' &&
              trackDuration !== null
            ) {
              activity_listen_ms = trackDuration;
              activity_time_source = 'track-duration';
            }
            const completion_percent =
              activity_time_source === 'measured' ||
              activity_time_source === 'estimated'
                ? trackDuration !== null && trackDuration > 0
                  ? Math.min(100, (activity_listen_ms! / trackDuration) * 100)
                  : null
                : null;
            const activity_skip_source =
              row.skipped !== null
                ? 'reported'
                : completion_percent !== null
                  ? activity_time_source
                  : 'unknown';
            const activity_skipped =
              row.skipped !== null
                ? row.skipped === 1
                : completion_percent !== null
                  ? completion_percent < 65
                  : null;
            return {
              ...observation,
              catalog: trackCatalog,
              activity_listen_ms,
              activity_time_source,
              completion_percent,
              activity_skipped,
              activity_skip_source,
            };
          }),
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
        error instanceof SpotifyError ||
          error instanceof ImportJobError ||
          error instanceof VideoError ||
          error instanceof AuthError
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
