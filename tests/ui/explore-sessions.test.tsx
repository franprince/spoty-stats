import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import type { Ranking } from '../../src/shared/types';
import type { InsightEntity } from '../../src/shared/insights';
import { renderWithQuery } from './fixtures/query-harness';
import type {
  AlbumRunSummary,
  ExploreSessions,
  SessionSummary,
} from '../../src/shared/explore';
import { Explore } from '../../src/components/Explore';
import { identityColor } from '../../src/components/motion/identityColor';
import App from '../../src/App';
import { report } from './fixtures/report';

vi.mock('../../src/components/EntityDetails', () => ({
  EntityDetails: ({
    kind,
    query,
    item,
    close,
  }: {
    kind: string;
    query: string;
    item: Ranking;
    close: () => void;
  }) => (
    <div role="dialog" aria-label={item.name}>
      <span>
        {kind}:{item.key}
      </span>
      <span>{query}</span>
      <button onClick={close}>Close details</button>
    </div>
  ),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

const MIN = 60000;
const alpha: InsightEntity = {
  key: 'alpha',
  name: 'Alpha',
  artist: 'Alpha',
  uri: null,
  content_type: 'music',
};
const intro: InsightEntity = {
  key: 'spotify:track:Intro',
  name: 'Intro',
  artist: 'Alpha',
  uri: 'spotify:track:Intro',
  content_type: 'music',
};
const sessions: SessionSummary = {
  gap_minutes: 30,
  events: 40,
  sessions: 10,
  measured_sessions: 8,
  median_measured_ms: 42 * MIN,
  average_measured_ms: 75 * MIN,
  median_events: 3.5,
  average_events: 4,
  lengths: [
    { label: 'Under 15 min', count: 1 },
    { label: '15–30 min', count: 2 },
    { label: '30–60 min', count: 3 },
    { label: '1–2 hours', count: 1 },
    { label: '2–4 hours', count: 1 },
    { label: '4 hours or more', count: 0 },
  ],
  start_hours: Array.from({ length: 24 }, (_, hour) =>
    hour === 21 ? 6 : hour === 8 ? 4 : 0,
  ),
  longest: [
    {
      start: '2026-01-03T23:50:00.000Z',
      start_derived: true,
      day: '2026-01-03',
      events: 12,
      measured_ms: 185 * MIN,
      measured_events: 11,
      artists: [
        { entity: alpha, count: 7 },
        { entity: { ...alpha, key: 'beta', name: 'Beta' }, count: 3 },
      ],
    },
    {
      start: '2026-01-05T08:15:00.000Z',
      start_derived: false,
      day: '2026-01-05',
      events: 2,
      measured_ms: 20000,
      measured_events: 1,
      artists: [],
    },
  ],
  openers: {
    minimum_events: 3,
    minimum_sessions: 2,
    eligible_sessions: 6,
    undetermined_sessions: 2,
    artists: [{ entity: alpha, count: 3 }],
    tracks: [{ entity: intro, count: 2 }],
  },
};
const empty: SessionSummary = {
  ...sessions,
  events: 0,
  sessions: 0,
  measured_sessions: 0,
  median_measured_ms: null,
  average_measured_ms: null,
  median_events: null,
  average_events: null,
  lengths: sessions.lengths.map((bucket) => ({ ...bucket, count: 0 })),
  start_hours: Array<number>(24).fill(0),
  longest: [],
  openers: {
    ...sessions.openers,
    eligible_sessions: 0,
    undetermined_sessions: 0,
    artists: [],
    tracks: [],
  },
};
const album_runs: AlbumRunSummary = {
  minimum_tracks: 5,
  music_events: 40,
  album_events: 30,
  runs: 4,
  albums: 2,
  top: [
    {
      key: 'alpha:first lp',
      name: 'First LP',
      artist: 'Alpha',
      artist_name: 'Combined',
      artist_key: 'alpha',
      runs: 3,
      longest_run_tracks: 9,
      last_day: '2026-01-03',
      catalog: null,
      album_artwork: {
        image: 'https://i.scdn.co/image/cover',
        source_track_id: 'T'.repeat(22),
      },
    },
    {
      key: 'beta:second lp',
      name: 'Second LP',
      artist: 'Beta',
      artist_name: 'Beta',
      artist_key: 'beta',
      runs: 1,
      longest_run_tracks: 5,
      last_day: '2025-12-24',
      catalog: null,
      album_artwork: null,
    },
  ],
  years: [
    { year: '2024', runs: 0, album_events: 0 },
    { year: '2025', runs: 1, album_events: 12 },
    { year: '2026', runs: 3, album_events: 18 },
  ],
};
const noRuns: AlbumRunSummary = {
  ...album_runs,
  runs: 0,
  albums: 0,
  top: [],
  years: [{ year: '2026', runs: 0, album_events: 30 }],
};

const query = 'timezone=UTC&range=all&content=music&minimum_ms=0';
function ControlledExplore({ initial }: { initial: string }) {
  const [section, setSection] = useState(initial);
  return (
    <>
      <button type="button" onClick={() => setSection('sessions')}>
        Sessions
      </button>
      <Explore
        archive={{ first_day: '2026-09-01', last_day: '2026-09-28' }}
        query={query}
        section={section}
        month=""
        onSection={setSection}
      />
    </>
  );
}
function mount(
  response: Partial<ExploreSessions>,
  initial = 'chapters',
): string[] {
  const body: ExploreSessions = { sessions, album_runs, ...response };
  const requests: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      requests.push(input);
      return new Response(
        JSON.stringify(
          input.startsWith('/api/explore/sessions')
            ? body
            : input === '/api/chapters'
              ? { chapters: [] }
              : {},
        ),
      );
    }),
  );
  renderWithQuery(<ControlledExplore initial={initial} />);
  return requests;
}

it('opens Sessions from the Explore navigation and states every denominator', async () => {
  const user = userEvent.setup();
  const requests = mount({ sessions });
  expect(requests.some((url) => url.includes('/api/explore/sessions'))).toBe(
    false,
  );
  await user.click(screen.getByRole('button', { name: 'Sessions' }));
  expect(
    await screen.findByRole('heading', { name: 'Estimated sessions' }),
  ).toBeInTheDocument();
  expect(requests).toContain('/api/explore/sessions?' + query);
  const panel = screen.getByRole('region', { name: 'Estimated sessions' });
  await within(panel).findByText('ESTIMATED SESSIONS');
  expect(panel).toHaveTextContent('from 40 counted events');
  expect(panel).toHaveTextContent('42 min median');
  expect(panel).toHaveTextContent(
    'Average 1 h 15 min · 8 of 10 estimated sessions with measured time',
  );
  expect(panel).toHaveTextContent('3.5 median');
  expect(panel).toHaveTextContent('Average 4 · all 10 estimated sessions');
  // Length buckets, including sessions whose time stays unknown.
  const lengths = within(panel).getByRole('list', {
    name: 'Estimated sessions by measured length',
  });
  expect(within(lengths).getAllByRole('listitem')).toHaveLength(7);
  expect(lengths).toHaveTextContent('30–60 min3 · 30%');
  expect(lengths).toHaveTextContent('Unknown2 · 20%');
  expect(panel).toHaveTextContent(
    'Share of all 10 estimated sessions. Length is measured listening time, not the span on the clock.',
  );
  // Start hours default to the busiest hour and respond to the keyboard.
  expect(panel).toHaveTextContent(
    '6 · 60%of 10 estimated sessions started in this hour',
  );
  const eight = screen.getByRole('button', {
    name: '08:00 · 4 estimated sessions started',
  });
  eight.focus();
  await user.keyboard('{Enter}');
  expect(eight).toHaveAttribute('aria-pressed', 'true');
  expect(panel).toHaveTextContent('4 · 40%of 10 estimated sessions');
  // Longest sessions: local day, start, measured time, events, artists.
  const longest = within(panel)
    .getByRole('list', { name: 'Longest estimated sessions' })
    .querySelectorAll(':scope > li');
  expect(longest).toHaveLength(2);
  expect(longest[0]).toHaveTextContent('2026-01-03 · started 23:50');
  expect(longest[0]).toHaveTextContent('12 events · 11 with measured time');
  expect(longest[0]).toHaveTextContent('Alpha (7), Beta (3)');
  expect(longest[0]).toHaveTextContent('3 h 5 minmeasured');
  expect(longest[1]).toHaveTextContent('2026-01-05 · first recorded at 08:15');
  expect(longest[1]).toHaveTextContent('No identified artist');
  expect(longest[1]).toHaveTextContent('Under 1 min');
  // Openers state their count and share of eligible sessions.
  expect(panel).toHaveTextContent('6 sessions with 3+ events');
  expect(panel).toHaveTextContent('350% of 6');
  expect(panel).toHaveTextContent('233% of 6');
  expect(panel).toHaveTextContent(
    '2 sessions had no determinable first event and are left out.',
  );
});

it('explains the counting rule and never calls a boundary proof of silence', async () => {
  const user = userEvent.setup();
  mount({ sessions }, 'sessions');
  const summary = await screen.findByText('How this is counted');
  const disclosure = summary.closest('details')!;
  expect(disclosure).not.toHaveAttribute('open');
  await user.click(summary);
  expect(disclosure).toHaveAttribute('open');
  expect(disclosure).toHaveTextContent(
    'starts at most 30 minutes after the earlier one ended',
  );
  expect(disclosure).toHaveTextContent(
    'its start is the end minus the measured time',
  );
  // Left-out events are invisible; only the gap between counted events splits.
  expect(disclosure).toHaveTextContent(
    'An event that is left out neither ends a session nor adds to it; a left-out stretch splits a session only when it leaves a gap of more than 30 minutes between counted events.',
  );
  // Ties stay in the session; only the opener becomes unknown.
  expect(disclosure).toHaveTextContent(
    'Events that share a timestamp stay in the same session',
  );
  expect(disclosure).toHaveTextContent(
    '2 sessions with 3 or more events had no determinable first event.',
  );
  expect(disclosure).not.toHaveTextContent('stand alone');
  expect(disclosure).toHaveTextContent('never the span on the clock');
  expect(disclosure).toHaveTextContent(
    'A session belongs to the local day and hour it started',
  );
  expect(disclosure).toHaveTextContent(
    'a boundary is not proof that you stopped listening',
  );
});

it('drills down from session artists and openers with the entity content type', async () => {
  const user = userEvent.setup();
  mount({ sessions }, 'sessions');
  await screen.findByRole('heading', { name: 'Session openers' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Intro' }));
  const track = await screen.findByRole('dialog', { name: 'Intro' });
  expect(track).toHaveTextContent('track:spotify:track:Intro');
  expect(track).toHaveTextContent(query);
  await user.click(screen.getByRole('button', { name: 'Close details' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  const sessionsPanel = screen.getByRole('region', {
    name: 'Estimated sessions',
  });
  await user.click(within(sessionsPanel).getByRole('button', { name: 'Beta' }));
  expect(await screen.findByRole('dialog', { name: 'Beta' })).toHaveTextContent(
    'artist:beta',
  );
});

it('lists album runs with their denominator, saved covers, years and drill-down', async () => {
  const user = userEvent.setup();
  mount({}, 'sessions');
  const panel = await screen.findByRole('region', {
    name: 'Album runs (5+ different songs in a row)',
  });
  expect(panel).toHaveTextContent('a shuffled album counts too');
  expect(panel).toHaveTextContent(
    '30 of 40 counted music events have a recorded album name. The rest cannot form runs.',
  );
  expect(panel).toHaveTextContent('4across 2 albums with a recorded name');
  const albums = within(panel)
    .getByRole('list', { name: 'Albums by album runs' })
    .querySelectorAll(':scope > li');
  expect(albums).toHaveLength(2);
  expect(albums[0]).toHaveTextContent(
    'First LPCombined3 runs · longest 9 different songsLast run 2026-01-03',
  );
  expect(albums[1]).toHaveTextContent('1 run · longest 5 different songs');
  // A representative saved cover, and a labelled placeholder without one.
  expect(
    screen.getByAltText('First LP representative cover artwork'),
  ).toHaveAttribute('src', 'https://i.scdn.co/image/cover');
  expect(
    screen.getByRole('img', { name: 'No saved artwork for Second LP' }),
  ).toBeInTheDocument();
  expect(panel).toHaveTextContent(
    'Saved cover art is shown for 1 of 2 listed albums. Counts never depend on it. Select an album or artist for its details.',
  );
  // A year without album names is not presented as zero runs.
  expect(panel).toHaveTextContent('2024No album names recorded');
  expect(panel).toHaveTextContent('20251 run');
  expect(panel).toHaveTextContent('20263 runs');
  const summary = within(panel).getByText('How album runs are counted');
  await user.click(summary);
  const disclosure = summary.closest('details')!;
  expect(disclosure).toHaveTextContent(
    'cover at least 5 different songs. Playing a song again does not add to the count and does not end the run.',
  );
  expect(disclosure).toHaveTextContent('within the 30-minute rule');
  expect(disclosure).toHaveTextContent(
    'An event your filters or exclusions leave out is not seen, so by itself it does not end a run.',
  );
  expect(disclosure).toHaveTextContent(
    'When all of them are from the same album the run continues; when they are not, the run ends there and none of them starts a new one.',
  );
  expect(disclosure).toHaveTextContent(
    'Catalog track counts are never used, so a run is not a complete listen',
  );
  expect(disclosure).toHaveTextContent('including shuffled play');
  await user.click(screen.getByRole('button', { name: 'First LP' }));
  const dialog = await screen.findByRole('dialog', { name: 'First LP' });
  expect(dialog).toHaveTextContent('album:alpha:first lp');
  expect(dialog).toHaveTextContent(query);
  await user.click(
    within(dialog).getByRole('button', { name: 'Close details' }),
  );
  await user.click(within(panel).getByRole('button', { name: 'Combined' }));
  const artistDialog = await screen.findByRole('dialog', { name: 'Combined' });
  expect(artistDialog).toHaveTextContent('artist:alpha');
  expect(artistDialog).toHaveTextContent(query);
});

it('explains why a selection has no album runs', async () => {
  mount({ album_runs: noRuns }, 'sessions');
  expect(
    await screen.findByText('No album runs in this selection.'),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      'An album run needs 5 different songs from one album in a row.',
    ),
  ).toBeInTheDocument();
  expect(screen.getByText('How album runs are counted')).toBeInTheDocument();
  cleanup();
  mount({ album_runs: { ...noRuns, album_events: 0 } }, 'sessions');
  expect(
    await screen.findByText('No recorded album names in this selection.'),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('region', {
      name: 'Album runs (5+ different songs in a row)',
    }),
  ).toHaveTextContent(
    '0 of 40 counted music events have a recorded album name. The rest cannot form runs.',
  );
  expect(
    screen.getByText(/Standard exports do not include album names/),
  ).toBeInTheDocument();
  cleanup();
  mount(
    {
      sessions: empty,
      album_runs: { ...noRuns, music_events: 0, album_events: 0, years: [] },
    },
    'sessions',
  );
  expect(
    await screen.findByText('No counted music events in this selection.'),
  ).toBeInTheDocument();
});

it('shows an empty state and keeps unknown time unknown', async () => {
  mount({ sessions: empty }, 'sessions');
  expect(
    await screen.findByText('No counted events in this selection.'),
  ).toBeInTheDocument();
  expect(screen.queryByText('How this is counted')).not.toBeInTheDocument();
  cleanup();
  mount(
    {
      sessions: {
        ...sessions,
        measured_sessions: 0,
        median_measured_ms: null,
        average_measured_ms: null,
        lengths: empty.lengths,
        longest: [],
        openers: { ...sessions.openers, artists: [], tracks: [] },
      },
    },
    'sessions',
  );
  const panel = await screen.findByRole('region', {
    name: 'Estimated sessions',
  });
  await within(panel).findByText('ESTIMATED SESSIONS');
  expect(panel).toHaveTextContent(
    'Unknown0 of 10 estimated sessions with measured time',
  );
  expect(panel).toHaveTextContent('Unknown10 · 100%');
  expect(panel).toHaveTextContent(
    'No estimated session in this selection has measured listening time',
  );
  expect(panel).toHaveTextContent(
    'No artist opened 2 or more of these sessions.',
  );
});

it('deep links to Sessions through the app', async () => {
  history.replaceState(null, '', '/?tab=explore&section=sessions');
  const fetcher = vi.fn(
    async (input: string) =>
      new Response(
        JSON.stringify(
          input === '/api/session'
            ? { authenticated: true, password_required: false }
            : input.startsWith('/api/explore/sessions')
              ? { sessions, album_runs }
              : report,
        ),
        { headers: { 'Content-Type': 'application/json' } },
      ),
  );
  vi.stubGlobal('fetch', fetcher);
  renderWithQuery(<App />);
  expect(
    await screen.findByRole('heading', { name: 'Estimated sessions' }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', {
      name: 'Album runs (5+ different songs in a row)',
    }),
  ).toBeInTheDocument();
  expect(await screen.findByRole('link', { name: 'Sessions' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(window.location.search).toBe('?tab=explore&section=sessions');
  expect(
    fetcher.mock.calls.some(([url]) =>
      url.startsWith('/api/explore/sessions?'),
    ),
  ).toBe(true);
});

it('racks each long session as a tape with its running time', async () => {
  const user = userEvent.setup();
  mount({ sessions }, 'sessions');
  const rack = await screen.findByRole('list', {
    name: 'Longest estimated sessions',
  });
  const tapes = within(rack).getAllByRole('listitem');
  expect(tapes).toHaveLength(2);
  const [first, second] = tapes.map(
    (tape) => tape.querySelector('.kit-spine') as HTMLElement,
  );
  // One tape per session, striped in its first artist's colour.
  expect(first.style.getPropertyValue('--spine-color')).toBe(
    identityColor(alpha.key),
  );
  expect(second.style.getPropertyValue('--spine-color')).toBe('');
  expect(first.querySelector('.kit-spine-title')).toHaveTextContent(
    '2026-01-03 · started 23:50',
  );
  // The running time stands at the tape's right end, the artists in its body.
  expect(first.querySelector('.kit-spine-side')).toHaveTextContent(
    '3 h 5 minmeasured',
  );
  expect(first.querySelector('.kit-spine-body')).toHaveTextContent(
    'Alpha (7), Beta (3)',
  );
  // The rack is the section's moment, and its names still open details.
  expect(rack.closest('[data-moment]')).toHaveClass('session-rack');
  await user.click(within(first).getByRole('button', { name: 'Beta' }));
  expect(await screen.findByRole('dialog', { name: 'Beta' })).toBeVisible();
});

it('links longest sessions and album runs to Activity with distinct accessible names and preserves modified clicks', async () => {
  const onOpenActivityDay = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (input: string) =>
        new Response(
          JSON.stringify(
            input.startsWith('/api/explore/sessions')
              ? { sessions, album_runs }
              : {},
          ),
        ),
    ),
  );
  renderWithQuery(
    <Explore
      archive={{ first_day: '2026-09-01', last_day: '2026-09-28' }}
      query={query}
      section="sessions"
      month=""
      onSection={() => {}}
      onOpenActivityDay={onOpenActivityDay}
    />,
  );

  // Longest estimated sessions: TapeRack rows.
  const rack = await screen.findByRole('list', {
    name: 'Longest estimated sessions',
  });
  const sessionLinks = within(rack).getAllByRole('link');
  expect(sessionLinks).toHaveLength(2);
  for (const [link, day] of [
    [sessionLinks[0], '2026-01-03'],
    [sessionLinks[1], '2026-01-05'],
  ] as const) {
    const visibleText = link.textContent?.trim() ?? '';
    expect(visibleText).toBe('View in Activity');
    const ariaLabel = link.getAttribute('aria-label') ?? '';
    expect(ariaLabel.startsWith(visibleText)).toBe(true);
    expect(ariaLabel.endsWith(day)).toBe(true);
    expect(link).toHaveAccessibleName(`View in Activity for ${day}`);
  }
  expect(sessionLinks[0]).toHaveAttribute(
    'href',
    '?tab=data&section=activity&range=custom&from=2026-01-03&to=2026-01-03&content=all',
  );
  expect(sessionLinks[0].closest('button')).toBeNull();
  expect(sessionLinks[1]).toHaveAttribute(
    'href',
    '?tab=data&section=activity&range=custom&from=2026-01-05&to=2026-01-05&content=all',
  );

  // Modified and middle clicks preserve default link behavior.
  for (const init of [
    { ctrlKey: true, button: 0 },
    { metaKey: true, button: 0 },
    { button: 1 },
  ]) {
    const event = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      ...init,
    });
    sessionLinks[0].dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  }
  expect(onOpenActivityDay).not.toHaveBeenCalled();

  const plainSessionClick = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    button: 0,
  });
  sessionLinks[0].dispatchEvent(plainSessionClick);
  expect(plainSessionClick.defaultPrevented).toBe(true);
  expect(onOpenActivityDay).toHaveBeenCalledTimes(1);
  expect(onOpenActivityDay).toHaveBeenLastCalledWith('2026-01-03');

  // Album runs: Last run links beside each album's date.
  const albums = screen.getByRole('list', { name: 'Albums by album runs' });
  const albumLinks = within(albums).getAllByRole('link');
  expect(albumLinks).toHaveLength(2);
  for (const [link, day] of [
    [albumLinks[0], '2026-01-03'],
    [albumLinks[1], '2025-12-24'],
  ] as const) {
    const visibleText = link.textContent?.trim() ?? '';
    expect(visibleText).toBe('View in Activity');
    const ariaLabel = link.getAttribute('aria-label') ?? '';
    expect(ariaLabel.startsWith(visibleText)).toBe(true);
    expect(ariaLabel.endsWith(day)).toBe(true);
    expect(link).toHaveAccessibleName(`View in Activity for ${day}`);
  }
  expect(albumLinks[1]).toHaveAttribute(
    'href',
    '?tab=data&section=activity&range=custom&from=2025-12-24&to=2025-12-24&content=all',
  );
  expect(albumLinks[1].closest('button')).toBeNull();

  const plainAlbumClick = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    button: 0,
  });
  albumLinks[1].dispatchEvent(plainAlbumClick);
  expect(plainAlbumClick.defaultPrevented).toBe(true);
  expect(onOpenActivityDay).toHaveBeenCalledTimes(2);
  expect(onOpenActivityDay).toHaveBeenLastCalledWith('2025-12-24');
});
