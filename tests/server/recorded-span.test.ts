import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import { recordedSpan } from '../../src/server/analytics/span';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import { createApp } from '../../src/server/http';
import { event } from './fixtures/database';

const base = 'http://127.0.0.1:3005';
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
      first: null,
      last: null,
      review: 0,
      rejected: 0,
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
      first: '2019-01-01T02:00:00.000Z',
      last: '2026-01-01T00:30:00.000Z',
      review: 0,
      rejected: 0,
    });
    // The same instants fall in other calendar years west and east of UTC,
    // while first/last stay exact UTC ISO timestamps for the coverage banner.
    expect(await revision('America/Los_Angeles')).toMatchObject({
      first_day: '2018-12-31',
      last_day: '2025-12-31',
      first: '2019-01-01T02:00:00.000Z',
      last: '2026-01-01T00:30:00.000Z',
    });
    expect(await revision('Asia/Tokyo')).toMatchObject({
      day: '2026-11-18',
      first_day: '2019-01-01',
      last_day: '2026-01-01',
      first: '2019-01-01T02:00:00.000Z',
      last: '2026-01-01T00:30:00.000Z',
    });
    // The span ignores the period, content and minimum-duration selection.
    expect(
      await revision('UTC', '&range=28d&content=podcast&minimum_ms=30000'),
    ).toMatchObject({
      first_day: '2019-01-01',
      last_day: '2026-01-01',
      first: '2019-01-01T02:00:00.000Z',
      last: '2026-01-01T00:30:00.000Z',
    });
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
      first: '2016-02-02T10:00:00.000Z',
      last: '2024-08-08T10:00:00.000Z',
      review: 0,
      rejected: 0,
    });
    // Records waiting for reconciliation are not counted anywhere else either,
    // and review/rejected counts are reported via indexed lookups.
    db.run(
      `INSERT INTO reconciliation (observation_id,status,reason)
       SELECT id,'review','test' FROM observations WHERE title IN ('Older','Later')`,
    );
    const importId = db
      .query<{ id: string }, []>('SELECT id FROM imports LIMIT 1')
      .get()!.id;
    db.run(
      `INSERT INTO rejected_records (import_id, row_number, reason, raw_json)
       VALUES (?, 99, 'missing timestamp', '{}')`,
      [importId],
    );
    expect(await revision()).toMatchObject({
      first_day: '2021-05-05',
      last_day: '2021-05-05',
      first: '2021-05-05T10:00:00.000Z',
      last: '2021-05-05T10:00:00.000Z',
      review: 2,
      rejected: 1,
    });
    const plan = db
      .query<{ detail: string }, []>(
        `EXPLAIN QUERY PLAN SELECT
          (SELECT COUNT(*) FROM reconciliation WHERE status = 'review') AS review,
          (SELECT COUNT(*) FROM rejected_records) AS rejected`,
      )
      .all()
      .map((row) => row.detail)
      .join(' | ');
    expect(plan).toContain('COVERING INDEX reconciliation_status');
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
