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
