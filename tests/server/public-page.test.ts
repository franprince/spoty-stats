import { afterEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, writeState } from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import { mergeCatalog } from '../../src/server/catalog';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import { createCalculator } from '../../src/server/analytics-cache/calculator';
import { createPublicPage } from '../../src/server/public-page';
import {
  shareCardId,
  type RenderedShareCard,
} from '../../src/server/public-page/card';
import { createPublicStore } from '../../src/server/public-page/store';
import { addExclusion } from '../../src/server/exclusions';
import { saveChapter } from '../../src/server/chapters';
import { createExports } from '../../src/server/exporter';
import type { PublicHomeBootstrap } from '../../src/shared/public-page';
import type { ShareCardData } from '../../src/shared/share-card';

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const listen = (ts: string, name = 'Song') => ({
  ts,
  ms_played: 60000,
  master_metadata_track_name: name,
  master_metadata_album_artist_name: 'Test Artist',
  master_metadata_album_album_name: 'Album',
});
const DAY1 = Date.parse('2026-01-01T12:00:00Z');
const DAY2 = Date.parse('2026-01-02T12:00:00Z');
const template = (initial: PublicHomeBootstrap, head = '') =>
  '<head>' +
  head +
  '</head><p>' +
  initial.timeline.summary.events +
  '</p><script id="public-home" type="application/json">' +
  JSON.stringify(initial).replaceAll('<', '\\u003c') +
  '</script>';

async function fixture(
  options: {
    file?: boolean;
    busy?: boolean;
    build?: string;
    cardFingerprint?: string;
    empty?: boolean;
    card?: (data: ShareCardData) => Promise<Uint8Array | RenderedShareCard>;
  } = {},
) {
  const directory = mkdtempSync(join(tmpdir(), 'spotystats-public-test-'));
  cleanups.push(() => rmSync(directory, { recursive: true, force: true }));
  const path = options.file ? join(directory, 'archive.db') : ':memory:';
  const db = openDatabase(path);
  let closed = false;
  const closeDb = () => {
    if (!closed) db.close();
    closed = true;
  };
  cleanups.push(closeDb);
  if (!options.empty)
    importHistory(db, 'one.json', [listen('2026-01-01T00:30:00Z')]);
  const calculate = createCalculator(db);
  const state = {
    now: DAY1,
    calculations: 0,
    fail: false,
    gate: null as Promise<void> | null,
    busy: options.busy ?? false,
    execute: null as null | ((...args: never[]) => never),
  };
  const analytics = createAnalyticsService(db, {
    now: () => state.now,
    execute: async (request, now) => {
      if (state.execute) return state.execute();
      state.calculations++;
      await state.gate;
      if (state.fail) throw new Error('calculation failed');
      return calculate(request, now);
    },
  });
  cleanups.push(() => analytics.close?.());
  const publicDirectory = join(directory, 'public-page');
  const create = (
    build = options.build ?? 'build-1',
    cardFingerprint = options.cardFingerprint ?? 'card-design-1',
  ) =>
    createPublicPage(db, {
      directory: publicDirectory,
      analytics,
      rendering: { template, build, card: options.card, cardFingerprint },
      origin: 'https://share.test',
      timezone: () => 'UTC',
      hosts: () => true,
      busy: () => state.busy,
      now: () => state.now,
    });
  const page = await create();
  const visit = (path: string, headers: HeadersInit = {}) => {
    const url = new URL(path, 'http://share.test');
    return page.handle(new Request(url, { headers }), url);
  };
  const tokenOf = () => page.state().path!.slice('/share/'.length);
  return {
    db,
    directory,
    publicDirectory,
    path,
    state,
    page,
    create,
    visit,
    tokenOf,
    analytics,
    closeDb,
  };
}

function embedded(html: string) {
  return JSON.parse(
    html.match(
      /<script id="public-home" type="application\/json">(.+)<\/script>/,
    )![1],
  );
}
function keysAtAnyDepth(value: unknown, found = new Set<string>()) {
  if (Array.isArray(value))
    value.forEach((item) => keysAtAnyDepth(item, found));
  else if (value && typeof value === 'object')
    for (const [key, item] of Object.entries(value)) {
      found.add(key);
      keysAtAnyDepth(item, found);
    }
  return found;
}

test('switching on creates a 22-character token, builds once and serves the page', async () => {
  const f = await fixture();
  const state = await f.page.setEnabled(true);
  expect(state.enabled).toBe(true);
  expect(state.path).toMatch(/^\/share\/[A-Za-z0-9_-]{22}$/);
  expect(state.built_at).not.toBeNull();
  expect(f.state.calculations).toBe(1);
  const response = f.visit(state.path!);
  expect(response?.status).toBe(200);
  expect(await response!.text()).toContain('<p>1</p>');
  expect(f.visit('/share/' + 'x'.repeat(22))?.status).toBe(404);
  expect(f.visit('/other')).toBeNull();
});

test('a visit calculates nothing and reads nothing', async () => {
  const f = await fixture();
  const { path } = await f.page.setEnabled(true);
  f.state.execute = () => {
    throw new Error('must not calculate');
  };
  f.closeDb();
  const response = f.visit(path!);
  expect(response?.status).toBe(200);
  expect(await response!.text()).toContain('<p>1</p>');
  expect(f.state.calculations).toBe(1);
});

test('the embedded data has no session, preferences, passkeys or revision key', async () => {
  const f = await fixture();
  writeState(
    f.db,
    'presentation_v1',
    JSON.stringify({ theme: 'dark', timezone: 'UTC' }),
  );
  const { path } = await f.page.setEnabled(true);
  const data = embedded(await f.visit(path!)!.text());
  const keys = keysAtAnyDepth(data);
  for (const forbidden of ['session', 'preferences', 'passkeys', 'revision'])
    expect(keys.has(forbidden)).toBe(false);
});

test('chapter titles and notes never appear', async () => {
  const f = await fixture();
  saveChapter(f.db, {
    title: 'Private chapter',
    note: 'Private note',
    from_day: '2026-01-01',
    to_day: '2026-02-01',
  });
  const { path } = await f.page.setEnabled(true);
  const html = await f.visit(path!)!.text();
  expect(html).not.toContain('Private chapter');
  expect(html).not.toContain('Private note');
});

test('only frames of artists on Home are included', async () => {
  const f = await fixture();
  const answer = await f.analytics.handle(
    new Request('http://x.test/api/home-timeline?timezone=UTC'),
    new URL('http://x.test/api/home-timeline?timezone=UTC'),
  );
  const leader = (await answer.json()).summary.leaders[0].key as string;
  const frame = {
    style: 'Sleeve',
    mat: 'Ink',
    size: 24,
    pad: 4,
    source: 'Catalog',
  };
  const finish = { style: 'Gallery', mat: 'Ivory', size: 24, pad: 4 };
  writeState(
    f.db,
    'presentation_v1',
    JSON.stringify({
      timezone: 'UTC',
      defaultFrame: finish,
      frames: { ['artist:' + leader]: frame, 'artist:unrelated': frame },
    }),
  );
  const { path } = await f.page.setEnabled(true);
  const data = embedded(await f.visit(path!)!.text());
  expect(Object.keys(data.frames.frames)).toEqual(['artist:' + leader]);
  expect(data.frames.defaultFrame).toEqual(finish);
});

test('an archive change during the day does not rebuild; a new local day does', async () => {
  const f = await fixture();
  const { path } = await f.page.setEnabled(true);
  expect(f.state.calculations).toBe(1);
  importHistory(f.db, 'two.json', [listen('2026-01-01T09:00:00Z', 'Two')]);
  await f.page.refresh();
  expect(f.state.calculations).toBe(1);
  expect(await f.visit(path!)!.text()).toContain('<p>1</p>');
  f.state.now = DAY2;
  await f.page.refresh();
  expect(f.state.calculations).toBe(2);
  expect(await f.visit(path!)!.text()).toContain('<p>2</p>');
});

test('a busy server postpones the build and keeps the old copy', async () => {
  const f = await fixture();
  const { path } = await f.page.setEnabled(true);
  f.state.busy = true;
  f.state.now = DAY2;
  importHistory(f.db, 'two.json', [listen('2026-01-01T09:00:00Z', 'Two')]);
  await f.page.refresh();
  expect(f.state.calculations).toBe(1);
  expect(await f.visit(path!)!.text()).toContain('<p>1</p>');
  f.state.busy = false;
  await f.page.refresh();
  expect(f.state.calculations).toBe(2);
  expect(await f.visit(path!)!.text()).toContain('<p>2</p>');
});

test('a failed build keeps the old copy and retries after 60 seconds', async () => {
  const f = await fixture();
  const { path } = await f.page.setEnabled(true);
  f.state.now = DAY2;
  importHistory(f.db, 'two.json', [listen('2026-01-01T09:00:00Z', 'Two')]);
  f.state.fail = true;
  await f.page.refresh();
  expect(f.state.calculations).toBe(2);
  expect(await f.visit(path!)!.text()).toContain('<p>1</p>');
  f.state.fail = false;
  f.state.now += 30000;
  await f.page.refresh();
  expect(f.state.calculations).toBe(2);
  f.state.now += 30000;
  await f.page.refresh();
  expect(f.state.calculations).toBe(3);
  expect(await f.visit(path!)!.text()).toContain('<p>2</p>');
});

test("a new store on the same directory serves today's copy without calculating", async () => {
  const f = await fixture();
  const { path } = await f.page.setEnabled(true);
  const again = await f.create();
  const url = new URL(path!, 'http://share.test');
  const response = again.handle(new Request(url), url);
  expect(response?.status).toBe(200);
  expect(await response!.text()).toContain('<p>1</p>');
  await again.refresh();
  expect(f.state.calculations).toBe(1);
});

test('a copy from another build is not served and is rebuilt on refresh', async () => {
  const f = await fixture();
  const { path } = await f.page.setEnabled(true);
  const other = await f.create('build-2');
  const url = new URL(path!, 'http://share.test');
  expect(other.handle(new Request(url), url)?.status).toBe(404);
  await other.refresh();
  expect(other.handle(new Request(url), url)?.status).toBe(200);
  expect((await createPublicStore(f.publicDirectory).readCopy())?.build).toBe(
    'build-2',
  );
});

test('replaceLink makes the old path 404 and the new one 200 without rebuilding', async () => {
  const f = await fixture();
  const first = await f.page.setEnabled(true);
  const next = await f.page.replaceLink();
  expect(next.path).not.toBe(first.path);
  expect(f.visit(first.path!)?.status).toBe(404);
  expect(f.visit(next.path!)?.status).toBe(200);
  expect(f.state.calculations).toBe(1);
  const reloaded = await f.create();
  expect(reloaded.state().path).toBe(next.path);
});

test('switching off answers 404; switching on again keeps the same token and rebuilds', async () => {
  const f = await fixture();
  const on = await f.page.setEnabled(true);
  const firstBuilt = on.built_at!;
  const off = await f.page.setEnabled(false);
  expect(off.enabled).toBe(false);
  expect(off.path).toBeNull();
  expect(f.visit(on.path!)?.status).toBe(404);
  f.state.now += 60000;
  importHistory(f.db, 'two.json', [listen('2026-01-01T09:00:00Z', 'Two')]);
  const again = await f.page.setEnabled(true);
  expect(again.path).toBe(on.path);
  expect(f.visit(on.path!)?.status).toBe(200);
  expect(f.state.calculations).toBe(2);
  expect(Date.parse(again.built_at!)).toBeGreaterThan(Date.parse(firstBuilt));
});

test('switching on again the same day rebuilds the copy', async () => {
  const f = await fixture();
  const { path } = await f.page.setEnabled(true);
  await f.page.setEnabled(false);
  importHistory(f.db, 'two.json', [listen('2026-01-01T09:00:00Z', 'Two')]);
  await f.page.setEnabled(true);
  expect(await f.visit(path!)!.text()).toContain('<p>2</p>');
});

test('switching on while the server is busy leaves the page on and the next refresh builds it', async () => {
  const f = await fixture();
  f.state.busy = true;
  const state = await f.page.setEnabled(true);
  expect(state.enabled).toBe(true);
  expect(state.built_at).toBeNull();
  expect(f.state.calculations).toBe(0);
  expect(f.visit(state.path!)?.status).toBe(404);
  f.state.busy = false;
  await f.page.refresh();
  expect(f.page.state().built_at).not.toBeNull();
  expect(f.visit(state.path!)?.status).toBe(200);
});

test('an empty archive builds nothing and reports empty', async () => {
  const f = await fixture({ empty: true });
  const state = await f.page.setEnabled(true);
  expect(state.enabled).toBe(true);
  expect(state.empty).toBe(true);
  expect(state.built_at).toBeNull();
  expect(f.visit(state.path!)?.status).toBe(404);
  expect(await createPublicStore(f.publicDirectory).readCopy()).toBeNull();
});

test('without rendering, state is unavailable and setEnabled rejects', async () => {
  const f = await fixture();
  const page = await createPublicPage(f.db, {
    directory: f.publicDirectory,
    analytics: f.analytics,
    origin: 'https://share.test',
    timezone: () => 'UTC',
    hosts: () => true,
    busy: () => false,
  });
  expect(page.state().available).toBe(false);
  await expect(page.setEnabled(true)).rejects.toThrow();
  expect(page.state().enabled).toBe(false);
});

test('an archive export contains neither the token nor the setting', async () => {
  const f = await fixture({ file: true });
  const { path } = await f.page.setEnabled(true);
  const token = path!.slice('/share/'.length);
  const exports = await createExports(f.db, f.path);
  cleanups.push(() => exports.close());
  const prepared = await exports.prepare({});
  const text = await (await exports.download(prepared.id)).text();
  expect(text).not.toContain(token);
  expect(text).not.toContain('public-page');
  expect(text).not.toContain('setting.json');
});

test('overlapping switch-off and replace-link leave the page off', async () => {
  const f = await fixture();
  const on = await f.page.setEnabled(true);
  await Promise.all([f.page.setEnabled(false), f.page.replaceLink()]);
  const state = f.page.state();
  expect(state.enabled).toBe(false);
  expect(f.visit(on.path!)?.status).toBe(404);
  const token = (await f.create()).state();
  expect(token.enabled).toBe(false);
  const stored = await createPublicStore(f.publicDirectory).readSetting();
  expect(stored.enabled).toBe(false);
  expect(stored.token).not.toBe(on.path!.slice('/share/'.length));
  expect(f.visit('/share/' + stored.token)?.status).toBe(404);
});

test('two overlapping first switch-ons mint one token', async () => {
  const f = await fixture();
  const [a, b] = await Promise.all([
    f.page.setEnabled(true),
    f.page.setEnabled(true),
  ]);
  expect(a.path).toBe(b.path);
  expect(f.visit(a.path!)?.status).toBe(200);
  expect(f.state.calculations).toBe(1);
});

test('an archive that becomes empty stops serving the old copy', async () => {
  const f = await fixture();
  const { path } = await f.page.setEnabled(true);
  const answer = await f.analytics.handle(
    new Request('http://x.test/api/home-timeline?timezone=UTC'),
    new URL('http://x.test/api/home-timeline?timezone=UTC'),
  );
  const leader = (await answer.json()).summary.leaders[0].key as string;
  addExclusion(f.db, { kind: 'artist', key: leader });
  f.state.now = DAY2;
  await f.page.refresh();
  expect(f.page.state().empty).toBe(true);
  expect(f.page.state().built_at).toBeNull();
  expect(f.visit(path!)?.status).toBe(404);
  expect(await createPublicStore(f.publicDirectory).readCopy()).toBeNull();
});

test('only the known timeline fields are embedded', async () => {
  const f = await fixture();
  const { path } = await f.page.setEnabled(true);
  const data = embedded(await f.visit(path!)!.text());
  expect(Object.keys(data).sort()).toEqual([
    'built_at',
    'frames',
    'timeline',
    'timezone',
  ]);
  expect(Object.keys(data.timeline).sort()).toEqual([
    'from',
    'media',
    'months',
    'period',
    'summary',
    'to',
    'truncated',
  ]);
});

test('switching off during a build leaves the page off and serves 404', async () => {
  const f = await fixture();
  const gate = Promise.withResolvers<void>();
  f.state.gate = gate.promise;
  const switching = f.page.setEnabled(true);
  await Bun.sleep(10);
  const path = f.page.state().path!;
  await f.page.setEnabled(false);
  gate.resolve();
  await switching;
  expect(f.page.state().enabled).toBe(false);
  expect(f.visit(path)?.status).toBe(404);
});

test('replacing the link during a build serves the new path once built', async () => {
  const f = await fixture();
  const gate = Promise.withResolvers<void>();
  f.state.gate = gate.promise;
  const switching = f.page.setEnabled(true);
  await Bun.sleep(10);
  const old = f.page.state().path!;
  const replaced = await f.page.replaceLink();
  gate.resolve();
  await switching;
  expect(f.visit(old)?.status).toBe(404);
  expect(f.visit(replaced.path!)?.status).toBe(200);
});

const JPEG = (mark: number) => new Uint8Array([0xff, 0xd8, 0xff, mark]);
const metas = (html: string, key: string) =>
  [...html.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]*)"/g)]
    .filter((match) => match[1] === key)
    .map((match) => match[2]!);

test('the copy carries one of each preview tag and an absolute card address that is served', async () => {
  const seen: ShareCardData[] = [];
  const f = await fixture({
    card: async (data) => {
      seen.push(data);
      return JPEG(1);
    },
  });
  await f.page.setEnabled(true);
  const html = await f.visit(`/share/${f.tokenOf()}`)!.text();
  for (const key of [
    'description',
    'og:type',
    'og:site_name',
    'og:title',
    'og:description',
    'og:image',
    'og:image:type',
    'og:image:width',
    'og:image:height',
    'og:image:alt',
    'twitter:card',
    'twitter:title',
    'twitter:description',
    'twitter:image',
    'twitter:image:alt',
  ])
    expect([key, metas(html, key).length]).toEqual([key, 1]);
  expect(metas(html, 'twitter:card')).toEqual(['summary_large_image']);
  expect(metas(html, 'og:title')).toEqual(['1 listen since 2026']);
  expect(metas(html, 'og:description')[0]).toStartWith(
    'Most played: Test Artist.',
  );
  const image = metas(html, 'og:image')[0]!;
  expect(image).toMatch(
    /^https:\/\/share\.test\/share\/card\/[a-f0-9]{32}\.jpg$/,
  );
  expect(metas(html, 'twitter:image')).toEqual([image]);
  expect(html).not.toContain(f.tokenOf());
  expect(html).not.toContain('og:url');
  expect(html).not.toContain('rel="canonical"');
  expect(seen).toEqual([
    {
      hours: 0,
      events: 1,
      months: 1,
      since: '2026',
      leaders: [{ name: 'Test Artist', image: null }],
    },
  ]);
  const picture = f.visit(new URL(image).pathname)!;
  expect(picture.status).toBe(200);
  expect(new Uint8Array(await picture.arrayBuffer())).toEqual(JPEG(1));
  await f.page.setEnabled(false);
  expect(f.visit(new URL(image).pathname)!.status).toBe(404);
});

test('replacing the link keeps the card address and renders nothing', async () => {
  let renders = 0;
  const f = await fixture({
    card: async () => {
      renders++;
      return JPEG(1);
    },
  });
  await f.page.setEnabled(true);
  const before = await f.visit(`/share/${f.tokenOf()}`)!.text();
  await f.page.replaceLink();
  const after = await f.visit(`/share/${f.tokenOf()}`)!.text();
  expect(metas(after, 'og:image')).toEqual(metas(before, 'og:image'));
  expect(renders).toBe(1);
});

test('a failed render keeps the previous card; with none the page is built without a picture', async () => {
  let fail = true;
  let renders = 0;
  const f = await fixture({
    card: async () => {
      renders++;
      if (fail) throw new Error('no browser');
      return JPEG(renders);
    },
  });
  await f.page.setEnabled(true);
  const bare = await f.visit(`/share/${f.tokenOf()}`)!.text();
  expect(metas(bare, 'twitter:card')).toEqual(['summary']);
  expect(metas(bare, 'og:image')).toEqual([]);
  expect(metas(bare, 'og:title').length).toBe(1);

  fail = false;
  f.state.now = DAY2;
  await f.page.refresh();
  const first = metas(
    await f.visit(`/share/${f.tokenOf()}`)!.text(),
    'og:image',
  );
  expect(first.length).toBe(1);

  // Content changes while rendering fails: updated HTML still publishes with the prior card.
  fail = true;
  importHistory(f.db, 'two.json', [listen('2026-01-02T09:00:00Z', 'Two')]);
  f.state.now = DAY2 + 86400000;
  await f.page.refresh();
  const html = await f.visit(`/share/${f.tokenOf()}`)!.text();
  expect(html).toContain('<p>2</p>');
  expect(metas(html, 'og:image')).toEqual(first);
  const picture = f.visit(new URL(first[0]!).pathname)!;
  expect(new Uint8Array(await picture.arrayBuffer())).toEqual(JPEG(2));
  expect(renders).toBe(3);

  // Once rendering recovers, the next rebuild renders the updated card.
  fail = false;
  await f.page.rebuild();
  const recovered = metas(
    await f.visit(`/share/${f.tokenOf()}`)!.text(),
    'og:image',
  );
  expect(recovered.length).toBe(1);
  expect(recovered).not.toEqual(first);
  expect(renders).toBe(4);
});

test('a failed render retires the rollover card before the active card so only the active card stays available', async () => {
  let fail = false;
  let renders = 0;
  const f = await fixture({
    card: async () => {
      renders++;
      if (fail) throw new Error('no browser');
      return JPEG(renders);
    },
  });
  await f.page.setEnabled(true);
  const image = async () =>
    new URL(
      metas(await f.visit(`/share/${f.tokenOf()}`)!.text(), 'og:image')[0]!,
    ).pathname;

  const first = await image();
  expect(renders).toBe(1);

  // Generate a second distinct card so both active (second) and rollover (first) are served.
  importHistory(f.db, 'two.json', [listen('2026-01-01T09:00:00Z', 'Two')]);
  await f.page.rebuild();
  const second = await image();
  expect(renders).toBe(2);
  expect(second).not.toBe(first);
  expect(new Uint8Array(await f.visit(first)!.arrayBuffer())).toEqual(JPEG(1));
  expect(new Uint8Array(await f.visit(second)!.arrayBuffer())).toEqual(JPEG(2));

  // Force a render failure on a third distinct change: active card stays available, prior rollover card is retired.
  fail = true;
  importHistory(f.db, 'three.json', [listen('2026-01-01T10:00:00Z', 'Three')]);
  await f.page.rebuild();
  expect(renders).toBe(3);
  const html = await f.visit(`/share/${f.tokenOf()}`)!.text();
  expect(html).toContain('<p>3</p>');
  expect(await image()).toBe(second);
  expect(f.visit(first)!.status).toBe(404);
  expect(new Uint8Array(await f.visit(second)!.arrayBuffer())).toEqual(JPEG(2));
  expect(
    (await createPublicStore(f.publicDirectory).readCopy())?.oldCard,
  ).toBeNull();
});

test('a new store on the same directory serves the stored card without rendering', async () => {
  let renders = 0;
  const f = await fixture({
    file: true,
    card: async () => {
      renders++;
      return JPEG(3);
    },
  });
  await f.page.setEnabled(true);
  const html = await f.visit(`/share/${f.tokenOf()}`)!.text();
  const path = new URL(metas(html, 'og:image')[0]!).pathname;
  const again = await f.create();
  const url = new URL(path, 'http://share.test');
  const picture = again.handle(new Request(url), url)!;
  expect(picture.status).toBe(200);
  expect(new Uint8Array(await picture.arrayBuffer())).toEqual(JPEG(3));
  expect(renders).toBe(1);
});

test('serving the card reads nothing and renders nothing', async () => {
  const f = await fixture({ card: async () => JPEG(4) });
  await f.page.setEnabled(true);
  const html = await f.visit(`/share/${f.tokenOf()}`)!.text();
  const path = new URL(metas(html, 'og:image')[0]!).pathname;
  f.state.execute = () => {
    throw new Error('calculated');
  };
  f.closeDb();
  expect(f.visit(path)!.status).toBe(200);
});

test('unchanged daily rollovers, manual rebuilds, and frontend deploys skip rendering, keep the active card, and retire the previous rollover card', async () => {
  let mark = 0;
  const f = await fixture({ card: async () => JPEG(++mark) });
  await f.page.setEnabled(true);
  const image = async (page = f.page) => {
    const url = new URL(`/share/${f.tokenOf()}`, 'http://share.test');
    const html = await page.handle(new Request(url), url)!.text();
    return new URL(metas(html, 'og:image')[0]!).pathname;
  };
  const first = await image();
  expect(mark).toBe(1);

  // Produce a second card so both active and rollover slots are populated.
  importHistory(f.db, 'two.json', [listen('2026-01-01T09:00:00Z', 'Two')]);
  await f.page.rebuild();
  const second = await image();
  expect(mark).toBe(2);
  expect(second).not.toBe(first);
  expect(new Uint8Array(await f.visit(first)!.arrayBuffer())).toEqual(JPEG(1));
  expect(new Uint8Array(await f.visit(second)!.arrayBuffer())).toEqual(JPEG(2));

  // Unchanged manual rebuild skips rendering, keeps the active card, and retires the rollover card.
  f.state.now = DAY1 + 60_000;
  await f.page.rebuild();
  expect(mark).toBe(2);
  expect(await image()).toBe(second);
  expect(f.visit(first)!.status).toBe(404);
  expect(new Uint8Array(await f.visit(second)!.arrayBuffer())).toEqual(JPEG(2));
  expect(
    (await createPublicStore(f.publicDirectory).readCopy())?.oldCard,
  ).toBeNull();

  // Another change populates rollover again; an unchanged daily rollover retires it without rendering.
  importHistory(f.db, 'three.json', [listen('2026-01-01T10:00:00Z', 'Three')]);
  await f.page.rebuild();
  const third = await image();
  expect(mark).toBe(3);
  expect(third).not.toBe(second);
  expect(new Uint8Array(await f.visit(second)!.arrayBuffer())).toEqual(JPEG(2));
  expect(new Uint8Array(await f.visit(third)!.arrayBuffer())).toEqual(JPEG(3));

  f.state.now = DAY2;
  await f.page.refresh();
  expect(mark).toBe(3);
  expect(await image()).toBe(third);
  expect(f.visit(second)!.status).toBe(404);
  expect(new Uint8Array(await f.visit(third)!.arrayBuffer())).toEqual(JPEG(3));

  // Frontend-only deploy (new build ID, same card design fingerprint) skips rendering and retires rollover.
  importHistory(f.db, 'four.json', [listen('2026-01-02T09:00:00Z', 'Four')]);
  await f.page.rebuild();
  const fourth = await image();
  expect(mark).toBe(4);
  expect(fourth).not.toBe(third);
  expect(f.visit(third)!.status).toBe(200);

  const deployed = await f.create('build-2', 'card-design-1');
  await deployed.refresh();
  expect(mark).toBe(4);
  expect(await image(deployed)).toBe(fourth);
  const thirdUrl = new URL(third, 'http://share.test');
  expect(deployed.handle(new Request(thirdUrl), thirdUrl)!.status).toBe(404);
});

test('after a new day with changed listening activity the previous card address still answers; with the page off neither does', async () => {
  let mark = 0;
  const f = await fixture({ card: async () => JPEG(++mark) });
  await f.page.setEnabled(true);
  const image = async () =>
    new URL(
      metas(await f.visit(`/share/${f.tokenOf()}`)!.text(), 'og:image')[0]!,
    ).pathname;
  const first = await image();
  importHistory(f.db, 'two.json', [listen('2026-01-02T01:00:00Z', 'Two')]);
  f.state.now = DAY2;
  await f.page.refresh();
  const second = await image();
  expect(second).not.toBe(first);
  expect(new Uint8Array(await f.visit(first)!.arrayBuffer())).toEqual(JPEG(1));
  expect(new Uint8Array(await f.visit(second)!.arrayBuffer())).toEqual(JPEG(2));
  importHistory(f.db, 'three.json', [listen('2026-01-03T01:00:00Z', 'Three')]);
  f.state.now = DAY2 + 86400000;
  await f.page.refresh();
  expect(f.visit(first)!.status).toBe(404);
  expect(f.visit(second)!.status).toBe(200);
  await f.page.setEnabled(false);
  expect(f.visit(second)!.status).toBe(404);
  expect(
    f.visit(await f.page.setEnabled(true).then(() => image()))!.status,
  ).toBe(200);
});

test('switching an artist frame preference to initials generates a new card URL and retains the prior card in rollover', async () => {
  let mark = 0;
  const seen: ShareCardData[] = [];
  const f = await fixture({
    card: async (data) => {
      seen.push(data);
      return JPEG(++mark);
    },
  });
  const answer = await f.analytics.handle(
    new Request('http://x.test/api/home-timeline?timezone=UTC'),
    new URL('http://x.test/api/home-timeline?timezone=UTC'),
  );
  const leaderKey = (await answer!.json()).summary.leaders[0].key as string;
  mergeCatalog(
    f.db,
    'artist',
    'a'.repeat(22),
    {
      name: 'Test Artist',
      artist: 'Test Artist',
      image: 'https://i.scdn.co/image/artistphoto',
    },
    'spotify-api',
  );
  await f.page.setEnabled(true);
  const image = async () =>
    new URL(
      metas(await f.visit(`/share/${f.tokenOf()}`)!.text(), 'og:image')[0]!,
    ).pathname;
  const withPhoto = await image();
  expect(seen[0]!.leaders[0]!.image).toBe(
    'https://i.scdn.co/image/artistphoto',
  );

  writeState(
    f.db,
    'presentation_v1',
    JSON.stringify({
      timezone: 'UTC',
      frames: {
        [`artist:${leaderKey}`]: {
          style: 'Sleeve',
          mat: 'Ink',
          size: 24,
          pad: 4,
          source: 'Initials',
        },
      },
    }),
  );
  await f.page.rebuild();
  const withInitials = await image();
  expect(mark).toBe(2);
  expect(withInitials).not.toBe(withPhoto);
  expect(seen[1]!.leaders[0]!.image).toBeNull();
  expect(new Uint8Array(await f.visit(withPhoto)!.arrayBuffer())).toEqual(
    JPEG(1),
  );
  expect(new Uint8Array(await f.visit(withInitials)!.arrayBuffer())).toEqual(
    JPEG(2),
  );

  // On the next build with no further changes, the card is reused without rendering
  // and the hidden-photo card is retired to 404 (criterion 10a).
  f.state.now = DAY2;
  await f.page.refresh();
  expect(mark).toBe(2);
  expect(await image()).toBe(withInitials);
  expect(f.visit(withPhoto)!.status).toBe(404);
  expect(new Uint8Array(await f.visit(withInitials)!.arrayBuffer())).toEqual(
    JPEG(2),
  );
});

test('a modified packaged card design fingerprint triggers a fresh render even with unchanged listening data', async () => {
  let mark = 0;
  const f = await fixture({
    card: async () => JPEG(++mark),
    cardFingerprint: 'design-v1',
  });
  await f.page.setEnabled(true);
  const pathOf = async (page = f.page) => {
    const url = new URL(`/share/${f.tokenOf()}`, 'http://share.test');
    const html = await page.handle(new Request(url), url)!.text();
    return new URL(metas(html, 'og:image')[0]!).pathname;
  };
  const before = await pathOf();
  expect(mark).toBe(1);

  const updated = await f.create('build-1', 'design-v2');
  await updated.rebuild();
  const after = await pathOf(updated);
  expect(mark).toBe(2);
  expect(after).not.toBe(before);
  const oldUrl = new URL(before, 'http://share.test');
  const newUrl = new URL(after, 'http://share.test');
  expect(
    new Uint8Array(
      await updated.handle(new Request(oldUrl), oldUrl)!.arrayBuffer(),
    ),
  ).toEqual(JPEG(1));
  expect(
    new Uint8Array(
      await updated.handle(new Request(newUrl), newUrl)!.arrayBuffer(),
    ),
  ).toEqual(JPEG(2));
});

test('startup loads a pre-existing random-ID snapshot and upgrades to a deterministic ID on the next rebuild', async () => {
  let mark = 0;
  const f = await fixture({
    card: async () => JPEG(++mark),
    cardFingerprint: 'design-v1',
  });
  const state = await f.page.setEnabled(true);
  const randomId = 'f'.repeat(32);
  const legacyHtml = new TextEncoder().encode(
    `<head><meta property="og:image" content="https://share.test/share/card/${randomId}.jpg" /></head><p>legacy</p>`,
  );
  const legacyEtag = `"${createHash('sha256').update(legacyHtml).digest('hex').slice(0, 32)}"`;
  await createPublicStore(f.publicDirectory).writeCopy({
    day: '2026-01-01',
    build: 'build-1',
    built_at: '2026-01-01T12:00:00.000Z',
    etag: legacyEtag,
    html: legacyHtml,
    gzip: legacyHtml,
    br: legacyHtml,
    card: { id: randomId, image: JPEG(99) },
    oldCard: null,
  });

  // Startup loads the legacy random-ID snapshot without error and serves it.
  const reloaded = await f.create('build-1', 'design-v1');
  const legacyCardUrl = new URL(
    `/share/card/${randomId}.jpg`,
    'http://share.test',
  );
  const legacyPic = reloaded.handle(new Request(legacyCardUrl), legacyCardUrl)!;
  expect(legacyPic.status).toBe(200);
  expect(new Uint8Array(await legacyPic.arrayBuffer())).toEqual(JPEG(99));

  // Next rebuild upgrades the card ID to the deterministic identifier and retains the legacy card in rollover.
  await reloaded.rebuild();
  const pageUrl = new URL(state.path!, 'http://share.test');
  const upgradedHtml = await reloaded
    .handle(new Request(pageUrl), pageUrl)!
    .text();
  const expectedId = shareCardId(
    {
      hours: 0,
      events: 1,
      months: 1,
      since: '2026',
      leaders: [{ name: 'Test Artist', image: null }],
    },
    'design-v1',
  );
  expect(metas(upgradedHtml, 'og:image')).toEqual([
    `https://share.test/share/card/${expectedId}.jpg`,
  ]);
  expect(
    reloaded.handle(new Request(legacyCardUrl), legacyCardUrl)!.status,
  ).toBe(200);
  const rendersAfterUpgrade = mark;

  // Subsequent unchanged rebuild skips rendering and retires the legacy rollover card.
  await reloaded.rebuild();
  expect(mark).toBe(rendersAfterUpgrade);
  expect(
    reloaded.handle(new Request(legacyCardUrl), legacyCardUrl)!.status,
  ).toBe(404);
});

test('a degraded render from a temporary artist photo failure is not reused, recovers on rebuild, and is reused afterward', async () => {
  let renders = 0;
  let photoAvailable = false;
  const f = await fixture({
    cardFingerprint: 'design-v1',
    card: async () => {
      renders++;
      return { image: JPEG(renders), degraded: !photoAvailable };
    },
  });
  mergeCatalog(
    f.db,
    'artist',
    'a'.repeat(22),
    {
      name: 'Test Artist',
      artist: 'Test Artist',
      image: 'https://i.scdn.co/image/artistphoto',
    },
    'spotify-api',
  );
  const expectedId = shareCardId(
    {
      hours: 0,
      events: 1,
      months: 1,
      since: '2026',
      leaders: [
        { name: 'Test Artist', image: 'https://i.scdn.co/image/artistphoto' },
      ],
    },
    'design-v1',
  );
  const cardPath = async (page = f.page) => {
    const url = new URL(`/share/${f.tokenOf()}`, 'http://share.test');
    const html = await page.handle(new Request(url), url)!.text();
    return new URL(metas(html, 'og:image')[0]!).pathname;
  };

  // Initial build fails to download the artist photo: serves fallback under a non-reusable ID.
  await f.page.setEnabled(true);
  const firstFallback = await cardPath();
  expect(renders).toBe(1);
  expect(firstFallback).toMatch(/^\/share\/card\/[a-f0-9]{32}\.jpg$/);
  expect(firstFallback).not.toBe(`/share/card/${expectedId}.jpg`);
  expect(new Uint8Array(await f.visit(firstFallback)!.arrayBuffer())).toEqual(
    JPEG(1),
  );

  // Reloading from disk keeps serving the fallback and still retries on rebuild while degraded.
  const reloaded = await f.create('build-1', 'design-v1');
  await reloaded.rebuild();
  const secondFallback = await cardPath(reloaded);
  expect(renders).toBe(2);
  expect(secondFallback).not.toBe(`/share/card/${expectedId}.jpg`);
  expect(secondFallback).not.toBe(firstFallback);

  // Once the photo recovers, the next daily rollover retries and promotes the clean deterministic card.
  photoAvailable = true;
  f.state.now = DAY2;
  await reloaded.refresh();
  const recovered = await cardPath(reloaded);
  expect(renders).toBe(3);
  expect(recovered).toBe(`/share/card/${expectedId}.jpg`);
  const recoveredUrl = new URL(recovered, 'http://share.test');
  expect(
    new Uint8Array(
      await reloaded
        .handle(new Request(recoveredUrl), recoveredUrl)!
        .arrayBuffer(),
    ),
  ).toEqual(JPEG(3));
  // The previous fallback remains available in the rollover slot.
  const rolloverUrl = new URL(secondFallback, 'http://share.test');
  expect(
    new Uint8Array(
      await reloaded
        .handle(new Request(rolloverUrl), rolloverUrl)!
        .arrayBuffer(),
    ),
  ).toEqual(JPEG(2));

  // Subsequent unchanged manual rebuild, daily rollover, and frontend-only deploy reuse the recovered card
  // and retire the prior degraded fallback card.
  await reloaded.rebuild();
  expect(renders).toBe(3);
  expect(reloaded.handle(new Request(rolloverUrl), rolloverUrl)!.status).toBe(
    404,
  );
  f.state.now = DAY2 + 86400000;
  await reloaded.refresh();
  expect(renders).toBe(3);
  const deployed = await f.create('build-2', 'design-v1');
  await deployed.refresh();
  expect(renders).toBe(3);
  expect(await cardPath(deployed)).toBe(`/share/card/${expectedId}.jpg`);
});

test('rebuild forces a same-day rebuild and updates built_at', async () => {
  const f = await fixture();
  const initial = await f.page.setEnabled(true);
  expect(f.state.calculations).toBe(1);
  importHistory(f.db, 'two.json', [listen('2026-01-01T09:00:00Z', 'Two')]);
  f.state.now = DAY1 + 60_000;
  const refreshed = await f.page.rebuild();
  expect(f.state.calculations).toBe(2);
  expect(refreshed.built_at).not.toBe(initial.built_at);
  expect(await f.visit(refreshed.path!)!.text()).toContain('<p>2</p>');
});

test('rebuild rejects disabled and busy states with a 409 conflict error', async () => {
  const f = await fixture();
  await expect(f.page.rebuild()).rejects.toMatchObject({
    status: 409,
    message: 'Turn on the public page before refreshing it.',
  });
  await f.page.setEnabled(true);
  f.state.busy = true;
  await expect(f.page.rebuild()).rejects.toMatchObject({
    status: 409,
    message:
      'History import is running. Retry refreshing the public page after it finishes.',
  });
});

test('a failed manual rebuild rejects with a 500 and keeps the last copy', async () => {
  const f = await fixture();
  const initial = await f.page.setEnabled(true);
  importHistory(f.db, 'two.json', [listen('2026-01-01T09:00:00Z', 'Two')]);
  f.state.now = DAY1 + 60_000;
  f.state.fail = true;
  await expect(f.page.rebuild()).rejects.toMatchObject({
    status: 500,
    message: expect.stringContaining("Couldn't rebuild the public page."),
  });
  expect(f.page.state().built_at).toBe(initial.built_at);
  expect(await f.visit(initial.path!)!.text()).toContain('<p>1</p>');
});

test('a manual rebuild of an archive that became empty rejects with a 409', async () => {
  const f = await fixture();
  await f.page.setEnabled(true);
  const answer = await f.analytics.handle(
    new Request('http://x.test/api/home-timeline?timezone=UTC'),
    new URL('http://x.test/api/home-timeline?timezone=UTC'),
  );
  const leader = (await answer.json()).summary.leaders[0].key as string;
  addExclusion(f.db, { kind: 'artist', key: leader });
  await expect(f.page.rebuild()).rejects.toMatchObject({
    status: 409,
    message: expect.stringContaining('no listening history to share'),
  });
  expect(f.page.state().empty).toBe(true);
});
