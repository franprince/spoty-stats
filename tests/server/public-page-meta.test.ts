import { afterEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pageTemplate, publicBuild } from '../../src/server/home-page';
import {
  parseShareCardWorkerOutput,
  shareCardFingerprint,
  shareCardId,
} from '../../src/server/public-page/card';
import {
  shareDescription,
  shareHead,
  shareTitle,
} from '../../src/server/public-page/meta';
import { shareCardData, type ShareCardData } from '../../src/shared/share-card';

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

const data: ShareCardData = {
  hours: 12345,
  events: 234567,
  months: 132,
  since: '2015',
  leaders: ['One', 'Two', 'Three', 'Four'].map((name) => ({
    name,
    image: null,
  })),
};

test('the title names measured hours, or listens when no time was measured', () => {
  expect(shareTitle(data)).toBe('12,345 hours of music since 2015');
  expect(shareTitle({ ...data, hours: null })).toBe(
    '234,567 listens since 2015',
  );
  expect(shareTitle({ ...data, hours: 0, since: null })).toBe(
    '234,567 listens',
  );
  expect(shareTitle({ ...data, hours: 1 })).toBe('1 hour of music since 2015');
  expect(shareTitle({ ...data, hours: null, events: 1 })).toBe(
    '1 listen since 2015',
  );
});

test('the description names up to three leaders', () => {
  expect(shareDescription(data)).toBe(
    "Most played: One, Two and Three. Every month's leading artists, songs and albums on Music Stats.",
  );
  expect(shareDescription({ ...data, leaders: [] })).toBe(
    "Every month's leading artists, songs and albums on Music Stats.",
  );
});

test('archive names are escaped in every tag', () => {
  const head = shareHead(
    { ...data, leaders: [{ name: 'A "B" <c> & d', image: null }] },
    'https://share.test/share/card/x.jpg',
  );
  expect(head).toContain('Most played: A &quot;B&quot; &lt;c&gt; &amp; d.');
  expect(head).not.toContain('<c>');
  expect(head).not.toContain('"B"');
  for (const line of head.split('\n'))
    expect(line).toMatch(
      /^<meta (name|property)="[a-z:_]+" content="[^"<>]*" \/>$/,
    );
});

test('without a picture the card is a summary with no image tag', () => {
  const head = shareHead(data, null);
  expect(head).toContain('<meta name="twitter:card" content="summary" />');
  expect(head).not.toContain('image');
});

test('the head is written once, before the shell closes its head', () => {
  const template = pageTemplate<{ n: number }>(
    '<head><title>t</title></head><div id="root"></div>',
    {},
    'share.html',
    'public-home',
    ({ n }) => `<p>${n}</p>`,
  );
  expect(template({ n: 1 }, '<meta name="x" content="$&amp;" />')).toBe(
    '<head><title>t</title><meta name="x" content="$&amp;" /></head><div id="root"><p>1</p></div><script id="public-home" type="application/json">{"n":1}</script>',
  );
  expect(template({ n: 1 })).toContain('<head><title>t</title></head>');
});

test('the build identity changes with the shell alone', () => {
  expect(publicBuild('{}', '<a>')).not.toBe(publicBuild('{}', '<b>'));
  expect(publicBuild('{}', '<a>')).toBe(publicBuild('{}', '<a>'));
  expect(publicBuild('{"a":1}', '<a>')).not.toBe(publicBuild('{}', '<a>'));
});

test('card data takes rounded hours, the first year and five leaders with the pictures the page shows', () => {
  const leader = (key: string) => ({
    key,
    name: key.toUpperCase(),
    events: 1,
    measured_ms: 0,
    share: 0,
    time_share: 0,
  });
  const summary = {
    events: 900,
    measured_ms: 3600000 * 41.6,
    measured_events: 800,
    active_days: 30,
    months: 14,
    leaders: ['a', 'b', 'c', 'd', 'e', 'f'].map(leader),
    songs: [],
    albums: [],
  };
  const media = {
    'artist:a': {
      image: 'https://i.scdn.co/image/a',
      kind: 'artist' as const,
      name: 'A',
      artwork_kind: 'artist' as const,
    },
  };
  expect(shareCardData({ from: '2019-03-04', summary, media })).toEqual({
    hours: 42,
    events: 900,
    months: 14,
    since: '2019',
    leaders: [
      { name: 'A', image: 'https://i.scdn.co/image/a' },
      { name: 'B', image: null },
      { name: 'C', image: null },
      { name: 'D', image: null },
      { name: 'E', image: null },
    ],
  });
  const frame = { style: 'Sleeve', mat: 'Ink', size: 24, pad: 4 } as const;
  const hidden = shareCardData(
    { from: '2019-03-04', summary, media },
    { 'artist:a': { ...frame, source: 'Initials' }, 'artist:b': null },
  );
  expect(hidden.leaders[0]).toEqual({ name: 'A', image: null });
  const shown = shareCardData(
    { from: '2019-03-04', summary, media },
    { 'artist:a': { ...frame, source: 'Catalog' } },
  );
  expect(shown.leaders[0]!.image).toBe('https://i.scdn.co/image/a');
  expect(
    shareCardData({
      from: null,
      summary: { ...summary, measured_events: 0 },
      media,
    }),
  ).toMatchObject({ hours: null, since: null });
});

test('shareCardId is a deterministic 32-hex hash of canonical card content and design fingerprint', () => {
  const base = shareCardId(data, 'bundle-v1');
  expect(base).toMatch(/^[a-f0-9]{32}$/);
  // Property insertion order does not change the identifier.
  const reordered: ShareCardData = {
    leaders: data.leaders.map((leader) => ({
      image: leader.image,
      name: leader.name,
    })),
    since: data.since,
    months: data.months,
    events: data.events,
    hours: data.hours,
  };
  expect(shareCardId(reordered, 'bundle-v1')).toBe(base);
  // Every content field and the design fingerprint affect the identifier.
  expect(
    shareCardId({ ...data, hours: data.hours! + 1 }, 'bundle-v1'),
  ).not.toBe(base);
  expect(
    shareCardId({ ...data, events: data.events + 1 }, 'bundle-v1'),
  ).not.toBe(base);
  expect(
    shareCardId({ ...data, months: data.months + 1 }, 'bundle-v1'),
  ).not.toBe(base);
  expect(shareCardId({ ...data, since: '2016' }, 'bundle-v1')).not.toBe(base);
  expect(
    shareCardId(
      {
        ...data,
        leaders: [
          { name: 'One', image: 'https://i.scdn.co/image/one' },
          ...data.leaders.slice(1),
        ],
      },
      'bundle-v1',
    ),
  ).not.toBe(base);
  expect(shareCardId(data, 'bundle-v2')).not.toBe(base);
});

test('shareCardFingerprint hashes packaged bundle assets while ignoring index.html timestamps and sourcemaps', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spotystats-card-fp-'));
  directories.push(dir);
  expect(await shareCardFingerprint(dir)).toBeUndefined();

  writeFileSync(join(dir, 'index.html'), '<script>lastModified:1</script>');
  writeFileSync(join(dir, 'bundle.js'), 'console.log("card-v1");');
  writeFileSync(join(dir, 'bundle.js.map'), '{"version":3}');
  mkdirSync(join(dir, 'public'));
  writeFileSync(join(dir, 'public/favicon.svg'), '<svg/>');

  const first = await shareCardFingerprint(dir);
  expect(first).toMatch(/^[a-f0-9]{32}$/);
  expect(await shareCardFingerprint(dir)).toBe(first);

  // Remotion rewrites index.html static file timestamps and sourcemaps on rebuilds; neither changes the design.
  writeFileSync(join(dir, 'index.html'), '<script>lastModified:999</script>');
  writeFileSync(join(dir, 'bundle.js.map'), '{"version":3,"sources":[]}');
  writeFileSync(join(dir, 'public/favicon.svg'), '<svg id="changed"/>');
  expect(await shareCardFingerprint(dir)).toBe(first);

  // Modifying packaged bundle code or font assets produces a new fingerprint.
  writeFileSync(join(dir, 'bundle.js'), 'console.log("card-v2");');
  const second = await shareCardFingerprint(dir);
  expect(second).toMatch(/^[a-f0-9]{32}$/);
  expect(second).not.toBe(first);
});

test('parseShareCardWorkerOutput reads the worker degraded status and defaults safely', () => {
  expect(parseShareCardWorkerOutput('{"degraded":false}\n')).toEqual({
    degraded: false,
  });
  expect(parseShareCardWorkerOutput('{"degraded":true}\n')).toEqual({
    degraded: true,
  });
  expect(
    parseShareCardWorkerOutput('noise line\n{"degraded":false}\ntrailing'),
  ).toEqual({ degraded: false });
  expect(parseShareCardWorkerOutput('')).toEqual({ degraded: true });
  expect(parseShareCardWorkerOutput('not-json')).toEqual({ degraded: true });
});
