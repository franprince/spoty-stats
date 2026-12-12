import type { Database } from 'bun:sqlite';
import { createAnalytics, parseFilters } from './analytics';
import { createAnalyticsService } from './analytics-cache/service';
import { AnalyticsError } from './analytics-cache/worker';

import { updatePreferences } from './preferences';
import { createSpotify, SpotifyError } from './spotify';
import { createCatalog } from './catalog';
import { createMetadata } from './metadata';
import type { TrackGroupSet } from '../shared/types';
import { createTrackGroups } from './track-groups';
import { createArtists } from './artists';
import { ImportJobError, type ImportJobs } from './import-jobs';
import type { createExports } from './exporter';
import { createAuth, AuthError } from './auth';
import { soundtrackBounds } from './soundtrack';
import { VideoError, type createVideos } from './videos';
import { createListeningStories } from './listening-stories';
import { createFavoriteStories } from './favorite-stories';
import { createMetadataRankings } from './metadata-rankings';
import { createHomeTimeline } from './home-timeline';
import { routeListeningStories } from './routes/listening-stories';
import { createHomePanels } from './home-panels';
import { routeHomePanels } from './routes/home-panels';
import { createExplore } from './explore';
import { json } from './routes/response';
import { routeExclusions } from './routes/exclusions';
import { routeReports } from './routes/reports';
import { routeExplore } from './routes/explore';
import { routeArchive } from './routes/archive';
import { routeMetadata } from './routes/metadata';
import { routeSpotify } from './routes/spotify';
import { routeBackups } from './routes/backups';
import { BackupError, type Backups } from './backups';

interface Options {
  analyticsService?: ReturnType<typeof createAnalyticsService>;
  password?: string;
  publicUrl: string;
  clientId?: string;
  spotifyFetch?: typeof fetch;
  metadataFetch?: typeof fetch;
  intervalMs?: number;
  importJobs?: ImportJobs;
  exports?: Awaited<ReturnType<typeof createExports>>;
  videos?: Awaited<ReturnType<typeof createVideos>>;
  backups?: Backups;
}
export function createApp(db: Database, options: Options) {
  const analyticsService =
    options.analyticsService ?? createAnalyticsService(db);
  const analytics = createAnalytics(db);
  const explore = createExplore(db, analytics);
  const listeningStories = createListeningStories(db, analytics);
  const favoriteStories = createFavoriteStories(db, analytics);
  const metadataRankings = createMetadataRankings(db, analytics);
  const homeTimeline = createHomeTimeline(db, analytics);
  const homePanels = createHomePanels(db, analytics);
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
      if (path === '/api/analytics/cache-status' && req.method === 'GET')
        return json(analyticsService.diagnostics());
      if (path === '/api/analytics/revision' && req.method === 'GET') {
        const { timezone } = parseFilters(url.searchParams);
        return json(analyticsService.revision(timezone));
      }
      const cachedResponse = await analyticsService.handle(req, url);
      if (cachedResponse) return cachedResponse;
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
      if (path === '/api/preferences' && req.method === 'PATCH')
        return await updatePreferences(db, req);
      const backupResponse = await routeBackups(req, url, options.backups);
      if (backupResponse) return backupResponse;
      const exclusionResponse = await routeExclusions(req, url, db);
      if (exclusionResponse) return exclusionResponse;
      const reportsResponse = routeReports(req, url, {
        analytics,
        catalog,
        artists,
        trackGroups,
        decorateGroup,
        metadataRankings,
      });
      if (reportsResponse) return reportsResponse;
      const storyResponse = await routeListeningStories(
        req,
        url,
        db,
        listeningStories,
        homeTimeline,
        favoriteStories,
      );
      if (storyResponse) return storyResponse;
      const panelResponse = routeHomePanels(req, url, homePanels);
      if (panelResponse) return panelResponse;
      const exploreResponse = await routeExplore(
        req,
        url,
        db,
        explore,
        catalog,
        artists,
      );
      if (exploreResponse) return exploreResponse;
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
      const archiveResponse = await routeArchive(req, url, db, spotify);
      if (archiveResponse) return archiveResponse;
      const metadataResponse = await routeMetadata(
        req,
        url,
        db,
        metadata,
        catalog,
      );
      if (metadataResponse) return metadataResponse;
      const spotifyResponse = await routeSpotify(
        req,
        url,
        spotify,
        options.publicUrl,
      );
      if (spotifyResponse) return spotifyResponse;
      return json({ error: 'Not found.' }, 404);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Request failed.';
      return json(
        { error: message },
        error instanceof AnalyticsError ||
          error instanceof SpotifyError ||
          error instanceof ImportJobError ||
          error instanceof VideoError ||
          error instanceof BackupError ||
          error instanceof AuthError
          ? error.status
          : 400,
        error instanceof AnalyticsError ? { 'Retry-After': '1' } : {},
      );
    } finally {
      if (writing) mutations--;
    }
  }
  return {
    handle,
    close: () => analyticsService.close(),
    spotify,
    metadata,
    backgroundBusy: () =>
      mutations > 0 || spotify.isBusy() || metadata.isBusy(),
  };
}
