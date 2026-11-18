import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import { recordedSpan } from '../../src/server/analytics/span';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import { createApp } from '../../src/server/http';

const base = 'http://127.0.0.1:3005';
const event = (ts: string, title = 'Song') => ({
  ts,
  ms_played: 120000,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: 'Alpha',
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: 'spotify:track:' + title,
  skipped: false,
});
function archive(now = Date.UTC(2026, 10, 18, 12)) {
  const db = openDatabase(':memory:');
  const service = createAnalyticsService(db, { now: () => now });
  const app = createApp(db, { publicUrl: base, analyticsService: service });
  const revision = async (timezone = 'UTC', selection = '') =>
    (
      await app.handle(
        new Request(
          `${base}/api/analytics/revision?timezone=${encodeURIComponent(timezone)}${selection}`,
        ),
      )
    ).json();
  return {
    db,
    revision,
    close() {
      app.close();
      db.close();
    },
  };
}

test('the revision poll reports no recorded span for an empty archive', async () => {
  const { revision, close } = archive();
  try {
    expect(await revision()).toMatchObject({
      day: '2026-11-18',
      first_day: null,
      last_day: null,
    });
  } finally {
    close();
  }
});

test('the recorded span is the first and last local day in the selected timezone', async () => {
  const { db, revision, close } = archive();
  try {
    importHistory(db, 'a.json', [
      event('2023-12-31T23:30:00Z', 'Middle'),
      event('2019-01-01T02:00:00Z', 'First'),
      event('2026-01-01T00:30:00Z', 'Last'),
    ]);
    expect(await revision()).toMatchObject({
      first_day: '2019-01-01',
      last_day: '2026-01-01',
    });
    // The same instants fall in other calendar years west and east of UTC.
    expect(await revision('America/Los_Angeles')).toMatchObject({
      first_day: '2018-12-31',
      last_day: '2025-12-31',
    });
    expect(await revision('Asia/Tokyo')).toMatchObject({
      day: '2026-11-18',
      first_day: '2019-01-01',
      last_day: '2026-01-01',
    });
    // The span ignores the period, content and minimum-duration selection.
    expect(
      await revision('UTC', '&range=28d&content=podcast&minimum_ms=30000'),
    ).toMatchObject({ first_day: '2019-01-01', last_day: '2026-01-01' });
  } finally {
    close();
  }
});

test('the recorded span follows new imports and skips reconciled-away records', async () => {
  const { db, revision, close } = archive();
  try {
    importHistory(db, 'a.json', [
      event('2021-05-05T10:00:00Z', 'Kept'),
      event('2024-08-08T10:00:00Z', 'Later'),
    ]);
    expect(recordedSpan(db)).toEqual({
      first: Date.parse('2021-05-05T10:00:00Z'),
      last: Date.parse('2024-08-08T10:00:00Z'),
    });
    importHistory(db, 'b.json', [event('2016-02-02T10:00:00Z', 'Older')]);
    expect(await revision()).toMatchObject({
      first_day: '2016-02-02',
      last_day: '2024-08-08',
    });
    // Records waiting for reconciliation are not counted anywhere else either.
    db.run(
      `INSERT INTO reconciliation (observation_id,status,reason)
       SELECT id,'review','test' FROM observations WHERE title IN ('Older','Later')`,
    );
    expect(await revision()).toMatchObject({
      first_day: '2021-05-05',
      last_day: '2021-05-05',
    });
  } finally {
    close();
  }
});

test('an invalid timezone is rejected instead of guessing a span', async () => {
  const { revision, close } = archive();
  try {
    expect(await revision('Mars/Olympus')).toEqual({
      error: 'Invalid timezone.',
    });
  } finally {
    close();
  }
});
