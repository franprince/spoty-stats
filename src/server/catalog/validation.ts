import { isRecord } from '../../shared/guards';
import type {
  CatalogItem,
  CatalogKind,
  CatalogSource,
  CatalogField,
} from '../../shared/types';

const CANONICAL_SAFE_IMAGE_RE =
  /^https:\/\/(?:i\.scdn\.co|image-cdn-(?:fa|ak)\.spotifycdn\.com)\/image\/[a-zA-Z0-9]+$/;
const ISO_TIMESTAMP_RE =
  /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

function isAscii(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) > 0x7f) return false;
  }
  return true;
}

function isValidIsoCalendarDate(value: string): boolean {
  const day = (value.charCodeAt(8) - 48) * 10 + (value.charCodeAt(9) - 48);
  if (day <= 28) return true;
  const month = (value.charCodeAt(5) - 48) * 10 + (value.charCodeAt(6) - 48);
  if (month === 2) {
    const year =
      (value.charCodeAt(0) - 48) * 1000 +
      (value.charCodeAt(1) - 48) * 100 +
      (value.charCodeAt(2) - 48) * 10 +
      (value.charCodeAt(3) - 48);
    return (
      day === 29 && (year % 400 === 0 || (year % 4 === 0 && year % 100 !== 0))
    );
  }
  if (month === 4 || month === 6 || month === 9 || month === 11) {
    return day <= 30;
  }
  return day <= 31;
}

function isValidTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) return false;
  if (ISO_TIMESTAMP_RE.test(value) && isValidIsoCalendarDate(value)) {
    return true;
  }
  return Number.isFinite(Date.parse(value));
}

export const normalize = (s: string) =>
  (isAscii(s) ? s : s.normalize('NFC')).trim().toLowerCase();
// Broader equivalence is only for owner-reviewed candidates, never history or automatic aliases.
export const candidateName = (s: string) =>
  (isAscii(s) ? s : s.normalize('NFKC')).trim().toLowerCase();
export const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9]{22}$/.test(value);
export const str = (value: unknown) => (typeof value === 'string' ? value : '');

/** Render only known Spotify artwork URLs, never arbitrary URLs from a backup. */
export function safeImage(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (CANONICAL_SAFE_IMAGE_RE.test(value)) return value;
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
function validateOverrides(
  value: unknown,
): { image: string | null } | undefined {
  if (!isRecord(value) || !('image' in value)) return undefined;
  if (value.image === null) return { image: null };
  const image = safeImage(value.image);
  return image !== null ? { image } : undefined;
}
export function validate(value: unknown): CatalogItem {
  if (
    !isRecord(value) ||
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
    !isValidTimestamp(value.recovered_at)
  )
    throw new Error('Invalid catalog record.');
  const overrides = validateOverrides(value.overrides);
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
    recovered_at: value.recovered_at,
    ...(isValidTimestamp(value.fetched_at)
      ? { fetched_at: value.fetched_at }
      : {}),
    ...(Array.isArray(value.artists)
      ? {
          artists: value.artists
            .filter(isRecord)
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
    ...(isRecord(value.fields) ? { fields: validateFields(value.fields) } : {}),
    ...(overrides ? { overrides } : {}),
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
      isRecord(v) &&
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
        fetched_at: isValidTimestamp(v.fetched_at) ? v.fetched_at : null,
      };
  }
  return fields;
}
