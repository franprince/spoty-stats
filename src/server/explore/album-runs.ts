import type { Observation } from '../../shared/types';
import type { AlbumRunSummary } from '../../shared/explore';
import { normalize } from '../importer';
import { startOf, type ExploreData } from './sessions';

const MINIMUM_TRACKS = 5;

type Credit = { artist: string; album: string; count: number };
type Run = {
  identity: string;
  first: Observation;
  artist: string;
  tracks: Set<string>;
  credits: Map<string, Credit>;
};

/**
 * Album runs inside estimated sessions: consecutive counted music events that
 * share a recorded album name and credited artist (after artist grouping) and
 * cover at least five track identities. Only recorded names are used, never
 * catalog track counts, so a run says nothing about a complete album.
 */
export function summarizeAlbumRuns(
  data: ExploreData,
  sessions: Observation[][],
): AlbumRunSummary {
  const names = new Map<string, string>();
  const albumName = (row: Observation) => {
    if (!row.album) return '';
    let name = names.get(row.album);
    if (name === undefined) {
      name = normalize(row.album);
      names.set(row.album, name);
    }
    return name;
  };
  const years = new Map<string, { runs: number; album_events: number }>();
  const year = (key: string) => {
    let item = years.get(key);
    if (!item) {
      item = { runs: 0, album_events: 0 };
      years.set(key, item);
    }
    return item;
  };
  let musicEvents = 0;
  let albumEvents = 0;
  for (const row of data.rows) {
    if (row.content_type !== 'music') continue;
    musicEvents++;
    const item = year(data.local(row.occurred_at).day.slice(0, 4));
    if (!albumName(row)) continue;
    albumEvents++;
    item.album_events++;
  }

  const albums = new Map<
    string,
    {
      artist: string;
      credits: Map<string, Credit>;
      runs: number;
      longest: number;
      last_day: string;
    }
  >();
  let runs = 0;
  // Held in an object so the closure below and the loop share one binding.
  const open: { run: Run | null } = { run: null };
  const flush = () => {
    const run = open.run;
    open.run = null;
    if (!run || run.tracks.size < MINIMUM_TRACKS) return;
    const day = data.local(startOf(run.first)).day;
    runs++;
    year(day.slice(0, 4)).runs++;
    const album = albums.get(run.identity) ?? {
      artist: run.artist,
      credits: new Map<string, Credit>(),
      runs: 0,
      longest: 0,
      last_day: day,
    };
    album.runs++;
    album.longest = Math.max(album.longest, run.tracks.size);
    if (day > album.last_day) album.last_day = day;
    for (const [key, credit] of run.credits) {
      const total = album.credits.get(key) ?? { ...credit, count: 0 };
      total.count += credit.count;
      album.credits.set(key, total);
    }
    albums.set(run.identity, album);
  };
  for (const session of sessions) {
    if (session[0].content_type !== 'music') continue;
    for (const row of session) {
      const name = albumName(row);
      const artist = name ? data.resolveArtist(row) : null;
      const identity = artist ? JSON.stringify([artist.key, name]) : null;
      if (identity !== open.run?.identity) flush();
      if (!identity) continue;
      const run = (open.run ??= {
        identity,
        first: row,
        artist: artist!.name,
        tracks: new Set(),
        credits: new Map(),
      });
      // A repeated track neither adds a song nor ends the run.
      run.tracks.add(data.keyForTrack(row));
      const key = `${normalize(row.artist)}:${name}`;
      const credit = run.credits.get(key) ?? {
        artist: row.artist,
        album: row.album!,
        count: 0,
      };
      credit.count++;
      run.credits.set(key, credit);
    }
    // Sessions never continue into each other.
    flush();
  }

  const top = [...albums.values()]
    .map((album) => {
      // Entity details identify an album by one credited spelling.
      const [key, credit] = [...album.credits].sort(
        (a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]),
      )[0];
      return {
        key,
        name: credit.album,
        artist: credit.artist,
        artist_name: album.artist,
        runs: album.runs,
        longest_run_tracks: album.longest,
        last_day: album.last_day,
      };
    })
    .sort(
      (a, b) =>
        b.runs - a.runs ||
        b.longest_run_tracks - a.longest_run_tracks ||
        b.last_day.localeCompare(a.last_day) ||
        a.name.localeCompare(b.name) ||
        a.key.localeCompare(b.key),
    );
  return {
    minimum_tracks: MINIMUM_TRACKS,
    music_events: musicEvents,
    album_events: albumEvents,
    runs,
    albums: top.length,
    top: top.slice(0, 12),
    years: [...years]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => ({ year: key, ...item })),
  };
}
