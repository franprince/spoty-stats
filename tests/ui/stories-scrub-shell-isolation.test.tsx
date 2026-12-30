import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import type {
  ListeningStories as StoryData,
  StoryMonth,
  StoryValue,
} from '../../src/shared/listening-stories';
import { mountApp } from './fixtures/app-harness';

const {
  periodControlRenderSpy,
  sectionRailRenderSpy,
  exploreRenderSpy,
  listeningStoriesRenderSpy,
  lifeChaptersRenderSpy,
} = vi.hoisted(() => ({
  periodControlRenderSpy: vi.fn(),
  sectionRailRenderSpy: vi.fn(),
  exploreRenderSpy: vi.fn(),
  listeningStoriesRenderSpy: vi.fn(),
  lifeChaptersRenderSpy: vi.fn(),
}));

vi.mock(
  '../../src/components/filters/PeriodControl',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../src/components/filters/PeriodControl')
      >();
    return {
      ...actual,
      PeriodControl: (props: Parameters<typeof actual.PeriodControl>[0]) => {
        periodControlRenderSpy();
        return actual.PeriodControl(props);
      },
    };
  },
);

vi.mock('../../src/components/SectionRail', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../src/components/SectionRail')>();
  return {
    ...actual,
    SectionRail: (props: Parameters<typeof actual.SectionRail>[0]) => {
      sectionRailRenderSpy();
      return actual.SectionRail(props);
    },
  };
});

vi.mock('../../src/components/Explore', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../src/components/Explore')>();
  return {
    ...actual,
    Explore: (props: Parameters<typeof actual.Explore>[0]) => {
      exploreRenderSpy();
      return actual.Explore(props);
    },
  };
});

vi.mock('../../src/components/ListeningStories', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/ListeningStories')
    >();
  return {
    ...actual,
    ListeningStories: (
      props: Parameters<typeof actual.ListeningStories>[0],
    ) => {
      listeningStoriesRenderSpy();
      return actual.ListeningStories(props);
    },
  };
});

vi.mock('../../src/components/explore/LifeChapters', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/explore/LifeChapters')
    >();
  return {
    ...actual,
    LifeChapters: (props: Parameters<typeof actual.LifeChapters>[0]) => {
      lifeChaptersRenderSpy();
      return actual.LifeChapters(props);
    },
  };
});

function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  for (let [y, m] = from.split('-').map(Number); ; m++) {
    if (m > 12) [y, m] = [y + 1, 1];
    const next = `${y}-${String(m).padStart(2, '0')}`;
    if (next > to) return months;
    months.push(next);
  }
}

const ARTISTS = ['Radiohead', 'Bjork', 'Portishead', 'Boards of Canada'];
const GENRES = ['Rock', 'Electronic', 'Trip Hop', 'Ambient'];

const STORIES_120: StoryData = (() => {
  const monthKeys = monthsBetween('2016-01', '2025-12');
  const makeValue = (
    key: string,
    name: string,
    share: number,
    events: number,
  ): StoryValue => ({
    key,
    name,
    events,
    share,
    measured_ms: events * 180000,
    time_share: share,
  });
  const months: StoryMonth[] = monthKeys.map((month, idx) => {
    const artist = ARTISTS[idx % ARTISTS.length];
    const genre = GENRES[idx % GENRES.length];
    const events = 40 + (idx % 12) * 5;
    return {
      month,
      events,
      measured_ms: events * 180000,
      measured_events: events,
      active_days: 18,
      partial: false,
      supported: true,
      artists: [
        makeValue(
          `artist-${artist.toLowerCase().replace(/\s+/g, '-')}`,
          artist,
          0.6,
          Math.round(events * 0.6),
        ),
      ],
      genres: [
        makeValue(
          genre.toLowerCase().replace(/\s+/g, '-'),
          genre,
          0.6,
          Math.round(events * 0.6),
        ),
      ],
      genre_artists: {},
      genre_coverage: 1,
    };
  });
  return {
    revision: 'stories-120',
    era_names: [],
    mapping_revision: 'map-1',
    from: '2016-01-01',
    to: '2025-12-31',
    truncated: false,
    rules: [],
    months,
    artist_categories: ARTISTS.map((name) =>
      makeValue(
        `artist-${name.toLowerCase().replace(/\s+/g, '-')}`,
        name,
        0.25,
        300,
      ),
    ),
    genre_categories: GENRES.map((name) =>
      makeValue(name.toLowerCase().replace(/\s+/g, '-'), name, 0.25, 300),
    ),
    turning_points: [],
  };
})();

function apiResponder(input: string) {
  const parsed = new URL(input, 'http://local');
  if (parsed.pathname === '/api/preferences') {
    return { values: { timezone: 'UTC' } };
  }
  if (parsed.pathname === '/api/analytics/freshness') {
    return {
      revision: 3,
      first_day: '2016-01-01',
      last_day: '2025-12-31',
    };
  }
  if (parsed.pathname === '/api/archive') {
    return {
      coverage: {
        first: '2016-01-01T00:00:00.000Z',
        last: '2025-12-31T00:00:00.000Z',
        revision: 3,
        review: 0,
      },
    };
  }
  if (parsed.pathname === '/api/chapters') {
    return {
      chapters: [
        {
          id: 'chap-alpha',
          title: 'Winter in Berlin',
          note: 'Cold mornings.',
          from_day: '2024-01-01',
          to_day: '2024-01-31',
        },
        {
          id: 'chap-beta',
          title: 'Spring in Lisbon',
          note: 'Sunny afternoons.',
          from_day: '2024-02-01',
          to_day: '2024-03-31',
        },
      ],
    };
  }
  if (parsed.pathname === '/api/chapter-summary') {
    return {
      summary: {
        events: 20,
        measured_ms: 3600000,
        measured_events: 20,
        active_days: 10,
        unique_tracks: 5,
        unique_artists: 2,
        unique_albums: 2,
      },
      artists: [],
    };
  }
  if (parsed.pathname === '/api/listening-stories') {
    return STORIES_120;
  }
  if (parsed.pathname === '/api/listening-stories/favorites') {
    return {
      kind: parsed.searchParams.get('kind') || 'artist',
      metric: parsed.searchParams.get('metric') || 'events',
      entities: [],
      windows: [],
      moments: [],
      media: {},
    };
  }
  if (parsed.pathname === '/api/listening-stories/origins') {
    return {
      months: [],
      origins: {
        entries: [],
        artists: [],
        countries: [],
        unknown_events: 0,
      },
    };
  }
  return {};
}

function clearRenderSpies() {
  periodControlRenderSpy.mockClear();
  sectionRailRenderSpy.mockClear();
  exploreRenderSpy.mockClear();
  listeningStoriesRenderSpy.mockClear();
  lifeChaptersRenderSpy.mockClear();
}

afterEach(() => {
  cleanup();
  clearRenderSpies();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

it('scrubs 20 consecutive months on a 120-month archive with zero shell, Explore, ListeningStories, or hidden sibling re-renders and syncs SectionRail on navigation', async () => {
  const user = userEvent.setup();
  const { client } = mountApp({
    path: '/?tab=explore&section=chapters',
    responder: apiResponder,
    revision: {
      revision: 3,
      catalog_revision: 1,
      version: 'test',
      instance: 'test',
      day: '2025-12-31',
      first_day: '2016-01-01',
      last_day: '2025-12-31',
    },
  });

  // Visit Life chapters first so it stays mounted as a hidden Explore sibling.
  await screen.findByRole('heading', { name: 'Spring in Lisbon' });
  expect(lifeChaptersRenderSpy).toHaveBeenCalled();

  const exploreNav = screen.getByRole('navigation', {
    name: 'Explore sections',
  });
  await user.click(within(exploreNav).getByRole('link', { name: 'Stories' }));

  await screen.findByRole('heading', { name: 'Your soundtrack by month' });
  const slider = screen.getByRole('slider', { name: 'Shared era timeline' });
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(slider).toHaveValue('0');

  const pushSpy = vi.spyOn(history, 'pushState');
  const replaceSpy = vi.spyOn(history, 'replaceState');
  clearRenderSpies();

  // Scrub 20 consecutive months via the shared timeline slider.
  for (let index = 1; index <= 20; index++) {
    fireEvent.change(slider, { target: { value: String(index) } });
    const expectedMonth = STORIES_120.months[index].month;
    expect(window.location.search).toBe(
      `?tab=explore&section=stories&month=${expectedMonth}`,
    );
  }

  expect(slider).toHaveValue('20');
  expect(pushSpy).not.toHaveBeenCalled();
  expect(replaceSpy).toHaveBeenCalledTimes(20);

  // Zero re-renders of shell controls, Explore, ListeningStories, or hidden LifeChapters sibling.
  expect(periodControlRenderSpy).not.toHaveBeenCalled();
  expect(sectionRailRenderSpy).not.toHaveBeenCalled();
  expect(exploreRenderSpy).not.toHaveBeenCalled();
  expect(listeningStoriesRenderSpy).not.toHaveBeenCalled();
  expect(lifeChaptersRenderSpy).not.toHaveBeenCalled();

  // Leaving Stories for Life chapters updates the SectionRail Stories link href to the last scrubbed month.
  const expectedLastMonth = STORIES_120.months[20].month;
  await user.click(
    within(exploreNav).getByRole('link', { name: 'Life chapters' }),
  );
  await waitFor(() =>
    expect(window.location.search).toBe('?tab=explore&section=chapters'),
  );

  const storiesLink = within(exploreNav).getByRole('link', { name: 'Stories' });
  expect(storiesLink).toHaveAttribute(
    'href',
    `?tab=explore&section=stories&month=${expectedLastMonth}`,
  );

  // Returning to Stories restores the exact last scrubbed month.
  await user.click(storiesLink);
  await waitFor(() =>
    expect(window.location.search).toBe(
      `?tab=explore&section=stories&month=${expectedLastMonth}`,
    ),
  );
  await waitFor(() =>
    expect(
      screen.getByRole('slider', { name: 'Shared era timeline' }),
    ).toHaveValue('20'),
  );
});
