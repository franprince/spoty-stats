import type { Database } from 'bun:sqlite';
import type { Filters } from '../shared/types';
import type {
  ListeningStories,
  StoryAlbum,
  StoryMedia,
  StoryMonth,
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
function turningPoints(months: StoryMonth[]): TurningPoint[] {
  const candidates: TurningPoint[] = [];
  for (let i = 3; i < months.length; i++) {
    const beforeMonths = months.slice(i - 3, i),
      afterMonth = months[i];
    if (!afterMonth.supported || !beforeMonths.every((m) => m.supported))
      continue;
    const before = aggregate(beforeMonths, 'artists'),
      after = afterMonth.artists,
      d = distance(before, after);
    if (d < 0.35) continue;
    const checkpoints = [1, 3, 6].map((n) => {
      const follow = months.slice(i + 1, i + n + 1);
      const supported = follow.length === n && follow.every((m) => m.supported);
      const distribution = aggregate(follow, 'artists');
      return {
        months_after: n,
        month: nextMonth(afterMonth.month, n),
        supported,
        distance_from_before: supported ? distance(before, distribution) : null,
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
    candidates.push({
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
    });
  }
  // Consolidate neighboring candidates around the strongest observed peak.
  const selected: TurningPoint[] = [];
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
    const entries = listArtistOrigins(db),
      origins = new Map(entries.map((o) => [o.artist_key, o]));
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
        countries: Values;
        events: number;
        ms: number;
        measured: number;
        days: Set<string>;
      }
    >();
    const totalArtists: Values = new Map(),
      totalGenres: Values = new Map(),
      totalCountries: Values = new Map(),
      countryArtists = new Map<string, Set<string>>();
    const artistCountries = new Map<string, string[]>();
    // The favorites timelines are their own calculation: see favorite-stories.ts.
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
          countries: new Map(),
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
          countries: new Map(),
          events: 0,
          ms: 0,
          measured: 0,
          days: new Set(),
        };
        const partial = isPartialMonth(month, first, last);
        months.push({
          month,
          events: b.events,
          measured_ms: b.ms,
          measured_events: b.measured,
          active_days: b.days.size,
          partial,
          supported: !partial && b.events >= 40 && b.days.size >= 7,
          artists: values(b.artists, b.events, b.ms),
          genres: values(b.genres, b.events, b.ms),
          countries: values(b.countries, b.events, b.ms),
          albums: [...(monthlyAlbums.get(month)?.values() ?? [])]
            .sort((a, b) => b.events - a.events || a.key.localeCompare(b.key))
            .slice(0, 6),
          leaders: values(b.artists, b.events, b.ms).slice(0, 6),
          genre_artists: Object.fromEntries(
            [...(genreArtists.get(month) ?? [])].map(([key, artists]) => [
              key,
              values(artists, b.events, b.ms)
                .slice(0, 12)
                .map((v) => ({ key: v.key, name: v.name, events: v.events })),
            ]),
          ),
          genre_coverage: b.events
            ? 1 - (b.genres.get('unknown')?.events ?? 0) / b.events
            : 0,
          origin_coverage: b.events
            ? 1 - (b.countries.get('unknown')?.events ?? 0) / b.events
            : 0,
        });
      }
    const artistCategories = values(totalArtists, total, totalMs).slice(0, 8),
      genreCategories = values(totalGenres, total, totalMs)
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
    const displayedMonths: StoryMonth[] = months.map((m) => ({
      ...m,
      artists: fold(m.artists, artistCategories),
      genres: fold(m.genres, genreCategories, true),
      genre_artists: (() => {
        const visibleKeys = new Set(genreCategories.map((genre) => genre.key));
        const otherArtists: Values = new Map();
        // Fold the full contributor maps before limiting display to twelve;
        // the same artist can contribute through several omitted tags.
        for (const [key, artists] of genreArtists.get(m.month) ?? []) {
          if (key === 'unknown' || visibleKeys.has(key)) continue;
          for (const artist of artists.values())
            add(
              otherArtists,
              artist.key,
              artist.name,
              artist.events,
              artist.measured_ms,
            );
        }
        return {
          ...Object.fromEntries(
            Object.entries(m.genre_artists).filter(
              ([key]) => key === 'unknown' || visibleKeys.has(key),
            ),
          ),
          other: values(otherArtists, m.events, m.measured_ms)
            .slice(0, 12)
            .map((artist) => ({
              key: artist.key,
              name: artist.name,
              events: artist.events,
            })),
        };
      })(),
    }));
    const mediaKeys = new Set<string>();
    const includeArtist = (key: string) => mediaKeys.add('artist:' + key);
    for (const artist of artistCategories) includeArtist(artist.key);
    for (const month of displayedMonths) {
      for (const artist of month.leaders ?? []) includeArtist(artist.key);
      for (const album of month.albums ?? [])
        mediaKeys.add('album:' + album.key);
      // Prioritize the three visible genre collages before the gallery cap.
      for (const genre of [...month.genres]
        .filter((item) => item.key !== 'unknown' && item.key !== 'other')
        .sort((a, b) => b.share - a.share)
        .slice(0, 3))
        for (const artist of (month.genre_artists[genre.key] ?? []).slice(0, 3))
          includeArtist(artist.key);
    }
    for (const point of points)
      for (const artist of point.contributors) includeArtist(artist.key);
    for (const month of displayedMonths)
      for (const artists of Object.values(month.genre_artists))
        for (const artist of artists) includeArtist(artist.key);
    for (const artist of values(totalArtists, total, totalMs).slice(0, 500))
      includeArtist(artist.key);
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
    cacheKey = ck;
    const result = cached;
    if (!cacheResult) cached = null;
    return result;
  };
}
