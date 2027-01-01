import { afterEach, expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createApp } from '../../src/server/http';
import {
  deleteEraName,
  saveEraName,
} from '../../src/server/listening-stories-eras';
import { closeDatabases, memory } from './fixtures/database';

afterEach(closeDatabases);

const base = 'http://127.0.0.1:3005';
const get = (app: ReturnType<typeof createApp>, path: string) =>
  app.handle(new Request(base + path));

test('era names are listed on their own, in month order, without the story calculation', async () => {
  const db = memory();
  const app = createApp(db, { publicUrl: base });
  const empty = await get(app, '/api/listening-era-names');
  expect(empty.status).toBe(200);
  expect(await empty.json()).toEqual({ era_names: [] });
  saveEraName(db, { month: '2025-03', name: '  Spring discoveries ' });
  saveEraName(db, { month: '2024-11', name: 'Post-rock winter' });
  const listed = await (await get(app, '/api/listening-era-names')).json();
  expect(
    listed.era_names.map((era: { month: string; name: string }) => [
      era.month,
      era.name,
    ]),
  ).toEqual([
    ['2024-11', 'Post-rock winter'],
    ['2025-03', 'Spring discoveries'],
  ]);
  // Only the names: no months, media or other story fields ride along.
  expect(Object.keys(listed)).toEqual(['era_names']);
  expect(Object.keys(listed.era_names[0]).sort()).toEqual([
    'month',
    'name',
    'updated_at',
  ]);
  deleteEraName(db, '2024-11');
  expect(
    (await (await get(app, '/api/listening-era-names')).json()).era_names,
  ).toHaveLength(1);
});

test('listing era names needs the archive session like every other route', async () => {
  const db = openDatabase(':memory:');
  try {
    saveEraName(db, { month: '2025-03', name: 'Private name' });
    const app = createApp(db, { publicUrl: base, password: 'secret' });
    const refused = await get(app, '/api/listening-era-names');
    expect(refused.status).toBe(401);
    expect(await refused.text()).not.toContain('Private name');
    expect((await get(app, '/api/chapters')).status).toBe(401);
  } finally {
    db.close();
  }
});

test('era names update cleanly in an isolated shared-fixture archive', async () => {
  const db = memory();
  const app = createApp(db, { publicUrl: base });
  saveEraName(db, { month: '2025-05', name: 'Initial label' });
  saveEraName(db, { month: '2025-05', name: '  Updated label  ' });
  const res = await get(app, '/api/listening-era-names');
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(
    body.era_names.map((era: { month: string; name: string }) => [
      era.month,
      era.name,
    ]),
  ).toEqual([['2025-05', 'Updated label']]);
});
