import type { Observation } from '../../shared/types';
import type { AlbumRunSummary } from '../../shared/explore';
import { createAlbumKeyMemoizer, normalize } from '../importer';
import { startOf, type ExploreData } from './sessions';

const MINIMUM_TRACKS = 5;

type Credit = { artist: string; album: string; count: number };

/**
 * Album runs inside estimated sessions: consecutive counted music events that
 * share a recorded album name and credited artist (after artist grouping) and
 * cover at least five track identities. Only recorded names are used, never
 * catalog track counts, so a run says nothing about a complete album.
 *
 * Like sessions, runs see counted events only, so a left-out event does not
 * end one. Events sharing a timestamp have no knowable order: they continue a
 * run when all belong to its album and end it otherwise.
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

  const albums = new Map<
    number,
    {
      artist: string;
      artist_key: string;
      credits: Map<string, Credit>;
      runs: number;
      longest: number;
      last_day: string;
    }
  >();
  const identities = new Map<string, Map<string, number>>();
  let nextIdentity = 1;
  const identify = (row: Observation): number | null => {
    const name = albumName(row);
    if (!name) return null;
    const artistKey = data.resolveArtist(row).key;
    let byAlbum = identities.get(artistKey);
    if (!byAlbum) {
      byAlbum = new Map<string, number>();
      identities.set(artistKey, byAlbum);
    }
    let id = byAlbum.get(name);
    if (id === undefined) {
      id = nextIdentity++;
      byAlbum.set(name, id);
    }
    return id;
  };
  let runs = 0;
  let runIdentity: number | null = null;
  let runStart = 0;
  let runOpeningEnd = 0;
  let runEnd = 0;
  const tracks = new Set<string>();
  const albumKey = createAlbumKeyMemoizer();
  const flush = (session: Observation[]) => {
    const identity = runIdentity;
    runIdentity = null;
    if (identity === null || runEnd - runStart < MINIMUM_TRACKS) return;
    tracks.clear();
    for (let i = runStart; i < runEnd; i++) {
      // A repeated track neither adds a song nor ends the run.
      tracks.add(data.keyForTrack(session[i]));
    }
    if (tracks.size < MINIMUM_TRACKS) return;
    let start = Infinity;
    for (let i = runStart; i < runOpeningEnd; i++) {
      start = Math.min(start, startOf(session[i]));
    }
    const day = data.local(start).day;
    runs++;
    year(day.slice(0, 4)).runs++;
    let album = albums.get(identity);
    if (!album) {
      const resolvedArtist = data.resolveArtist(session[runStart]);
      album = {
        artist: resolvedArtist.name,
        artist_key: resolvedArtist.key,
        credits: new Map<string, Credit>(),
        runs: 0,
        longest: 0,
        last_day: day,
      };
      albums.set(identity, album);
    }
    album.runs++;
    album.longest = Math.max(album.longest, tracks.size);
    if (day > album.last_day) album.last_day = day;
    for (let i = runStart; i < runEnd; i++) {
      const row = session[i];
      const key = albumKey(row.artist, row.album!);
      let total = album.credits.get(key);
      if (!total) {
        total = { artist: row.artist, album: row.album!, count: 0 };
        album.credits.set(key, total);
      }
      total.count++;
    }
  };
  for (const session of sessions) {
    if (!session.length || session[0].content_type !== 'music') continue;
    musicEvents += session.length;
    const startYear = data.local(session[0].occurred_at).day.slice(0, 4);
    const endYear =
      session.length === 1
        ? startYear
        : data.local(session[session.length - 1].occurred_at).day.slice(0, 4);
    const sessionYear = startYear === endYear ? year(startYear) : null;
    // Walk groups of events that share a timestamp: their order is unknown.
    for (let from = 0, to = 1; from < session.length; from = to++) {
      const at = session[from].occurred_at;
      const item = sessionYear ?? year(data.local(at).day.slice(0, 4));
      const identity = identify(session[from]);
      let groupAlbumEvents = identity === null ? 0 : 1;
      let sameAlbum = true;
      for (; to < session.length && session[to].occurred_at === at; to++) {
        const nextIdentity = identify(session[to]);
        if (nextIdentity !== null) groupAlbumEvents++;
        if (nextIdentity !== identity) sameAlbum = false;
      }
      if (groupAlbumEvents > 0) {
        albumEvents += groupAlbumEvents;
        item.album_events += groupAlbumEvents;
      }
      if (!sameAlbum || identity !== runIdentity) flush(session);
      // A tie across albums ends the run and starts none: which album came
      // last is unknown. A tie within one album continues it.
      if (!sameAlbum || identity === null) continue;
      if (runIdentity === null) {
        runIdentity = identity;
        runStart = from;
        runOpeningEnd = to;
      }
      runEnd = to;
    }
    // Sessions never continue into each other.
    flush(session);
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
        artist_key: album.artist_key,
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
