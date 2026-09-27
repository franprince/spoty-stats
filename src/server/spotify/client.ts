import type { Database } from 'bun:sqlite';
import { createAuthorization } from './authorization';
import { createCatalogRequests } from './catalog';
import { createSync } from './sync';
import { createTransport } from './transport';
import type { SpotifyOptions } from './types';

/** All Spotify calls share bounded retries and a cooldown persisted across restarts. */
export function createSpotify(db: Database, options: SpotifyOptions) {
  const request = createTransport(db, options.fetch || fetch);
  const authorization = createAuthorization(db, options, request);
  const catalogGet = createCatalogRequests(
    request,
    authorization.accessToken,
    authorization.getGeneration,
  );
  const sync = createSync(
    db,
    options,
    request,
    authorization.accessToken,
    authorization.getGeneration,
  );
  return {
    isBusy: sync.isBusy,
    catalogGet,
    setPolling: sync.setPolling,
    resumeQuota: sync.resumeQuota,
    status: sync.status,
    sync: sync.sync,
    request,
    authorize: authorization.authorize,
    callback: authorization.callback,
    disconnect: authorization.disconnect,
    start: sync.start,
  };
}
