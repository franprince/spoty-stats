import { afterEach, expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { closeDatabases, filters, memory } from './fixtures/database';
import { createAnalytics } from '../../src/server/analytics';
import { createExplore } from '../../src/server/explore';
import { createContextIndex } from '../../src/server/explore/context-index';
import {
  createContextStarts,
  startKind,
  START_MINIMUM,
} from '../../src/server/explore/context-starts';
import { importHistory } from '../../src/server/importer';
import { addExclusion } from '../../src/server/exclusions';
import { createArtists } from '../../src/server/artists';
import { createApp } from '../../src/server/http';

afterEach(closeDatabases);

let minute = 0;
/** One extended-export music row; every call gets its own minute. */
const play = (
  title: string,
  artist: string,
  reason: string | undefined,
  extra: Record<string, unknown> = {},
) => ({
  ts: new Date(Date.UTC(2026, 0, 1, 10, minute++)).toISOString(),
  ms_played: 120000,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: artist,
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: 'spotify:track:' + title,
  skipped: false,
  ...(reason === undefined ? {} : { reason_start: reason }),
  ...extra,
});
const many = (
  count: number,
  title: string,
  artist: string,
  reason: string | undefined,
) => Array.from({ length: count }, () => play(title, artist, reason));
const starts = (db: ReturnType<typeof openDatabase>, options = '') =>
  createExplore(db, createAnalytics(db)).contextStarts(filters(options));

test('start reasons are classified from exact export values and never guessed', () => {
  expect(
    [
      'clickrow',
      'playbtn',
      'trackdone',
      'fwdbtn',
      'backbtn',
      'appload',
      'remote',
      'trackerror',
      'unknown',
      'Clickrow',
      'constructor',
      'something-new',
    ].map(startKind),
  ).toEqual([
    'chosen',
    'chosen',
    'continued',
    'skipped',
    'skipped',
    'other',
    'other',
    'other',
    'other',
    'other',
    'other',
    'other',
  ]);
});

test('the split counts only counted extended music events that supplied a start reason', () => {
  const db = memory();
  importHistory(db, 'extended.json', [
    play('One', 'Alpha', 'clickrow', { ip_addr: 'secret-private-address' }),
    play('One', 'Alpha', 'playbtn'),
    play('One', 'Alpha', 'trackdone'),
    play('Two', 'Alpha', 'fwdbtn'),
    play('Two', 'Alpha', 'backbtn'),
    play('Two', 'Alpha', 'appload'),
    play('Two', 'Alpha', 'unknown'),
    play('Two', 'Alpha', 'brand-new-reason'),
    // Supplies no start reason: stays in the extended count, not the split.
    play('Three', 'Alpha', undefined),
    play('Three', 'Alpha', '   '),
    play('Three', 'Alpha', undefined, { reason_start: 7 }),
    // The export's own skip flag keeps this event out of the statistics.
    play('Skipped', 'Alpha', 'clickrow', { skipped: true }),
    {
      ts: '2026-01-02T10:00:00Z',
      ms_played: 600000,
      episode_name: 'Episode',
      episode_show_name: 'Show',
      spotify_episode_uri: 'spotify:episode:e',
      reason_start: 'clickrow',
    },
  ]);
  importHistory(db, 'account.json', [
    {
      endTime: '2026-02-01 12:00',
      trackName: 'Basic song',
      artistName: 'Alpha',
      msPlayed: 180000,
    },
  ]);
  const result = starts(db, 'content=all');
  expect(result.selection).toBe(12);
  expect(result.eligible).toBe(11);
  expect(result.supplied).toBe(8);
  expect(result.split).toEqual({
    chosen: 2,
    continued: 1,
    skipped: 2,
    other: 3,
  });
  expect(result.reasons).toEqual([
    { name: 'appload', kind: 'other', count: 1 },
    { name: 'backbtn', kind: 'skipped', count: 1 },
    { name: 'brand-new-reason', kind: 'other', count: 1 },
    { name: 'clickrow', kind: 'chosen', count: 1 },
    { name: 'fwdbtn', kind: 'skipped', count: 1 },
    { name: 'playbtn', kind: 'chosen', count: 1 },
    { name: 'trackdone', kind: 'continued', count: 1 },
    { name: 'unknown', kind: 'other', count: 1 },
  ]);
  expect(result.reasons_more).toEqual({ values: 0, events: 0 });
  expect(result.minimum).toEqual({ songs: 5, artists: 20 });
  expect(JSON.stringify(result)).not.toContain('secret-private-address');
  // Podcast selections have no music events to describe.
  expect(starts(db, 'content=podcast')).toMatchObject({
    selection: 0,
    eligible: 0,
    supplied: 0,
  });
});

test('malformed or non-object raw rows supply nothing and do not break the view', () => {
  const db = memory();
  importHistory(db, 'extended.json', [
    play('One', 'Alpha', 'clickrow'),
    play('Two', 'Alpha', 'trackdone'),
    play('Three', 'Alpha', 'trackdone'),
  ]);
  db.run("UPDATE observations SET raw_json='{not json' WHERE title='Two'");
  db.run("UPDATE observations SET raw_json='[1,2]' WHERE title='Three'");
  const result = starts(db);
  expect(result.eligible).toBe(3);
  expect(result.supplied).toBe(1);
  expect(result.split).toEqual({
    chosen: 1,
    continued: 0,
    skipped: 0,
    other: 0,
  });
});

test('songs and artists need the stated minimum of events with a start reason', () => {
  const db = memory();
  expect(START_MINIMUM).toEqual({ songs: 5, artists: 20 });
  importHistory(db, 'extended.json', [
    // Five starts: listed. Three chosen of five.
    ...many(3, 'Picked', 'Alpha', 'clickrow'),
    ...many(2, 'Picked', 'Alpha', 'trackdone'),
    // Four starts, all chosen: below the minimum even with a row lacking a reason.
    ...many(4, 'Too few', 'Alpha', 'playbtn'),
    play('Too few', 'Alpha', undefined),
    // Mostly continued.
    ...many(1, 'Arrives', 'Alpha', 'clickrow'),
    ...many(8, 'Arrives', 'Alpha', 'trackdone'),
    // Exactly half continued is not "mostly".
    ...many(3, 'Half', 'Beta', 'trackdone'),
    ...many(3, 'Half', 'Beta', 'fwdbtn'),
    // Beta stays under twenty starts; Alpha has exactly twenty.
    ...many(13, 'Padding', 'Beta', 'trackdone'),
    ...many(2, 'Filler', 'Alpha', 'remote'),
  ]);
  const result = starts(db);
  expect(result.songs.tracked).toBe(6);
  expect(result.songs.qualifying).toBe(4);
  expect(
    result.songs.chosen.map((item) => [item.name, item.chosen, item.starts]),
  ).toEqual([
    ['Picked', 3, 5],
    ['Arrives', 1, 9],
  ]);
  expect(
    result.songs.continued.map((item) => [
      item.name,
      item.continued,
      item.starts,
    ]),
  ).toEqual([
    ['Padding', 13, 13],
    ['Arrives', 8, 9],
  ]);
  expect(result.songs.chosen[0]).toEqual({
    key: 'spotify:track:Picked',
    name: 'Picked',
    artist: 'Alpha',
    uri: 'spotify:track:Picked',
    starts: 5,
    chosen: 3,
    continued: 2,
    skipped: 0,
    other: 0,
  });
  expect(result.artists.tracked).toBe(2);
  expect(result.artists.qualifying).toBe(1);
  expect(result.artists.chosen).toEqual([
    {
      key: 'alpha',
      name: 'Alpha',
      artist: 'Alpha',
      uri: null,
      starts: 20,
      chosen: 8,
      continued: 10,
      skipped: 0,
      other: 2,
    },
  ]);
  // Ten of twenty is not more than half.
  expect(result.artists.continued).toEqual([]);
});

test('owner exclusions, artist groups and dashboard filters shape the result', () => {
  const db = memory();
  importHistory(db, 'extended.json', [
    ...many(12, 'Latin', 'Alpha', 'clickrow'),
    ...many(8, 'Kana', 'アルファ', 'trackdone'),
    ...many(6, 'Hidden', 'Gamma', 'clickrow'),
    // 02:00 UTC on 1 February is still 31 January in Buenos Aires.
    play('Late', 'Delta', 'playbtn', { ts: '2026-02-01T02:00:00Z' }),
    play('Short', 'Delta', 'playbtn', {
      ts: '2026-02-01T02:10:00Z',
      ms_played: 1000,
    }),
    play('Next day', 'Delta', 'playbtn', { ts: '2026-02-01T12:00:00Z' }),
  ]);
  const artists = createArtists(db);
  const group = artists.group({
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    name: 'My artist',
    members: ['alpha', 'アルファ'],
  });
  addExclusion(db, { kind: 'artist', key: 'gamma' });
  const result = starts(db);
  expect(result.eligible).toBe(23);
  expect(result.split).toMatchObject({ chosen: 15, continued: 8 });
  expect(result.songs.chosen.map((item) => item.name)).toEqual(['Latin']);
  expect(result.artists.chosen).toEqual([
    {
      key: group.key,
      name: 'My artist',
      artist: 'My artist',
      uri: null,
      starts: 20,
      chosen: 12,
      continued: 8,
      skipped: 0,
      other: 0,
    },
  ]);
  const day = starts(
    db,
    'timezone=America/Argentina/Buenos_Aires&range=custom&from=2026-01-31&to=2026-01-31&minimum_ms=30000',
  );
  expect(day.eligible).toBe(1);
  expect(day.reasons).toEqual([{ name: 'playbtn', kind: 'chosen', count: 1 }]);
});

test('an index over its memory bound is read again for every calculation with the same result', () => {
  const db = memory();
  importHistory(db, 'extended.json', [
    ...many(6, 'Picked', 'Alpha', 'clickrow'),
    ...many(7, 'Arrives', 'Alpha', 'trackdone'),
  ]);
  const analytics = createAnalytics(db);
  const roomy = createContextIndex(db);
  const tight = createContextIndex(db, 1);
  const expected = createContextStarts(analytics, roomy)(filters());
  expect(expected.supplied).toBe(13);
  expect(roomy.retained()).toBe(true);
  const bounded = createContextStarts(analytics, tight);
  expect(bounded(filters())).toEqual(expected);
  expect(tight.retained()).toBe(false);
  // Nothing was kept, so a later calculation still sees new events.
  importHistory(db, 'more.json', [play('Picked', 'Alpha', 'clickrow')]);
  expect(bounded(filters()).supplied).toBe(14);
  expect(createContextStarts(analytics, roomy)(filters()).supplied).toBe(14);
});

test('the starts view is a validated, cached variant of the context endpoint', async () => {
  const db = memory();
  importHistory(db, 'extended.json', [
    ...many(5, 'Picked', 'Alpha', 'clickrow'),
    play('Other', 'Alpha', undefined, { platform: 'Linux' }),
  ]);
  const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
  const get = (query: string) =>
    app.handle(
      new Request('http://127.0.0.1:3005/api/explore/context' + query),
    );
  try {
    const cold = await get('?view=starts');
    expect(cold.status).toBe(200);
    const body = await cold.json();
    expect(body.split.chosen).toBe(5);
    expect(body.songs.chosen[0].name).toBe('Picked');
    const warm = await get('?view=starts&timezone=UTC');
    expect(warm.headers.get('X-Analytics-Cache')).toBe('hit');
    expect(await warm.json()).toEqual(body);
    // The default view keeps its shape.
    const fields = await (await get('')).json();
    expect(fields.eligible).toBe(6);
    expect(fields.fields.platform.values).toEqual([
      { name: 'Linux', count: 1 },
    ]);
    const invalid = await get('?view=raw');
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).error).toBe('Invalid context view.');
  } finally {
    app.close();
  }
});

test('rare unexpected values are summed, never dropped, and classified values always stay listed', () => {
  const db = memory();
  importHistory(db, 'extended.json', [
    ...Array.from({ length: 60 }, (_, i) =>
      many(2, 'Odd', 'Alpha', 'odd-' + String(i).padStart(2, '0')),
    ).flat(),
    play('Odd', 'Alpha', 'clickrow'),
  ]);
  const result = starts(db);
  expect(result.supplied).toBe(121);
  expect(result.split).toEqual({
    chosen: 1,
    continued: 0,
    skipped: 0,
    other: 120,
  });
  expect(result.reasons).toHaveLength(51);
  expect(result.reasons.at(-1)).toEqual({
    name: 'clickrow',
    kind: 'chosen',
    count: 1,
  });
  expect(result.reasons_more).toEqual({ values: 10, events: 20 });
  expect(
    result.reasons.reduce((sum, reason) => sum + reason.count, 0) +
      result.reasons_more.events,
  ).toBe(result.supplied);
});

test('each list shows at most ten entries and still reports how many qualify', () => {
  const db = memory();
  importHistory(
    db,
    'extended.json',
    Array.from({ length: 12 }, (_, i) =>
      many(5 + i, 'Song ' + String(i).padStart(2, '0'), 'Alpha', 'clickrow'),
    ).flat(),
  );
  const result = starts(db);
  expect(result.songs.qualifying).toBe(12);
  expect(result.songs.chosen).toHaveLength(10);
  expect(result.songs.chosen[0]).toMatchObject({ name: 'Song 11', chosen: 16 });
  expect(result.songs.chosen.at(-1)).toMatchObject({ name: 'Song 02' });
});

test('out-of-order streaming rows break equal-timestamp ties by smallest id for songs and artists', () => {
  const db = memory();
  const tiedTs = '2026-01-01T00:00:00.000Z';
  const sharedUri = 'spotify:track:tied-song';
  importHistory(db, 'extended.json', [
    play('Song Variant A', 'Alpha', 'clickrow', {
      ts: tiedTs,
      ms_played: 120000,
      spotify_track_uri: sharedUri,
    }),
    play('Song Variant B', 'ALPHA', 'clickrow', {
      ts: tiedTs,
      ms_played: 121000,
      spotify_track_uri: sharedUri,
    }),
    ...Array.from({ length: 18 }, (_, i) =>
      play('Song Later', 'aLpHa', 'clickrow', {
        ts: new Date(Date.UTC(2026, 0, 1, 1, i + 1)).toISOString(),
        spotify_track_uri: sharedUri,
      }),
    ),
  ]);

  const analytics = createAnalytics(db);
  const rows = analytics.exploreData(filters()).rows;
  expect(rows).toHaveLength(20);
  const [first, second] = rows;
  expect(first.occurred_at).toBe(second.occurred_at);
  expect(first.id < second.id).toBe(true);
  expect(first.title).not.toBe(second.title);
  expect(first.artist).not.toBe(second.artist);

  const roomy = createContextIndex(db);
  const ordered = createContextStarts(analytics, roomy)(filters());

  const base = createContextIndex(db, 1);
  const reorderedIndex = (
    order: (
      entries: { row: (typeof rows)[number]; labels: string[] }[],
    ) => { row: (typeof rows)[number]; labels: string[] }[],
  ): typeof base => ({
    ...base,
    prepare: () => undefined,
    streamFiltered(filteredRows, visit) {
      const collected: { row: (typeof rows)[number]; labels: string[] }[] = [];
      base.streamFiltered(filteredRows, (row, labels) => {
        collected.push({ row, labels: [...labels] });
      });
      for (const entry of order(collected)) {
        visit(entry.row, entry.labels);
      }
    },
  });

  // Reverse order delivers later timestamps first, then the larger id, then the smaller id.
  const reversed = createContextStarts(
    analytics,
    reorderedIndex((entries) => [...entries].reverse()),
  )(filters());
  expect(reversed).toEqual(ordered);
  expect(reversed.songs.chosen[0]).toMatchObject({
    key: sharedUri,
    name: first.title,
    artist: first.artist,
    uri: sharedUri,
    starts: 20,
    chosen: 20,
  });
  expect(reversed.artists.chosen[0]).toMatchObject({
    key: 'alpha',
    name: first.artist,
    artist: first.artist,
    uri: null,
    starts: 20,
    chosen: 20,
  });

  // Deliver later rows first, then smaller id, then larger id: larger id must not overwrite.
  const smallerBeforeLarger = createContextStarts(
    analytics,
    reorderedIndex((entries) => [...entries.slice(2), entries[0], entries[1]]),
  )(filters());
  expect(smallerBeforeLarger).toEqual(ordered);
});
