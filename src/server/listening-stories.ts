import type { Database } from 'bun:sqlite';
import type { Filters } from '../shared/types';
import type {
  ListeningStories,
  ListeningStoriesEras,
  ListeningStoriesGenreArtists,
  ListeningStoriesOrigins,
  StoryAlbum,
  StoryGenreArtist,
  StoryMedia,
  StoryMonth,
  StoryOriginMonth,
  StoryValue,
  TurningPoint,
} from '../shared/listening-stories';
import type { Analytics } from './explore/shared';
import { createCatalog } from './catalog';
import {
  add,
  blank,
  isPartialMonth,
  monthWindow,
  nextMonth,
  topKByEvents,
  topValues,
  values,
  type Values,
} from './story-values';
import { createStoryArtwork } from './story-artwork';
import { createAlbumKeyMemoizer } from './importer';
import { genreAllocator, unknownGenre } from './genre-attribution';
import { exportArtistSettings } from './artists';
import { readState } from './database';
import { listEraNames } from './listening-stories-eras';
import { listArtistOrigins } from './listening-stories-origins';

function distance(a: StoryValue[], b: StoryValue[]) {
  const aa = new Map(a.map((v) => [v.key, v.share]));
  const bb = new Map(b.map((v) => [v.key, v.share]));
  return (
    [...new Set([...aa.keys(), ...bb.keys()])].reduce(
      (n, k) => n + Math.abs((aa.get(k) ?? 0) - (bb.get(k) ?? 0)),
      0,
    ) / 2
  );
}
function aggregate(months: StoryMonth[], field: 'artists' | 'genres') {
  const map: Values = new Map();
  for (const m of months)
    for (const v of m[field]) add(map, v.key, v.name, v.events, v.measured_ms);
  return values(
    map,
    months.reduce((n, m) => n + m.events, 0),
    months.reduce((n, m) => n + m.measured_ms, 0),
  );
}
function alignedDistributions(
  before: StoryValue[],
  after: StoryValue[],
): [StoryValue[], StoryValue[]] {
  const b = new Map(before.map((v) => [v.key, v])),
    a = new Map(after.map((v) => [v.key, v]));
  const selected = [...new Set([...b.keys(), ...a.keys()])]
    .sort(
      (x, y) =>
        Math.abs((a.get(y)?.share ?? 0) - (b.get(y)?.share ?? 0)) -
          Math.abs((a.get(x)?.share ?? 0) - (b.get(x)?.share ?? 0)) ||
        x.localeCompare(y),
    )
    .slice(0, 12);
  const keys = new Set(selected);
  const fold = (source: Map<string, StoryValue>) => {
    const rest = [...source.values()].filter((v) => !keys.has(v.key));
    return [
      ...selected.map(
        (key) =>
          source.get(key) ?? blank(key, (a.get(key) ?? b.get(key))!.name),
      ),
      {
        key: 'other',
        name: 'Other',
        events: rest.reduce((n, v) => n + v.events, 0),
        measured_ms: rest.reduce((n, v) => n + v.measured_ms, 0),
        share: rest.reduce((n, v) => n + v.share, 0),
        time_share: rest.reduce((n, v) => n + v.time_share, 0),
      },
    ];
  };
  return [fold(b), fold(a)];
}
interface TurningPointMonth {
  month: string;
  events: number;
  measured_ms: number;
  supported: boolean;
  artists: StoryValue[];
}
interface TurningPointCandidate {
  index: number;
  month: string;
  distance: number;
  before: StoryValue[];
  after: StoryValue[];
}
function aggregateArtists(months: TurningPointMonth[]) {
  const map: Values = new Map();
  for (const m of months)
    for (const v of m.artists) add(map, v.key, v.name, v.events, v.measured_ms);
  return values(
    map,
    months.reduce((n, m) => n + m.events, 0),
    months.reduce((n, m) => n + m.measured_ms, 0),
  );
}
export function selectTurningPointCandidates(
  months: TurningPointMonth[],
): TurningPointCandidate[] {
  const candidates: TurningPointCandidate[] = [];
  for (let i = 3; i < months.length; i++) {
    const beforeMonths = months.slice(i - 3, i),
      afterMonth = months[i];
    if (!afterMonth.supported || !beforeMonths.every((m) => m.supported))
      continue;
    const before = aggregateArtists(beforeMonths),
      after = afterMonth.artists,
      d = distance(before, after);
    if (d < 0.35) continue;
    candidates.push({
      index: i,
      month: afterMonth.month,
      distance: d,
      before,
      after,
    });
  }
  // Consolidate neighboring candidates around the strongest observed peak.
  const selected: TurningPointCandidate[] = [];
  for (const c of candidates.sort((a, b) => b.distance - a.distance)) {
    if (
      selected.every(
        (v) =>
          Math.abs(Date.parse(v.month + '-01') - Date.parse(c.month + '-01')) >
          93 * 86400000,
      )
    )
      selected.push(c);
  }
  return selected.sort((a, b) => a.month.localeCompare(b.month)).slice(-30);
}
function turningPoints(months: StoryMonth[]): TurningPoint[] {
  return selectTurningPointCandidates(months).map(
    ({ index: i, distance: d, before, after }) => {
      const beforeMonths = months.slice(i - 3, i),
        afterMonth = months[i];
      const checkpoints = [1, 3, 6].map((n) => {
        const follow = months.slice(i + 1, i + n + 1);
        const supported =
          follow.length === n && follow.every((m) => m.supported);
        const distribution = aggregate(follow, 'artists');
        return {
          months_after: n,
          month: nextMonth(afterMonth.month, n),
          supported,
          distance_from_before: supported
            ? distance(before, distribution)
            : null,
          distance_from_after: supported ? distance(after, distribution) : null,
        };
      });
      // Three consecutive later calendar months are mandatory. Overlapping windows
      // are never counted as independent persistence observations.
      const later = months.slice(i + 1, i + 4),
        adequate = later.length === 3 && later.every((m) => m.supported);
      const ds = later.map((m) => ({
        old: distance(before, m.artists),
        fresh: distance(after, m.artists),
      }));
      let persistence: TurningPoint['persistence'] = 'not enough later history';
      if (adequate) {
        persistence = 'mixed evidence';
        if (ds.every((v) => v.fresh <= 0.25 && v.old >= 0.3))
          persistence = 'sustained shift';
        else if (ds.every((v) => v.old <= 0.2)) persistence = 'brief phase';
        else if (
          ds[2].old <= 0.25 &&
          ds[2].old < ds[0].old &&
          ds[1].old <= ds[0].old
        )
          persistence = 'gradual return';
      }
      let through: string | null = null;
      if (persistence === 'sustained shift') {
        through = later[2].month;
        for (let j = i + 4; j < months.length; j++) {
          if (
            !months[j].supported ||
            distance(after, months[j].artists) > 0.25 ||
            distance(before, months[j].artists) < 0.3
          )
            break;
          through = months[j].month;
        }
      }
      const a = new Map(after.map((v) => [v.key, v])),
        b = new Map(before.map((v) => [v.key, v]));
      const genreEnough = [...beforeMonths, afterMonth].every(
        (m) => m.genre_coverage >= 0.8,
      );
      const gd = genreEnough
        ? distance(aggregate(beforeMonths, 'genres'), afterMonth.genres)
        : null;
      const [alignedBefore, alignedAfter] = alignedDistributions(before, after);
      const [genreBefore, genreAfter] = genreEnough
        ? alignedDistributions(
            aggregate(beforeMonths, 'genres'),
            afterMonth.genres,
          )
        : [[], []];
      return {
        id: afterMonth.month,
        month: afterMonth.month,
        onset_from: months[i - 1].month + '-01',
        onset_to: nextMonth(afterMonth.month) + '-01',
        distance: d,
        kind:
          distance(months[i - 1].artists, after) >= 0.35 ? 'abrupt' : 'gradual',
        before: alignedBefore,
        after: alignedAfter,
        contributors: [...new Set([...a.keys(), ...b.keys()])]
          .map((key) => ({
            key,
            name: (a.get(key) ?? b.get(key))!.name,
            before: b.get(key)?.share ?? 0,
            after: a.get(key)?.share ?? 0,
            change: (a.get(key)?.share ?? 0) - (b.get(key)?.share ?? 0),
          }))
          .sort((x, y) => Math.abs(y.change) - Math.abs(x.change))
          .slice(0, 8),
        genre_before: genreBefore,
        genre_after: genreAfter,
        genre_distance: gd,
        interpretation:
          gd === null
            ? 'Artist-share change; genre coverage is insufficient for a genre comparison.'
            : gd >= 0.3
              ? 'Artist and genre shares both changed.'
              : 'Artist turnover with comparatively stable genre shares.',
        checkpoints,
        persistence,
        sustained_through: through,
      };
    },
  );
}
function resolveArtistMedia(
  artistKeys: Iterable<string>,
  musicArtists: Map<string, string>,
  data: ReturnType<Analytics['exploreData']>,
  firstEligible: number,
  catalog: ReturnType<typeof createCatalog>,
  profiles: Map<string, string>,
): Record<string, StoryMedia> {
  const boundedKeys = [...new Set(artistKeys)]
    .map((key) => 'artist:' + key)
    .slice(0, 4096);
  if (!boundedKeys.length) return {};
  const art = createStoryArtwork(catalog, profiles);
  const unresolved = new Set<string>();
  for (const key of boundedKeys) {
    const artistKey = key.slice(7);
    const name = musicArtists.get(artistKey);
    if (name !== undefined && art.resolveArtist(artistKey, name))
      unresolved.add(artistKey);
  }
  if (firstEligible !== -1 && unresolved.size) {
    const rows = data.rows;
    for (let i = firstEligible; i < rows.length; i++) {
      const row = rows[i];
      if (row.content_type !== 'music') continue;
      const artistKey = data.resolveArtist(row).key;
      if (!unresolved.has(artistKey)) continue;
      if (art.fallbackArtist(artistKey, art.track(row)))
        unresolved.delete(artistKey);
      if (!unresolved.size) break;
    }
  }
  return Object.fromEntries(
    boundedKeys.map((key): [string, StoryMedia] => [
      key,
      art.media.get(key) ?? {
        kind: 'artist',
        name: key.slice(7),
        image: null,
        artwork_kind: null,
      },
    ]),
  );
}
export function createListeningStories(
  db: Database,
  analytics: Analytics,
  now = Date.now,
  cacheResult = true,
  catalog = createCatalog(db),
) {
  let cacheKey = '';
  let cached: ListeningStories | null = null;
  return (filters: Filters): ListeningStories => {
    const revision = [
      readState(db, 'revision'),
      readState(db, 'catalog_revision'),
    ].join(':');
    const ck = JSON.stringify([
      revision,
      filters,
      new Intl.DateTimeFormat('en-CA', {
        timeZone: filters.timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(now()),
    ]);
    if (cached && cacheKey === ck) return cached;
    const data = analytics.exploreData(filters),
      rows = data.rows;
    const first = rows.length ? data.local(rows[0].occurred_at).day : null,
      last = rows.length ? data.local(rows.at(-1)!.occurred_at).day : null;
    const start = monthWindow(first, last);
    const profiles = new Map(
      exportArtistSettings(db).artist_profiles.map((p) => [
        p.artist_key,
        p.artist_id,
      ]),
    );
    const monthData = new Map<
      string,
      {
        artists: Values;
        genres: Values;
        events: number;
        ms: number;
        measured: number;
        days: Set<string>;
      }
    >();
    const totalArtists: Values = new Map(),
      totalGenres: Values = new Map();
    // Favorites, origins, eras and full genre contributors are separate calculations.
    let total = 0,
      totalMs = 0;
    const art = createStoryArtwork(catalog, profiles);
    const albumKey = createAlbumKeyMemoizer();
    const musicArtists = new Map<string, string>();
    const albumLabels = new Map<string, { name: string; artist: string }>();
    const monthlyAlbums = new Map<string, Map<string, StoryAlbum>>();
    const genreArtists = new Map<string, Map<string, Values>>();
    const allocate = genreAllocator(catalog, profiles);
    let firstEligible = -1;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const day = data.local(row.occurred_at).day,
        month = day.slice(0, 7);
      if (start && month < start) continue;
      if (firstEligible === -1) firstEligible = i;
      const artist = data.resolveArtist(row),
        ms = row.ms_played ?? 0;
      if (row.content_type === 'music') {
        if (!musicArtists.has(artist.key))
          musicArtists.set(artist.key, artist.name);
        if (row.album) {
          let albums = monthlyAlbums.get(month);
          if (!albums) {
            albums = new Map<string, StoryAlbum>();
            monthlyAlbums.set(month, albums);
          }
          const rowAlbumKey = albumKey(row.artist, row.album);
          let album = albums.get(rowAlbumKey);
          if (!album) {
            album = {
              key: rowAlbumKey,
              name: row.album,
              artist: row.artist,
              image: null,
              events: 0,
              measured_ms: 0,
            };
            albums.set(rowAlbumKey, album);
            albumLabels.set(rowAlbumKey, {
              name: row.album,
              artist: row.artist,
            });
          }
          album.events++;
          album.measured_ms += ms;
        }
      }
      let bucket = monthData.get(month);
      if (!bucket) {
        bucket = {
          artists: new Map(),
          genres: new Map(),
          events: 0,
          ms: 0,
          measured: 0,
          days: new Set(),
        };
        monthData.set(month, bucket);
      }
      bucket.events++;
      bucket.ms += ms;
      bucket.measured += row.ms_played === null ? 0 : 1;
      bucket.days.add(day);
      add(bucket.artists, artist.key, artist.name, 1, ms);
      add(totalArtists, artist.key, artist.name, 1, ms);
      // One shared rule with the Genres ranking: see genreAllocator.
      const allocations = allocate(row, artist);
      const monthlyGenreArtists =
        genreArtists.get(month) ?? new Map<string, Values>();
      genreArtists.set(month, monthlyGenreArtists);
      for (const [tag, weight] of allocations) {
        const key = tag === unknownGenre ? 'unknown' : 'genre:' + tag;
        const contributions = monthlyGenreArtists.get(key) ?? new Map();
        add(contributions, artist.key, artist.name, weight, ms * weight);
        monthlyGenreArtists.set(key, contributions);
        add(bucket.genres, key, tag, weight, ms * weight);
        add(totalGenres, key, tag, weight, ms * weight);
      }
      total++;
      totalMs += ms;
    }
    const months: StoryMonth[] = [];
    if (start && last)
      for (
        let month = start;
        month <= last.slice(0, 7);
        month = nextMonth(month)
      ) {
        const b = monthData.get(month) ?? {
          artists: new Map(),
          genres: new Map(),
          events: 0,
          ms: 0,
          measured: 0,
          days: new Set(),
        };
        const partial = isPartialMonth(month, first, last);
        const artists = values(b.artists, b.events, b.ms);
        const monthAlbums = monthlyAlbums.get(month);
        months.push({
          month,
          events: b.events,
          measured_ms: b.ms,
          measured_events: b.measured,
          active_days: b.days.size,
          partial,
          supported: !partial && b.events >= 40 && b.days.size >= 7,
          artists,
          genres: values(b.genres, b.events, b.ms),
          albums: monthAlbums ? topKByEvents(monthAlbums.values(), 6) : [],
          leaders: artists.slice(0, 6),
          genre_artists: {},
          genre_coverage: b.events
            ? 1 - (b.genres.get('unknown')?.events ?? 0) / b.events
            : 0,
        });
      }
    const artistCategories = topValues(totalArtists, total, totalMs, 8),
      genreCategories = topValues(totalGenres, total, totalMs, 9)
        .filter((v) => v.key !== 'unknown')
        .slice(0, 8);
    const points = turningPoints(months);
    const fold = (
      vs: StoryValue[],
      categories: StoryValue[],
      unknown = false,
    ) => {
      const keys = new Set(categories.map((v) => v.key));
      const keep = vs.filter(
        (v) => keys.has(v.key) || (unknown && v.key === 'unknown'),
      );
      const others = vs.filter(
        (v) => !keys.has(v.key) && !(unknown && v.key === 'unknown'),
      );
      return [
        ...keep,
        {
          key: 'other',
          name: 'Other',
          events: others.reduce((n, v) => n + v.events, 0),
          measured_ms: others.reduce((n, v) => n + v.measured_ms, 0),
          share: others.reduce((n, v) => n + v.share, 0),
          time_share: others.reduce((n, v) => n + v.time_share, 0),
        },
      ];
    };
    const displayedMonths: StoryMonth[] = months.map((m) => {
      const foldedGenres = fold(m.genres, genreCategories, true);
      const monthGenres = genreArtists.get(m.month);
      const collageGenreArtists: Record<string, StoryGenreArtist[]> = {};
      // Keep only the top 3 artists for each month's top 3 visible genres
      // (used by the genre collage); full 12-artist lists load on demand.
      for (const genre of [...foldedGenres]
        .filter((item) => item.key !== 'unknown' && item.key !== 'other')
        .sort((a, b) => b.share - a.share)
        .slice(0, 3)) {
        const contributors = monthGenres?.get(genre.key);
        if (!contributors) continue;
        collageGenreArtists[genre.key] = topKByEvents(
          contributors.values(),
          3,
        ).map((artist) => ({
          key: artist.key,
          name: artist.name,
          events: artist.events,
        }));
      }
      return {
        ...m,
        artists: fold(m.artists, artistCategories),
        genres: foldedGenres,
        genre_artists: collageGenreArtists,
      };
    });
    const mediaKeys = new Set<string>();
    const includeArtist = (key: string) => mediaKeys.add('artist:' + key);
    for (const artist of artistCategories) includeArtist(artist.key);
    for (const month of displayedMonths) {
      for (const artist of month.leaders ?? []) includeArtist(artist.key);
      for (const album of month.albums ?? [])
        mediaKeys.add('album:' + album.key);
      for (const artists of Object.values(month.genre_artists))
        for (const artist of artists) includeArtist(artist.key);
    }
    for (const point of points)
      for (const artist of point.contributors) includeArtist(artist.key);
    const boundedKeys = [...mediaKeys].slice(0, 4096);
    const unresolvedArtists = new Set<string>();
    const unresolvedAlbums = new Set<string>();
    for (const key of boundedKeys) {
      if (key.startsWith('artist:')) {
        const artistKey = key.slice(7);
        const name = musicArtists.get(artistKey);
        if (name !== undefined && art.resolveArtist(artistKey, name))
          unresolvedArtists.add(artistKey);
      } else if (key.startsWith('album:')) {
        const aKey = key.slice(6);
        const label = albumLabels.get(aKey);
        if (label && art.resolveAlbum(aKey, label.name, label.artist))
          unresolvedAlbums.add(aKey);
      }
    }
    if (
      firstEligible !== -1 &&
      (unresolvedArtists.size || unresolvedAlbums.size)
    ) {
      for (let i = firstEligible; i < rows.length; i++) {
        const row = rows[i];
        if (row.content_type !== 'music') continue;
        const artistKey = unresolvedArtists.size
          ? data.resolveArtist(row).key
          : '';
        const needArtist =
          unresolvedArtists.size > 0 && unresolvedArtists.has(artistKey);
        const rowAlbumKey =
          unresolvedAlbums.size > 0 && row.album
            ? albumKey(row.artist, row.album)
            : '';
        const needAlbum =
          rowAlbumKey !== '' && unresolvedAlbums.has(rowAlbumKey);
        if (!needArtist && !needAlbum) continue;
        const sourceTrack = art.track(row);
        if (needArtist && art.fallbackArtist(artistKey, sourceTrack))
          unresolvedArtists.delete(artistKey);
        if (
          needAlbum &&
          art.fallbackAlbum(rowAlbumKey, row.album!, sourceTrack)
        )
          unresolvedAlbums.delete(rowAlbumKey);
        if (!unresolvedArtists.size && !unresolvedAlbums.size) break;
      }
    }
    for (const month of displayedMonths) {
      month.albums = (month.albums ?? []).map((album) => ({
        ...album,
        image: art.hidden.has('album:' + album.key)
          ? null
          : (art.media.get('album:' + album.key)?.image ?? album.image),
      }));
    }
    // The aggregate references a bounded gallery rather than shipping the saved
    // catalog. Unknown/missing images remain null and cause no provider lookups.
    const media = Object.fromEntries(
      boundedKeys.map((key) => [
        key,
        art.media.get(key) ?? {
          kind: key.startsWith('artist:')
            ? 'artist'
            : key.startsWith('album:')
              ? 'album'
              : 'track',
          name: key.slice(key.indexOf(':') + 1),
          image: null,
          artwork_kind: null,
        },
      ]),
    ) as Record<string, StoryMedia>;
    cached = {
      media,
      era_names: listEraNames(db),
      revision,
      mapping_revision: 'source-tags-v1',
      from: first,
      to: last,
      truncated: !!(first && start && first.slice(0, 7) < start),
      rules: [
        'Events follow the selected filters, grouped identities and existing skip rules. Shares divide by all recorded events; measured-time shares divide by known ms_played only.',
        'Genres are current artist tags from one catalog snapshot, equally allocated among supported credited artist identities and each identity’s distinct tags; unresolved identities retain their Unknown allocation. Unresolved artist metadata is Unknown; historical tags are not reconstructed. No broader-family mapping is applied (source-tags-v1).',
        'Origin means the sourced owner-selected meaning. Multi-country event/time contributions split equally. Distinct artist country counts may overlap. Listener connection country is never used.',
        'Monthly change candidates require 40 events on 7 distinct days in each of 3 preceding months and the changed month, with no partial boundary months. Total-variation distance >= 0.35 is exploratory, not probability; thresholds are provisional.',
        'Persistence requires 3 consecutive supported later months. Sustained: distance to changed distribution <=0.25 and to baseline >=0.30 each month; brief: baseline distance <=0.20 each month; gradual return: decreasing baseline distance ending <=0.25. Missing months break evidence.',
        'Favorites rank the full population over rolling 28-day windows at weekly checkpoints; ties remain co-leaders. Supported windows require 20 events over 5 days and a full observed date span. First recorded is within eligible archive history, never first ever.',
        'Favorite persistence claims use non-overlapping 28-day periods and require adequate evidence at every intervening weekly checkpoint. At most 240 calendar months, 12 ranks per window and 60 moments per timeline are returned. Archive completeness is unknown even in supported periods.',
      ],
      months: displayedMonths,
      artist_categories: [...artistCategories, blank('other', 'Other')],
      genre_categories: [
        ...genreCategories,
        blank('other', 'Other'),
        blank('unknown', 'Unknown'),
      ],
      turning_points: points,
    };
    cacheKey = ck;
    const result = cached;
    if (!cacheResult) cached = null;
    return result;
  };
}

/**
 * Compact eras payload for Life chapters and Artist details: month totals,
 * leaders, turning-point months, era names and leader-scoped artwork.
 */
export function createListeningStoriesEras(
  db: Database,
  analytics: Analytics,
  catalog = createCatalog(db),
) {
  return (filters: Filters): ListeningStoriesEras => {
    const data = analytics.exploreData(filters),
      rows = data.rows;
    const first = rows.length ? data.local(rows[0].occurred_at).day : null,
      last = rows.length ? data.local(rows.at(-1)!.occurred_at).day : null;
    const start = monthWindow(first, last);
    const profiles = new Map(
      exportArtistSettings(db).artist_profiles.map((p) => [
        p.artist_key,
        p.artist_id,
      ]),
    );
    const monthData = new Map<
      string,
      { artists: Values; events: number; ms: number; days: Set<string> }
    >();
    const musicArtists = new Map<string, string>();
    let firstEligible = -1;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const day = data.local(row.occurred_at).day,
        month = day.slice(0, 7);
      if (start && month < start) continue;
      if (firstEligible === -1) firstEligible = i;
      const artist = data.resolveArtist(row),
        ms = row.ms_played ?? 0;
      if (row.content_type === 'music' && !musicArtists.has(artist.key))
        musicArtists.set(artist.key, artist.name);
      let bucket = monthData.get(month);
      if (!bucket) {
        bucket = { artists: new Map(), events: 0, ms: 0, days: new Set() };
        monthData.set(month, bucket);
      }
      bucket.events++;
      bucket.ms += ms;
      bucket.days.add(day);
      add(bucket.artists, artist.key, artist.name, 1, ms);
    }
    const turningMonths: TurningPointMonth[] = [];
    const months: ListeningStoriesEras['months'] = [];
    const leaderKeys = new Set<string>();
    if (start && last)
      for (
        let month = start;
        month <= last.slice(0, 7);
        month = nextMonth(month)
      ) {
        const b = monthData.get(month) ?? {
          artists: new Map(),
          events: 0,
          ms: 0,
          days: new Set(),
        };
        const partial = isPartialMonth(month, first, last);
        const artists = values(b.artists, b.events, b.ms);
        const leaders = artists.slice(0, 6);
        if (leaders[0]) leaderKeys.add(leaders[0].key);
        turningMonths.push({
          month,
          events: b.events,
          measured_ms: b.ms,
          supported: !partial && b.events >= 40 && b.days.size >= 7,
          artists,
        });
        months.push({
          month,
          events: b.events,
          measured_ms: b.ms,
          leaders,
        });
      }
    const turning_points = selectTurningPointCandidates(turningMonths).map(
      ({ month }) => ({ month }),
    );
    // Also include each turning-point era's overall leader in case no single
    // month was led by the artist who accumulated the most listens across it.
    const cuts = new Set(turning_points.map((p) => p.month));
    let eraTotals = new Map<string, number>();
    const flushEraLeader = () => {
      let bestKey = '';
      let bestEvents = -1;
      for (const [key, events] of eraTotals) {
        if (events > bestEvents || (events === bestEvents && key < bestKey)) {
          bestKey = key;
          bestEvents = events;
        }
      }
      if (bestKey) leaderKeys.add(bestKey);
      eraTotals = new Map();
    };
    for (const m of months) {
      if (cuts.has(m.month)) flushEraLeader();
      for (const leader of m.leaders) {
        eraTotals.set(
          leader.key,
          (eraTotals.get(leader.key) ?? 0) + leader.events,
        );
      }
    }
    flushEraLeader();
    const resolvedMedia = resolveArtistMedia(
      leaderKeys,
      musicArtists,
      data,
      firstEligible,
      catalog,
      profiles,
    );
    const media = Object.fromEntries(
      Object.entries(resolvedMedia).filter(([, item]) => item.image !== null),
    );
    return {
      from: first,
      to: last,
      era_names: listEraNames(db),
      months,
      turning_points,
      media,
    };
  };
}

/**
 * Sourced artist geography payload loaded on demand when the collapsed
 * "Your music around the world" panel opens.
 */
export function createListeningStoriesOrigins(
  db: Database,
  analytics: Analytics,
) {
  return (filters: Filters): ListeningStoriesOrigins => {
    const data = analytics.exploreData(filters),
      rows = data.rows;
    const first = rows.length ? data.local(rows[0].occurred_at).day : null,
      last = rows.length ? data.local(rows.at(-1)!.occurred_at).day : null;
    const start = monthWindow(first, last);
    const entries = listArtistOrigins(db),
      origins = new Map(entries.map((o) => [o.artist_key, o]));
    const monthData = new Map<
      string,
      { countries: Values; events: number; ms: number }
    >();
    const totalArtists: Values = new Map(),
      totalCountries: Values = new Map(),
      countryArtists = new Map<string, Set<string>>();
    const artistCountries = new Map<string, string[]>();
    let total = 0,
      totalMs = 0;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const day = data.local(row.occurred_at).day,
        month = day.slice(0, 7);
      if (start && month < start) continue;
      const artist = data.resolveArtist(row),
        ms = row.ms_played ?? 0;
      let bucket = monthData.get(month);
      if (!bucket) {
        bucket = { countries: new Map(), events: 0, ms: 0 };
        monthData.set(month, bucket);
      }
      bucket.events++;
      bucket.ms += ms;
      add(totalArtists, artist.key, artist.name, 1, ms);
      const countries =
        row.content_type === 'music'
          ? (origins.get(artist.key)?.countries ?? [])
          : [];
      artistCountries.set(artist.key, countries);
      for (const country of countries.length ? countries : ['Unknown']) {
        const key = country === 'Unknown' ? 'unknown' : country;
        const weight = 1 / (countries.length || 1);
        add(bucket.countries, key, country, weight, ms * weight);
        add(totalCountries, key, country, weight, ms * weight);
        const ids = countryArtists.get(key) ?? new Set();
        ids.add(artist.key);
        countryArtists.set(key, ids);
      }
      total++;
      totalMs += ms;
    }
    const months: StoryOriginMonth[] = [];
    if (start && last)
      for (
        let month = start;
        month <= last.slice(0, 7);
        month = nextMonth(month)
      ) {
        const b = monthData.get(month) ?? {
          countries: new Map(),
          events: 0,
          ms: 0,
        };
        months.push({
          month,
          countries: values(b.countries, b.events, b.ms),
          origin_coverage: b.events
            ? 1 - (b.countries.get('unknown')?.events ?? 0) / b.events
            : 0,
        });
      }
    return {
      months,
      origins: {
        entries,
        artists: values(totalArtists, total, totalMs)
          .slice(0, 500)
          .map((v) => ({
            key: v.key,
            name: v.name,
            events: v.events,
            countries: artistCountries.get(v.key) ?? [],
          })),
        countries: values(totalCountries, total, totalMs).map((v) => ({
          ...v,
          artist_count: countryArtists.get(v.key)?.size ?? 0,
        })),
        unknown_events: totalCountries.get('unknown')?.events ?? 0,
      },
    };
  };
}

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Validate parameters for /api/listening-stories/genre-artists. */
export function genreArtistsSelection(params: URLSearchParams): {
  genre: string;
  month?: string;
} {
  const genre = params.get('genre')?.trim() ?? '';
  const validGenre =
    genre === 'unknown' ||
    genre === 'other' ||
    (genre.startsWith('genre:') && genre.length > 6 && genre.length <= 200);
  if (!validGenre) throw new Error('Invalid genre selection.');
  const month = params.get('month');
  if (month !== null) {
    if (!MONTH_PATTERN.test(month)) throw new Error('Invalid month selection.');
    return { genre, month };
  }
  return { genre };
}

/**
 * Full 12-artist genre contributor list loaded on demand when a user selects
 * a genre in ListeningStories.
 */
export function createListeningStoriesGenreArtists(
  db: Database,
  analytics: Analytics,
  catalog = createCatalog(db),
) {
  return (
    filters: Filters,
    genre: string,
    month?: string,
  ): ListeningStoriesGenreArtists => {
    const data = analytics.exploreData(filters),
      rows = data.rows;
    const first = rows.length ? data.local(rows[0].occurred_at).day : null,
      last = rows.length ? data.local(rows.at(-1)!.occurred_at).day : null;
    const start = monthWindow(first, last);
    const profiles = new Map(
      exportArtistSettings(db).artist_profiles.map((p) => [
        p.artist_key,
        p.artist_id,
      ]),
    );
    const allocate = genreAllocator(catalog, profiles);
    const musicArtists = new Map<string, string>();
    const totalGenres: Values = new Map();
    const monthlyTagArtists = new Map<string, Map<string, Values>>();
    const monthlyTargetArtists = new Map<string, Values>();
    let total = 0,
      totalMs = 0,
      firstEligible = -1;
    const isOther = genre === 'other';
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const day = data.local(row.occurred_at).day,
        rowMonth = day.slice(0, 7);
      if (start && rowMonth < start) continue;
      if (firstEligible === -1) firstEligible = i;
      const inTargetMonth = !month || rowMonth === month;
      if (!isOther && !inTargetMonth) continue;
      const artist = data.resolveArtist(row),
        ms = row.ms_played ?? 0;
      if (
        inTargetMonth &&
        row.content_type === 'music' &&
        !musicArtists.has(artist.key)
      )
        musicArtists.set(artist.key, artist.name);
      const allocations = allocate(row, artist);
      if (isOther) {
        total++;
        totalMs += ms;
        const monthMap = inTargetMonth
          ? (monthlyTagArtists.get(rowMonth) ?? new Map<string, Values>())
          : null;
        if (monthMap) monthlyTagArtists.set(rowMonth, monthMap);
        for (const [tag, weight] of allocations) {
          const key = tag === unknownGenre ? 'unknown' : 'genre:' + tag;
          add(totalGenres, key, tag, weight, ms * weight);
          if (monthMap && key !== 'unknown') {
            const contributors = monthMap.get(key) ?? new Map();
            add(contributors, artist.key, artist.name, weight, ms * weight);
            monthMap.set(key, contributors);
          }
        }
      } else {
        for (const [tag, weight] of allocations) {
          const key = tag === unknownGenre ? 'unknown' : 'genre:' + tag;
          if (key !== genre) continue;
          const contributors = monthlyTargetArtists.get(rowMonth) ?? new Map();
          add(contributors, artist.key, artist.name, weight, ms * weight);
          monthlyTargetArtists.set(rowMonth, contributors);
        }
      }
    }
    const visibleKeys = isOther
      ? new Set(
          topValues(totalGenres, total, totalMs, 9)
            .filter((v) => v.key !== 'unknown')
            .slice(0, 8)
            .map((v) => v.key),
        )
      : null;
    const contributorsForMonth = (m: string): StoryGenreArtist[] => {
      if (isOther) {
        const folded: Values = new Map();
        for (const [key, artists] of monthlyTagArtists.get(m) ?? []) {
          if (key === 'unknown' || visibleKeys!.has(key)) continue;
          for (const artist of artists.values())
            add(
              folded,
              artist.key,
              artist.name,
              artist.events,
              artist.measured_ms,
            );
        }
        return topKByEvents(folded.values(), 12).map((artist) => ({
          key: artist.key,
          name: artist.name,
          events: artist.events,
        }));
      }
      const contributors = monthlyTargetArtists.get(m);
      if (!contributors) return [];
      return topKByEvents(contributors.values(), 12).map((artist) => ({
        key: artist.key,
        name: artist.name,
        events: artist.events,
      }));
    };
    const mediaArtistKeys = new Set<string>();
    if (month) {
      const artists = contributorsForMonth(month);
      for (const artist of artists) mediaArtistKeys.add(artist.key);
      return {
        genre,
        month,
        artists,
        media: resolveArtistMedia(
          mediaArtistKeys,
          musicArtists,
          data,
          firstEligible,
          catalog,
          profiles,
        ),
      };
    }
    const months: Record<string, StoryGenreArtist[]> = {};
    if (start && last)
      for (let m = start; m <= last.slice(0, 7); m = nextMonth(m)) {
        const artists = contributorsForMonth(m);
        if (!artists.length) continue;
        months[m] = artists;
        for (const artist of artists) mediaArtistKeys.add(artist.key);
      }
    return {
      genre,
      months,
      media: resolveArtistMedia(
        mediaArtistKeys,
        musicArtists,
        data,
        firstEligible,
        catalog,
        profiles,
      ),
    };
  };
}
