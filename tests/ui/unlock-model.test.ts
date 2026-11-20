import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MILESTONE_RULES,
  type Milestone,
  type MilestoneKind,
} from '../../src/shared/milestones';
import {
  QUEUE_MAX,
  fullShow,
  planUnlocks,
  readSeen,
  seenKey,
  unlockRank,
  writeSeen,
} from '../../src/components/moments/unlock-seen';
import { plaqueStory } from '../../src/components/moments/unlock-story';

/** A milestone as the API sends it: `name` is the artist or the track. */
function m(
  kind: MilestoneKind,
  threshold: number,
  day: string,
  name = 'Name',
  by = 'Artist',
): Milestone {
  const key = name.toLowerCase();
  if (kind === 'hours')
    return { id: `hours:${threshold}`, kind, threshold, day };
  if (kind === 'listens')
    return {
      id: `listens:${threshold}`,
      kind,
      threshold,
      day,
      track: { key, name, artist: by },
    };
  if (kind === 'artist')
    return {
      id: `artist:${threshold}:${key}`,
      kind,
      threshold,
      day,
      artist: { key, name },
    };
  return {
    id: `song:${threshold}:spotify:track:${key}`,
    kind,
    threshold,
    day,
    track: { key, name, artist: by },
  };
}

/** Newest first, as `Milestones.reached` is. */
const newestFirst = (items: Milestone[]) =>
  [...items].sort((a, b) => b.day.localeCompare(a.day));

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('the seen set', () => {
  it('seeds every milestone silently on the first run', () => {
    const reached = [
      m('artist', 1000, '2026-09-10', 'Pantera'),
      m('listens', 100000, '2024-05-17', 'Song'),
      m('hours', 8000, '2026-01-23'),
    ];
    expect(planUnlocks(reached, null)).toEqual({
      queue: [],
      seed: ['artist:1000:pantera', 'listens:100000', 'hours:8000'],
    });
  });

  it('queues the three newest new milestones, ranked, and seeds the rest', () => {
    const bronze = m('artist', 1000, '2026-09-10', 'Pantera');
    const gold = m('artist', 10000, '2026-09-04', '植田真梨恵');
    const song = m('song', 250, '2026-09-01', 'Supersonic');
    const listens = m('listens', 100000, '2026-08-01', 'Track');
    const old = m('artist', 1000, '2025-01-01', 'Korn');
    const seenBefore = m('artist', 1000, '2026-09-11', 'Queen');
    const reached = [seenBefore, bronze, gold, song, listens, old];
    const plan = planUnlocks(reached, new Set([seenBefore.id]));
    expect(QUEUE_MAX).toBe(3);
    expect(plan.queue.map((item) => item.id)).toEqual([
      gold.id,
      bronze.id,
      song.id,
    ]);
    expect(plan.seed).toEqual([listens.id, old.id]);
  });

  it('ranks gold, then the Nth listen, silver, hours and bronze', () => {
    expect(
      [
        m('artist', 10000, '2025-01-01'),
        m('song', 1000, '2025-01-01'),
        m('listens', 50000, '2025-01-01'),
        m('artist', 5000, '2025-01-01'),
        m('song', 500, '2025-01-01'),
        m('hours', 1000, '2025-01-01'),
        m('artist', 1000, '2025-01-01'),
        m('song', 250, '2025-01-01'),
      ].map(unlockRank),
    ).toEqual([5, 5, 4, 3, 3, 2, 1, 1]);
  });

  it('queues nothing when everything was seen, and keeps stored ids not in the answer', () => {
    const reached = [
      m('artist', 1000, '2026-09-10', 'Pantera'),
      m('hours', 8000, '2026-01-23'),
    ];
    localStorage.setItem(
      seenKey('music'),
      JSON.stringify(['artist:1000:pantera', 'hours:8000', 'listens:1000']),
    );
    const seen = readSeen('music');
    expect(planUnlocks(reached, seen)).toEqual({ queue: [], seed: [] });
    writeSeen('music', ['song:250:spotify:track:x']);
    expect(readSeen('music')).toEqual(
      new Set([
        'artist:1000:pantera',
        'hours:8000',
        'listens:1000',
        'song:250:spotify:track:x',
      ]),
    );
  });

  it('treats corrupt or blocked storage as a first run without throwing', () => {
    expect(readSeen('absent')).toBeNull();
    for (const value of ['{"a":1}', 'not json', '[1,2]', '"id"', 'null']) {
      localStorage.setItem(seenKey('corrupt'), value);
      expect(readSeen('corrupt')).toBeNull();
    }
    // A first run over corrupt storage replaces it with the seen ids.
    writeSeen('corrupt', ['hours:100']);
    expect(readSeen('corrupt')).toEqual(new Set(['hours:100']));

    // Each blocked test uses its own content: the in-memory fallback lasts
    // for the page load, which here is the whole file.
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(readSeen('blocked')).toBeNull();
    expect(() =>
      writeSeen('blocked', ['hours:100', 'hours:500']),
    ).not.toThrow();
    expect(readSeen('blocked')).toEqual(new Set(['hours:100', 'hours:500']));
    writeSeen('blocked', ['hours:1000']);
    expect(readSeen('blocked')).toEqual(
      new Set(['hours:100', 'hours:500', 'hours:1000']),
    );
    // A blocked read never overwrites what storage may hold.
    expect(localStorage.length).toBe(1);
  });

  it('remembers ids in memory when only writing fails', () => {
    localStorage.setItem(seenKey('full'), JSON.stringify(['hours:100']));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => writeSeen('full', ['hours:500'])).not.toThrow();
    expect(readSeen('full')).toEqual(new Set(['hours:100', 'hours:500']));
    // A fresh set each time, so callers cannot change what is remembered.
    readSeen('full')?.add('hours:1000');
    expect(readSeen('full')).toEqual(new Set(['hours:100', 'hours:500']));
  });

  it('keys the seen set by content', () => {
    expect(seenKey('music')).toBe('spotystats-milestones-seen:music');
    expect(seenKey('podcast')).toBe('spotystats-milestones-seen:podcast');
    writeSeen('music', ['listens:1000']);
    expect(readSeen('music')).toEqual(new Set(['listens:1000']));
    expect(readSeen('podcast')).toBeNull();
    expect(
      JSON.parse(localStorage.getItem('spotystats-milestones-seen:music')!),
    ).toEqual(['listens:1000']);
  });
});

describe('the plaque story', () => {
  const pearlJam1000 = m('artist', 1000, '2016-02-23', 'Pearl Jam');
  const pearlJam5000 = m('artist', 5000, '2017-03-02', 'Pearl Jam');
  const pearlJam = m('artist', 10000, '2021-01-02', 'Pearl Jam');
  const ueda5000 = m('artist', 5000, '2024-01-11', '植田真梨恵');
  const ueda = m('artist', 10000, '2025-09-04', '植田真梨恵');
  const listens50k = m(
    'listens',
    50000,
    '2020-02-04',
    'Jerry Was A Race Car Driver',
    'Primus',
  );
  const listens100k = m(
    'listens',
    100000,
    '2024-05-17',
    '彼に守ってほしい10のこと',
    '植田真梨恵',
  );
  const hours7000 = m('hours', 7000, '2025-04-18');
  const hours8000 = m('hours', 8000, '2026-01-23');
  const reached = newestFirst([
    pearlJam1000,
    pearlJam5000,
    pearlJam,
    ueda5000,
    ueda,
    listens50k,
    listens100k,
    hours7000,
    hours8000,
  ]);

  it('tells the plaque story of an artist, a listen and hours', () => {
    expect(plaqueStory(ueda, reached)).toEqual({
      figure: '10,000',
      unit: 'counted listens of',
      name: '植田真梨恵',
      line: 'Reached on Sep 4, 2025. The second artist to get here, after Pearl Jam in Jan 2021.',
      more: '5,000 to 10,000 took 602 days.',
      plain: '植田真梨恵 reached 10,000 counted listens on Sep 4, 2025.',
      spoken: 'Gold milestone:',
      pill: '10K',
    });
    expect(plaqueStory(pearlJam1000, reached)).toEqual({
      figure: '1,000',
      unit: 'counted listens of',
      name: 'Pearl Jam',
      line: 'Reached on Feb 23, 2016. The first artist to get here.',
      plain: 'Pearl Jam reached 1,000 counted listens on Feb 23, 2016.',
      spoken: 'Bronze milestone:',
      pill: '1K',
    });

    expect(plaqueStory(listens100k, reached)).toEqual({
      figure: '100,000',
      suffix: 'th',
      unit: 'counted listen',
      name: '彼に守ってほしい10のこと',
      by: 'by 植田真梨恵',
      line: 'Played on May 17, 2024.',
      more: '1,564 days after the 50,000th, Jerry Was A Race Car Driver by Primus.',
      plain:
        'My 100,000th counted listen was 彼に守ってほしい10のこと by 植田真梨恵, on May 17, 2024.',
      spoken: 'Archive milestone:',
      pill: '100K',
    });
    expect(plaqueStory(listens50k, reached).more).toBeUndefined();

    const hours = plaqueStory(hours8000, reached);
    expect(hours).toEqual({
      figure: '8,000',
      unit: 'measured hours of music',
      line: 'Reached on Jan 23, 2026. About 333 days of nonstop music.',
      more: '7,000 to 8,000 hours took 280 days.',
      plain: 'I reached 8,000 measured hours of music on Jan 23, 2026.',
      spoken: 'Archive milestone:',
      pill: '8,000 h',
    });
    expect(hours.line).toMatch(/About 333 days of nonstop music\.$/);
  });

  it('names at most two artists before, then counts in words and digits', () => {
    const at = (n: number) =>
      newestFirst(
        Array.from({ length: n }, (_, i) =>
          m(
            'artist',
            1000,
            `2020-01-${String(i + 1).padStart(2, '0')}`,
            `A${i}`,
          ),
        ),
      );
    const third = at(3);
    expect(plaqueStory(third[0], third).line).toBe(
      'Reached on Jan 3, 2020. The third artist to get here, after A0 in Jan 2020 and A1 in Jan 2020.',
    );
    const ordinals = [4, 10, 11, 12, 13, 21, 22, 23, 24].map((n) => {
      const list = at(n);
      return plaqueStory(list[0], list).line.split('. ')[1];
    });
    expect(ordinals).toEqual([
      'The fourth artist in your archive to reach 1,000.',
      'The tenth artist in your archive to reach 1,000.',
      'The 11th artist in your archive to reach 1,000.',
      'The 12th artist in your archive to reach 1,000.',
      'The 13th artist in your archive to reach 1,000.',
      'The 21st artist in your archive to reach 1,000.',
      'The 22nd artist in your archive to reach 1,000.',
      'The 23rd artist in your archive to reach 1,000.',
      'The 24th artist in your archive to reach 1,000.',
    ]);
  });

  it('orders same-day marks by when they happened, newest first in the answer', () => {
    const later = m('artist', 1000, '2024-06-01', 'Almafuerte');
    const earlier = m('artist', 1000, '2024-06-01', 'Korn');
    const list = [later, earlier];
    expect(plaqueStory(earlier, list).line).toBe(
      'Reached on Jun 1, 2024. The first artist to get here.',
    );
    expect(plaqueStory(later, list).line).toBe(
      'Reached on Jun 1, 2024. The second artist to get here, after Korn in Jun 2024.',
    );
  });

  it('matches an artist’s earlier mark by key, not by name', () => {
    const before = {
      ...m('artist', 1000, '2020-01-01', 'Ran'),
      artist: { key: 'ran-other', name: 'Ran' },
      id: 'artist:1000:ran-other',
    };
    const now = m('artist', 5000, '2025-09-26', 'Ran');
    expect(plaqueStory(now, [now, before]).more).toBeUndefined();
  });

  it('tells a song’s story, with its artist and its earlier mark', () => {
    const first = m('song', 250, '2020-01-01', 'Supersonic', 'Oasis');
    const second = m('song', 250, '2021-03-05', 'Alive', 'Pearl Jam');
    const again = m('song', 500, '2022-03-05', 'Supersonic', 'Oasis');
    const list = newestFirst([first, second, again]);
    expect(plaqueStory(second, list)).toEqual({
      figure: '250',
      unit: 'counted listens of',
      name: 'Alive',
      by: 'by Pearl Jam',
      line: 'Reached on Mar 5, 2021. The second song to get here, after Supersonic in Jan 2020.',
      plain: 'Alive by Pearl Jam reached 250 counted listens on Mar 5, 2021.',
      spoken: 'Bronze milestone:',
      pill: '250',
    });
    expect(plaqueStory(again, list)).toMatchObject({
      line: 'Reached on Mar 5, 2022. The first song to get here.',
      more: '250 to 500 took 794 days.',
      spoken: 'Silver milestone:',
    });
  });

  it('leaves out a song’s place when older song marks may be missing', () => {
    const songs = Array.from({ length: MILESTONE_RULES.kept }, (_, i) =>
      m('song', 250, `2020-01-01`, `S${i}`),
    );
    expect(plaqueStory(songs[0], songs).line).toBe('Reached on Jan 1, 2020.');
    const fewer = songs.slice(0, MILESTONE_RULES.kept - 1);
    expect(plaqueStory(fewer[0], fewer).line).toBe(
      `Reached on Jan 1, 2020. The ${MILESTONE_RULES.kept - 1}th song in your archive to reach 250.`,
    );
  });

  it('says one day, not one days', () => {
    const a = m('artist', 1000, '2024-01-01', 'Fast');
    const b = m('artist', 5000, '2024-01-02', 'Fast');
    expect(plaqueStory(b, [b, a]).more).toBe('1,000 to 5,000 took 1 day.');
  });
});

describe('how an unlock opens', () => {
  it('gives songs and bronze the card, and gold, silver and archive the full show', () => {
    expect(fullShow(m('artist', 10000, '2025-01-01'))).toBe(true);
    expect(fullShow(m('artist', 5000, '2025-01-01'))).toBe(true);
    expect(fullShow(m('listens', 100000, '2025-01-01'))).toBe(true);
    expect(fullShow(m('hours', 100, '2025-01-01'))).toBe(true);
    expect(fullShow(m('artist', 1000, '2025-01-01'))).toBe(false);
    expect(fullShow(m('song', 1000, '2025-01-01'))).toBe(false);
    expect(fullShow(m('song', 500, '2025-01-01'))).toBe(false);
    expect(fullShow(m('song', 250, '2025-01-01'))).toBe(false);
  });
});
