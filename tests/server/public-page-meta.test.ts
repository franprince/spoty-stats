import { expect, test } from 'bun:test';
import { pageTemplate, publicBuild } from '../../src/server/home-page';
import {
  shareDescription,
  shareHead,
  shareTitle,
} from '../../src/server/public-page/meta';
import { shareCardData, type ShareCardData } from '../../src/shared/share-card';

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
