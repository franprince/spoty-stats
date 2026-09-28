import type {
  CatalogKind,
  EntityDetails,
  Filters,
  Observation,
  Ranking,
} from '../../shared/types';
import { normalize } from '../importer';
import type { artistResolver } from '../artists';

export function buildEntityDetails(
  filters: Filters,
  kind: CatalogKind,
  key: string,
  selectedRows: Observation[],
  aliases: Map<string, string>,
  keyForTrack: (row: Observation) => string,
  resolveArtist: ReturnType<typeof artistResolver>,
): EntityDetails | null {
  if (kind === 'track') key = aliases.get(key) ?? key;
  if (kind === 'artist' && filters.content === 'music')
    key = resolveArtist({ artist: key, content_type: 'music' }).key;
  const rows = selectedRows.filter(
    (row) =>
      (kind === 'track'
        ? keyForTrack(row)
        : kind === 'artist'
          ? resolveArtist(row).key
          : row.album
            ? `${normalize(row.artist)}:${normalize(row.album)}`
            : null) === key,
  );
  if (!rows.length) return null;
  const tracks = new Map<string, Ranking>();
  const albums = new Map<string, Ranking>();
  const add = (
    map: Map<string, Ranking>,
    key: string,
    name: string,
    row: Observation,
  ) => {
    const item = map.get(key) ?? {
      key,
      name,
      artist: row.artist,
      uri: key.startsWith('spotify:track:') ? key : row.uri,
      count: 0,
      measured_ms: 0,
      measured_events: 0,
      first_observed: new Date(row.occurred_at).toISOString(),
    };
    item.count++;
    item.measured_ms += row.ms_played ?? 0;
    item.measured_events += Number(row.ms_played !== null);
    map.set(key, item);
  };
  for (const row of rows) {
    add(tracks, keyForTrack(row), row.title, row);
    if (row.album)
      add(
        albums,
        `${normalize(row.artist)}:${normalize(row.album)}`,
        row.album,
        row,
      );
  }
  const top = (map: Map<string, Ranking>) =>
    [...map.values()]
      .sort(
        (a, b) =>
          b.count - a.count ||
          b.measured_ms - a.measured_ms ||
          a.key.localeCompare(b.key),
      )
      .slice(0, 50);
  const first = rows[0];
  return {
    kind,
    key,
    ...(kind === 'track'
      ? { music_track: rows.every((row) => row.content_type === 'music') }
      : {}),
    ...(kind === 'artist'
      ? { music_artist: rows.every((r) => r.content_type === 'music') }
      : {}),
    name:
      kind === 'artist'
        ? resolveArtist(first).name
        : kind === 'album'
          ? first.album!
          : first.title,
    artist: first.artist,
    catalog: null,
    events: rows.length,
    measured_ms: rows.reduce((sum, row) => sum + (row.ms_played ?? 0), 0),
    measured_events: rows.filter((row) => row.ms_played !== null).length,
    first: new Date(first.occurred_at).toISOString(),
    last: new Date(rows.at(-1)!.occurred_at).toISOString(),
    tracks: top(tracks),
    albums: top(albums),
  };
}
