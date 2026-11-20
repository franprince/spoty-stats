import type {
  CatalogKind,
  EntityDetails,
  EntityMonth,
  Filters,
  Observation,
  Ranking,
} from '../../shared/types';
import { normalize } from '../importer';
import type { artistResolver } from '../artists';
import { monthWindow, nextMonth } from '../story-values';

export function buildEntityDetails(
  filters: Filters,
  kind: CatalogKind,
  key: string,
  selectedRows: Observation[],
  aliases: Map<string, string>,
  keyForTrack: (row: Observation) => string,
  resolveArtist: ReturnType<typeof artistResolver>,
  local: (timestamp: number) => { day: string },
): EntityDetails | null {
  if (kind === 'track') key = aliases.get(key) ?? key;
  if (kind === 'artist' && filters.content === 'music')
    key = resolveArtist({ artist: key, content_type: 'music' }).key;
  // Album keys repeat across a selection's rows: normalize each artist and
  // album pair once, not once per row.
  const albumKeys = new Map<string, Map<string, string>>();
  const albumKey = (artist: string, album: string) => {
    let byAlbum = albumKeys.get(artist);
    if (!byAlbum) albumKeys.set(artist, (byAlbum = new Map()));
    let entry = byAlbum.get(album);
    if (entry === undefined)
      byAlbum.set(album, (entry = `${normalize(artist)}:${normalize(album)}`));
    return entry;
  };
  const keyOf = (row: Observation) =>
    kind === 'track'
      ? keyForTrack(row)
      : kind === 'artist'
        ? resolveArtist(row).key
        : row.album
          ? albumKey(row.artist, row.album)
          : null;
  // One pass: the entity's rows, and every entry's listens per local month,
  // so the entity's monthly chart place costs no second scan.
  const rows: Observation[] = [];
  const charts = new Map<string, Map<string, number>>();
  for (const row of selectedRows) {
    const entry = keyOf(row);
    if (entry === key) rows.push(row);
    // Songs chart among songs, as Home's months list them: episodes and
    // chapters have no place there.
    if (!entry || (kind === 'track' && row.content_type !== 'music')) continue;
    const month = local(row.occurred_at).day.slice(0, 7);
    let chart = charts.get(month);
    if (!chart) charts.set(month, (chart = new Map()));
    chart.set(entry, (chart.get(entry) ?? 0) + 1);
  }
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
    if (row.album) add(albums, albumKey(row.artist, row.album), row.album, row);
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
    selection_events: selectedRows.length,
    months: entityMonths(rows, selectedRows, charts, key, local),
  };
}

/**
 * Every local month of the selection, from its first to its last listen (the
 * latest 240 at most, as Home's timeline), with the entity's listens and its
 * place among its kind that month: one more than the entries with more
 * listens, so ties share a place; null in a month without its listens, or
 * for an entry with no chart (an episode).
 */
function entityMonths(
  rows: Observation[],
  selectedRows: Observation[],
  charts: Map<string, Map<string, number>>,
  key: string,
  local: (timestamp: number) => { day: string },
): EntityMonth[] {
  const start = monthWindow(
    local(selectedRows[0].occurred_at).day,
    local(selectedRows.at(-1)!.occurred_at).day,
  );
  if (!start) return [];
  const end = local(selectedRows.at(-1)!.occurred_at).day.slice(0, 7);
  const own = new Map<string, { events: number; ms: number }>();
  for (const row of rows) {
    const month = local(row.occurred_at).day.slice(0, 7);
    const tally = own.get(month) ?? { events: 0, ms: 0 };
    tally.events++;
    tally.ms += row.ms_played ?? 0;
    own.set(month, tally);
  }
  const months: EntityMonth[] = [];
  for (let month = start; month <= end; month = nextMonth(month)) {
    const { events, ms } = own.get(month) ?? { events: 0, ms: 0 };
    const chart = charts.get(month);
    const charted = chart?.get(key) ?? 0;
    let above = 0;
    if (charted && chart)
      for (const count of chart.values()) above += +(count > charted);
    months.push({
      month,
      events,
      measured_ms: ms,
      rank: charted ? above + 1 : null,
    });
  }
  return months;
}
