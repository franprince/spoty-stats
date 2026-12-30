// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { Milestone, MilestoneKind } from '../../src/shared/milestones';
import type { StoryMedia } from '../../src/shared/listening-stories';
import {
  albumCertification,
  badgeTrack,
  balancedColumns,
  goalMood,
  monthDay,
  pillText,
  spokenAmount,
  tierOf,
  yearBadges,
  yearSummary,
} from '../../src/components/moments/milestone-badges';

function m(
  kind: MilestoneKind,
  threshold: number,
  day: string,
  key?: string,
): Milestone {
  const item: Milestone = {
    id: `${kind}:${threshold}:${key ?? day}`,
    kind,
    threshold,
    day,
  };
  if (kind === 'artist') item.artist = { key: key ?? 'k', name: key ?? 'k' };
  if (kind === 'song' || kind === 'listens')
    item.track = { key: key ?? 'k', name: key ?? 'k', artist: 'A' };
  return item;
}

describe('milestone badges', () => {
  it('tiers artists and songs by their marks and the archive apart', () => {
    expect(
      [1000, 5000, 10000].map((t) => tierOf({ kind: 'artist', threshold: t })),
    ).toEqual(['bronze', 'silver', 'gold']);
    expect(
      [250, 500, 1000].map((t) => tierOf({ kind: 'song', threshold: t })),
    ).toEqual(['bronze', 'silver', 'gold']);
    expect(tierOf({ kind: 'listens', threshold: 25000 })).toBe('archive');
    expect(tierOf({ kind: 'hours', threshold: 8000 })).toBe('archive');
  });

  it('shortens counted listens to K and keeps hours whole', () => {
    expect(
      [1000, 5000, 10000, 25000, 150000].map((t) =>
        pillText({ kind: 'listens', threshold: t }),
      ),
    ).toEqual(['1K', '5K', '10K', '25K', '150K']);
    expect(pillText({ kind: 'artist', threshold: 10000 })).toBe('10K');
    expect(
      [250, 500, 1000].map((t) => pillText({ kind: 'song', threshold: t })),
    ).toEqual(['250', '500', '1K']);
    expect(pillText({ kind: 'hours', threshold: 8000 })).toBe('8,000 h');
    expect(pillText({ kind: 'hours', threshold: 100 })).toBe('100 h');
    expect(spokenAmount({ kind: 'artist', threshold: 5000 })).toBe(
      '5,000 counted listens',
    );
    expect(spokenAmount({ kind: 'listens', threshold: 150000 })).toBe(
      '150,000 counted listens',
    );
    expect(spokenAmount({ kind: 'hours', threshold: 8000 })).toBe(
      '8,000 measured hours',
    );
  });

  it('leads with gold, then the Nth listen, silver, hours and bronze', () => {
    const bronze = m('artist', 1000, '2025-01-01', 'b');
    const hours = m('hours', 6000, '2025-02-01');
    const silver = m('artist', 5000, '2025-03-01', 's');
    const listens = m('listens', 150000, '2025-04-01', 'n');
    const gold = m('song', 1000, '2025-05-01', 'g');
    const year = yearBadges([bronze, hours, silver, listens, gold], {});
    expect(year.headline).toBe(gold);
    expect(year.badges).toEqual([listens, silver, hours, bronze]);
    expect(year.songs).toEqual([]);
  });

  it('breaks ties by saved artwork, artist over song, higher number, then newer day', () => {
    const plain = m('artist', 5000, '2025-06-01', 'plain');
    const pictured = m('artist', 5000, '2025-01-01', 'pictured');
    const art = {
      'artist:pictured': {
        image: 'https://i.scdn.co/image/p',
        kind: 'artist',
        name: 'p',
        artwork_kind: 'artist',
      },
    } as Record<string, StoryMedia>;
    expect(yearBadges([plain, pictured], art).headline).toBe(pictured);
    const song = m('song', 1000, '2025-06-01', 'song');
    const artist = m('artist', 10000, '2025-01-01', 'artist');
    expect(yearBadges([song, artist], {}).headline).toBe(artist);
    const lower = m('listens', 100000, '2025-06-01', 'x');
    const higher = m('listens', 150000, '2025-01-01', 'y');
    expect(yearBadges([lower, higher], {}).headline).toBe(higher);
    const older = m('artist', 1000, '2025-01-01', 'old');
    const newer = m('artist', 1000, '2025-09-01', 'new');
    expect(yearBadges([older, newer], {}).headline).toBe(newer);
  });

  it('folds two or more extra 250-listen songs and never makes a group of one', () => {
    const artist = m('artist', 1000, '2025-01-01', 'a');
    const s1 = m('song', 250, '2025-09-01', 's1');
    const s2 = m('song', 250, '2025-08-01', 's2');
    const s3 = m('song', 250, '2025-07-01', 's3');
    // Songs keep the order they came in (newest first).
    expect(yearBadges([s1, s2, artist, s3], {})).toEqual({
      headline: artist,
      badges: [],
      songs: [s1, s2, s3],
    });
    expect(yearBadges([s1, artist], {})).toEqual({
      headline: artist,
      badges: [s1],
      songs: [],
    });
    // With only songs, the newest leads and the others fold.
    expect(yearBadges([s1, s2, s3], {})).toEqual({
      headline: s1,
      badges: [],
      songs: [s2, s3],
    });
  });

  it('counts a year as badges and songs, leaving out an empty part', () => {
    const song = m('song', 250, '2025-01-01', 's');
    expect(
      yearSummary([
        m('artist', 1000, '2025-01-01', 'a'),
        m('listens', 25000, '2025-01-01', 'n'),
        song,
        m('song', 250, '2025-01-01', 't'),
      ]),
    ).toBe('2 badges · 2 songs');
    expect(yearSummary([m('artist', 1000, '2025-01-01', 'a')])).toBe('1 badge');
    expect(
      yearSummary([
        song,
        m('song', 250, '2025-01-01', 'b'),
        m('song', 250, '2025-01-01', 'c'),
      ]),
    ).toBe('3 songs');
    expect(yearSummary([song])).toBe('1 song');
    const again = { ...song, id: 'song:500:s', threshold: 500 };
    expect(yearSummary([song, again])).toBe('1 song');
    expect(
      yearSummary([m('artist', 1000, '2025-01-01', 'a'), song, again]),
    ).toBe('1 badge · 1 song');
  });
  it('certifies an album count at the artist marks', () => {
    expect(albumCertification(999)).toEqual({
      tier: null,
      mark: null,
      next: 1000,
      progress: 0.999,
    });
    expect(albumCertification(1000)).toEqual({
      tier: 'bronze',
      mark: 1000,
      next: 5000,
      progress: 0,
    });
    expect(albumCertification(3000)).toEqual({
      tier: 'bronze',
      mark: 1000,
      next: 5000,
      progress: 0.5,
    });
    expect(albumCertification(5000)).toEqual({
      tier: 'silver',
      mark: 5000,
      next: 10000,
      progress: 0,
    });
    expect(albumCertification(10000)).toEqual({
      tier: 'gold',
      mark: 10000,
      next: null,
      progress: 1,
    });
    expect(albumCertification(12000)).toEqual({
      tier: 'gold',
      mark: 10000,
      next: null,
      progress: 1,
    });
    expect(albumCertification(0).progress).toBe(0);
  });
  it('formats a day as month and day', () => {
    expect(monthDay('2026-10-02')).toBe('Oct 2');
    expect(monthDay('2024-01-01')).toBe('Jan 1');
    expect(monthDay('2024-02-29')).toBe('Feb 29');
    expect(monthDay('2024-12-31')).toBe('Dec 31');
  });
});

it('words how close a goal is', () => {
  expect([0, 0.49, 0.5, 0.74, 0.75, 0.89, 0.9, 0.999].map(goalMood)).toEqual([
    'Under way',
    'Under way',
    'Past halfway',
    'Past halfway',
    'Almost there',
    'Almost there',
    'So close',
    'So close',
  ]);
});

it("fills a year's rows of badges evenly", () => {
  // Five fit in 769px; seven badges then take two rows of four and three.
  expect(balancedColumns(7, 769)).toBe(4);
  expect(balancedColumns(8, 769)).toBe(4);
  expect(balancedColumns(6, 769)).toBe(3);
  // One row needs no balancing.
  expect(balancedColumns(4, 769)).toBe(4);
  expect(balancedColumns(1, 769)).toBe(1);
  // A phone fits two, even the narrowest one (a 222px list at 320px).
  expect(balancedColumns(7, 300)).toBe(2);
  expect(balancedColumns(7, 222)).toBe(2);
  expect(balancedColumns(1, 222)).toBe(1);
  // Never fewer than one, however narrow.
  expect(balancedColumns(3, 200)).toBe(1);
  expect(balancedColumns(3, 40)).toBe(1);
});

it('gives every year the same badge column width, from the width alone', () => {
  // Six fit in 990px; each takes a sixth of it, whatever the year's count.
  expect(badgeTrack(990)).toBeCloseTo((990 - 5 * 16) / 6);
  // Never wider than 168px: one fits in 200px, and 200px would be too wide.
  expect(badgeTrack(200)).toBe(168);
  expect(badgeTrack(300)).toBe(142);
  // The narrowest phone still gets two columns, each a little under 128px.
  expect(badgeTrack(222)).toBe(103);
});
