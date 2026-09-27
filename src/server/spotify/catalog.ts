import { validId } from '../catalog';
import type { CatalogKind } from '../../shared/types';
import { SpotifyError } from './error';
import type { SpotifyRequest } from './types';

export function createCatalogRequests(
  request: SpotifyRequest,
  accessToken: (force?: boolean) => Promise<string>,
  getGeneration: () => number,
) {
  async function catalogGet(
    kind: CatalogKind,
    id: string,
    beforeAttempt: () => void,
  ) {
    if (!validId(id)) throw new Error('Invalid Spotify ID.');
    const startedGeneration = getGeneration();
    let token = await accessToken();
    const url = `https://api.spotify.com/v1/${kind}s/${id}`;
    let res = await request(
      url,
      { headers: { Authorization: `Bearer ${token}` } },
      beforeAttempt,
    );
    if (res.status === 401) {
      token = await accessToken(true);
      res = await request(
        url,
        { headers: { Authorization: `Bearer ${token}` } },
        beforeAttempt,
      );
    }
    if (startedGeneration !== getGeneration())
      throw new SpotifyError(
        'Spotify disconnected during metadata request.',
        409,
      );
    if (!res.ok)
      throw new SpotifyError(
        `Spotify catalog request failed (${res.status}).`,
        res.status,
      );
    return res.json() as Promise<unknown>;
  }
  return catalogGet;
}
