import { createHash } from 'node:crypto';
import { isRecord } from '../../shared/guards';

export type Row = Record<string, unknown>;
export const str = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;
const NON_ASCII = /[\u0080-\uffff]/;
export const normalize = (value: string) =>
  NON_ASCII.test(value)
    ? value.normalize('NFC').trim().toLocaleLowerCase('en-US')
    : value.trim().toLowerCase();
/**
 * Per-request memoizer for normalized `${artist}:${album}` keys so repeated
 * rows normalize each distinct artist and (artist, album) pair at most once.
 */
export function createAlbumKeyMemoizer() {
  const albumKeys = new Map<string, Map<string, string>>();
  const normalizedArtists = new Map<string, string>();
  return (artist: string, album: string) => {
    let byAlbum = albumKeys.get(artist);
    if (!byAlbum) albumKeys.set(artist, (byAlbum = new Map()));
    let entry = byAlbum.get(album);
    if (entry === undefined) {
      let normArtist = normalizedArtists.get(artist);
      if (normArtist === undefined) {
        normArtist = normalize(artist);
        normalizedArtists.set(artist, normArtist);
      }
      entry = `${normArtist}:${normalize(album)}`;
      byAlbum.set(album, entry);
    }
    return entry;
  };
}
export const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');
export function stable(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (isRecord(value))
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + stable(value[k]))
        .join(',') +
      '}'
    );
  return JSON.stringify(value);
}

const SHAPE_CACHE_LIMIT = 16;

interface ObjectShape {
  rawKeys: string[];
  sortedKeys: string[];
  prefixes: string[];
}

function keysMatch(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Per-import canonical serializer that caches sorted key order and pre-encoded
 * key prefixes across repeated object shapes while staying byte-for-byte
 * identical to `stable()`.
 */
export function createStableSerializer(): (value: unknown) => string {
  const shapes: ObjectShape[] = [];

  function lookupShape(rawKeys: string[]): ObjectShape {
    for (let i = 0; i < shapes.length; i++) {
      const entry = shapes[i];
      if (keysMatch(entry.rawKeys, rawKeys)) {
        if (i > 0) {
          for (let j = i; j > 0; j--) shapes[j] = shapes[j - 1];
          shapes[0] = entry;
        }
        return entry;
      }
    }
    const sortedKeys = rawKeys.slice().sort();
    const prefixes = new Array<string>(sortedKeys.length);
    for (let i = 0; i < sortedKeys.length; i++) {
      prefixes[i] = (i === 0 ? '{' : ',') + JSON.stringify(sortedKeys[i]) + ':';
    }
    const entry: ObjectShape = { rawKeys, sortedKeys, prefixes };
    if (shapes.length >= SHAPE_CACHE_LIMIT) shapes.pop();
    shapes.unshift(entry);
    return entry;
  }

  function serialize(value: unknown): string {
    if (Array.isArray(value)) {
      let out = '[';
      for (let i = 0; i < value.length; i++) {
        if (i > 0) out += ',';
        if (i in value) {
          const item = serialize(value[i]);
          if (item !== undefined) out += item;
        }
      }
      return out + ']';
    }
    if (isRecord(value)) {
      const rawKeys = Object.keys(value);
      if (rawKeys.length === 0) return '{}';
      const { sortedKeys, prefixes } = lookupShape(rawKeys);
      let out = '';
      for (let i = 0; i < sortedKeys.length; i++) {
        out += prefixes[i] + serialize(value[sortedKeys[i]]);
      }
      return out + '}';
    }
    return JSON.stringify(value);
  }

  return serialize;
}

/**
 * Streams sorted canonical row strings directly into SHA-256 without
 * allocating a single joined string across the full import.
 */
export function fingerprintImport(
  source: string,
  rows: readonly unknown[],
): string {
  const serialize = createStableSerializer();
  const canonical: (string | undefined)[] = new Array(rows.length);
  for (let i = 0; i < rows.length; i++) {
    canonical[i] = i in rows ? serialize(rows[i]) : undefined;
  }
  canonical.sort();
  const hasher = createHash('sha256');
  hasher.update(source + '\n');
  for (let i = 0; i < canonical.length; i++) {
    if (i > 0) hasher.update('\n');
    const row = canonical[i];
    if (row !== undefined) hasher.update(row);
  }
  return hasher.digest('hex');
}
