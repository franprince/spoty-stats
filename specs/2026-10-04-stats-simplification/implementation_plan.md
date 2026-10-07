# Stats Simplification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the eight-section shell with four destinations (Home, Favorites, Explore, Your data), led by a monthly artist timeline on Home, without changing any counting rule or removing any tool.

**Architecture:** A new cached analytical endpoint, `/api/home-timeline`, reuses the Listening stories month buckets, share calculation and saved-artwork lookup, which move into shared server modules. The client gains a URL model of `?tab=<destination>&section=<tab>`, with old `?tab=` values mapped. Each destination composes existing components behind one shared secondary-tab control. The filter panel becomes a visible Period picker plus a collapsible More filters panel.

**Tech Stack:** Bun server (`bun:sqlite`, `bun test`), React 19 + TanStack Query, Vite, Vitest + Testing Library, lucide-react icons, existing poster CSS.

**Spec:** `specs/2026-10-04-stats-simplification/spec.md`. Read it first; this plan argues from its confirmed decisions and acceptance criteria.

## Global Constraints

- Existing counting rules and calculations are unchanged. Monthly shares are the existing event share: an artist's counted listens ÷ all counted listens in the same local calendar month and selection, with unidentified credits kept in the denominator.
- No feature removal. Every tool in the spec's Secondary navigation table stays reachable, including Stories playback, the soundtrack video preview and MP4 export.
- Home's initial request must not load `/api/listening-stories`, and Home's initial JavaScript must not exceed the current Overview's.
- Measured time, estimates and unknown values stay distinct. Write "Unknown", never 0, for missing measured time.
- The app must work without provider metadata. Missing artwork falls back to `StoryArtwork`'s empty state.
- Keyboard access, screen-reader labels, mobile layout (down to 320px), light and dark poster themes, and the saved timezone preference keep working.
- Plain-language labels: Home, Favorites, Explore, Your data; Top lists, On repeat, Weekly favorites; Habits, Compare eras, Life chapters, Rediscovery, Discovery journeys, Listening context, Stories; Activity, Import & backup, Library, Connections & artwork, Access & security, Coverage calendar.
- Commit messages follow the repository's conventional style (`feat(scope): …`, `refactor(scope): …`, `test(scope): …`) and end with the session attribution lines.
- Run `bun run format` before each commit. `bun run lint` and the relevant tests must pass at every commit.

## File Structure

Server:
- Create `src/server/story-values.ts`: shared value maps (`blank`, `add`, `values`), month arithmetic (`nextMonth`), the month window (`monthWindow`) and `isPartialMonth`. Moved verbatim from `listening-stories.ts`.
- Create `src/server/story-artwork.ts`: saved-artwork resolution for tracks, artists and albums. Moved verbatim from the `listening-stories.ts` row loop.
- Create `src/server/home-timeline.ts`: the Home monthly summary.
- Create `src/shared/home-timeline.ts`: Home response types.
- Modify `src/server/listening-stories.ts`: use the two extracted modules.
- Modify `src/server/routes/listening-stories.ts`, `src/server/http.ts`, `src/server/analytics-cache/{request,calculator,warmup}.ts`: route, cache and warm `/api/home-timeline`.
- Modify `src/server/analytics/{filters,engine,calendar}.ts`, `src/shared/types.ts`, `src/analytics-freshness.ts`: add the `12m` period.
- Modify `src/shared/analytics-cache.ts`, `src/analytics-queries.ts`: register the `home-timeline` query name.

Client:
- Rewrite `src/navigation.ts`: destinations, sections, legacy mapping, URL helpers.
- Create `src/components/SectionTabs.tsx`: the shared secondary-tab control (generalized from Explore's tab markup).
- Create `src/components/filters/PeriodPicker.tsx` and `src/components/filters/MoreFilters.tsx`; delete `src/components/FilterBar.tsx`.
- Create `src/components/home/Home.tsx`, `src/components/home/MonthStrip.tsx`, `src/components/home/MonthDetail.tsx`, `src/components/home/home.css`, `src/components/home/month-query.ts`.
- Create `src/components/favorites/Favorites.tsx` and `src/components/favorites/TopLists.tsx` (moved out of Overview).
- Create `src/components/explore/Habits.tsx` (DailyRhythm and ListeningTrend from Overview, plus Insights).
- Create `src/components/YourData.tsx`.
- Modify `Explore.tsx`, `Archive.tsx`, `OnRepeat.tsx`, `Insights.tsx`, `insights/MonthlySoundtrack.tsx`, `ListeningStories.tsx`, `App.tsx`, `music-stats.css`.
- Delete `src/components/Overview.tsx`; move its CSS rules that are still used into the new components' CSS.

Tests:
- `tests/server/home-timeline.test.ts` (new), `tests/server/listening-stories.test.ts` (characterization snapshot), `tests/server/analytics-cache.test.ts` or a new `tests/server/period-12m.test.ts`.
- `tests/ui/navigation.test.ts`, `tests/ui/filters.test.tsx`, `tests/ui/home.test.tsx`, `tests/ui/favorites.test.tsx` (new). Update `music-stats.test.tsx`, `on-repeat.test.tsx`, `insights.test.tsx`, `analytics-loading.test.tsx` and `explore.test.tsx`.

---

### Task 1: Last 12 months period

**Files:**
- Modify: `src/shared/types.ts:35`
- Modify: `src/server/analytics/calendar.ts:34-44`
- Modify: `src/server/analytics/filters.ts:20`
- Modify: `src/server/analytics/engine.ts:97-105,136-138`
- Modify: `src/server/analytics-cache/request.ts:120`
- Modify: `src/analytics-freshness.ts:26`
- Test: `tests/server/period-12m.test.ts`

**Interfaces:**
- Produces: `Filters['range']` gains `'12m'`. `rollingRanges: readonly ['28d', '6m', '12m']` exported from `src/shared/types.ts`. `monthsBefore(day: string, months: number): string` exported from `calendar.ts`; `sixMonthsBefore` stays as a wrapper.

- [ ] **Step 1: Write the failing test**

```ts
// tests/server/period-12m.test.ts
import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { importHistory } from '../../src/server/importer';
import { monthsBefore } from '../../src/server/analytics/calendar';

const event = (day: string, artist = 'Alpha') => ({
  ts: day + 'T10:00:00Z',
  ms_played: 120000,
  master_metadata_track_name: artist + ' song',
  master_metadata_album_artist_name: artist,
  spotify_track_uri: 'spotify:track:' + artist,
  skipped: false,
});

test('monthsBefore clamps to the last day of shorter months', () => {
  expect(monthsBefore('2026-03-31', 12)).toBe('2025-03-31');
  expect(monthsBefore('2024-02-29', 12)).toBe('2023-02-28');
  expect(monthsBefore('2026-08-31', 6)).toBe('2026-02-28');
});

test('Last 12 months equals the equivalent custom range', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2024-06-01', 'Old'),
      event('2025-03-14', 'Edge'),
      event('2025-03-15', 'Inside'),
      event('2026-03-15', 'Latest'),
    ]);
    const analytics = createAnalytics(db);
    const rolling = analytics.dashboard(
      parseFilters(new URLSearchParams('range=12m&timezone=UTC')),
    );
    const custom = analytics.dashboard(
      parseFilters(
        new URLSearchParams(
          'range=custom&from=2025-03-15&to=2026-03-15&timezone=UTC',
        ),
      ),
    );
    expect(rolling.period).toEqual({ from: '2025-03-15', to: '2026-03-15' });
    expect(rolling.summary).toEqual(custom.summary);
    expect(rolling.artists.map((a) => a.key)).toEqual(
      custom.artists.map((a) => a.key),
    );
    expect(analytics.dependsOnClock(rolling.filters)).toBe(false);
  } finally {
    db.close();
  }
});

test('12m is accepted and unknown ranges are still rejected', () => {
  expect(parseFilters(new URLSearchParams('range=12m')).range).toBe('12m');
  expect(() => parseFilters(new URLSearchParams('range=2y'))).toThrow();
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test tests/server/period-12m.test.ts`
Expected: FAIL. `monthsBefore` is not exported, and `range=12m` throws "Invalid report filter."

- [ ] **Step 3: Implement**

`src/shared/types.ts`:

```ts
export const rollingRanges = ['28d', '6m', '12m'] as const;
export interface Filters {
  timezone: string;
  range: 'all' | 'custom' | (typeof rollingRanges)[number];
  // …rest unchanged
}
```

`src/server/analytics/calendar.ts`: replace `sixMonthsBefore` with:

```ts
export function monthsBefore(day: string, months: number) {
  const date = new Date(day + 'T12:00:00Z');
  const originalDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - months);
  const last = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();
  date.setUTCDate(Math.min(originalDay, last));
  return date.toISOString().slice(0, 10);
}
export const sixMonthsBefore = (day: string) => monthsBefore(day, 6);
```

`src/server/analytics/filters.ts:20`: `!['all', 'custom', ...rollingRanges].includes(range)` (import `rollingRanges` from `../../shared/types`).

`src/server/analytics/engine.ts`: import `monthsBefore`, and extend the `from` chain:

```ts
          : filters.range === '6m'
            ? sixMonthsBefore(end)
            : filters.range === '12m'
              ? monthsBefore(end, 12)
              : null;
```

Replace the three `['28d', '6m'].includes(…)` checks (`engine.ts:137`, `analytics-cache/request.ts:120`, `analytics-freshness.ts:26`) with `(rollingRanges as readonly string[]).includes(…)`.

- [ ] **Step 4: Run the tests**

Run: `bun test tests/server/period-12m.test.ts tests/server/analytics-cache.test.ts tests/server/analytics-warmup.test.ts && bunx vitest run tests/ui/analytics-freshness.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/shared/types.ts src/server/analytics src/server/analytics-cache/request.ts src/analytics-freshness.ts tests/server/period-12m.test.ts
git commit -m "feat(filters): add a Last 12 months period"
```

---

### Task 2: Extract shared story building blocks

Pure refactor guarded by a characterization snapshot. Behavior and output must be byte-identical.

**Files:**
- Create: `src/server/story-values.ts`
- Create: `src/server/story-artwork.ts`
- Modify: `src/server/listening-stories.ts`
- Test: `tests/server/listening-stories.test.ts`

**Interfaces:**
- Produces (from `story-values.ts`):
  - `type Values = Map<string, StoryValue>`
  - `blank(key: string, name: string): StoryValue`
  - `add(map: Values, key: string, name: string, events: number, ms: number): void`
  - `values(map: Values, events: number, ms: number): StoryValue[]` (sorted by events desc, then key)
  - `nextMonth(month: string, delta?: number): string`
  - `MAX_MONTHS = 240`
  - `monthWindow(first: string | null, last: string | null): string | null`, which returns the first month in range
  - `isPartialMonth(month: string, first: string | null, last: string): boolean`
- Produces (from `story-artwork.ts`):
  - `createStoryArtwork(catalog: ReturnType<typeof createCatalog>, profiles: Map<string, string>)` returning `{ media: Map<string, StoryMedia>; hidden: Set<string>; music(row: Observation, artist: { key: string; name: string }, trackKey: string): CatalogItem | null; album(row: Observation, sourceTrack: CatalogItem | null, existing: StoryAlbum | undefined): StoryAlbum }`

- [ ] **Step 1: Add the characterization snapshot test**

Append to `tests/server/listening-stories.test.ts`:

```ts
test('stories output is stable across the shared-module extraction', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      { ...event('2025-01-02'), master_metadata_album_album_name: 'First' },
      { ...event('2025-01-03', 'Beta'), master_metadata_album_album_name: 'B' },
      event('2025-02-10', 'Beta'),
      { ...event('2025-03-31'), master_metadata_album_album_name: 'First' },
    ]);
    mergeCatalog(db, [
      {
        kind: 'track',
        name: 'Alpha song',
        artist: 'Alpha',
        uri: 'spotify:track:Alpha',
        image: 'https://i.scdn.co/image/alpha',
        album: 'First',
      },
    ] as never);
    const stories = createListeningStories(
      db,
      createAnalytics(db),
      () => Date.parse('2025-04-01'),
      false,
    )(filter());
    expect(
      JSON.parse(JSON.stringify({ ...stories, revision: 'x' })),
    ).toMatchSnapshot();
  } finally {
    db.close();
  }
});
```

If `mergeCatalog`'s signature differs, copy the call shape from the existing artwork test in the same file (`grep -n mergeCatalog tests/server/listening-stories.test.ts`).

- [ ] **Step 2: Record the snapshot on the unmodified code**

Run: `bun test tests/server/listening-stories.test.ts`
Expected: PASS, and `tests/server/__snapshots__/listening-stories.test.ts.snap` is written. Commit it with the test before refactoring:

```bash
git add tests/server/listening-stories.test.ts tests/server/__snapshots__
git commit -m "test(stories): snapshot stories output before extraction"
```

- [ ] **Step 3: Create `src/server/story-values.ts`**

Move `Values`, `blank`, `add`, `values` and `nextMonth` verbatim from `listening-stories.ts:23-57`, export them, and add:

```ts
export const MAX_MONTHS = 240;
/** First month shown: the archive start, or the latest MAX_MONTHS months. */
export function monthWindow(first: string | null, last: string | null) {
  if (!first || !last) return null;
  const earliest = nextMonth(last.slice(0, 7), -(MAX_MONTHS - 1));
  return first.slice(0, 7) < earliest ? earliest : first.slice(0, 7);
}
/** Boundary months are partial unless the selection covers the whole month. */
export function isPartialMonth(
  month: string,
  first: string | null,
  last: string,
) {
  return (
    (month === first?.slice(0, 7) && first !== month + '-01') ||
    (month === last.slice(0, 7) &&
      last !==
        new Date(Date.parse(nextMonth(month) + '-01') - 86400000)
          .toISOString()
          .slice(0, 10))
  );
}
```

In `listening-stories.ts`, import these. Replace the `start` computation (`:261-266`) with `const start = monthWindow(first, last);` and the `partial` expression (`:568-574`) with `const partial = isPartialMonth(month, first, last);`.

- [ ] **Step 4: Create `src/server/story-artwork.ts`**

Move `artwork`, `hiddenArt`, `trackCatalog` and `cachedTrack` (`listening-stories.ts:316-328`) into a factory. Move the track-and-artist artwork block (`:340-400`) verbatim into `music()`, ending with `return sourceTrack;`. Move the album create-and-upgrade block (`:401-466`, without the final `album.events++; album.measured_ms += ms;`) verbatim into `album()`:

```ts
import type { CatalogItem, Observation } from '../shared/types';
import type { StoryAlbum, StoryMedia } from '../shared/listening-stories';
import { safeImage, type createCatalog } from './catalog';
import { normalize } from './importer';

/** Saved artwork only; never triggers provider lookups. */
export function createStoryArtwork(
  catalog: ReturnType<typeof createCatalog>,
  profiles: Map<string, string>,
) {
  const media = new Map<string, StoryMedia>();
  const hidden = new Set<string>();
  const trackCatalog = new Map<string, CatalogItem | null>();
  const cachedTrack = (row: Observation, uri = row.uri) => {
    /* moved verbatim */
  };
  function music(
    row: Observation,
    artist: { key: string; name: string },
    trackKey: string,
  ): CatalogItem | null {
    const sourceTrack = cachedTrack(row);
    /* moved verbatim: representative, track media, artist media, album-cover fallback.
       Rename artwork → media and hiddenArt → hidden. */
    return sourceTrack;
  }
  function album(
    row: Observation,
    sourceTrack: CatalogItem | null,
    existing: StoryAlbum | undefined,
  ): StoryAlbum {
    const albumKey = `${normalize(row.artist)}:${normalize(row.album!)}`;
    let album = existing;
    if (!album) {
      /* moved verbatim: savedAlbum, hidden, matchedCover, image, new album object, media.set */
    }
    /* moved verbatim: the upgrade-if-missing block */
    return album;
  }
  return { media, hidden, music, album };
}
```

Replace the loop body in `listening-stories.ts` with:

```ts
      if (row.content_type === 'music') {
        const sourceTrack = art.music(row, artist, trackKey);
        if (row.album) {
          const albums =
            monthlyAlbums.get(month) ?? new Map<string, StoryAlbum>();
          monthlyAlbums.set(month, albums);
          const albumKey = `${normalize(row.artist)}:${normalize(row.album)}`;
          const album = art.album(row, sourceTrack, albums.get(albumKey));
          albums.set(albumKey, album);
          album.events++;
          album.measured_ms += ms;
        }
      }
```

Create `const art = createStoryArtwork(catalog, profiles);` where `artwork` was declared. Then replace every remaining `artwork` with `art.media` and every `hiddenArt` with `art.hidden` (`grep -n "artwork\.\|hiddenArt" src/server/listening-stories.ts`).

- [ ] **Step 5: Verify behavior is unchanged**

Run: `bun test tests/server/listening-stories.test.ts tests/server/listening-stories-favorites.test.ts tests/server/analytics-cache.test.ts`
Expected: PASS, including the snapshot, with no snapshot update. Never run with `--update-snapshots` in this task.

- [ ] **Step 6: Commit**

```bash
git add src/server/story-values.ts src/server/story-artwork.ts src/server/listening-stories.ts
git commit -m "refactor(stories): share month values and saved artwork lookup"
```

---

### Task 3: Home timeline endpoint

**Files:**
- Create: `src/shared/home-timeline.ts`
- Create: `src/server/home-timeline.ts`
- Modify: `src/server/analytics/engine.ts:155-165` (expose the selected period)
- Modify: `src/server/routes/listening-stories.ts`, `src/server/http.ts:45,238`
- Modify: `src/server/analytics-cache/request.ts:6-16`, `calculator.ts`, `warmup.ts:21`
- Modify: `src/shared/analytics-cache.ts` (`analyticsQueryNames`), `src/analytics-queries.ts` (`dependentAnalyticsKeys`)
- Test: `tests/server/home-timeline.test.ts`

**Interfaces:**
- Consumes: everything Task 2 produces.
- Produces:

```ts
// src/shared/home-timeline.ts
import type { StoryAlbum, StoryMedia, StoryValue } from './listening-stories';
export interface HomeSong {
  key: string;
  name: string;
  artist: string;
  events: number;
  measured_ms: number;
}
export interface HomeMonth {
  month: string; // YYYY-MM, local calendar
  events: number;
  measured_ms: number;
  measured_events: number;
  active_days: number;
  partial: boolean;
  supported: boolean;
  leaders: StoryValue[]; // top 6 plus ties at 6th, capped at 10
  songs: HomeSong[]; // top 5, music only
  albums: StoryAlbum[]; // top 6, as in Listening stories
}
export interface HomeTimeline {
  revision: string;
  period: { from: string | null; to: string | null }; // selection window
  from: string | null; // first counted local day
  to: string | null; // last counted local day
  truncated: boolean;
  months: HomeMonth[];
  media: Record<string, StoryMedia>; // 'artist:'|'album:'|'track:' + key
}
```

- `createHomeTimeline(db: Database, analytics: Analytics, cacheResult?: boolean): (filters: Filters) => HomeTimeline`
- `withTies<T extends { events: number }>(items: T[], limit: number, cap: number): T[]`, exported for tests.
- `analytics.exploreData(filters)` additionally returns `from: string | null; to: string | null`.
- GET `/api/home-timeline?<filters>` returns `HomeTimeline`. The TanStack query name is `'home-timeline'`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/server/home-timeline.test.ts
import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { importHistory } from '../../src/server/importer';
import { createListeningStories } from '../../src/server/listening-stories';
import { createHomeTimeline, withTies } from '../../src/server/home-timeline';
import { createApp } from '../../src/server/http';

const event = (day: string, artist = 'Alpha', title = artist + ' song') => ({
  ts: day + 'T10:00:00Z',
  ms_played: 120000,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: artist,
  master_metadata_album_album_name: artist + ' album',
  spotify_track_uri: 'spotify:track:' + artist + title.length,
  skipped: false,
});
const filters = (q = '') =>
  parseFilters(new URLSearchParams('range=all&timezone=UTC' + q));

test('monthly leader shares equal the Listening stories event shares', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2025-01-01'),
      event('2025-01-02', 'Beta'),
      event('2025-01-03', 'Beta'),
      { ...event('2025-01-04'), master_metadata_album_artist_name: null },
      event('2025-03-31', 'Gamma'),
    ]);
    const analytics = createAnalytics(db);
    const home = createHomeTimeline(db, analytics, false)(filters());
    const stories = createListeningStories(db, analytics, Date.now, false)(
      filters(),
    );
    expect(home.months.map((m) => m.month)).toEqual([
      '2025-01',
      '2025-02',
      '2025-03',
    ]);
    for (const [i, month] of home.months.entries()) {
      const story = stories.months[i];
      expect(month.events).toBe(story.events);
      expect(month.partial).toBe(story.partial);
      expect(month.supported).toBe(story.supported);
      expect(month.leaders.map((l) => [l.key, l.share])).toEqual(
        (story.leaders ?? []).map((l) => [l.key, l.share]),
      );
    }
    // Unidentified credits stay in the denominator.
    expect(home.months[0].events).toBe(4);
    expect(home.months[0].leaders[0]).toMatchObject({ share: 0.5 });
    expect(home.months[1]).toMatchObject({ events: 0, leaders: [] });
  } finally {
    db.close();
  }
});

test('songs, albums and artwork keys describe the month', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2025-01-01', 'Alpha', 'One'),
      event('2025-01-02', 'Alpha', 'One'),
      event('2025-01-03', 'Alpha', 'Two'),
    ]);
    const home = createHomeTimeline(db, createAnalytics(db), false)(filters());
    const [month] = home.months;
    expect(month.songs.map((s) => [s.name, s.events])).toEqual([
      ['One', 2],
      ['Two', 1],
    ]);
    expect(month.albums[0]).toMatchObject({ name: 'Alpha album', events: 3 });
    expect(Object.keys(home.media)).toEqual(
      expect.arrayContaining([
        'artist:' + month.leaders[0].key,
        'album:' + month.albums[0].key,
        'track:' + month.songs[0].key,
      ]),
    );
  } finally {
    db.close();
  }
});

test('withTies keeps every item tied with the last shown rank, up to the cap', () => {
  const items = [5, 4, 3, 2, 1, 1, 1, 1, 1, 1, 1, 1].map((events) => ({
    events,
  }));
  expect(withTies(items, 6, 10)).toHaveLength(10);
  expect(withTies(items.slice(0, 7), 6, 10)).toHaveLength(7);
  expect(withTies([{ events: 3 }, { events: 2 }], 6, 10)).toHaveLength(2);
});

test('the period selection is reported and the route serves the timeline', async () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [event('2025-01-15'), event('2026-03-15')]);
    const home = createHomeTimeline(db, createAnalytics(db), false)(
      parseFilters(new URLSearchParams('range=12m&timezone=UTC')),
    );
    expect(home.period).toEqual({ from: '2025-03-15', to: '2026-03-15' });
    expect(home.months.at(-1)?.month).toBe('2026-03');
    const app = createApp(db, { publicUrl: 'http://localhost:3001' });
    const response = await app.handle(
      new Request('http://localhost:3001/api/home-timeline?range=all'),
    );
    expect(response.status).toBe(200);
    expect((await response.json()).months.length).toBe(15);
  } finally {
    db.close();
  }
});
```

If the importer classifies a row with a null artist as non-music, so that it would not count as an unidentified music credit, take the unidentified-credit fixture from `tests/server/listening-stories.test.ts` or `tests/server/artists.test.ts` (`grep -n "null" tests/server/artists.test.ts`) and keep the assertion that it stays in the month denominator.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `bun test tests/server/home-timeline.test.ts`
Expected: FAIL with "Cannot find module '../../src/server/home-timeline'".

- [ ] **Step 3: Expose the selected period from `exploreData`**

`src/server/analytics/engine.ts`:

```ts
    exploreData: (filters: Filters) => {
      const selected = select(filters);
      return {
        rows: selected.rows,
        from: selected.from,
        to: selected.to,
        statisticalAll,
        // …unchanged
      };
    },
```

- [ ] **Step 4: Implement `src/server/home-timeline.ts`**

```ts
import type { Database } from 'bun:sqlite';
import type { Filters } from '../shared/types';
import type { StoryAlbum, StoryMedia } from '../shared/listening-stories';
import type {
  HomeMonth,
  HomeSong,
  HomeTimeline,
} from '../shared/home-timeline';
import type { Analytics } from './explore/shared';
import { createCatalog } from './catalog';
import { exportArtistSettings } from './artists';
import { readState } from './database';
import { normalize } from './importer';
import {
  add,
  isPartialMonth,
  monthWindow,
  nextMonth,
  values,
  type Values,
} from './story-values';
import { createStoryArtwork } from './story-artwork';

const LEADERS = 6,
  LEADER_CAP = 10,
  SONGS = 5,
  ALBUMS = 6;

export function withTies<T extends { events: number }>(
  items: T[],
  limit: number,
  cap: number,
) {
  if (items.length <= limit) return items;
  const last = items[limit - 1].events;
  let end = limit;
  while (end < items.length && end < cap && items[end].events === last) end++;
  return items.slice(0, end);
}

/** The same monthly buckets and event shares as Listening stories, without genres, origins or favorites. */
export function createHomeTimeline(
  db: Database,
  analytics: Analytics,
  cacheResult = true,
) {
  const catalog = createCatalog(db);
  let cacheKey = '';
  let cached: HomeTimeline | null = null;
  return (filters: Filters): HomeTimeline => {
    const revision = [
      readState(db, 'revision'),
      readState(db, 'catalog_revision'),
    ].join(':');
    const key = JSON.stringify([revision, filters]);
    if (cached && cacheKey === key) return cached;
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
    const art = createStoryArtwork(catalog, profiles);
    type Bucket = {
      artists: Values;
      songs: Map<string, HomeSong>;
      albums: Map<string, StoryAlbum>;
      events: number;
      ms: number;
      measured: number;
      days: Set<string>;
    };
    const buckets = new Map<string, Bucket>();
    for (const row of rows) {
      const day = data.local(row.occurred_at).day,
        month = day.slice(0, 7);
      if (start && month < start) continue;
      const artist = data.resolveArtist(row),
        ms = row.ms_played ?? 0,
        trackKey = data.keyForTrack(row);
      let bucket = buckets.get(month);
      if (!bucket) {
        bucket = {
          artists: new Map(),
          songs: new Map(),
          albums: new Map(),
          events: 0,
          ms: 0,
          measured: 0,
          days: new Set(),
        };
        buckets.set(month, bucket);
      }
      bucket.events++;
      bucket.ms += ms;
      bucket.measured += row.ms_played === null ? 0 : 1;
      bucket.days.add(day);
      add(bucket.artists, artist.key, artist.name, 1, ms);
      if (row.content_type !== 'music') continue;
      const sourceTrack = art.music(row, artist, trackKey);
      const song = bucket.songs.get(trackKey) ?? {
        key: trackKey,
        name: row.title,
        artist: row.artist,
        events: 0,
        measured_ms: 0,
      };
      song.events++;
      song.measured_ms += ms;
      bucket.songs.set(trackKey, song);
      if (row.album) {
        const albumKey = `${normalize(row.artist)}:${normalize(row.album)}`;
        const album = art.album(row, sourceTrack, bucket.albums.get(albumKey));
        bucket.albums.set(albumKey, album);
        album.events++;
        album.measured_ms += ms;
      }
    }
    const months: HomeMonth[] = [];
    const mediaKeys = new Set<string>();
    if (start && last)
      for (
        let month = start;
        month <= last.slice(0, 7);
        month = nextMonth(month)
      ) {
        const b = buckets.get(month);
        const partial = isPartialMonth(month, first, last);
        const leaders = b
          ? withTies(values(b.artists, b.events, b.ms), LEADERS, LEADER_CAP)
          : [];
        const songs = b
          ? [...b.songs.values()]
              .sort((x, y) => y.events - x.events || x.key.localeCompare(y.key))
              .slice(0, SONGS)
          : [];
        const albums = b
          ? [...b.albums.values()]
              .sort((x, y) => y.events - x.events || x.key.localeCompare(y.key))
              .slice(0, ALBUMS)
              .map((album) => ({
                ...album,
                image: art.hidden.has('album:' + album.key)
                  ? null
                  : (art.media.get('album:' + album.key)?.image ?? album.image),
              }))
          : [];
        for (const l of leaders) mediaKeys.add('artist:' + l.key);
        for (const s of songs) mediaKeys.add('track:' + s.key);
        for (const a of albums) mediaKeys.add('album:' + a.key);
        months.push({
          month,
          events: b?.events ?? 0,
          measured_ms: b?.ms ?? 0,
          measured_events: b?.measured ?? 0,
          active_days: b?.days.size ?? 0,
          partial,
          supported: !partial && (b?.events ?? 0) >= 40 && (b?.days.size ?? 0) >= 7,
          leaders,
          songs,
          albums,
        });
      }
    const media: Record<string, StoryMedia> = {};
    for (const k of mediaKeys) {
      const item = art.media.get(k);
      if (item) media[k] = item;
    }
    const result: HomeTimeline = {
      revision,
      period: { from: data.from, to: data.to },
      from: first,
      to: last,
      truncated: !!(first && start && first.slice(0, 7) < start),
      months,
      media,
    };
    if (cacheResult) {
      cacheKey = key;
      cached = result;
    }
    return result;
  };
}
```

`supported` must use exactly the Listening stories rule (`!partial && events >= 40 && days >= 7`). The first test enforces this.

- [ ] **Step 5: Route, cache, warm and register**

`src/server/routes/listening-stories.ts`: add a `home` parameter of type `ReturnType<typeof createHomeTimeline>` and handle

```ts
  if (url.pathname === '/api/home-timeline' && req.method === 'GET')
    return json(home(parseFilters(url.searchParams)));
```

`src/server/http.ts`: `const homeTimeline = createHomeTimeline(db, analytics);`, then pass it to `routeListeningStories(req, url, db, listeningStories, homeTimeline)`.

`analytics-cache/request.ts`: add `'/api/home-timeline'` to `analyticalPaths`, directly after `'/api/listening-stories'`.

`analytics-cache/calculator.ts`: add `home: createHomeTimeline(db, analytics, false)` to `services()` and a case:

```ts
      case '/api/home-timeline':
        body = current.home(filters);
        break;
```

`analytics-cache/warmup.ts:21`: warm the landing view first:
`['/api/home-timeline', '/api/report?insights=0', '/api/listening-stories', '/api/report']`.
Update the expected request count in `tests/server/analytics-warmup.test.ts` from 3 to 4.

`src/shared/analytics-cache.ts` (`analyticsQueryNames`) and `src/analytics-queries.ts` (`dependentAnalyticsKeys`): add `'home-timeline'`.

- [ ] **Step 6: Run the tests**

Run: `bun test tests/server`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add src/shared/home-timeline.ts src/server src/shared/analytics-cache.ts src/analytics-queries.ts tests/server
git commit -m "feat(home): serve a cached monthly artist timeline"
```

---

### Task 4: Navigation model and legacy links

**Files:**
- Rewrite: `src/navigation.ts`
- Test: `tests/ui/navigation.test.ts`

**Interfaces:**
- Produces:

```ts
export type Destination = 'home' | 'favorites' | 'explore' | 'data';
export type RankingKind = 'tracks' | 'artists' | 'albums';
export interface Location {
  tab: Destination;
  section: string; // always a valid section id for tab ('' for home)
  rankingKind: RankingKind;
  month: string; // YYYY-MM or ''
}
export const navigation: {
  id: Destination;
  label: string;
  icon: LucideIcon;
  description: string;
  sections: { id: string; label: string; hint: string; icon: LucideIcon }[];
}[];
export function parseLocation(search: string): Location;
export function readLocation(): Location; // parseLocation(window.location.search)
export function locationSearch(next: Partial<Location> & { tab: Destination }): string; // '?tab=…'
export const defaultSection: Record<Destination, string>;
```

Sections (ids, in order):
- home: none
- favorites: `top`, `on-repeat`, `weekly`. Default `top`.
- explore: `habits`, `compare`, `chapters`, `rediscovery`, `journeys`, `context`, `stories`. Default `compare`, which keeps the on-demand Insights request off the default Explore load.
- data: `activity`, `import`, `library`, `connections`, `access`, `coverage`. Default `activity`.

Legacy `?tab=` mapping:

| Old | New |
| --- | --- |
| `overview`, missing, unknown | `home` |
| `rankings` (+`kind`) | `favorites` / `top` (+`kind`) |
| `on-repeat` | `favorites` / `on-repeat` |
| `insights` | `explore` / `habits` |
| `explore` | `explore` / `compare` |
| `stories` | `explore` / `stories` |
| `activity` | `data` / `activity` |
| `data` | `data` / `import` |

- [ ] **Step 1: Write the failing test**

```ts
// tests/ui/navigation.test.ts
import { expect, it } from 'vitest';
import { locationSearch, navigation, parseLocation } from '../../src/navigation';

it.each([
  ['', 'home', ''],
  ['?tab=missing', 'home', ''],
  ['?tab=overview', 'home', ''],
  ['?tab=rankings&kind=albums', 'favorites', 'top'],
  ['?tab=on-repeat', 'favorites', 'on-repeat'],
  ['?tab=insights', 'explore', 'habits'],
  ['?tab=explore', 'explore', 'compare'],
  ['?tab=stories', 'explore', 'stories'],
  ['?tab=activity', 'data', 'activity'],
  ['?tab=data', 'data', 'import'],
  ['?tab=explore&section=journeys', 'explore', 'journeys'],
  ['?tab=explore&section=bogus', 'explore', 'compare'],
])('%s resolves to %s/%s', (search, tab, section) => {
  expect(parseLocation(search)).toMatchObject({ tab, section });
});

it('keeps the ranking kind and story month', () => {
  expect(parseLocation('?tab=rankings&kind=albums').rankingKind).toBe('albums');
  expect(parseLocation('?tab=explore&section=stories&month=2024-03').month).toBe(
    '2024-03',
  );
  expect(parseLocation('?tab=explore&section=stories&month=24-3').month).toBe('');
});

it('writes canonical URLs', () => {
  expect(locationSearch({ tab: 'home' })).toBe('?tab=home');
  expect(
    locationSearch({ tab: 'favorites', section: 'top', rankingKind: 'artists' }),
  ).toBe('?tab=favorites&section=top&kind=artists');
  expect(
    locationSearch({ tab: 'explore', section: 'stories', month: '2024-03' }),
  ).toBe('?tab=explore&section=stories&month=2024-03');
});

it('has four destinations', () => {
  expect(navigation.map((n) => n.label)).toEqual([
    'Home',
    'Favorites',
    'Explore',
    'Your data',
  ]);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bunx vitest run tests/ui/navigation.test.ts`
Expected: FAIL (`parseLocation` is not exported).

- [ ] **Step 3: Implement `src/navigation.ts`**

```ts
import {
  CalendarDays,
  Clapperboard,
  Compass,
  Database,
  Disc3,
  FolderInput,
  History,
  House,
  KeyRound,
  Layers3,
  Library,
  ListMusic,
  PanelsTopLeft,
  Plug,
  Route,
  RotateCcw,
  Sparkles,
  StickyNote,
  Trophy,
  type LucideIcon,
} from 'lucide-react';

export type Destination = 'home' | 'favorites' | 'explore' | 'data';
export type RankingKind = 'tracks' | 'artists' | 'albums';
export interface Location {
  tab: Destination;
  section: string;
  rankingKind: RankingKind;
  month: string;
}
type Section = { id: string; label: string; hint: string; icon: LucideIcon };

export const navigation: {
  id: Destination;
  label: string;
  icon: LucideIcon;
  description: string;
  sections: Section[];
}[] = [
  {
    id: 'home',
    label: 'Home',
    icon: House,
    description: 'How your artists change from month to month.',
    sections: [],
  },
  {
    id: 'favorites',
    label: 'Favorites',
    icon: Trophy,
    description: 'Your top artists, songs and albums, ready to share.',
    sections: [
      { id: 'top', label: 'Top lists', hint: 'Search every ranking', icon: Library },
      { id: 'on-repeat', label: 'On repeat', hint: 'Cards and videos', icon: PanelsTopLeft },
      { id: 'weekly', label: 'Weekly favorites', hint: 'One card per week', icon: ListMusic },
    ],
  },
  {
    id: 'explore',
    label: 'Explore',
    icon: Compass,
    description: 'Deeper questions about your listening history.',
    sections: [
      { id: 'habits', label: 'Habits', hint: 'Rhythms and patterns', icon: Sparkles },
      { id: 'compare', label: 'Compare eras', hint: 'See what changed', icon: Layers3 },
      { id: 'chapters', label: 'Life chapters', hint: 'Name your moments', icon: StickyNote },
      { id: 'rediscovery', label: 'Rediscovery', hint: 'Return to old favorites', icon: RotateCcw },
      { id: 'journeys', label: 'Discovery journeys', hint: 'Follow an artist', icon: Route },
      { id: 'context', label: 'Listening context', hint: 'Read the details', icon: Compass },
      { id: 'stories', label: 'Stories', hint: 'Watch it unfold', icon: Clapperboard },
    ],
  },
  {
    id: 'data',
    label: 'Your data',
    icon: Database,
    description: 'Your recorded history and the tools that manage it.',
    sections: [
      { id: 'activity', label: 'Activity', hint: 'Every recorded event', icon: History },
      { id: 'import', label: 'Import & backup', hint: 'Bring in and export', icon: FolderInput },
      { id: 'library', label: 'Library', hint: 'Exclusions and grouping', icon: Disc3 },
      { id: 'connections', label: 'Connections & artwork', hint: 'Spotify and metadata', icon: Plug },
      { id: 'access', label: 'Access & security', hint: 'Passkeys and password', icon: KeyRound },
      { id: 'coverage', label: 'Coverage calendar', hint: 'Recorded days', icon: CalendarDays },
    ],
  },
];

export const defaultSection: Record<Destination, string> = {
  home: '',
  favorites: 'top',
  explore: 'compare',
  data: 'activity',
};
const legacy: Record<string, [Destination, string]> = {
  overview: ['home', ''],
  rankings: ['favorites', 'top'],
  'on-repeat': ['favorites', 'on-repeat'],
  insights: ['explore', 'habits'],
  stories: ['explore', 'stories'],
  activity: ['data', 'activity'],
};

export function parseLocation(search: string): Location {
  const params = new URLSearchParams(search);
  const requested = params.get('tab') || '';
  const kind = params.get('kind');
  const month = params.get('month') || '';
  let tab: Destination = 'home',
    section = '';
  const destination = navigation.find((item) => item.id === requested);
  if (requested === 'data' && !params.has('section')) [tab, section] = ['data', 'import'];
  else if (destination) {
    tab = destination.id;
    const wanted = params.get('section');
    section = destination.sections.some((s) => s.id === wanted)
      ? wanted!
      : defaultSection[tab];
  } else if (legacy[requested]) [tab, section] = legacy[requested];
  return {
    tab,
    section,
    rankingKind: kind === 'artists' || kind === 'albums' ? kind : 'tracks',
    month: /^\d{4}-\d{2}$/.test(month) ? month : '',
  };
}
export const readLocation = () => parseLocation(window.location.search);

export function locationSearch(
  next: Partial<Location> & { tab: Destination },
): string {
  const params = new URLSearchParams({ tab: next.tab });
  if (next.section) params.set('section', next.section);
  if (next.tab === 'favorites' && next.section === 'top' && next.rankingKind)
    params.set('kind', next.rankingKind);
  if (next.month) params.set('month', next.month);
  return '?' + params.toString();
}
```

`?tab=explore` (the old Explore URL) has no `section` and resolves to its default `compare`, as the table requires. `?tab=data` without `section` keeps its old meaning, the archive tools (`import`). If an icon name is missing from the installed lucide version, pick the nearest existing icon (`grep -o "export { default as [A-Za-z]*" node_modules/lucide-react/dist/esm/lucide-react.js | head` lists them).

- [ ] **Step 4: Run the test**

Run: `bunx vitest run tests/ui/navigation.test.ts`
Expected: PASS. `App.tsx` will not type-check until Task 10; run only this test file now, and do not run `tsc -b` yet.

- [ ] **Step 5: Commit**

```bash
git add src/navigation.ts tests/ui/navigation.test.ts
git commit -m "feat(navigation): four destinations with sections and legacy links"
```

Note for the executor: Tasks 4–9 add new modules without wiring them into `App.tsx`. If `bun run lint` or `tsc` fail between those tasks only because `App.tsx` still imports removed exports, leave `App.tsx` untouched and fix it in Task 10. Commit with `--no-verify` only if a pre-commit hook blocks on that specific error, and say so in the task report.

---

### Task 5: Period picker and More filters

**Files:**
- Create: `src/components/filters/PeriodPicker.tsx`
- Create: `src/components/filters/MoreFilters.tsx`
- Create: `src/components/filters/filters.css`
- Delete: `src/components/FilterBar.tsx` (in Task 10, once App stops importing it)
- Test: `tests/ui/filters.test.tsx`

**Interfaces:**
- Produces:

```ts
type Update = <K extends keyof Filters>(key: K, value: Filters[K]) => void;
export function PeriodPicker(props: { filters: Filters; update: Update }): JSX.Element;
export function MoreFilters(props: { filters: Filters; defaultTimezone: string; update: Update }): JSX.Element;
export function changedFilterCount(filters: Filters, defaultTimezone: string): number;
```

- [ ] **Step 1: Write the failing test**

```tsx
// tests/ui/filters.test.tsx
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { PeriodPicker } from '../../src/components/filters/PeriodPicker';
import {
  MoreFilters,
  changedFilterCount,
} from '../../src/components/filters/MoreFilters';
import type { Filters } from '../../src/shared/types';

const base: Filters = {
  timezone: 'UTC',
  range: 'all',
  anchor: 'latest',
  from: '',
  to: '',
  content: 'music',
  minimum_ms: 0,
};
afterEach(cleanup);

it('offers the five period choices and reports the selection', () => {
  const update = vi.fn();
  render(<PeriodPicker filters={base} update={update} />);
  const group = screen.getByRole('group', { name: 'Period' });
  expect(
    [...group.querySelectorAll('button')].map((b) => b.textContent),
  ).toEqual(['All history', 'Last 12 months', '6 months', '28 days', 'Custom dates']);
  expect(screen.getByRole('button', { name: 'All history' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Last 12 months' }));
  expect(update).toHaveBeenCalledWith('range', '12m');
});

it('shows date inputs only for custom dates', () => {
  render(<PeriodPicker filters={{ ...base, range: 'custom' }} update={vi.fn()} />);
  expect(screen.getByLabelText('From')).toBeInTheDocument();
  expect(screen.getByLabelText('Through')).toBeInTheDocument();
});

it('badges More filters when any advanced filter differs from its default', () => {
  expect(changedFilterCount(base, 'UTC')).toBe(0);
  expect(
    changedFilterCount(
      { ...base, content: 'podcast', minimum_ms: 30000, timezone: 'Asia/Tokyo' },
      'UTC',
    ),
  ).toBe(3);
  render(
    <MoreFilters
      filters={{ ...base, content: 'podcast' }}
      defaultTimezone="UTC"
      update={vi.fn()}
    />,
  );
  const toggle = screen.getByRole('button', { name: /More filters/ });
  expect(toggle).toHaveTextContent('1');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(toggle);
  expect(screen.getByLabelText('Content')).toHaveValue('podcast');
  expect(screen.getByLabelText('Count')).toBeInTheDocument();
  expect(screen.getByLabelText('Timezone')).toBeInTheDocument();
  expect(screen.queryByLabelText('Window ends')).not.toBeInTheDocument();
});

it('shows Window ends for rolling periods', () => {
  render(
    <MoreFilters filters={{ ...base, range: '6m' }} defaultTimezone="UTC" update={vi.fn()} />,
  );
  fireEvent.click(screen.getByRole('button', { name: /More filters/ }));
  expect(screen.getByLabelText('Window ends')).toBeInTheDocument();
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bunx vitest run tests/ui/filters.test.tsx`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement**

`PeriodPicker.tsx`:

```tsx
import type { Filters } from '../../shared/types';
import './filters.css';

type Update = <K extends keyof Filters>(key: K, value: Filters[K]) => void;
const choices: [Filters['range'], string][] = [
  ['all', 'All history'],
  ['12m', 'Last 12 months'],
  ['6m', '6 months'],
  ['28d', '28 days'],
  ['custom', 'Custom dates'],
];

export function PeriodPicker({ filters, update }: { filters: Filters; update: Update }) {
  return (
    <div className="period-picker">
      <div className="segmented period-chips" role="group" aria-label="Period">
        {choices.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filters.range === value}
            className={filters.range === value ? 'selected' : ''}
            onClick={() => update('range', value)}
          >
            {label}
          </button>
        ))}
      </div>
      {filters.range === 'custom' && (
        <div className="period-dates">
          <label>
            From
            <input type="date" value={filters.from} onChange={(e) => update('from', e.target.value)} />
          </label>
          <label>
            Through
            <input type="date" value={filters.to} onChange={(e) => update('to', e.target.value)} />
          </label>
        </div>
      )}
    </div>
  );
}
```

`MoreFilters.tsx`: move the Window ends, Content, Count and Timezone `<label><select>` blocks verbatim from `FilterBar.tsx`. Show Window ends only when `rollingRanges.includes(filters.range)`.

```tsx
import { useId, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { rollingRanges, type Filters } from '../../shared/types';
import './filters.css';

type Update = <K extends keyof Filters>(key: K, value: Filters[K]) => void;
export function changedFilterCount(filters: Filters, defaultTimezone: string) {
  return [
    filters.content !== 'music',
    filters.minimum_ms !== 0,
    (rollingRanges as readonly string[]).includes(filters.range) &&
      filters.anchor !== 'latest',
    filters.timezone !== defaultTimezone,
  ].filter(Boolean).length;
}
export function MoreFilters({ filters, defaultTimezone, update }: {
  filters: Filters;
  defaultTimezone: string;
  update: Update;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const changed = changedFilterCount(filters, defaultTimezone);
  return (
    <div className="more-filters">
      <button
        type="button"
        className="more-filters-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        <SlidersHorizontal size={15} aria-hidden="true" /> More filters
        {changed > 0 && (
          <span className="filter-badge" aria-label={`${changed} changed`}>
            {changed}
          </span>
        )}
      </button>
      {open && (
        <div id={id} className="filters">
          {/* Window ends (rolling ranges only), Content, Count, Timezone: moved from FilterBar */}
        </div>
      )}
    </div>
  );
}
```

The badge's `aria-label` makes the toggle's accessible name "More filters 1 changed", which still matches `/More filters/`.

`filters.css`: lay out `.period-picker` and `.more-filters` in one row that wraps on narrow screens. Reuse the existing `.segmented` button styles from `on-repeat.css` / `poster-ui.css`. On ≤640px, `.period-chips` scrolls horizontally inside its own box (`overflow-x: auto`) so the page never scrolls sideways. Use only the existing color tokens.

- [ ] **Step 4: Run the test**

Run: `bunx vitest run tests/ui/filters.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/filters tests/ui/filters.test.tsx
git commit -m "feat(filters): visible period picker with collapsible advanced filters"
```

---

### Task 6: Section tabs and Favorites

**Files:**
- Create: `src/components/SectionTabs.tsx`
- Create: `src/components/favorites/TopLists.tsx` (moved from `Overview.tsx`)
- Create: `src/components/favorites/Favorites.tsx`
- Create: `src/components/favorites/favorites.css` (the still-used `overview-visual.css` rules for portraits, track list and sleeves)
- Modify: `src/components/OnRepeat.tsx` (drop WeeklyFavorites; add SoundtrackStudio)
- Modify: `src/components/insights/MonthlySoundtrack.tsx` (drop SoundtrackStudio)
- Test: `tests/ui/favorites.test.tsx`; update `tests/ui/on-repeat.test.tsx`, `tests/ui/soundtrack.test.tsx`, `tests/ui/insights.test.tsx`

**Interfaces:**
- Produces:

```ts
export function SectionTabs(props: {
  label: string; // nav aria-label, e.g. "Favorites sections"
  sections: { id: string; label: string; hint: string; icon: LucideIcon }[];
  current: string;
  onSelect: (id: string) => void;
}): JSX.Element;
export function TopLists(props: { report: DashboardReport }): JSX.Element;
export function Favorites(props: {
  report: DashboardReport;
  query: string;
  section: string; // 'top' | 'on-repeat' | 'weekly'
  rankingKind: RankingKind;
  onSection: (id: string) => void;
  onKindChange: (kind: RankingKind) => void;
}): JSX.Element;
```

- [ ] **Step 1: Write the failing test**

```tsx
// tests/ui/favorites.test.tsx
// Reuse the `report` fixture: copy the `artist` and `report` constants from
// tests/ui/music-stats.test.tsx:18-63 into tests/ui/fixtures/report.ts, export
// them, and import them here and in music-stats.test.tsx.
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Favorites } from '../../src/components/favorites/Favorites';
import { report } from './fixtures/report';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const mount = (section: string, onSection = vi.fn()) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Favorites
        report={report}
        query="timezone=UTC"
        section={section}
        rankingKind="tracks"
        onSection={onSection}
        onKindChange={vi.fn()}
      />
    </QueryClientProvider>,
  );

it('Top lists shows the former Overview top artists, songs and albums above the rankings', async () => {
  mount('top');
  expect(screen.getByRole('heading', { name: 'Top artists' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Top songs' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Top albums' })).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: /Your most recorded/ }),
  ).toBeInTheDocument();
});

it('switches sections through the shared tabs', () => {
  const onSection = vi.fn();
  mount('top', onSection);
  const nav = screen.getByRole('navigation', { name: 'Favorites sections' });
  expect(nav).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Weekly favorites' }));
  expect(onSection).toHaveBeenCalledWith('weekly');
});

it('On repeat holds the soundtrack video; weekly favorites have their own tab', () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{"videos":[]}')));
  mount('on-repeat');
  expect(screen.getByRole('heading', { name: 'On repeat.' })).toBeInTheDocument();
  expect(screen.getByText(/soundtrack/i)).toBeInTheDocument();
  expect(screen.queryByText(/weekly favorites/i)).not.toBeInTheDocument();
});
```

Before writing the soundtrack assertion, check the visible heading text `SoundtrackStudio` renders (`grep -n "<h2\|<h3" src/components/SoundtrackStudio.tsx`) and assert that exact heading instead of the `/soundtrack/i` regex. Check what it fetches on mount the same way, and stub that response shape.

- [ ] **Step 2: Run the test to verify it fails**

Run: `bunx vitest run tests/ui/favorites.test.tsx`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement**

`SectionTabs.tsx`: generalize the `<nav className="explore-tabs">` markup from `Explore.tsx:136-162` (icon, strong label, small hint, arrow), with `aria-current="page"` and the `selected` class on the current tab. Use `className="explore-tabs section-tabs"` so the existing Explore tab CSS applies. Each button's accessible name is its label (`aria-label={item.label}`), as Explore already does.

`TopLists.tsx`: move the `portrait-section` and `overview-library-grid` JSX from `Overview.tsx:118-247`, plus the `open`/`detail` state and the lazy `EntityDetails`. Drop the `viewAll` buttons, because the full rankings sit directly below on the same tab. Keep every heading, `aria-label`, empty state and the "Ranked from records that identify an album." note.

`Favorites.tsx`:

```tsx
import { lazy, Suspense } from 'react';
import type { DashboardReport } from '../../shared/types';
import { navigation, type RankingKind } from '../../navigation';
import { SectionTabs } from '../SectionTabs';
import { AnalyticsSkeleton } from '../QueryFeedback';
import { TopLists } from './TopLists';
import './favorites.css';

const Rankings = lazy(() => import('../Rankings').then((m) => ({ default: m.Rankings })));
const OnRepeat = lazy(() => import('../OnRepeat').then((m) => ({ default: m.OnRepeat })));
const WeeklyFavorites = lazy(() =>
  import('../WeeklyFavorites').then((m) => ({ default: m.WeeklyFavorites })),
);
const sections = navigation.find((n) => n.id === 'favorites')!.sections;

export function Favorites({ report, query, section, rankingKind, onSection, onKindChange }: {
  report: DashboardReport;
  query: string;
  section: string;
  rankingKind: RankingKind;
  onSection: (id: string) => void;
  onKindChange: (kind: RankingKind) => void;
}) {
  return (
    <>
      <SectionTabs label="Favorites sections" sections={sections} current={section} onSelect={onSection} />
      <Suspense fallback={<AnalyticsSkeleton label="Loading favorites…" />}>
        {section === 'top' && (
          <>
            <TopLists report={report} />
            <Rankings key={rankingKind} report={report} query={query} initialKind={rankingKind} onKindChange={onKindChange} />
          </>
        )}
        {section === 'on-repeat' && <OnRepeat report={report} />}
        {section === 'weekly' && (
          <WeeklyFavorites weeks={report.weekly} timezone={report.filters.timezone} />
        )}
      </Suspense>
    </>
  );
}
```

`OnRepeat.tsx`: remove the `<WeeklyFavorites …/>` element and its import. After the recap `<section>`, add `<SoundtrackStudio timezone={report.filters.timezone} revision={report.coverage.revision} />`.

`insights/MonthlySoundtrack.tsx`: remove the `<SoundtrackStudio …/>` element, its import and the now-unused `revision` prop, and update its caller in `Insights.tsx`.

Update tests that referenced the old placement:
- `tests/ui/on-repeat.test.tsx`: delete the `removes weekly cards from Overview` test and the weekly-section assertions under `?tab=on-repeat`. Add one assertion that `OnRepeat` renders the soundtrack heading.
- `tests/ui/soundtrack.test.tsx` and `tests/ui/insights.test.tsx`: wherever a test reaches SoundtrackStudio through Insights, render `OnRepeat` (or `SoundtrackStudio` directly) instead.

- [ ] **Step 4: Run the tests**

Run: `bunx vitest run tests/ui/favorites.test.tsx tests/ui/on-repeat.test.tsx tests/ui/soundtrack.test.tsx tests/ui/insights.test.tsx tests/ui/rankings.test.tsx tests/ui/weekly-favorites.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/SectionTabs.tsx src/components/favorites src/components/OnRepeat.tsx src/components/Insights.tsx src/components/insights/MonthlySoundtrack.tsx tests/ui
git commit -m "feat(favorites): top lists, On repeat with soundtrack video, weekly tab"
```

---

### Task 7: Explore with Habits and Stories

**Files:**
- Create: `src/components/explore/Habits.tsx`
- Modify: `src/components/Explore.tsx`
- Modify: `src/components/ListeningStories.tsx:28-56` (add `initialMonth`)
- Test: update `tests/ui/music-stats.test.tsx` (the Explore test), `tests/ui/explore.test.tsx`, `tests/ui/listening-stories.test.tsx`

**Interfaces:**
- Consumes: `SectionTabs` (Task 6) and `navigation` (Task 4).
- Produces:

```ts
export function Habits(props: { report: Report; query: string }): JSX.Element; // DailyRhythm + ListeningTrend + Insights
export function Explore(props: {
  report: DashboardReport | Report;
  query: string;
  section: string; // explore section id
  month: string; // for stories
  onSection: (id: string) => void;
}): JSX.Element;
export function ListeningStories(props: { query: string; active: boolean; initialMonth?: string }): JSX.Element | null;
```

- [ ] **Step 1: Update the Explore test to the new contract (failing)**

In `tests/ui/music-stats.test.tsx`, replace the `loads Explore tools only when selected…` test's mount and assertions with a controlled `Explore`:

```tsx
function ControlledExplore() {
  const [section, setSection] = useState('compare');
  return (
    <Explore report={report} query="timezone=UTC" section={section} month="" onSection={setSection} />
  );
}
// mount(<ControlledExplore />), then keep the existing chapter-draft steps.
// Add: Coverage calendar is no longer an Explore tab.
expect(screen.queryByRole('button', { name: 'Coverage calendar' })).not.toBeInTheDocument();
expect(screen.getByRole('button', { name: 'Habits' })).toBeInTheDocument();
expect(screen.getByRole('button', { name: 'Stories' })).toBeInTheDocument();
```

The existing assertion that Explore makes no `listening-stories` call while Compare is shown must stay.

Add to `tests/ui/listening-stories.test.tsx` a test that `initialMonth` selects that month. Reuse the file's existing stories fixture, pass `initialMonth` set to its second month, and assert the month heading the stage renders. Copy the heading query that file already uses for the current month.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `bunx vitest run tests/ui/music-stats.test.tsx tests/ui/listening-stories.test.tsx`
Expected: FAIL (Explore does not accept `section`; no Habits/Stories tabs).

- [ ] **Step 3: Implement**

`Habits.tsx`: move `DailyRhythm` (`Overview.tsx:327-387`) verbatim. Then render:

```tsx
export function Habits({ report, query }: { report: Report; query: string }) {
  const [trendOpen, setTrendOpen] = useState(false);
  return (
    <>
      <DailyRhythm report={report} />
      <details className="overview-details panel" onToggle={(e) => setTrendOpen(e.currentTarget.open)}>
        <summary>
          <span>Listening over time</span>
          <small>Daily measured hours</small>
        </summary>
        {trendOpen && (
          <Suspense fallback={<p role="status">Loading listening trend…</p>}>
            <ListeningTrend daily={report.daily} />
          </Suspense>
        )}
      </details>
      <Insights report={report} query={query} />
    </>
  );
}
```

Also move Overview's measured-events, first-recorded-artists, longest-streak and provisional-events notice (`Overview.tsx:280-304`) into that `<details>`, above `ListeningTrend`, so none of Overview's information is lost. `DailyRhythm` takes `DashboardReport`, which `Report` extends.

`Explore.tsx`:
- Delete the local `Section` type, `sections` array, `section` state and the `CoverageCalendar` lazy import and render.
- Take `sections` from `navigation.find((n) => n.id === 'explore')!.sections`.
- Keep `visited` so tools keep their state across switches: add the current `section` on each render (`useEffect(() => setVisited((v) => new Set([...v, section])), [section])`, initialized with `section`).
- Replace the inline `<nav>` with `<SectionTabs label="Explore sections" sections={sections} current={section} onSelect={(id) => { if (id === 'journeys') setJourneyContent(undefined); onSection(id); }} />`.
- `openJourney` calls `onSection('journeys')` instead of the local `select`.
- Render `Habits` when `section === 'habits'` and `'insights' in report`; otherwise render `<AnalyticsSkeleton label="Loading habits…" />`. App fetches the insights report for this section (Task 10).
- Render `<ListeningStories active={section === 'stories'} query={query} initialMonth={month} />` when `visited.has('stories')`.
- Lazy-load `Habits` and `ListeningStories` like the other tools.

`ListeningStories.tsx`: add `initialMonth?: string` and pass it to `StoryWorkspace`. Inside `StoryWorkspace`, seek once after mount:

```tsx
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !initialMonth) return;
    seeded.current = true;
    const index = months.findIndex((m) => m.month === initialMonth);
    if (index >= 0) playback.seek(index);
  }, [initialMonth, months, playback]);
```

If `react-hooks/exhaustive-deps` flags `playback` as unstable, depend on `playback.seek` instead. If that is unstable too, keep the `seeded` ref guard and disable the rule for this one line with a comment saying it seeds once.

- [ ] **Step 4: Run the tests**

Run: `bunx vitest run tests/ui/music-stats.test.tsx tests/ui/explore.test.tsx tests/ui/listening-stories.test.tsx tests/ui/insights.test.tsx`
Expected: PASS. App-level tests in `music-stats.test.tsx` that mount `<App />` may still fail; Task 10 rewrites them. Mark them `it.skip` with `// re-enabled in Task 10` if needed, and list them in the task report.

- [ ] **Step 5: Commit**

```bash
git add src/components/explore/Habits.tsx src/components/Explore.tsx src/components/ListeningStories.tsx tests/ui
git commit -m "feat(explore): Habits and Stories tabs with URL-driven sections"
```

---

### Task 8: Your data with tabs

**Files:**
- Create: `src/components/YourData.tsx`
- Modify: `src/components/Archive.tsx`
- Test: update `tests/ui/archive.test.tsx`; add cases to `tests/ui/favorites.test.tsx`, or create `tests/ui/your-data.test.tsx`

**Interfaces:**
- Produces:

```ts
export function Archive(props: { section: 'import' | 'library' | 'connections' | 'access' }): JSX.Element;
export function YourData(props: {
  section: string;
  query: string;
  timezone: string;
  report?: DashboardReport; // needed only for coverage
  onSection: (id: string) => void;
}): JSX.Element;
```

- [ ] **Step 1: Write the failing test**

```tsx
// tests/ui/your-data.test.tsx
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { YourData } from '../../src/components/YourData';
import { report } from './fixtures/report';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const mount = (section: string) => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <YourData section={section} query="timezone=UTC" timezone="UTC" report={report} onSection={vi.fn()} />
    </QueryClientProvider>,
  );
};

it('shows one archive group per tab', () => {
  mount('library');
  expect(screen.getByRole('navigation', { name: 'Your data sections' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Library management' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Import & backup' })).not.toBeInTheDocument();
});

it('includes Coverage calendar', async () => {
  mount('coverage');
  expect(screen.getByRole('button', { name: 'Coverage calendar' })).toHaveAttribute('aria-current', 'page');
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bunx vitest run tests/ui/your-data.test.tsx`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement**

`Archive.tsx`: add a `section` prop. Remove the in-page `<nav className="section-index">`, and render only the matching `<section className="archive-group">` (`import` → `#archive-files`, `library`, `connections`, `access`). Keep `useArchive()` at the top so loading and error states still show.

`YourData.tsx`:

```tsx
import { lazy, Suspense } from 'react';
import type { DashboardReport } from '../shared/types';
import { navigation } from '../navigation';
import { SectionTabs } from './SectionTabs';
import { AnalyticsSkeleton } from './QueryFeedback';

const Activity = lazy(() => import('./Activity').then((m) => ({ default: m.Activity })));
const Archive = lazy(() => import('./Archive').then((m) => ({ default: m.Archive })));
const CoverageCalendar = lazy(() =>
  import('./explore/CoverageCalendar').then((m) => ({ default: m.CoverageCalendar })),
);
const sections = navigation.find((n) => n.id === 'data')!.sections;

export function YourData({ section, query, timezone, report, onSection }: {
  section: string;
  query: string;
  timezone: string;
  report?: DashboardReport;
  onSection: (id: string) => void;
}) {
  return (
    <>
      <SectionTabs label="Your data sections" sections={sections} current={section} onSelect={onSection} />
      <Suspense fallback={<AnalyticsSkeleton label="Loading your data…" />}>
        {section === 'activity' && <Activity key={query} query={query} timezone={timezone} />}
        {section === 'coverage' &&
          (report ? <CoverageCalendar active report={report} /> : <AnalyticsSkeleton label="Loading coverage…" />)}
        {(section === 'import' || section === 'library' || section === 'connections' || section === 'access') && (
          <Archive section={section} />
        )}
      </Suspense>
    </>
  );
}
```

Update `tests/ui/archive.test.tsx`: tests that rendered `<Archive />` and looked at several groups now render `<Archive section="…" />` once per group they check.

- [ ] **Step 4: Run the tests**

Run: `bunx vitest run tests/ui/your-data.test.tsx tests/ui/archive.test.tsx tests/ui/activity.test.tsx tests/ui/explore.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/YourData.tsx src/components/Archive.tsx tests/ui
git commit -m "feat(data): Your data tabs with activity and coverage calendar"
```

---

### Task 9: Home monthly timeline UI

**Files:**
- Create: `src/components/home/month-query.ts`
- Create: `src/components/home/MonthStrip.tsx`
- Create: `src/components/home/MonthDetail.tsx`
- Create: `src/components/home/Home.tsx`
- Create: `src/components/home/home.css`
- Test: `tests/ui/home.test.tsx`

**Interfaces:**
- Consumes: `HomeTimeline`, `HomeMonth` (Task 3), `StoryArtwork`, `EntityDetails`, `api`, `number`, `hours`.
- Produces:

```ts
export function monthQuery(query: string, month: string, period: { from: string | null; to: string | null }): string;
export function Home(props: {
  query: string;
  timezone: string;
  onPlayStory: (month: string) => void;
}): JSX.Element;
```

UI contract:
- Fetch `useQuery({ queryKey: ['home-timeline', query], queryFn: () => api<HomeTimeline>('/api/home-timeline?' + query) })`, with `QueryFeedback` for loading and error states. Home makes no other analytical request on first render.
- Group months by year, newest year first. Each year is a `<section aria-labelledby>` whose heading is the year, holding a row of month tiles in calendar order.
- Each tile is a `<button aria-pressed>`. Its accessible name is: `"<Month YYYY>: <leader name> <share>%, <n> listens"`, plus `", partial month"` when partial, `", few listens"` when not supported and not partial, and `"<Month YYYY>: no recorded listening"` for months with 0 events (those tiles are disabled). Visually: the first leader's artwork (`StoryArtwork` with `media['artist:'+key]`), the month abbreviation, and the share. Partial tiles get a dashed outline, unsupported tiles reduced opacity, and gaps an empty hatched tile. The legend below the strip explains all three.
- The latest month with listens is selected initially.
- Arrow Left and Right move the selection to the previous or next month with listens. Home and End jump to the first or last.
- Detail panel (`MonthDetail`) for the selected month:
  - Heading "<Month YYYY>".
  - Totals line: "<n> counted listens · <h> measured hours · <d> active days". Show "measured time unknown" when `measured_events === 0`.
  - Evidence note: "Partial month: the selection or archive starts or ends inside it." or "Fewer than 40 listens on 7 days: shares can swing on a few plays." when applicable.
  - Ordered list of leaders: rank (ties share a rank), name button, share as a bar and a percentage with one decimal, and listen count.
  - "Top songs" list and "Top albums" grid. Every name opens `EntityDetails` with `monthQuery(query, month, data.period)`.
  - A "Play as story" button that calls `onPlayStory(month)`.
- If `data.truncated`, show a notice: "Showing the latest 240 months."
- Empty archive or selection: "No listening in this selection." with no strip.

- [ ] **Step 1: Write the failing tests**

```tsx
// tests/ui/home.test.tsx
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Home } from '../../src/components/home/Home';
import { monthQuery } from '../../src/components/home/month-query';
import type { HomeMonth, HomeTimeline } from '../../src/shared/home-timeline';

const leader = (key: string, events: number, share: number) => ({
  key, name: key.toUpperCase(), events, measured_ms: 0, share, time_share: 0,
});
const month = (m: string, extra: Partial<HomeMonth> = {}): HomeMonth => ({
  month: m, events: 50, measured_ms: 3600000, measured_events: 50, active_days: 9,
  partial: false, supported: true,
  leaders: [leader('alpha', 20, 0.4), leader('beta', 10, 0.2)],
  songs: [{ key: 's1', name: 'Song one', artist: 'ALPHA', events: 7, measured_ms: 0 }],
  albums: [], ...extra,
});
const timeline: HomeTimeline = {
  revision: '1:1',
  period: { from: null, to: null },
  from: '2024-11-03',
  to: '2025-02-14',
  truncated: false,
  months: [
    month('2024-11', { partial: true }),
    month('2024-12', { events: 0, leaders: [], songs: [], active_days: 0, supported: false }),
    month('2025-01', { supported: false, events: 12 }),
    month('2025-02', { partial: true, leaders: [leader('gamma', 9, 0.6)] }),
  ],
  media: {},
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function mount(onPlayStory = vi.fn()) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url);
    return new Response(JSON.stringify(timeline));
  }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Home query="range=all&timezone=UTC" timezone="UTC" onPlayStory={onPlayStory} />
    </QueryClientProvider>,
  );
  return calls;
}

it('selects the latest month, groups by year and loads only the timeline', async () => {
  const calls = mount();
  const latest = await screen.findByRole('button', { name: /February 2025: GAMMA 60%/ });
  expect(latest).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('heading', { name: '2025' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '2024' })).toBeInTheDocument();
  expect(calls).toEqual(['/api/home-timeline?range=all&timezone=UTC']);
});

it('labels gaps, partial and low-evidence months', async () => {
  mount();
  expect(await screen.findByRole('button', { name: 'December 2024: no recorded listening' })).toBeDisabled();
  expect(screen.getByRole('button', { name: /November 2024: .*partial month/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /January 2025: .*few listens/ })).toBeInTheDocument();
});

it('shows month detail, moves with arrow keys and plays the story at that month', async () => {
  const onPlayStory = vi.fn();
  mount(onPlayStory);
  const latest = await screen.findByRole('button', { name: /February 2025/ });
  fireEvent.keyDown(latest, { key: 'ArrowLeft' });
  const detail = screen.getByRole('region', { name: 'January 2025' });
  expect(within(detail).getByText(/12 counted listens/)).toBeInTheDocument();
  expect(within(detail).getByText(/Fewer than 40 listens/)).toBeInTheDocument();
  expect(within(detail).getByRole('button', { name: 'ALPHA' })).toBeInTheDocument();
  expect(within(detail).getByText('40.0%')).toBeInTheDocument();
  expect(within(detail).getByRole('button', { name: 'Song one' })).toBeInTheDocument();
  fireEvent.click(within(detail).getByRole('button', { name: 'Play as story' }));
  expect(onPlayStory).toHaveBeenCalledWith('2025-01');
});

it('month queries intersect the month with the selected period', () => {
  expect(monthQuery('range=all&timezone=UTC', '2025-02', { from: null, to: null })).toBe(
    'range=custom&timezone=UTC&from=2025-02-01&to=2025-02-28',
  );
  expect(
    monthQuery('range=6m&anchor=latest&timezone=UTC', '2024-09', { from: '2024-09-14', to: '2025-03-14' }),
  ).toBe('range=custom&timezone=UTC&from=2024-09-14&to=2024-09-30');
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `bunx vitest run tests/ui/home.test.tsx`
Expected: FAIL (modules not found).

- [ ] **Step 3: Implement `month-query.ts`**

```ts
/** Scope entity details to one local month inside the current selection. */
export function monthQuery(
  query: string,
  month: string,
  period: { from: string | null; to: string | null },
) {
  const params = new URLSearchParams(query);
  const [year, m] = month.split('-').map(Number);
  const first = `${month}-01`;
  const last = `${month}-${String(new Date(Date.UTC(year, m, 0)).getUTCDate()).padStart(2, '0')}`;
  params.set('range', 'custom');
  params.delete('anchor');
  params.set('from', period.from && period.from > first ? period.from : first);
  params.set('to', period.to && period.to < last ? period.to : last);
  return params.toString();
}
```

Order matters for the test: `set` on an existing key keeps its position, and `from`/`to` are appended. If `query` already carries `from`/`to`, keep `set`, which overwrites them in place, and adjust the expected strings to match. The behavior that matters is the values, not the order, so you may compare `Object.fromEntries(new URLSearchParams(result))` in the test instead.

- [ ] **Step 4: Implement `MonthStrip.tsx`, `MonthDetail.tsx`, `Home.tsx` and `home.css`**

Key code for the labels and keyboard handling (`MonthStrip.tsx`):

```tsx
const monthName = (month: string) =>
  new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(month + '-01T00:00:00Z'),
  );
const pct = (share: number) => `${Math.round(share * 100)}%`;
export function tileLabel(m: HomeMonth) {
  if (!m.events) return `${monthName(m.month)}: no recorded listening`;
  const lead = m.leaders[0];
  return [
    `${monthName(m.month)}: ${lead ? `${lead.name} ${pct(lead.share)}` : 'artist unknown'}, ${number(m.events)} listens`,
    m.partial ? 'partial month' : !m.supported ? 'few listens' : '',
  ].filter(Boolean).join(', ');
}
```

Keyboard: each tile's `onKeyDown` finds the index among months with `events > 0`, handles ArrowLeft, ArrowRight, Home and End, calls `onSelect`, and focuses the new tile through a `Map<string, HTMLButtonElement>` ref. Only the selected tile has `tabIndex=0`; the others have `-1` (roving tabindex).

`MonthDetail.tsx` renders `<section aria-labelledby={headingId}>` (an implicit region role with the month name), as specified in the UI contract above. Leader ranks: `1 + leaders.filter((l) => l.events > item.events).length`. Shares use `(share * 100).toFixed(1) + '%'`. Hours use `hours(measured_ms)` from `../../api`. Entity details: lazy-load `EntityDetails` as `TopLists` does, and pass `item={{ key, name, artist, uri: null, count: events, measured_ms, measured_events: 0, first_observed: '' }}` with `kind` `'artist' | 'track' | 'album'`.

`Home.tsx`: owns the query, the selected month (defaults to the last month with `events > 0`) and `QueryFeedback`, and composes the strip and detail. When `query` changes, reset the selection to the latest month by keying the inner component on `query`.

`home.css`: poster-theme tokens only. Lay out each year as a 12-column grid of square tiles on desktop. At ≤640px, use a horizontally scrollable row per year inside its own box, so the page never scrolls sideways. Tiles are at least 44×44px. Show focus with the existing focus-ring token. Give partial, unsupported and gap tiles distinct styles that are not color-only (dashed border, reduced opacity, hatched background). Respect `prefers-reduced-motion` for any selection transition.

- [ ] **Step 5: Run the tests**

Run: `bunx vitest run tests/ui/home.test.tsx`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/components/home tests/ui/home.test.tsx
git commit -m "feat(home): monthly artist timeline with month detail"
```

---

### Task 10: Rewire the app shell

**Files:**
- Modify: `src/App.tsx`
- Modify: `src/music-stats.css:130,530-600` (mobile nav), `src/poster-ui.css` (`.page-edition` unchanged)
- Delete: `src/components/Overview.tsx`, `src/components/FilterBar.tsx`, and `src/components/overview-visual.css` once no selector in it is still used (`grep` each moved class first)
- Test: rewrite the App-level tests in `tests/ui/music-stats.test.tsx`; update `tests/ui/analytics-loading.test.tsx`, `tests/ui/insights.test.tsx` and `tests/ui/on-repeat.test.tsx` (the App-mount parts)

**Interfaces:**
- Consumes: everything from Tasks 4–9.

Behavior:
- `location` state comes from `readLocation()`. `navigate(next: Partial<Location> & { tab: Destination })` pushes `locationSearch(next)` and updates state. A `popstate` listener restores it.
- Legacy URLs: on mount, if `locationSearch(readLocation())` differs from `window.location.search`, `history.replaceState` to the canonical URL, so old links end up on canonical URLs without adding history entries.
- Report fetching (`/api/report`):
  - Enabled for `favorites`, `explore` (except the `stories` section), and `data` sections `activity` and `coverage`. (`activity` does not need the report itself, but the coverage banner does. Keep the banner on `activity` and `coverage` only.)
  - Not fetched on `home`.
  - Include `insights` only when `tab === 'explore' && section === 'habits'`; otherwise append `&insights=0`.
- Filters are visible on `home`, `favorites`, `explore`, and `data` when the section is `activity` or `coverage`. Render `<PeriodPicker/>` and `<MoreFilters/>` in a `.view-filters` row, replacing the old `visual-filter-toggle` and `FilterBar`.
- Content:
  - `home` → `<Home query={query} timezone={filters.timezone} onPlayStory={(month) => navigate({ tab: 'explore', section: 'stories', month })} />`
  - `favorites` → `<Favorites … onSection={(s) => navigate({ tab: 'favorites', section: s })} onKindChange={(kind) => history.replaceState(null, '', locationSearch({ ...location, rankingKind: kind }))} />`
  - `explore` → `<Explore report={report.data} query={query} section={section} month={month} onSection={(s) => navigate({ tab: 'explore', section: s })} />`. For `stories`, render it without waiting for the report.
  - `data` → `<YourData … />`
  - Keep the "No listening events in this selection" empty panel for report-backed sections.
- Sidebar: one group with the four destinations, all with `nav-primary`. Remove the group labels, the More button, `menuOpen` state and its effects, and the `sidebar-note` with "Open listening stories". Remove the Overview `heading-action` "Open stories" button.
- Page heading: `String(index + 1).padStart(2, '0') + ' / ' + String(navigation.length).padStart(2, '0')`. The eyebrow shows the current section label (or nothing on Home). `document.title = 'Music Stats — ' + label`, with the section label appended when present (`Music Stats — Explore · Habits`).
- Mobile CSS: delete the `.nav-secondary`, `.mobile-more`, `data-menu-open` and `.nav-group:nth-child(...)` rules. Make the bottom bar a four-column grid.

- [ ] **Step 1: Rewrite the App-level tests (failing)**

Replace the three App-mount tests in `tests/ui/music-stats.test.tsx` with:

```tsx
function mockArchive() {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url);
    return new Response(
      JSON.stringify(
        url === '/api/session'
          ? { authenticated: true }
          : url.includes('/analytics/revision')
            ? { revision: 1 }
            : url.startsWith('/api/home-timeline')
              ? { revision: '1', period: { from: null, to: null }, from: null, to: null, truncated: false, months: [], media: {} }
              : report,
      ),
    );
  }));
  return calls;
}

it('opens on Home with four destinations and no report request', async () => {
  const calls = mockArchive();
  mount();
  expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
  const nav = screen.getByRole('navigation', { name: 'Main navigation' });
  expect(within(nav).getAllByRole('button').map((b) => b.textContent)).toEqual([
    'Home', 'Favorites', 'Explore', 'Your data',
  ]);
  expect(screen.queryByRole('button', { name: 'More sections' })).not.toBeInTheDocument();
  expect(screen.getByText('01 / 04')).toBeInTheDocument();
  expect(calls.some((u) => u.startsWith('/api/home-timeline'))).toBe(true);
  expect(calls.some((u) => u.startsWith('/api/report'))).toBe(false);
  expect(calls.some((u) => u.startsWith('/api/listening-stories'))).toBe(false);
});

it('canonicalizes legacy links and restores sections through history', async () => {
  history.replaceState(null, '', '/?tab=rankings&kind=artists');
  mockArchive();
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Favorites' });
  expect(window.location.search).toBe('?tab=favorites&section=top&kind=artists');
  fireEvent.click(screen.getByRole('button', { name: 'Weekly favorites' }));
  expect(window.location.search).toBe('?tab=favorites&section=weekly');
  await act(async () => history.back());
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Top lists' })).toHaveAttribute('aria-current', 'page'),
  );
  expect(document.title).toBe('Music Stats — Favorites · Top lists');
});

it('requests insights only on Explore Habits', async () => {
  history.replaceState(null, '', '/?tab=insights');
  const calls = mockArchive();
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Explore' });
  await waitFor(() =>
    expect(calls.some((u) => u.startsWith('/api/report?') && !u.includes('insights=0'))).toBe(true),
  );
});
```

Remove the `Overview` import and the `shows unknown duration honestly…` test from this file. That test's assertions on hourly inspection and unknown duration move to a new `tests/ui/habits.test.tsx`, which renders `<Habits report={{ ...report, insights: … }} query="timezone=UTC" />`. Copy a minimal `insights` object from the fixture used in `tests/ui/insights.test.tsx`.

In `tests/ui/analytics-loading.test.tsx`, replace the `vi.mock('../../src/components/Overview', …)` mock with the same mock pattern applied to `../../src/components/favorites/Favorites` (exporting `Favorites`). Replace `?tab=overview`/`?tab=` loops with `?tab=favorites` and the other report-backed destinations. Replace clicks on the `'Overview'` nav button with `'Favorites'`. Keep every loading, retry and skeleton assertion: the loading behavior is unchanged, only the section names change.

In `tests/ui/insights.test.tsx:229-259`, change the starting URL to `/?tab=favorites`, navigate to Explore → Habits, and expect `?tab=explore&section=habits`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `bunx vitest run tests/ui/music-stats.test.tsx`
Expected: FAIL (the old App still renders eight sections).

- [ ] **Step 3: Implement the App changes described above**

Delete `Overview.tsx` and `FilterBar.tsx`. Then `grep -rn "Overview\|FilterBar\|overview-visual" src tests` must return no imports (CSS class names like `overview-details` that are still used may remain).

- [ ] **Step 4: Run the full verification**

Run: `bun run test && bun run lint && bun run build`
Expected: all pass. Re-enable any test skipped in Task 7 and confirm it passes.

- [ ] **Step 5: Measure Home's initial JavaScript**

Run `bun run build` on this branch and on `main`. In a scratch worktree for `main`: `git worktree add /tmp/claude-1000/main-build main && (cd /tmp/claude-1000/main-build && bun install && bun run build)`. Compare the gzip sizes Vite reports for the entry chunk plus the chunks loaded at startup:
- main: entry plus `Overview-*.js` and its CSS
- this branch: entry plus `Home-*.js` and its CSS

Home's total must be ≤ Overview's. If it is larger, lazy-load `MonthDetail` and `EntityDetails` and re-measure. Record both numbers in `verification.md`.

- [ ] **Step 6: Commit**

```bash
git add -A src tests
git commit -m "feat(ui): four-destination shell with Home as the landing view"
```

---

### Task 11: Browser verification and documentation

**Files:**
- Create: `specs/2026-10-04-stats-simplification/tasks.md`, `specs/2026-10-04-stats-simplification/verification.md`
- Modify: `specs/INDEX.md` (status → Implemented when verified), `README.md` (section names), `CHANGELOG.md`, `FUNCTIONAL_SPEC.md` (navigation description: `grep -n "Overview\|Listening stories\|On repeat" FUNCTIONAL_SPEC.md README.md`)

- [ ] **Step 1: Run the app**

Run `bun run server:dev` and `bun run dev` in the background, against a copy of the real archive (`data/listening.db`), never the original. Use the `run` skill or Chrome to drive the browser.

- [ ] **Step 2: Walk the acceptance criteria**

Check each item in the spec's Acceptance criteria at 1440px, 390px and 320px, in light and dark themes, and record each as passed or failed in `verification.md`. At minimum:
1. A bare URL opens Home with the latest month selected. Every month from 2015-09 to 2026-09 is reachable, grouped by year, and the network panel shows no `/api/listening-stories` request.
2. For three months, the Home leader shares match the Stories month stage for the same filters.
3. Gap, partial and few-listens months are labeled. Keyboard-only use works: Tab reaches the strip, the arrow keys move the selection, Enter opens details.
4. Entity details opened from Home show only that month's listens.
5. Each old `?tab=` value lands on its new location.
6. Period chips and the More filters badge work. Last 12 months matches the equivalent custom range in Favorites.
7. The soundtrack preview and MP4 export work from On repeat. Stories plays from Explore and from Home's Play as story.
8. There is no horizontal page scroll at 320px.

- [ ] **Step 3: Update the docs**

Write `tasks.md` in the format of `specs/2026-09-29-on-repeat/tasks.md`: one checked line per task plus a validation summary with test counts. Update the README/FUNCTIONAL_SPEC section names and add a CHANGELOG entry. Set the INDEX status to `Implemented`, and note anything not yet deployed.

- [ ] **Step 4: Run the full CI and commit**

Run: `bun run ci`
Expected: PASS

```bash
git add specs README.md CHANGELOG.md FUNCTIONAL_SPEC.md
git commit -m "docs(stats-simplification): record verification and new navigation"
```

---

## Self-review notes

- **Spec coverage:**
  - Home timeline: Tasks 3 and 9.
  - Four destinations and secondary tabs: Tasks 4, 6, 7, 8 and 10.
  - Overview split: Tasks 6 (top lists), 7 (rhythm, trend, data notes) and 9 (month totals).
  - Filters: Tasks 1 and 5.
  - Legacy links: Tasks 4 and 10.
  - Lean payload and bundle size: Tasks 3 and 10.
  - Evidence display and ties: Tasks 3 and 9.
  - Single Stories entry point: Task 10 removes the sidebar and heading links. Stories remains an Explore tab and Home's Play as story, per the confirmed navigation table.
  - Accessibility and mobile: Tasks 5, 9, 10 and 11.
  - Unchanged calculations: the Task 2 snapshot plus the Task 3 share-equality test.
- **Known judgment calls for the executor:** Explore defaults to Compare eras, not Habits, so landing on Explore does not trigger the heavier insights request. `?tab=data` keeps meaning the archive tools.
