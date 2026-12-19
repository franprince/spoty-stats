import type {
  CatalogItem,
  CatalogKind,
  CatalogSource,
  CatalogField,
} from '../../shared/types';

export const normalize = (s: string) => s.normalize('NFC').trim().toLowerCase();
// Broader equivalence is only for owner-reviewed candidates, never history or automatic aliases.
export const candidateName = (s: string) =>
  s.normalize('NFKC').trim().toLowerCase();
export const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9]{22}$/.test(value);
export const str = (value: unknown) => (typeof value === 'string' ? value : '');
export const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** Render only known Spotify artwork URLs, never arbitrary URLs from a backup. */
export function safeImage(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      [
        'i.scdn.co',
        'image-cdn-fa.spotifycdn.com',
        'image-cdn-ak.spotifycdn.com',
      ].includes(url.hostname) &&
      !url.username &&
      !url.password &&
      !url.port &&
      /^\/image\/[a-zA-Z0-9]+$/.test(url.pathname)
      ? url.origin + url.pathname
      : null;
  } catch {
    return null;
  }
}
export const isImageHidden = (
  item: Pick<CatalogItem, 'overrides'> | null | undefined,
): boolean => item?.overrides?.image === null;
export function validate(value: unknown): CatalogItem {
  if (
    !record(value) ||
    !['track', 'artist', 'album'].includes(str(value.kind)) ||
    !validId(value.id) ||
    !str(value.name).trim() ||
    ![
      'legacy-cache',
      'spotify-oembed',
      'spotify-api',
      'recent-api',
      'owner-selection',
    ].includes(str(value.source)) ||
    !Number.isFinite(Date.parse(str(value.recovered_at)))
  )
    throw new Error('Invalid catalog record.');
  return {
    kind: value.kind as CatalogKind,
    id: value.id,
    name: str(value.name),
    artist: str(value.artist),
    album: str(value.album) || null,
    album_id: validId(value.album_id) ? value.album_id : null,
    image: safeImage(value.image),
    genres: Array.isArray(value.genres)
      ? value.genres.filter((v): v is string => typeof v === 'string')
      : [],
    release_date: /^\d{4}(?:-\d{2})?(?:-\d{2})?$/.test(str(value.release_date))
      ? str(value.release_date)
      : null,
    source: value.source as CatalogSource,
    recovered_at: str(value.recovered_at),
    ...(typeof value.fetched_at === 'string' &&
    Number.isFinite(Date.parse(value.fetched_at))
      ? { fetched_at: value.fetched_at }
      : {}),
    ...(Array.isArray(value.artists)
      ? {
          artists: value.artists
            .filter(record)
            .filter((a) => validId(a.id) && typeof a.name === 'string')
            .map((a) => ({ id: a.id as string, name: a.name as string })),
        }
      : {}),
    ...(value.release_date_precision !== undefined
      ? {
          release_date_precision: ['year', 'month', 'day'].includes(
            str(value.release_date_precision),
          )
            ? str(value.release_date_precision)
            : null,
        }
      : {}),
    ...(value.duration_ms !== undefined
      ? {
          duration_ms:
            Number.isSafeInteger(value.duration_ms) &&
            Number(value.duration_ms) >= 0
              ? Number(value.duration_ms)
              : null,
        }
      : {}),
    ...(value.isrc !== undefined ? { isrc: str(value.isrc) || null } : {}),
    ...(record(value.fields) ? { fields: validateFields(value.fields) } : {}),
    ...(record(value.overrides) && 'image' in value.overrides
      ? { overrides: { image: safeImage(value.overrides.image) } }
      : {}),
  };
}
export const fieldNames = [
  'name',
  'artist',
  'album',
  'album_id',
  'image',
  'genres',
  'release_date',
  'artists',
  'release_date_precision',
  'duration_ms',
  'isrc',
] as const;
function validateFields(
  value: Record<string, unknown>,
): Record<string, CatalogField> {
  const fields: Record<string, CatalogField> = {};
  for (const key of fieldNames) {
    const v = value[key];
    if (
      record(v) &&
      [
        'legacy-cache',
        'spotify-oembed',
        'spotify-api',
        'recent-api',
        'owner-selection',
      ].includes(str(v.source)) &&
      ['supplied', 'absent', 'stale'].includes(str(v.status))
    )
      fields[key] = {
        source: v.source as CatalogSource,
        status: v.status as CatalogField['status'],
        fetched_at:
          typeof v.fetched_at === 'string' &&
          Number.isFinite(Date.parse(v.fetched_at))
            ? v.fetched_at
            : null,
      };
  }
  return fields;
}
