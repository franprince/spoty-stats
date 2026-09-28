import { ISO_COUNTRIES } from '../shared/countries';

export interface ArtistOriginCandidate {
  id: string;
  name: string;
  countries: string[];
  meaning: 'associated country';
  source_url: string;
  description: string;
}

type LookupOptions = {
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (milliseconds: number) => Promise<void>;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const mbid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const maximumBytes = 256 * 1024;
const cacheLifetime = 10 * 60 * 1000;

async function boundedJson(response: Response): Promise<unknown> {
  if (Number(response.headers.get('content-length') || 0) > maximumBytes)
    throw new Error('Artist search response is too large.');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Artist search returned an empty response.');
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > maximumBytes)
        throw new Error('Artist search response is too large.');
      text += decoder.decode(part.value, { stream: true });
    }
    text += decoder.decode();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error('Artist search returned an invalid response.');
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** Explicit owner lookup only; never accepts arbitrary URLs or uploads history.
 * MusicBrainz country means associated country, not necessarily birthplace.
 * https://musicbrainz.org/doc/Style/Artist
 * https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting
 */
export function createArtistOriginLookup(options: LookupOptions = {}) {
  const request = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ??
    ((milliseconds: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, milliseconds)));
  const cache = new Map<
    string,
    { expires: number; candidates: ArtistOriginCandidate[] }
  >();
  const pending = new Map<string, Promise<ArtistOriginCandidate[]>>();
  let queue: Promise<unknown> = Promise.resolve();
  let lastStarted = -Infinity;

  return async function lookupArtistOrigins(
    search: string,
  ): Promise<ArtistOriginCandidate[]> {
    if (typeof search !== 'string')
      throw new Error('Enter an artist name to search.');
    const name = search.normalize('NFC').trim();
    if (
      name.length < 2 ||
      name.length > 120 ||
      [...name].some((character) => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127;
      })
    )
      throw new Error('Artist search must contain 2–120 readable characters.');
    const key = name.toLocaleLowerCase('en');
    const cached = cache.get(key);
    if (cached && cached.expires > now())
      return structuredClone(cached.candidates);
    cache.delete(key);
    const existing = pending.get(key);
    if (existing) return structuredClone(await existing);
    if (pending.size >= 4)
      throw new Error('Artist search is busy. Try again in a moment.');

    const run = queue.then(async () => {
      const wait = Math.max(0, 1100 - (now() - lastStarted));
      if (wait) await sleep(wait);
      lastStarted = now();
      const escaped = [...name]
        .map((character) =>
          '+-!(){}[]^"~*?:\\/|&'.includes(character)
            ? '\\' + character
            : character,
        )
        .join('');
      const url = new URL('https://musicbrainz.org/ws/2/artist/');
      url.searchParams.set('query', `artist:"${escaped}"`);
      url.searchParams.set('fmt', 'json');
      url.searchParams.set('limit', '10');
      let response: Response;
      try {
        response = await request(url, {
          headers: {
            Accept: 'application/json',
            'User-Agent':
              'SpotyStats/2.0 (https://github.com/franprince/spoty-stats)',
          },
          signal: AbortSignal.timeout(8000),
          redirect: 'error',
        });
      } catch {
        throw new Error('Artist search is unavailable. Try again later.');
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new Error(
          response.status === 429 || response.status === 503
            ? 'MusicBrainz is busy. Try again later.'
            : 'Artist search could not be completed. Try again later.',
        );
      }
      const payload = await boundedJson(response);
      if (!isRecord(payload) || !Array.isArray(payload.artists))
        throw new Error('Artist search returned an invalid response.');
      const candidates: ArtistOriginCandidate[] = [];
      const seen = new Set<string>();
      for (const item of payload.artists.slice(0, 10)) {
        if (
          !isRecord(item) ||
          typeof item.id !== 'string' ||
          !mbid.test(item.id) ||
          typeof item.name !== 'string' ||
          !item.name.trim() ||
          seen.has(item.id.toLowerCase())
        )
          continue;
        const area = isRecord(item.area) ? item.area : null;
        const rawCountries =
          typeof item.country === 'string'
            ? [item.country]
            : Array.isArray(area?.['iso-3166-1-codes'])
              ? area['iso-3166-1-codes']
              : [];
        const countries = [
          ...new Set(
            rawCountries.filter(
              (code): code is string =>
                typeof code === 'string' &&
                /^[A-Z]{2}$/.test(code) &&
                ISO_COUNTRIES.has(code),
            ),
          ),
        ];
        const id = item.id.toLowerCase();
        seen.add(id);
        candidates.push({
          id,
          name: item.name.trim().slice(0, 200),
          countries,
          meaning: 'associated country',
          source_url: `https://musicbrainz.org/artist/${id}`,
          description:
            typeof item.disambiguation === 'string'
              ? item.disambiguation.slice(0, 300)
              : '',
        });
      }
      if (cache.size >= 64) cache.delete(cache.keys().next().value!);
      cache.set(key, { expires: now() + cacheLifetime, candidates });
      return candidates;
    });
    queue = run.catch(() => {});
    pending.set(key, run);
    try {
      return structuredClone(await run);
    } finally {
      pending.delete(key);
    }
  };
}

export const lookupArtistOrigins = createArtistOriginLookup();
