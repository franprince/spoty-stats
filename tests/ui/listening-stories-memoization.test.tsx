import { afterEach, expect, it, vi } from 'vitest';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { ListeningStories } from '../../src/components/ListeningStories';
import { Favorites } from '../../src/components/listening-stories/Favorites';
import { MonthStage } from '../../src/components/listening-stories/MonthStage';
import {
  Landscape,
  type LandscapePoint,
  type LandscapeSeries,
} from '../../src/components/listening-stories/Landscape';
import { oneDecimal } from '../../src/components/listening-stories/story-values';
import type {
  ListeningStories as StoryData,
  ListeningStoriesOrigins,
  StoryMonth,
  StoryValue,
  TurningPoint,
} from '../../src/shared/listening-stories';
import type { FavoriteTimelinePart } from '../../src/shared/listening-stories-favorites';
import { renderWithQuery } from './fixtures/query-harness';

const {
  useShownSpy,
  useQueryClientSpy,
  identityColorSpy,
  originsQuerySpy,
  valueOfSpy,
  countryLabelSpy,
  entityDetailsSpy,
  useEntityDetailsSpy,
} = vi.hoisted(() => ({
  useShownSpy: vi.fn(),
  useQueryClientSpy: vi.fn(),
  identityColorSpy: vi.fn(),
  originsQuerySpy: vi.fn(),
  valueOfSpy: vi.fn(),
  countryLabelSpy: vi.fn(),
  entityDetailsSpy: vi.fn(),
  useEntityDetailsSpy: vi.fn(),
}));

vi.mock('../../src/components/use-shown', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../src/components/use-shown')>();
  return {
    ...actual,
    useShown: <T extends Element = HTMLElement>() => {
      useShownSpy();
      return actual.useShown<T>();
    },
  };
});

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>();
  return {
    ...actual,
    useQueryClient: (...args: Parameters<typeof actual.useQueryClient>) => {
      useQueryClientSpy();
      return actual.useQueryClient(...args);
    },
  };
});

vi.mock('../../src/components/motion/identityColor', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/motion/identityColor')
    >();
  return {
    ...actual,
    identityColor: (key: string) => {
      identityColorSpy(key);
      return actual.identityColor(key);
    },
  };
});

vi.mock(
  '../../src/components/listening-stories/origins-query',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../src/components/listening-stories/origins-query')
      >();
    return {
      ...actual,
      originsQuery: (query: string) => {
        originsQuerySpy(query);
        return actual.originsQuery(query);
      },
    };
  },
);

vi.mock(
  '../../src/components/listening-stories/story-values',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../src/components/listening-stories/story-values')
      >();
    return {
      ...actual,
      valueOf: (
        item: Parameters<typeof actual.valueOf>[0],
        metric: Parameters<typeof actual.valueOf>[1],
      ) => {
        valueOfSpy(item.key, metric);
        return actual.valueOf(item, metric);
      },
    };
  },
);

vi.mock('../../src/shared/countries', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../src/shared/countries')>();
  return {
    ...actual,
    countryLabel: (code: string) => {
      countryLabelSpy(code);
      return actual.countryLabel(code);
    },
  };
});

vi.mock('../../src/components/EntityDetails', () => ({
  EntityDetails: (props: {
    kind: string;
    item: { key: string; name: string };
    timezone: string;
    close: () => void;
  }) => {
    entityDetailsSpy(props);
    return (
      <div role="dialog" aria-label={`Details for ${props.item.name}`}>
        <span>{props.item.name}</span>
        <span>{props.timezone}</span>
        <button type="button" onClick={props.close}>
          Close details
        </button>
      </div>
    );
  },
}));

vi.mock(
  '../../src/components/entity-details-context',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../src/components/entity-details-context')
      >();
    return {
      ...actual,
      useEntityDetails: () => {
        useEntityDetailsSpy();
        return actual.useEntityDetails();
      },
    };
  },
);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useShownSpy.mockClear();
  useQueryClientSpy.mockClear();
  identityColorSpy.mockClear();
  originsQuerySpy.mockClear();
  valueOfSpy.mockClear();
  countryLabelSpy.mockClear();
  entityDetailsSpy.mockClear();
  useEntityDetailsSpy.mockClear();
});

const value = (
  key: string,
  share: number,
  events = Math.round(share * 100),
  hours = share * 2,
): StoryValue => ({
  key,
  name: key,
  events,
  share,
  measured_ms: Math.round(hours * 3600000),
  time_share: share,
});

const makeMonth = (
  date: string,
  events: number,
  artists: StoryValue[],
  genres: StoryValue[],
): StoryMonth => ({
  month: date,
  events,
  measured_ms: events * 180000,
  measured_events: events,
  active_days: events ? 15 : 0,
  partial: false,
  supported: events > 0,
  artists,
  genres,
  genre_artists: {},
  genre_coverage: events ? 1 : 0,
});

const fixture: StoryData = {
  revision: 'memo-test',
  era_names: [],
  mapping_revision: 'test-v1',
  from: '2025-01-01',
  to: '2025-03-31',
  truncated: false,
  rules: ['Synthetic fixture.'],
  months: [
    makeMonth(
      '2025-01',
      200,
      [value('ArtistA', 0.8, 160, 8), value('ArtistB', 0.2, 40, 2)],
      [value('Rock', 0.7, 140, 7), value('Jazz', 0.3, 60, 3)],
    ),
    makeMonth(
      '2025-02',
      100,
      [value('ArtistA', 0.4, 40, 2), value('ArtistB', 0.2, 20, 1)],
      [value('Rock', 0.4, 40, 2), value('Jazz', 0.6, 60, 3)],
    ),
    makeMonth(
      '2025-03',
      100,
      [value('ArtistA', 0.2, 20, 1), value('ArtistB', 0.4, 40, 2)],
      [value('Rock', 0.2, 20, 1), value('Jazz', 0.8, 80, 4)],
    ),
  ],
  artist_categories: [value('ArtistA', 0.5), value('ArtistB', 0.5)],
  genre_categories: [value('Rock', 0.5), value('Jazz', 0.5)],
  turning_points: [],
};

const originsFixture: ListeningStoriesOrigins = {
  months: [
    {
      month: '2025-01',
      countries: [value('AR', 1, 200, 10)],
      origin_coverage: 1,
    },
    {
      month: '2025-02',
      countries: [value('UY', 1, 100, 5)],
      origin_coverage: 1,
    },
    {
      month: '2025-03',
      countries: [value('AR', 1, 100, 5)],
      origin_coverage: 1,
    },
  ],
  origins: {
    entries: [],
    artists: [
      { key: 'ArtistA', name: 'ArtistA', events: 220, countries: ['AR'] },
      { key: 'ArtistB', name: 'ArtistB', events: 100, countries: ['UY'] },
    ],
    countries: [
      { ...value('AR', 0.7), artist_count: 1 },
      { ...value('UY', 0.3), artist_count: 1 },
    ],
    unknown_events: 0,
  },
};

const favoritesPart: FavoriteTimelinePart = {
  kind: 'artist',
  metric: 'events',
  entities: [
    ['ArtistA', 'ArtistA', '2025-01-01'],
    ['ArtistB', 'ArtistB', '2025-01-01'],
  ],
  windows: [
    {
      to: '2025-01-28',
      events: 100,
      measured_events: 100,
      measured_ms: 3600000,
      active_days: 12,
      supported: true,
      ranks: [
        [0, 60, 2160000, 8],
        [1, 40, 1440000, 8],
      ],
    },
  ],
  moments: [],
  media: {},
};

function mountStories() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.startsWith('/api/listening-stories/favorites?')
        ? new Response(JSON.stringify(favoritesPart))
        : url.startsWith('/api/listening-stories/origins?')
          ? new Response(JSON.stringify(originsFixture))
          : url.startsWith('/api/artist-origins/artists?')
            ? new Response(
                JSON.stringify({
                  total: 1,
                  archive_total: 2,
                  artists: [
                    {
                      key: 'ArtistA',
                      name: 'ArtistA',
                      count: 220,
                      ms: 0,
                      rank: 1,
                    },
                  ],
                }),
              )
            : new Response(JSON.stringify(fixture)),
    ),
  );
  const view = renderWithQuery(
    <ListeningStories active query="timezone=UTC&content=music" />,
    { defaultOptions: { queries: { retry: false, gcTime: 0 } } },
  );
  return { client: view.client, view };
}

it('does not re-render Favorites, OriginEditor, or memoized Landscape bands and table when playback.index advances', async () => {
  const user = userEvent.setup();
  const { view } = mountStories();
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  // Wait for Favorites to finish its initial render.
  const favSection = screen
    .getByRole('heading', { name: 'New favorites & changing loyalties' })
    .closest('section')!;
  await within(favSection).findByRole('slider', { name: 'Favorite timeline' });

  // Open both secondary panels so memoization of their mounted subtrees is exercised.
  await user.click(screen.getByText('Musical eras'));
  await user.click(screen.getByText('Your music around the world'));
  await screen.findByRole('heading', {
    name: 'Where your soundtrack came from',
  });

  expect(useShownSpy).toHaveBeenCalled();
  expect(useQueryClientSpy).toHaveBeenCalled();

  useShownSpy.mockClear();
  useQueryClientSpy.mockClear();
  const fromEntriesSpy = vi.spyOn(Object, 'fromEntries');

  const controls = within(
    screen
      .getByRole('slider', { name: 'Shared era timeline' })
      .closest('.story-controls')! as HTMLElement,
  );
  const cursorsBefore = Array.from(
    document.querySelectorAll(
      '.story-genre-room .story-cursor, .story-secondary .story-cursor',
    ),
  ).map((el) => el.getAttribute('x1'));
  expect(cursorsBefore).toEqual(['0', '0']);

  await user.click(controls.getByRole('button', { name: 'Next step' }));

  const cursorsAfter = Array.from(
    document.querySelectorAll(
      '.story-genre-room .story-cursor, .story-secondary .story-cursor',
    ),
  ).map((el) => el.getAttribute('x1'));
  expect(cursorsAfter).toEqual(['360', '360']);

  // Memoized subtrees and timeline derivations skipped re-rendering on playback tick.
  expect(useShownSpy).not.toHaveBeenCalled();
  expect(useQueryClientSpy).not.toHaveBeenCalled();
  expect(fromEntriesSpy).not.toHaveBeenCalled();

  view.unmount();
});

it('does not re-render the origin editor with an artist selected when playback.index advances', async () => {
  const user = userEvent.setup();
  const { client, view } = mountStories();
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  await user.click(screen.getByText('Your music around the world'));
  await user.click(
    await screen.findByText('Add or correct sourced artist geography'),
  );
  await user.click(screen.getByRole('combobox', { name: /Archive artist/ }));
  await user.click(await screen.findByRole('option', { name: /^ArtistA · / }));
  // The selected artist's form (the editor's only useQueryClient caller) is open.
  expect(screen.getByLabelText('Public source URL')).toBeInTheDocument();
  expect(useQueryClientSpy).toHaveBeenCalled();
  // Let the editor's own follow-up work (debounced search for the chosen name)
  // settle, so only playback ticks remain.
  await waitFor(() =>
    expect(
      client.getQueryState([
        'listening-stories',
        'timezone=UTC&content=music',
        'origin-artists',
        'ArtistA',
      ])?.status,
    ).toBe('success'),
  );
  await new Promise((resolve) => setTimeout(resolve, 50));
  useQueryClientSpy.mockClear();

  const controls = within(
    screen
      .getByRole('slider', { name: 'Shared era timeline' })
      .closest('.story-controls')! as HTMLElement,
  );
  await user.click(controls.getByRole('button', { name: 'Next step' }));
  await user.click(controls.getByRole('button', { name: 'Next step' }));

  expect(useQueryClientSpy).not.toHaveBeenCalled();
  expect(screen.getByRole('combobox', { name: /Archive artist/ })).toHaveValue(
    'ArtistA',
  );

  view.unmount();
});

it('keeps collapsed secondary panels unmounted and skips their work on playback ticks', async () => {
  const user = userEvent.setup();
  const { view } = mountStories();
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  const favSection = screen
    .getByRole('heading', { name: 'New favorites & changing loyalties' })
    .closest('section')!;
  await within(favSection).findByRole('slider', { name: 'Favorite timeline' });

  const erasDetails = screen.getByText('Musical eras').closest('details')!;
  expect(erasDetails.querySelector('.story-cursor')).toBeNull();
  expect(
    within(erasDetails).queryByRole('heading', { name: 'Jan 2025 · artists' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('heading', {
      name: 'Where your soundtrack came from',
    }),
  ).not.toBeInTheDocument();
  expect(useQueryClientSpy).not.toHaveBeenCalled();

  const fromEntriesSpy = vi.spyOn(Object, 'fromEntries');
  const controls = within(
    screen
      .getByRole('slider', { name: 'Shared era timeline' })
      .closest('.story-controls')! as HTMLElement,
  );
  await user.click(controls.getByRole('button', { name: 'Next step' }));

  expect(fromEntriesSpy).not.toHaveBeenCalled();
  expect(useQueryClientSpy).not.toHaveBeenCalled();
  expect(erasDetails.querySelector('.story-cursor')).toBeNull();
  expect(
    screen.queryByRole('heading', {
      name: 'Where your soundtrack came from',
    }),
  ).not.toBeInTheDocument();

  // Opening each panel later mounts it synced to the current playback month (2025-02).
  await user.click(screen.getByText('Musical eras'));
  expect(erasDetails.querySelector('.story-cursor')?.getAttribute('x1')).toBe(
    '360',
  );
  expect(
    within(erasDetails).getByRole('heading', { name: 'Feb 2025 · artists' }),
  ).toBeInTheDocument();

  await user.click(screen.getByText('Your music around the world'));
  const originSection = (
    await screen.findByRole('heading', {
      name: 'Where your soundtrack came from',
    })
  ).closest('section')!;
  expect(
    within(originSection).getByRole('button', { name: /Uruguay\s*100%/ }),
  ).toBeInTheDocument();

  view.unmount();
});

it('isolates Landscape cursor updates from memoized bands, legend, and monthly table', () => {
  const series: LandscapeSeries[] = [
    { key: 'Rock', name: 'Rock' },
    { key: 'Jazz', name: 'Jazz' },
  ];
  const points: LandscapePoint[] = [
    { month: '2025-01', values: { Rock: 70, Jazz: 30 } },
    { month: '2025-02', values: { Rock: 40, Jazz: 60 } },
    { month: '2025-03', values: { Rock: 20, Jazz: 80 } },
  ];
  const onSelect = vi.fn();
  const onSeek = vi.fn();

  const { rerender, container } = render(
    <Landscape
      series={series}
      points={points}
      index={0}
      selected=""
      onSelect={onSelect}
      onSeek={onSeek}
      unit="% of recorded events"
    />,
  );
  expect(container.querySelector('.story-cursor')?.getAttribute('x1')).toBe(
    '0',
  );

  identityColorSpy.mockClear();
  const originalFormat = oneDecimal.format;
  const formatSpy = vi.fn((value: number) => originalFormat(value));
  Object.defineProperty(oneDecimal, 'format', {
    configurable: true,
    value: formatSpy,
  });
  const toLocaleSpy = vi.spyOn(Number.prototype, 'toLocaleString');

  try {
    // Advancing only index updates the cursor line without re-rendering bands, legend, or table.
    rerender(
      <Landscape
        series={series}
        points={points}
        index={2}
        selected=""
        onSelect={onSelect}
        onSeek={onSeek}
        unit="% of recorded events"
      />,
    );
    expect(container.querySelector('.story-cursor')?.getAttribute('x1')).toBe(
      '720',
    );
    expect(identityColorSpy).not.toHaveBeenCalled();
    expect(formatSpy).not.toHaveBeenCalled();
    expect(toLocaleSpy).not.toHaveBeenCalled();

    // Changing selected updates bands and legend opacity/aria-pressed without re-rendering the table.
    rerender(
      <Landscape
        series={series}
        points={points}
        index={2}
        selected="Rock"
        onSelect={onSelect}
        onSeek={onSeek}
        unit="% of recorded events"
      />,
    );
    expect(identityColorSpy).toHaveBeenCalled();
    // Only the 3 Y-axis ticks format numbers inside LandscapeBands; the 6 table cells stay memoized.
    expect(formatSpy).toHaveBeenCalledTimes(3);
    expect(toLocaleSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Rock' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  } finally {
    delete (oneDecimal as Partial<Intl.NumberFormat>).format;
  }
});

it('updates Landscape charts, monthly tables, and MonthStage scale when date range, measure, or selections change', async () => {
  const user = userEvent.setup();
  const { view } = mountStories();
  await screen.findByRole('heading', { name: /Your soundtrack/ });

  const genreSection = screen
    .getByRole('heading', { name: 'Genre landscape' })
    .closest('section')!;
  const artistDetails = screen.getByText('Musical eras').closest('details')!;

  // Initial MonthStage scale uses maxShare = 0.8 (from 2025-01 ArtistA).
  // Advance to 2025-02 where ArtistA has 0.4 share -> bar width is 0.4 / 0.8 = 50%.
  const controls = within(
    screen
      .getByRole('slider', { name: 'Shared era timeline' })
      .closest('.story-controls')! as HTMLElement,
  );
  await user.click(controls.getByRole('button', { name: 'Next step' }));
  const stageBefore = screen.getByRole('group', {
    name: 'Monthly artist ranking',
  });
  const artistABarBefore = within(stageBefore)
    .getByRole('button', { name: /ArtistA/ })
    .querySelector('.month-rank-track span') as HTMLElement;
  expect(artistABarBefore.style.width).toBe('50%');

  // Open Monthly values in Genre landscape.
  await user.click(within(genreSection).getByText(/^Monthly values/));
  expect(within(genreSection).getAllByRole('row')).toHaveLength(4); // header + 3 months

  // Change measure to events and verify both Landscape tables update.
  await user.click(screen.getByText('Musical eras'));
  await user.selectOptions(
    within(genreSection).getByLabelText('Landscape measure'),
    'events',
  );
  expect(
    within(genreSection).getByText('Monthly values (recorded events)'),
  ).toBeInTheDocument();
  expect(
    within(artistDetails).getByText('Monthly values (recorded events)'),
  ).toBeInTheDocument();

  // Select a genre in the legend and an artist in Musical eras legend.
  const rockLegendButton = within(
    genreSection.querySelector('.story-legend')! as HTMLElement,
  ).getByRole('button', { name: 'Rock' });
  await user.click(rockLegendButton);
  expect(rockLegendButton).toHaveAttribute('aria-pressed', 'true');

  const artistLegendButton = within(
    artistDetails.querySelector('.story-legend')! as HTMLElement,
  ).getByRole('button', { name: 'ArtistB' });
  await user.click(artistLegendButton);
  expect(artistLegendButton).toHaveAttribute('aria-pressed', 'true');

  view.unmount();
});

it('skips Origins renders while collapsed and syncs month with preserved state on reopen', async () => {
  const user = userEvent.setup();
  const { view } = mountStories();
  await screen.findByRole('heading', { name: /Your soundtrack/ });

  const worldToggle = screen.getByText('Your music around the world');
  await user.click(worldToggle);
  const originSection = (
    await screen.findByRole('heading', {
      name: 'Where your soundtrack came from',
    })
  ).closest('section')!;

  // Select a country and fill in part of the OriginEditor form before collapsing.
  await user.click(
    within(originSection).getByRole('button', { name: /Argentina\s*100%/ }),
  );
  expect(
    within(originSection).getByRole('heading', {
      name: 'Argentina · contributing artists',
    }),
  ).toBeInTheDocument();

  await user.click(
    within(originSection).getByText('Add or correct sourced artist geography'),
  );
  await user.click(screen.getByRole('combobox', { name: /Archive artist/ }));
  await user.click(await screen.findByRole('option', { name: /^ArtistA · / }));
  const sourceInput = screen.getByLabelText('Public source URL');
  await user.type(sourceInput, 'https://example.org/artist-a');

  // Collapse the world map panel.
  await user.click(worldToggle);
  expect(worldToggle.closest('details')).not.toHaveAttribute('open');

  // Clear spy and advance playback across ticks while collapsed.
  originsQuerySpy.mockClear();
  const controls = within(
    screen
      .getByRole('slider', { name: 'Shared era timeline' })
      .closest('.story-controls')! as HTMLElement,
  );
  await user.click(controls.getByRole('button', { name: 'Next step' }));
  await user.click(controls.getByRole('button', { name: 'Next step' }));

  // Zero Origins renders occurred during playback ticks while collapsed.
  expect(originsQuerySpy).not.toHaveBeenCalled();

  // Step back to 2025-02 while collapsed so month visibly differs (AR -> UY).
  await user.click(controls.getByRole('button', { name: 'Previous step' }));
  expect(originsQuerySpy).not.toHaveBeenCalled();

  await user.click(worldToggle);
  expect(worldToggle.closest('details')).toHaveAttribute('open');
  expect(originsQuerySpy).toHaveBeenCalled();

  // Immediately synced to 2025-02 (Uruguay 100%) while preserving selected country and editor draft.
  expect(
    within(originSection).getByRole('button', { name: /Uruguay\s*100%/ }),
  ).toBeInTheDocument();
  expect(
    within(originSection).getByRole('heading', {
      name: 'Argentina · contributing artists',
    }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Public source URL')).toHaveValue(
    'https://example.org/artist-a',
  );

  // Also verify Country measure persists across collapse/reopen.
  await user.selectOptions(
    within(originSection).getByLabelText('Country measure'),
    'artists',
  );
  await user.click(worldToggle);
  await user.click(controls.getByRole('button', { name: 'Next step' }));
  await user.click(worldToggle);
  expect(within(originSection).getByLabelText('Country measure')).toHaveValue(
    'artists',
  );

  view.unmount();
});

it('gates PeriodRanking on genresOpen and skips genre ranking sorts while collapsed', async () => {
  const user = userEvent.setup();
  const { view } = mountStories();
  await screen.findByRole('heading', { name: /Your soundtrack/ });

  const genreSection = screen
    .getByRole('heading', { name: 'Genre landscape' })
    .closest('section')!;
  const genreRanksToggle = within(genreSection).getByText(
    'Genre ranks & attribution',
  );
  const genreRanksDetails = genreRanksToggle.closest('details')!;

  // PeriodRanking is not mounted while Genre ranks & attribution is closed.
  expect(genreRanksDetails).not.toHaveAttribute('open');
  expect(
    within(genreRanksDetails).queryByRole('heading', {
      name: 'Jan 2025 · genres',
    }),
  ).not.toBeInTheDocument();

  // Advance playback while closed: no PeriodRanking renders or valueOf sorts.
  valueOfSpy.mockClear();
  const controls = within(
    screen
      .getByRole('slider', { name: 'Shared era timeline' })
      .closest('.story-controls')! as HTMLElement,
  );
  await user.click(controls.getByRole('button', { name: 'Next step' }));
  expect(valueOfSpy).not.toHaveBeenCalled();
  expect(
    within(genreRanksDetails).queryByRole('heading', {
      name: /· genres$/,
    }),
  ).not.toBeInTheDocument();

  // Expand Genre ranks & attribution: shows active month (2025-02) sorted by share (Jazz 60%, Rock 40%).
  await user.click(genreRanksToggle);
  expect(
    within(genreRanksDetails).getByRole('heading', {
      name: 'Feb 2025 · genres',
    }),
  ).toBeInTheDocument();
  const itemsFeb = within(genreRanksDetails)
    .getAllByRole('listitem')
    .map((li) => li.textContent);
  expect(itemsFeb).toEqual(['Jazz60%', 'Rock40%']);

  // Advancing while open updates to 2025-03 (Jazz 80%, Rock 20%).
  valueOfSpy.mockClear();
  await user.click(controls.getByRole('button', { name: 'Next step' }));
  expect(valueOfSpy).toHaveBeenCalled();
  expect(
    within(genreRanksDetails).getByRole('heading', {
      name: 'Mar 2025 · genres',
    }),
  ).toBeInTheDocument();
  const itemsMar = within(genreRanksDetails)
    .getAllByRole('listitem')
    .map((li) => li.textContent);
  expect(itemsMar).toEqual(['Jazz80%', 'Rock20%']);

  // Unrelated state updates (toggling Recording details & motion) do not re-run PeriodRanking sort.
  valueOfSpy.mockClear();
  await user.click(screen.getByText('Recording details & motion'));
  expect(valueOfSpy).not.toHaveBeenCalled();

  view.unmount();
});

it('skips OriginsMap and OriginsCountryList updates on playback ticks when metric is artists', async () => {
  const user = userEvent.setup();
  const { view } = mountStories();
  await screen.findByRole('heading', { name: /Your soundtrack/ });

  await user.click(screen.getByText('Your music around the world'));
  const originSection = (
    await screen.findByRole('heading', {
      name: 'Where your soundtrack came from',
    })
  ).closest('section')!;
  await user.selectOptions(
    within(originSection).getByLabelText('Country measure'),
    'artists',
  );

  countryLabelSpy.mockClear();
  const sqrtSpy = vi.spyOn(Math, 'sqrt');

  const controls = within(
    screen
      .getByRole('slider', { name: 'Shared era timeline' })
      .closest('.story-controls')! as HTMLElement,
  );
  await user.click(controls.getByRole('button', { name: 'Next step' }));
  await user.click(controls.getByRole('button', { name: 'Next step' }));

  // Neither the SVG map circles nor the country list re-rendered on month ticks.
  expect(sqrtSpy).not.toHaveBeenCalled();
  expect(countryLabelSpy).not.toHaveBeenCalled();

  view.unmount();
});

it('gates collapsed Favorites details and nested moments, skips hidden mutations on ticks, and resolves previous_leaders via names Map', async () => {
  const user = userEvent.setup();
  const multiWindowFavorites: FavoriteTimelinePart = {
    kind: 'artist',
    metric: 'events',
    entities: [
      ['artist-a', 'Artist Alpha', '2025-01-01'],
      ['artist-b', 'Artist Beta', '2025-01-01'],
    ],
    windows: [
      {
        to: '2025-01-28',
        events: 100,
        measured_events: 100,
        measured_ms: 3600000,
        active_days: 12,
        supported: true,
        ranks: [
          [0, 70, 2520000, 10],
          [1, 30, 1080000, 5],
        ],
      },
      {
        to: '2025-02-04',
        events: 100,
        measured_events: 100,
        measured_ms: 3600000,
        active_days: 12,
        supported: true,
        ranks: [
          [1, 65, 2340000, 9],
          [0, 35, 1260000, 6],
        ],
      },
      {
        to: '2025-02-11',
        events: 100,
        measured_events: 100,
        measured_ms: 3600000,
        active_days: 12,
        supported: true,
        ranks: [
          [1, 80, 2880000, 11],
          [0, 20, 720000, 4],
        ],
      },
      {
        to: '2025-02-18',
        events: 100,
        measured_events: 100,
        measured_ms: 3600000,
        active_days: 12,
        supported: true,
        ranks: [
          [1, 85, 3060000, 12],
          [0, 15, 540000, 3],
        ],
      },
    ],
    moments: [
      {
        id: 'moment-lead-change',
        day: '2025-02-04',
        type: 'lead-change',
        keys: ['artist-b'],
        previous_leaders: ['artist-a', 'unknown-artist-key'],
        evidence: 'Artist Beta took the lead in the 28-day window.',
        follow_up: 'Held the lead into the next checkpoint.',
      },
    ],
    media: {},
  };

  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(multiWindowFavorites))),
  );
  const view = renderWithQuery(
    <Favorites query="timezone=UTC&content=music" />,
    { defaultOptions: { queries: { retry: false, gcTime: 0 } } },
  );

  const slider = await screen.findByRole('slider', {
    name: 'Favorite timeline',
  });
  const analysisToggle = screen.getByText(
    'Explore rank history, numbers & listening evidence',
  );
  const analysisDetails = analysisToggle.closest('details')!;

  // Collapsed on initial mount: chart, legend, table, and moments are unmounted.
  expect(analysisDetails).not.toHaveAttribute('open');
  expect(analysisDetails.querySelector('.story-chart')).toBeNull();
  expect(analysisDetails.querySelector('.story-legend')).toBeNull();
  expect(within(analysisDetails).queryByRole('table')).not.toBeInTheDocument();
  expect(analysisDetails.querySelector('.story-moments')).toBeNull();

  // Advancing playback while collapsed performs zero hidden DOM mutations.
  const mutations: MutationRecord[] = [];
  const observer = new MutationObserver((records) => {
    mutations.push(...records);
  });
  observer.observe(analysisDetails, {
    childList: true,
    subtree: true,
    attributes: true,
    characterData: true,
  });

  const controls = within(slider.closest('.story-controls')! as HTMLElement);
  await user.click(controls.getByRole('button', { name: 'Next step' }));
  expect(slider).toHaveValue('1');
  // Spotlight outside <details> still resolves names via the memoized names Map.
  expect(document.querySelector('.favorites-spotlight')).toHaveTextContent(
    'Artist Beta · lead-change',
  );
  expect(mutations).toHaveLength(0);
  expect(analysisDetails.querySelector('.story-chart')).toBeNull();
  observer.disconnect();

  // Opening analysis mounts the chart cursor and table synced to the active window (index 1 -> x1=240).
  await user.click(analysisToggle);
  expect(analysisDetails).toHaveAttribute('open');
  expect(
    analysisDetails.querySelector('.story-cursor')?.getAttribute('x1'),
  ).toBe('240');
  const rows = within(analysisDetails).getAllByRole('row').slice(1);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toHaveTextContent('Artist Beta');
  expect(rows[1]).toHaveTextContent('Artist Alpha');

  // Nested moments disclosure remains unmounted until opened.
  const momentsToggle = within(analysisDetails).getByText(
    'Supported favorite moments (1)',
  );
  const momentsDetails = momentsToggle.closest('details')!;
  expect(momentsDetails).not.toHaveAttribute('open');
  expect(momentsDetails.querySelector('.story-moments')).toBeNull();

  // Open nested moments and select the moment; verify previous_leaders uses names Map (no flatMap scan) and keeps raw fallback.
  await user.click(momentsToggle);
  expect(momentsDetails).toHaveAttribute('open');
  expect(momentsDetails.querySelector('.story-moments')).not.toBeNull();

  const flatMapSpy = vi.spyOn(Array.prototype, 'flatMap');
  await user.click(
    within(momentsDetails).getByRole('button', {
      name: '2025-02-04 · lead-change',
    }),
  );
  expect(
    within(momentsDetails).getByText(
      'Previous leaders: Artist Alpha, unknown-artist-key.',
    ),
  ).toBeInTheDocument();
  // Stage rows still use flatMap over at most 3 neighboring windows, while previous_leaders does not scan all 4 windows.
  expect(flatMapSpy).toHaveBeenCalledTimes(1);
  expect((flatMapSpy.mock.contexts[0] as unknown[]).length).toBeLessThanOrEqual(
    3,
  );

  // Closing the parent analysis disclosure while nested moments is open resets momentsOpen.
  await user.click(analysisToggle);
  expect(analysisDetails).not.toHaveAttribute('open');
  expect(analysisDetails.querySelector('.story-chart')).toBeNull();

  // Reopening parent keeps nested moments collapsed until explicitly opened again.
  await user.click(analysisToggle);
  expect(analysisDetails).toHaveAttribute('open');
  const reopenedMomentsDetails = within(analysisDetails)
    .getByText('Supported favorite moments (1)')
    .closest('details')!;
  expect(reopenedMomentsDetails).not.toHaveAttribute('open');
  expect(reopenedMomentsDetails.querySelector('.story-moments')).toBeNull();

  view.unmount();
});

it('defers LandscapeTable rendering until its details disclosure opens and unmounts cleanly on collapse', async () => {
  const user = userEvent.setup();
  const series: LandscapeSeries[] = [
    { key: 'Rock', name: 'Rock' },
    { key: 'Jazz', name: 'Jazz' },
  ];
  const initialPoints: LandscapePoint[] = [
    { month: '2025-01', values: { Rock: 70, Jazz: 30 } },
    { month: '2025-02', values: {}, missing: true },
    { month: '2025-03', values: { Rock: 20, Jazz: 80 } },
  ];
  const updatedPoints: LandscapePoint[] = [
    { month: '2025-02', values: {}, missing: true },
    { month: '2025-03', values: { Rock: 15, Jazz: 45 } },
    { month: '2025-04', values: { Rock: 50, Jazz: 10 } },
  ];
  const onSelect = vi.fn();
  const onSeek = vi.fn();

  const { rerender, container } = render(
    <Landscape
      series={series}
      points={initialPoints}
      index={0}
      selected=""
      onSelect={onSelect}
      onSeek={onSeek}
      unit="% of recorded events"
    />,
  );

  const summary = screen.getByText('Monthly values (% of recorded events)');
  const details = summary.closest('details')!;

  // Collapsed on initial mount: no table or rows are mounted.
  expect(details).not.toHaveAttribute('open');
  expect(within(details).queryByRole('table')).not.toBeInTheDocument();
  expect(details.querySelectorAll('tr')).toHaveLength(0);

  // Updating points and unit while collapsed updates <summary> without mounting table rows.
  rerender(
    <Landscape
      series={series}
      points={updatedPoints}
      index={1}
      selected=""
      onSelect={onSelect}
      onSeek={onSeek}
      unit="recorded events"
    />,
  );
  expect(
    screen.getByText('Monthly values (recorded events)'),
  ).toBeInTheDocument();
  expect(within(details).queryByRole('table')).not.toBeInTheDocument();
  expect(details.querySelectorAll('tr')).toHaveLength(0);

  // Opening <details> mounts all fresh month rows, preserves No records fallback, and wires onSeek.
  await user.click(screen.getByText('Monthly values (recorded events)'));
  expect(details).toHaveAttribute('open');
  const rows = within(details).getAllByRole('row');
  expect(rows).toHaveLength(4); // header + 3 updated months
  expect(within(details).getAllByText('No records')).toHaveLength(2);
  expect(rows[2]).toHaveTextContent('2025-03');
  expect(rows[2]).toHaveTextContent('15');
  expect(rows[2]).toHaveTextContent('45');

  await user.click(within(details).getByRole('button', { name: '2025-04' }));
  expect(onSeek).toHaveBeenCalledTimes(1);
  expect(onSeek).toHaveBeenLastCalledWith(2);

  // Collapsing <details> unmounts the table subtree cleanly.
  await user.click(screen.getByText('Monthly values (recorded events)'));
  expect(details).not.toHaveAttribute('open');
  expect(within(details).queryByRole('table')).not.toBeInTheDocument();
  expect(container.querySelector('.story-table-wrap')).toBeNull();

  // Reopening mounts fresh rows with accurate onSeek indices.
  await user.click(screen.getByText('Monthly values (recorded events)'));
  expect(details).toHaveAttribute('open');
  await user.click(within(details).getByRole('button', { name: '2025-02' }));
  expect(onSeek).toHaveBeenCalledTimes(2);
  expect(onSeek).toHaveBeenLastCalledWith(0);
});

const makeTurningPoint = (
  id: string,
  month: string,
  risingKey: string,
  risingName: string,
  persistence: TurningPoint['persistence'],
  interpretation: string,
): TurningPoint => ({
  id,
  month,
  onset_from: month,
  onset_to: month,
  distance: 0.5,
  kind: 'abrupt',
  before: [value('ArtistA', 0.8, 80, 4)],
  after: [value(risingKey, 0.8, 80, 4)],
  contributors: [
    {
      key: risingKey,
      name: risingName,
      before: 0.05,
      after: 0.75,
      change: 0.7,
    },
  ],
  genre_before: [value('Rock', 0.8, 80, 4)],
  genre_after: [value('Jazz', 0.8, 80, 4)],
  genre_distance: 0.4,
  interpretation,
  checkpoints: [
    {
      months_after: 1,
      month,
      supported: true,
      distance_from_before: 0.5,
      distance_from_after: 0.1,
    },
  ],
  persistence,
  sustained_through: null,
});

it('skips TurningPointCards re-renders and inline toLocaleDateString on non-turning-point ticks while preserving selection and TurningEvidence updates', async () => {
  const user = userEvent.setup();
  const dateTimeFormatSpy = vi.spyOn(Intl, 'DateTimeFormat');

  const storyWithTurns: StoryData = {
    ...fixture,
    to: '2025-04-30',
    months: [
      ...fixture.months,
      makeMonth(
        '2025-04',
        120,
        [value('ArtistB', 0.7, 84, 4), value('ArtistA', 0.3, 36, 2)],
        [value('Jazz', 0.9, 108, 5), value('Rock', 0.1, 12, 1)],
      ),
    ],
    turning_points: [
      makeTurningPoint(
        'tp-mar-first',
        '2025-03',
        'TurnRisingA',
        'Turn Rising A',
        'sustained shift',
        'First March turning point evidence.',
      ),
      makeTurningPoint(
        'tp-mar-second',
        '2025-03',
        'TurnRisingB',
        'Turn Rising B',
        'brief phase',
        'Second March turning point evidence.',
      ),
      makeTurningPoint(
        'tp-apr',
        '2025-04',
        'TurnRisingC',
        'Turn Rising C',
        'mixed evidence',
        'April turning point evidence.',
      ),
    ],
  };

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.startsWith('/api/listening-stories/favorites?')
        ? new Response(JSON.stringify(favoritesPart))
        : new Response(JSON.stringify(storyWithTurns)),
    ),
  );

  const view = renderWithQuery(
    <ListeningStories active query="timezone=UTC&content=music" />,
    { defaultOptions: { queries: { retry: false, gcTime: 0 } } },
  );

  await screen.findByRole('heading', { name: /Your soundtrack/ });
  // Wait for Favorites to finish its initial render so its initial date formatting settles.
  const favSection = screen
    .getByRole('heading', { name: 'New favorites & changing loyalties' })
    .closest('section')!;
  await within(favSection).findByRole('slider', {
    name: 'Favorite timeline',
  });
  expect(
    document.querySelector('.story-premiere-date strong'),
  ).toHaveTextContent('January 2025');

  // Initial mount rendered all turning-point cards.
  const turningSection = screen
    .getByRole('heading', { name: 'A different kind of repeat.' })
    .closest('section')!;
  expect(
    within(turningSection).getAllByRole('button', {
      name: /(?:Mar|Apr) 2025/,
    }),
  ).toHaveLength(3);
  expect(identityColorSpy).toHaveBeenCalledWith('TurnRisingA');
  expect(identityColorSpy).toHaveBeenCalledWith('TurnRisingB');
  expect(identityColorSpy).toHaveBeenCalledWith('TurnRisingC');

  identityColorSpy.mockClear();
  dateTimeFormatSpy.mockClear();
  const toLocaleDateSpy = vi.spyOn(Date.prototype, 'toLocaleDateString');

  // Tick from 2025-01 to 2025-02 (neither month has a turning point).
  const controls = within(
    screen
      .getByRole('slider', { name: 'Shared era timeline' })
      .closest('.story-controls')! as HTMLElement,
  );
  await user.click(controls.getByRole('button', { name: 'Next step' }));

  expect(
    document.querySelector('.story-premiere-date strong'),
  ).toHaveTextContent('February 2025');
  // Cached Intl.DateTimeFormat avoids inline toLocaleDateString and per-tick formatter allocation.
  expect(toLocaleDateSpy).not.toHaveBeenCalled();
  expect(dateTimeFormatSpy).not.toHaveBeenCalled();
  // Memoized TurningPointCards skipped re-rendering its StoryArtwork children.
  expect(identityColorSpy).not.toHaveBeenCalledWith('TurnRisingA');
  expect(identityColorSpy).not.toHaveBeenCalledWith('TurnRisingB');
  expect(identityColorSpy).not.toHaveBeenCalledWith('TurnRisingC');

  // Selecting the second turning point in a shared month prefers the explicit turnId.
  const secondMarchCard = within(turningSection).getByRole('button', {
    name: /Turn Rising B/,
  });
  const firstMarchCard = within(turningSection).getByRole('button', {
    name: /Turn Rising A/,
  });
  const aprilCard = within(turningSection).getByRole('button', {
    name: /Turn Rising C/,
  });

  await user.click(secondMarchCard);
  expect(secondMarchCard).toHaveAttribute('aria-pressed', 'true');
  expect(firstMarchCard).toHaveAttribute('aria-pressed', 'false');
  expect(
    within(turningSection).getByText('Second March turning point evidence.'),
  ).toBeInTheDocument();

  // Advancing playback to 2025-04 updates active card and TurningEvidence.
  await user.click(controls.getByRole('button', { name: 'Next step' }));
  expect(aprilCard).toHaveAttribute('aria-pressed', 'true');
  expect(secondMarchCard).toHaveAttribute('aria-pressed', 'false');
  expect(
    within(turningSection).getByText('April turning point evidence.'),
  ).toBeInTheDocument();

  // Stepping back to 2025-03 clears explicit turnId and falls back to the first turning point in that month.
  await user.click(controls.getByRole('button', { name: 'Previous step' }));
  expect(firstMarchCard).toHaveAttribute('aria-pressed', 'true');
  expect(secondMarchCard).toHaveAttribute('aria-pressed', 'false');
  expect(
    within(turningSection).getByText('First March turning point evidence.'),
  ).toBeInTheDocument();

  view.unmount();
});

it('memoizes MonthStage timezone and keeps open EntityDetailsDialog memoized across playback ticks', async () => {
  const user = userEvent.setup();
  const months = fixture.months;
  const query = 'timezone=America%2FNew_York&content=music';

  const { rerender } = render(
    <MonthStage
      month={months[0]}
      months={months}
      media={{}}
      reducedMotion={false}
      query={query}
    />,
  );

  // Open EntityDetailsDialog via the lead artist portrait.
  await user.click(screen.getByRole('button', { name: 'View ArtistA' }));
  const dialog = await screen.findByRole('dialog', {
    name: 'Details for ArtistA',
  });
  expect(within(dialog).getByText('America/New_York')).toBeInTheDocument();
  expect(entityDetailsSpy).toHaveBeenCalledTimes(1);

  entityDetailsSpy.mockClear();
  const searchParamsGetSpy = vi.spyOn(URLSearchParams.prototype, 'get');
  const findIndexSpy = vi.spyOn(Array.prototype, 'findIndex');

  // Advance MonthStage to month 1 while the dialog remains open.
  rerender(
    <MonthStage
      month={months[1]}
      months={months}
      media={{}}
      reducedMotion={false}
      query={query}
    />,
  );

  // MonthStage updated its spotlight to 2025-02 (ArtistA 40.0%) without reparsing query,
  // rescanning months/leaders with findIndex, or re-rendering open EntityDetailsDialog.
  expect(document.querySelector('.month-spotlight')).toHaveTextContent(
    '40.0% of recorded events',
  );
  expect(searchParamsGetSpy).not.toHaveBeenCalled();
  expect(findIndexSpy).not.toHaveBeenCalled();
  expect(entityDetailsSpy).not.toHaveBeenCalled();

  // Changing query updates memoized timezone and propagates to the open dialog.
  rerender(
    <MonthStage
      month={months[1]}
      months={months}
      media={{}}
      reducedMotion={false}
      query="timezone=UTC&content=music"
    />,
  );
  expect(searchParamsGetSpy).toHaveBeenCalledTimes(1);
  expect(entityDetailsSpy).toHaveBeenCalledTimes(1);
  expect(within(dialog).getByText('UTC')).toBeInTheDocument();

  // Closing the dialog unmounts it cleanly.
  await user.click(
    within(dialog).getByRole('button', { name: 'Close details' }),
  );
  expect(
    screen.queryByRole('dialog', { name: 'Details for ArtistA' }),
  ).not.toBeInTheDocument();

  // Rendering with undefined month shows the empty record state without errors.
  rerender(
    <MonthStage
      month={undefined}
      months={months}
      media={{}}
      reducedMotion={false}
      query="timezone=UTC&content=music"
    />,
  );
  expect(
    screen.getByText(/No recorded events this month\./),
  ).toBeInTheDocument();
});

it('skips static chart, legend, moments, and open EntityDetailsDialog re-renders with zero inline Date.parse or toLocaleString calls on expanded Favorites ticks', async () => {
  const user = userEvent.setup();
  const expandedFavorites: FavoriteTimelinePart = {
    kind: 'artist',
    metric: 'events',
    entities: [
      ['artist-a', 'Artist Alpha', '2025-01-01'],
      ['artist-b', 'Artist Beta', '2025-01-01'],
      ['artist-c', 'Artist Gamma', '2025-01-01'],
      ['artist-d', 'Artist Delta', '2025-01-01'],
    ],
    windows: [
      {
        to: '2025-01-28',
        events: 1200,
        measured_events: 1200,
        measured_ms: 7200000,
        active_days: 14,
        supported: true,
        ranks: [
          [2, 500, 3000000, 12],
          [3, 400, 2400000, 10],
          [0, 300, 1800000, 8],
        ],
      },
      {
        to: '2025-02-04',
        events: 1100,
        measured_events: 1100,
        measured_ms: 6600000,
        active_days: 13,
        supported: true,
        ranks: [
          [0, 700, 4200000, 12],
          [1, 400, 2400000, 9],
        ],
      },
      {
        to: '2025-02-11',
        events: 1050,
        measured_events: 1050,
        measured_ms: 6300000,
        active_days: 12,
        supported: true,
        ranks: [
          [1, 650, 3900000, 11],
          [0, 400, 2400000, 8],
        ],
      },
      {
        to: '2025-02-18',
        events: 1300,
        measured_events: 1300,
        measured_ms: 7800000,
        active_days: 15,
        supported: true,
        ranks: [
          [0, 800, 4800000, 13],
          [1, 500, 3000000, 10],
        ],
      },
      {
        to: '2025-02-25',
        events: 1400,
        measured_events: 1400,
        measured_ms: 8400000,
        active_days: 16,
        supported: true,
        ranks: [
          [1, 900, 5400000, 14],
          [0, 500, 3000000, 9],
        ],
      },
    ],
    moments: [
      {
        id: 'moment-1',
        day: '2025-02-11',
        type: 'new number one',
        keys: ['artist-b'],
        previous_leaders: ['artist-a'],
        evidence: 'Artist Beta moved to #1.',
        follow_up: 'Remained in the top two.',
      },
      {
        id: 'moment-2',
        day: '2025-02-18',
        type: 'comeback favorite',
        keys: ['artist-a'],
        previous_leaders: ['artist-b'],
        evidence: 'Artist Alpha reclaimed #1.',
        follow_up: 'Alternated lead with Artist Beta.',
      },
    ],
    media: {},
  };

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/listening-stories/favorites')) {
        return new Response(JSON.stringify(expandedFavorites));
      }
      return new Promise<Response>(() => {});
    }),
  );

  const view = renderWithQuery(
    <Favorites query="timezone=America%2FNew_York&content=music" />,
    { defaultOptions: { queries: { retry: false, gcTime: 0 } } },
  );

  const slider = await screen.findByRole('slider', {
    name: 'Favorite timeline',
  });
  const controls = within(slider.closest('.story-controls')! as HTMLElement);

  // Open analysis and nested moments disclosures.
  const analysisToggle = screen.getByText(
    'Explore rank history, numbers & listening evidence',
  );
  await user.click(analysisToggle);
  const analysisDetails = analysisToggle.closest('details')!;
  const momentsToggle = within(analysisDetails).getByText(
    'Supported favorite moments (2)',
  );
  await user.click(momentsToggle);

  // Click moment-1 to seek to index 2 (2025-02-11), where stageRows only contains artist-a & artist-b.
  const findIndexSpy = vi.spyOn(Array.prototype, 'findIndex');
  await user.click(
    within(analysisDetails).getByRole('button', {
      name: '2025-02-11 · new number one',
    }),
  );
  expect(slider).toHaveValue('2');
  // Moment click uses windowIndexByDay Map instead of scanning all 5 timeline windows.
  for (const ctx of findIndexSpy.mock.contexts) {
    expect((ctx as unknown[]).length).toBeLessThan(5);
  }
  findIndexSpy.mockRestore();

  // Open EntityDetailsDialog for Artist Beta.
  await user.click(
    within(analysisDetails).getByRole('button', { name: 'Artist Beta' }),
  );
  await waitFor(() => {
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  // Reset spies and observe static subtrees before advancing playback ticks.
  identityColorSpy.mockClear();
  useEntityDetailsSpy.mockClear();
  const dateParseSpy = vi.spyOn(Date, 'parse');
  const numberLocaleSpy = vi.spyOn(Number.prototype, 'toLocaleString');
  const dateLocaleSpy = vi.spyOn(Date.prototype, 'toLocaleDateString');
  const urlSearchParamsGetSpy = vi.spyOn(URLSearchParams.prototype, 'get');
  const momentsFindSpy = vi.spyOn(Array.prototype, 'find');
  const momentsFilterSpy = vi.spyOn(Array.prototype, 'filter');

  const staticMutations: MutationRecord[] = [];
  const observer = new MutationObserver((records) => {
    staticMutations.push(...records);
  });
  const legendEl = analysisDetails.querySelector('.story-legend')!;
  const momentsEl = analysisDetails.querySelector('.story-moments')!;
  observer.observe(legendEl, {
    childList: true,
    subtree: true,
    attributes: true,
    characterData: true,
  });
  observer.observe(momentsEl, {
    childList: true,
    subtree: true,
    attributes: true,
    characterData: true,
  });

  // Advance two playback ticks (index 2 -> 3 -> 4) while expanded with EntityDetailsDialog open.
  const nextButton = controls.getByRole('button', { name: 'Next step' });
  fireEvent.click(nextButton);
  expect(slider).toHaveValue('3');
  expect(
    analysisDetails.querySelector('.story-cursor')?.getAttribute('x1'),
  ).toBe('540');

  fireEvent.click(nextButton);
  expect(slider).toHaveValue('4');
  expect(
    analysisDetails.querySelector('.story-cursor')?.getAttribute('x1'),
  ).toBe('720');

  observer.disconnect();

  // Static featured artists (artist-c, artist-d) are only in chart layers & legend, not in stageRows for windows 1..4.
  const coloredKeys = identityColorSpy.mock.calls.map(([key]) => key);
  expect(coloredKeys).not.toContain('artist-c');
  expect(coloredKeys).not.toContain('artist-d');

  // Legend, moments list, and open EntityDetailsDialog skipped re-renders.
  expect(staticMutations).toHaveLength(0);
  expect(useEntityDetailsSpy).not.toHaveBeenCalled();

  // Zero inline Date.parse, toLocaleString, toLocaleDateString, URLSearchParams.get, or linear moment scans.
  expect(dateParseSpy).not.toHaveBeenCalled();
  expect(numberLocaleSpy).not.toHaveBeenCalled();
  expect(dateLocaleSpy).not.toHaveBeenCalled();
  expect(urlSearchParamsGetSpy).not.toHaveBeenCalled();
  const scannedMoments = (contexts: unknown[]) =>
    contexts.some(
      (ctx) =>
        Array.isArray(ctx) &&
        ctx.some(
          (item) =>
            typeof item === 'object' &&
            item !== null &&
            'id' in item &&
            (item as { id?: unknown }).id === 'moment-1',
        ),
    );
  expect(scannedMoments(momentsFindSpy.mock.contexts)).toBe(false);
  expect(scannedMoments(momentsFilterSpy.mock.contexts)).toBe(false);

  view.unmount();
});

it('centers the Favorites cursor on a single-window timeline and handles windows with no moments', async () => {
  const user = userEvent.setup();
  const singleWindowFavorites: FavoriteTimelinePart = {
    kind: 'artist',
    metric: 'hours',
    entities: [['artist-a', 'Artist Alpha', '2025-01-01']],
    windows: [
      {
        to: '2025-01-28',
        events: 1500,
        measured_events: 1500,
        measured_ms: 9000000,
        active_days: 10,
        supported: true,
        ranks: [[0, 1500, 9000000, 10]],
      },
    ],
    moments: [],
    media: {},
  };

  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(singleWindowFavorites))),
  );

  const view = renderWithQuery(<Favorites query="timezone=UTC" />, {
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });

  const analysisToggle = await screen.findByText(
    'Explore rank history, numbers & listening evidence',
  );
  expect(document.querySelector('.favorites-spotlight')).toBeNull();

  await user.click(analysisToggle);
  const analysisDetails = analysisToggle.closest('details')!;
  expect(
    analysisDetails.querySelector('.story-cursor')?.getAttribute('x1'),
  ).toBe('360');
  expect(analysisDetails).toHaveTextContent(
    '1,500 events over 10 recorded days.',
  );

  view.unmount();
});

it('formats Landscape ticks and table cells identically via shared oneDecimal without calling toLocaleString', async () => {
  const user = userEvent.setup();
  const expectedOneDecimal = (n: number) =>
    n.toLocaleString(undefined, { maximumFractionDigits: 1 });
  const series: LandscapeSeries[] = [
    { key: 'Rock', name: 'Rock' },
    { key: 'Jazz', name: 'Jazz' },
  ];
  const sharePoints: LandscapePoint[] = [
    { month: '2025-01', values: { Rock: 66.66, Jazz: 33.34 } },
    { month: '2025-02', values: {}, missing: true },
    { month: '2025-03', values: { Rock: 0 } },
  ];
  const eventsPoints: LandscapePoint[] = [
    { month: '2025-01', values: { Rock: 1234.56, Jazz: 500 } },
    { month: '2025-02', values: {}, missing: true },
    { month: '2025-03', values: { Rock: 12.04 } },
  ];
  const hoursPoints: LandscapePoint[] = [
    { month: '2025-01', values: { Rock: 12.34, Jazz: 0.06 } },
    { month: '2025-02', values: {}, missing: true },
    { month: '2025-03', values: { Jazz: 2.55 } },
  ];
  // Compute expected strings before spying on Number.prototype.toLocaleString.
  const expectedShareTicks = [0, 50, 100].map(expectedOneDecimal);
  const expectedShareRow1 = [66.66, 33.34].map(expectedOneDecimal);
  const expectedZero = expectedOneDecimal(0);
  const expectedEventRow1 = [1234.56, 500].map(expectedOneDecimal);
  const expectedEventRow3 = [12.04, 0].map(expectedOneDecimal);
  const expectedHoursRow1 = [12.34, 0.06].map(expectedOneDecimal);
  const expectedHoursRow3 = [0, 2.55].map(expectedOneDecimal);

  const toLocaleSpy = vi.spyOn(Number.prototype, 'toLocaleString');
  const onSelect = vi.fn();
  const onSeek = vi.fn();

  const { rerender, container } = render(
    <Landscape
      series={series}
      points={sharePoints}
      index={0}
      selected=""
      onSelect={onSelect}
      onSeek={onSeek}
      unit="% of recorded events"
    />,
  );

  // Verify Y-axis ticks match one-decimal formatting.
  const axisTicks = Array.from(
    container.querySelectorAll('svg text.story-axis'),
  )
    .slice(0, 3)
    .map((el) => el.textContent);
  expect(axisTicks).toEqual(expectedShareTicks);

  // Expand Monthly values table and verify formatted cells + missing/zero fallbacks.
  await user.click(screen.getByText('Monthly values (% of recorded events)'));
  const getCellTexts = () =>
    Array.from(container.querySelectorAll('tbody tr')).map((row) =>
      Array.from(row.querySelectorAll('td')).map((td) => td.textContent),
    );
  expect(getCellTexts()).toEqual([
    expectedShareRow1,
    ['No records', 'No records'],
    [expectedZero, expectedZero],
  ]);

  // Switch to events while table is open.
  rerender(
    <Landscape
      series={series}
      points={eventsPoints}
      index={0}
      selected=""
      onSelect={onSelect}
      onSeek={onSeek}
      unit="recorded events"
    />,
  );
  expect(getCellTexts()).toEqual([
    expectedEventRow1,
    ['No records', 'No records'],
    expectedEventRow3,
  ]);

  // Switch to hours while table is open.
  rerender(
    <Landscape
      series={series}
      points={hoursPoints}
      index={0}
      selected=""
      onSelect={onSelect}
      onSeek={onSeek}
      unit="measured hours"
    />,
  );
  expect(getCellTexts()).toEqual([
    expectedHoursRow1,
    ['No records', 'No records'],
    expectedHoursRow3,
  ]);

  expect(toLocaleSpy).not.toHaveBeenCalled();
});

it('formats PeriodRanking, LandscapeTable, and OriginsCountryList identically across metrics without uncached toLocaleString option calls', async () => {
  const user = userEvent.setup();
  const expectedOneDecimal = (n: number) =>
    n.toLocaleString(undefined, { maximumFractionDigits: 1 });

  const richStory: StoryData = {
    ...fixture,
    months: [
      makeMonth(
        '2025-01',
        1500,
        [
          value('ArtistA', 0.6666, 1234, 12.34),
          value('ArtistB', 0.3334, 266, 2.55),
        ],
        [value('Rock', 0.6666, 1234, 12.34), value('Jazz', 0.3334, 266, 2.55)],
      ),
    ],
  };
  const richOrigins: ListeningStoriesOrigins = {
    months: [
      {
        month: '2025-01',
        countries: [value('AR', 0.6666, 1000, 10), value('UY', 0.3334, 500, 5)],
        origin_coverage: 1,
      },
    ],
    origins: {
      entries: [],
      artists: [
        { key: 'ArtistA', name: 'ArtistA', events: 1234, countries: ['AR'] },
        { key: 'ArtistB', name: 'ArtistB', events: 266, countries: ['UY'] },
      ],
      countries: [
        { ...value('AR', 0.6666), artist_count: 1234 },
        { ...value('UY', 0.3334), artist_count: 266 },
      ],
      unknown_events: 0,
    },
  };

  // Precompute expected strings before installing the toLocaleString spy.
  const expectedShare = [
    `Rock${expectedOneDecimal(66.66)}%`,
    `Jazz${expectedOneDecimal(33.34)}%`,
  ];
  const expectedEvents = [
    `Rock${expectedOneDecimal(1234)}`,
    `Jazz${expectedOneDecimal(266)}`,
  ];
  const expectedHours = [
    `Rock${expectedOneDecimal(12.34)} h`,
    `Jazz${expectedOneDecimal(2.55)} h`,
  ];
  const expectedCountryShare = [
    `Argentina${expectedOneDecimal(66.66)}%`,
    `Uruguay${expectedOneDecimal(33.34)}%`,
  ];
  const expectedCountryArtists = [
    `Argentina${expectedOneDecimal(1234)} artists`,
    `Uruguay${expectedOneDecimal(266)} artists`,
  ];

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.startsWith('/api/listening-stories/favorites?')
        ? new Response(JSON.stringify(favoritesPart))
        : url.startsWith('/api/listening-stories/origins?')
          ? new Response(JSON.stringify(richOrigins))
          : new Response(JSON.stringify(richStory)),
    ),
  );

  const view = renderWithQuery(
    <ListeningStories active query="timezone=UTC&content=music" />,
    { defaultOptions: { queries: { retry: false, gcTime: 0 } } },
  );

  await screen.findByRole('heading', { name: /Your soundtrack/ });
  const genreSection = screen
    .getByRole('heading', { name: 'Genre landscape' })
    .closest('section')!;

  const toLocaleSpy = vi.spyOn(Number.prototype, 'toLocaleString');

  // Expand LandscapeTable and PeriodRanking (share metric).
  await user.click(within(genreSection).getByText(/^Monthly values/));
  await user.click(within(genreSection).getByText('Genre ranks & attribution'));
  const genreRanksDetails = within(genreSection)
    .getByText('Genre ranks & attribution')
    .closest('details')!;

  const getRankItems = () =>
    within(genreRanksDetails)
      .getAllByRole('listitem')
      .map((li) => li.textContent);

  expect(getRankItems()).toEqual(expectedShare);

  // Switch Landscape measure: share -> events -> hours.
  const measureSelect =
    within(genreSection).getByLabelText('Landscape measure');
  await user.selectOptions(measureSelect, 'events');
  expect(getRankItems()).toEqual(expectedEvents);

  await user.selectOptions(measureSelect, 'hours');
  expect(getRankItems()).toEqual(expectedHours);

  // Open Origins and verify OriginsCountryList across share and artists metrics.
  await user.click(screen.getByText('Your music around the world'));
  const originSection = (
    await screen.findByRole('heading', {
      name: 'Where your soundtrack came from',
    })
  ).closest('section')!;

  const getCountryItems = () =>
    Array.from(
      originSection.querySelectorAll('.story-country-list button'),
    ).map((btn) => btn.textContent);

  expect(getCountryItems()).toEqual(expectedCountryShare);

  await user.selectOptions(
    within(originSection).getByLabelText('Country measure'),
    'artists',
  );
  expect(getCountryItems()).toEqual(expectedCountryArtists);

  // Zero uncached toLocaleString(..., options) calls occurred during table expansion, metric switches, or Origins renders.
  const optionCalls = toLocaleSpy.mock.calls.filter((args) => args.length > 0);
  expect(optionCalls).toEqual([]);

  view.unmount();
});
