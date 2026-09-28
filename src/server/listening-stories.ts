import type { Database } from 'bun:sqlite';
import type { CatalogItem, Filters, Observation } from '../shared/types';
import type {
  ListeningStories,
  StoryAlbum,
  StoryMedia,
  StoryMonth,
  StoryValue,
  TurningPoint,
} from '../shared/listening-stories';
import type { Analytics } from './explore/shared';
import { createCatalog, safeImage } from './catalog';
import { normalize } from './importer';
import { exportArtistSettings } from './artists';
import { readState } from './database';
import { listEraNames } from './listening-stories-eras';
import { listArtistOrigins } from './listening-stories-origins';
import {
  favoriteTimelines,
  type StoryEvent,
} from './listening-stories-favorites';

type Values = Map<string, StoryValue>;
const blank = (key: string, name: string): StoryValue => ({
  key,
  name,
  events: 0,
  measured_ms: 0,
  share: 0,
  time_share: 0,
});
function add(
  map: Values,
  key: string,
  name: string,
  events: number,
  ms: number,
) {
  const v = map.get(key) ?? blank(key, name);
  v.events += events;
  v.measured_ms += ms;
  map.set(key, v);
}
function values(map: Values, events: number, ms: number): StoryValue[] {
  return [...map.values()]
    .map((v) => ({
      ...v,
      share: events ? v.events / events : 0,
      time_share: ms ? v.measured_ms / ms : 0,
    }))
    .sort((a, b) => b.events - a.events || a.key.localeCompare(b.key));
}
const nextMonth = (month: string, delta = 1) => {
  const d = new Date(month + '-01T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + delta);
  return d.toISOString().slice(0, 7);
};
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
) {
  const catalog = createCatalog(db);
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
    const start =
      last && first
        ? first.slice(0, 7) < nextMonth(last.slice(0, 7), -239)
          ? nextMonth(last.slice(0, 7), -239)
          : first.slice(0, 7)
        : null;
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
    const events: StoryEvent[] = [];
    const firstRecorded = new Map<string, string>();
    for (const row of data.statisticalAll) {
      if (filters.content !== 'all' && row.content_type !== filters.content)
        continue;
      if (
        filters.minimum_ms > 0 &&
        (row.ms_played === null || row.ms_played < filters.minimum_ms)
      )
        continue;
      const day = data.local(row.occurred_at).day;
      const artist = data.resolveArtist(row);
      for (const key of [
        'artist:' + artist.key,
        'track:' + data.keyForTrack(row),
      ])
        if (!firstRecorded.has(key)) firstRecorded.set(key, day);
    }
    const artwork = new Map<string, StoryMedia>();
    const hiddenArt = new Set<string>();
    const monthlyAlbums = new Map<string, Map<string, StoryAlbum>>();
    const trackCatalog = new Map<string, CatalogItem | null>();
    const cachedTrack = (row: Observation, uri = row.uri) => {
      const key = uri || `${normalize(row.artist)}:${normalize(row.title)}`;
      if (!trackCatalog.has(key))
        trackCatalog.set(
          key,
          catalog.find('track', row.title, row.artist, uri),
        );
      return trackCatalog.get(key) ?? null;
    };
    const genreArtists = new Map<string, Map<string, Values>>();
    const tagCache = new Map<string, Map<string, number>>();
    for (const row of rows) {
      const day = data.local(row.occurred_at).day,
        month = day.slice(0, 7);
      if (start && month < start) continue;
      const artist = data.resolveArtist(row),
        ms = row.ms_played ?? 0;
      const trackKey = data.keyForTrack(row);
      if (row.content_type === 'music') {
        const sourceTrack = cachedTrack(row);
        const representative = trackKey.startsWith('spotify:track:')
          ? cachedTrack(row, trackKey)
          : sourceTrack;
        const track = representative ?? sourceTrack;
        const trackMediaKey = 'track:' + trackKey;
        if (
          !artwork.has(trackMediaKey) ||
          (!artwork.get(trackMediaKey)?.image && !hiddenArt.has(trackMediaKey))
        ) {
          const representativeHidden =
            track?.overrides &&
            'image' in track.overrides &&
            track.overrides.image === null;
          const image = representativeHidden
            ? null
            : (safeImage(track?.image) ?? safeImage(sourceTrack?.image));
          artwork.set(trackMediaKey, {
            kind: 'track',
            name: row.title,
            artist: row.artist,
            image,
            artwork_kind: image ? 'album' : null,
          });
          if (
            track?.overrides &&
            'image' in track.overrides &&
            track.overrides.image === null
          )
            hiddenArt.add(trackMediaKey);
        }
        const artistMediaKey = 'artist:' + artist.key;
        if (!artwork.has(artistMediaKey)) {
          const profileId = profiles.get(artist.key);
          const profile = profileId
            ? catalog.artistById(profileId)
            : catalog.find('artist', artist.name, artist.name);
          const image = safeImage(profile?.image);
          artwork.set(artistMediaKey, {
            kind: 'artist',
            name: artist.name,
            image,
            artwork_kind: image ? 'artist' : null,
          });
          if (
            profile?.overrides &&
            'image' in profile.overrides &&
            profile.overrides.image === null
          )
            hiddenArt.add(artistMediaKey);
        }
        // A source track's saved cover can represent recorded listening by this
        // grouped artist. Its kind stays album so the UI never calls it a portrait.
        const artistMedia = artwork.get(artistMediaKey)!;
        if (!artistMedia.image && !hiddenArt.has(artistMediaKey)) {
          const image = safeImage(sourceTrack?.image);
          if (image)
            artwork.set(artistMediaKey, {
              ...artistMedia,
              image,
              artwork_kind: 'album',
            });
        }
        if (row.album) {
          const albumKey = `${normalize(row.artist)}:${normalize(row.album)}`;
          const albums =
            monthlyAlbums.get(month) ?? new Map<string, StoryAlbum>();
          monthlyAlbums.set(month, albums);
          let album = albums.get(albumKey);
          if (!album) {
            const savedAlbum = catalog.find('album', row.album, row.artist);
            const hidden =
              savedAlbum?.overrides &&
              'image' in savedAlbum.overrides &&
              savedAlbum.overrides.image === null;
            const matchedCover =
              sourceTrack?.album &&
              normalize(sourceTrack.album) === normalize(row.album)
                ? sourceTrack.image
                : null;
            if (hidden) hiddenArt.add('album:' + albumKey);
            const image = hidden
              ? null
              : (safeImage(savedAlbum?.image) ??
                safeImage(matchedCover) ??
                artwork.get('album:' + albumKey)?.image ??
                null);
            album = {
              key: albumKey,
              name: row.album,
              artist: row.artist,
              image,
              events: 0,
              measured_ms: 0,
            };
            albums.set(albumKey, album);
            artwork.set('album:' + albumKey, {
              kind: 'album',
              name: row.album,
              artist: row.artist,
              image,
              artwork_kind: image ? 'album' : null,
            });
          }
          if (
            !album.image &&
            !hiddenArt.has('album:' + albumKey) &&
            sourceTrack?.album &&
            normalize(sourceTrack.album) === normalize(row.album)
          ) {
            const image = safeImage(sourceTrack.image);
            if (image) {
              album.image = image;
              artwork.set('album:' + albumKey, {
                kind: 'album',
                name: album.name,
                artist: album.artist,
                image,
                artwork_kind: 'album',
              });
            }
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
      // Prefer explicit owner identity; otherwise require an unambiguous catalog
      // artist match. Never infer genre from a display name or split punctuation.
      const tagKey =
        row.content_type + ':' + artist.key + ':' + (row.uri ?? row.title);
      let allocations = tagCache.get(tagKey);
      if (!allocations) {
        allocations = new Map<string, number>();
        const id = profiles.get(artist.key);
        const track =
          row.content_type === 'music' && !id
            ? catalog.find('track', row.title, row.artist, row.uri)
            : null;
        const identities =
          row.content_type !== 'music'
            ? []
            : id
              ? [catalog.artistById(id)]
              : track?.artists?.length
                ? [
                    ...new Map(track.artists.map((a) => [a.id, a])).values(),
                  ].map((a) => catalog.artistById(a.id))
                : [catalog.find('artist', artist.name, artist.name, null)];
        for (const item of identities.length ? identities : [null]) {
          const tags = [
            ...new Set(
              item?.genres
                .map((g) => g.trim().toLocaleLowerCase())
                .filter(Boolean) ?? [],
            ),
          ];
          for (const tag of tags.length ? tags : ['Unknown'])
            allocations.set(
              tag,
              (allocations.get(tag) ?? 0) +
                1 / (identities.length || 1) / (tags.length || 1),
            );
        }
        tagCache.set(tagKey, allocations);
      }
      const monthlyGenreArtists =
        genreArtists.get(month) ?? new Map<string, Values>();
      genreArtists.set(month, monthlyGenreArtists);
      for (const [tag, weight] of allocations) {
        const key = tag === 'Unknown' ? 'unknown' : 'genre:' + tag;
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
      events.push({
        day,
        artist_key: artist.key,
        artist_name: artist.name,
        track_key: data.keyForTrack(row),
        track_name: row.title + ' — ' + row.artist,
        ms,
        measured: row.ms_played !== null,
      });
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
        const partial =
          (month === first?.slice(0, 7) && first !== month + '-01') ||
          (month === last.slice(0, 7) &&
            last !==
              new Date(Date.parse(nextMonth(month) + '-01') - 86400000)
                .toISOString()
                .slice(0, 10));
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
            .slice(0, 6)
            .map((album) => ({
              ...album,
              image: hiddenArt.has('album:' + album.key)
                ? null
                : (artwork.get('album:' + album.key)?.image ?? album.image),
            })),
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
    const total = events.length,
      totalMs = events.reduce((n, e) => n + e.ms, 0);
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
    const favorites = favoriteTimelines(events, firstRecorded);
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
    for (const favorite of favorites)
      for (const window of favorite.windows)
        for (const rank of window.ranks)
          mediaKeys.add(favorite.kind + ':' + rank.key);
    for (const point of points)
      for (const artist of point.contributors) includeArtist(artist.key);
    for (const month of displayedMonths)
      for (const artists of Object.values(month.genre_artists))
        for (const artist of artists) includeArtist(artist.key);
    for (const artist of values(totalArtists, total, totalMs).slice(0, 500))
      includeArtist(artist.key);
    // The aggregate references a bounded gallery rather than shipping the saved
    // catalog. Unknown/missing images remain null and cause no provider lookups.
    const media = Object.fromEntries(
      [...mediaKeys].slice(0, 4096).map((key) => [
        key,
        artwork.get(key) ?? {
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
      favorites,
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
