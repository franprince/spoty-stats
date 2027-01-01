import '@testing-library/jest-dom/vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installAnalyticsFreshness } from '../../src/analytics-freshness';
import { EntityDetailsProvider } from '../../src/components/entity-details-context';
import { LifeChapters } from '../../src/components/explore/LifeChapters';
import { DROP_MS } from '../../src/components/explore/discography/useNeedle';
import type { LifeChapter } from '../../src/shared/explore';
import { leader } from './fixtures/home-timeline';
import { createQueryClient, renderWithQuery } from './fixtures/query-harness';

const ALL = 'timezone=UTC&range=all&content=music&minimum_ms=0';
const storyLeader = (key: string, events: number, share: number) =>
  leader(key, events, share, {
    name: key[0].toUpperCase() + key.slice(1),
    measured_ms: events * 60000,
    time_share: share,
  });
/** 14 months from January 2025: Alpha leads to May, Beta to October, then Gamma. */
const MONTHS = Array.from({ length: 14 }, (_, k) => {
  const month = new Date(Date.UTC(2025, k, 1)).toISOString().slice(0, 7);
  const lead = k < 5 ? 'alpha' : k < 10 ? 'beta' : 'gamma';
  return {
    month,
    events: 100 + k,
    measured_ms: (100 + k) * 180000,
    leaders: [storyLeader(lead, 40, 0.4), storyLeader('delta', 10, 0.1)],
  };
});
const STORIES = {
  from: '2025-01-03',
  to: '2026-02-20',
  months: MONTHS,
  turning_points: [{ month: '2025-06' }, { month: '2025-11' }],
  era_names: [{ month: '2025-11', name: 'Winter tapes', updated_at: '' }],
  media: {},
};
const TRIP: LifeChapter = {
  id: 'trip',
  title: 'Trip',
  note: 'Private memory',
  from_day: '2025-02-01',
  to_day: '2025-03-31',
  created_at: '',
  updated_at: '',
};

type Call = { url: string; method: string; body?: unknown };
function stub({
  chapters = [] as LifeChapter[],
  stories = STORIES as unknown,
  failChapters = false,
  failPost = false,
} = {}) {
  const calls: Call[] = [];
  let list = [...chapters];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url: input, method, body });
      let value: unknown;
      if (
        (failChapters && input === '/api/chapters' && method === 'GET') ||
        (failPost && method === 'POST')
      )
        return new Response(JSON.stringify({ error: 'Archive is busy.' }), {
          status: 500,
        });
      if (input.startsWith('/api/listening-stories')) value = stories;
      else if (input === '/api/chapters' && method === 'POST') {
        const saved = {
          ...TRIP,
          ...body,
          id: body.id ?? 'new',
        } as LifeChapter;
        list = [...list.filter((c) => c.id !== saved.id), saved];
        value = saved;
      } else if (input === '/api/chapters' && method === 'DELETE') {
        list = list.filter((c) => c.id !== body.id);
        value = { deleted: true };
      } else if (input === '/api/chapters') value = { chapters: list };
      else if (input.startsWith('/api/chapter-summary'))
        value = {
          summary: { events: 321, measured_ms: 7200000 },
          artists: [{ key: 'alpha', name: 'Alpha' }],
        };
      else value = { error: 'unexpected' };
      return new Response(JSON.stringify(value), { status: 200 });
    }),
  );
  return calls;
}
function mount(query = ALL, onCompare = vi.fn()) {
  renderWithQuery(<LifeChapters active query={query} onCompare={onCompare} />);
  return onCompare;
}
const spines = async () =>
  within(
    await screen.findByRole('list', { name: 'Records, oldest first' }),
  ).getAllByRole('button');
/** The record's liner notes, not the add panel. */
const liner = () =>
  screen
    .getAllByRole('article')
    .find((a) => !a.classList.contains('disco-add'))!;
/** The tracklist's months, as printed. */
const tracks = () =>
  within(within(liner()).getByRole('table', { name: /^Side/ }))
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[1].textContent);

beforeEach(() => {
  // The moment has played this session: the page opens finished.
  sessionStorage.setItem('spotystats-moment:explore-discography', '1');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

it('shelves eras oldest first, with the era name and Now pressing over All history', async () => {
  stub();
  mount();
  const buttons = await spines();
  expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
    'Alpha, an EP, January to May 2025',
    'Beta, an EP, June to October 2025',
    'Winter tapes, Gamma, an EP, November 2025 to February 2026, now pressing',
  ]);
  expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual([
    'false',
    'false',
    'true',
  ]);
  expect(buttons[2]).toHaveAttribute('data-pressing');
  expect(
    within(liner()).getByRole('heading', { name: 'Winter tapes' }),
  ).toBeInTheDocument();
  expect(liner()).toHaveTextContent('An era you named.');
  expect(liner()).toHaveTextContent(
    'Still pressing. The archive runs to 20 February 2026',
  );
  expect(screen.getByText(/3 records/)).toBeInTheDocument();
  expect(screen.getByText(/No chapters yet/)).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent(
    'On the deck: Winter tapes, Gamma, an EP, November 2025 to February 2026, now pressing.',
  );
});

it('shows no Now pressing under a picked period', async () => {
  stub();
  mount('timezone=UTC&range=12m&content=music&minimum_ms=0');
  const buttons = await spines();
  expect(buttons[2].getAttribute('aria-label')).not.toMatch(/now pressing/);
  expect(buttons[2]).not.toHaveAttribute('data-pressing');
  expect(liner()).not.toHaveTextContent('Still pressing');
});

it('pulling a spine puts it on the deck, with its tracklist by side and the readout', async () => {
  const user = userEvent.setup();
  stub();
  mount();
  const buttons = await spines();
  await user.click(buttons[0]);
  expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
  expect(
    within(liner()).getByRole('heading', { name: 'Alpha' }),
  ).toBeInTheDocument();
  expect(liner()).toHaveTextContent(
    'An EP of 5 months, January to May 2025. Catalogue MS 01. An era the app observed.',
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    'On the deck: Alpha, an EP, January to May 2025.',
  );
  expect(tracks()).toEqual(['January', 'February', 'March', 'April', 'May']);
  expect(
    within(liner())
      .getByRole('table', { name: /^Side/ })
      .querySelector('tbody tr'),
  ).toHaveTextContent('40%');
  const deck = screen.getByRole('region', { name: 'Turntable' });
  expect(deck).toHaveTextContent('5 months');
  expect(deck).toHaveTextContent('Alpha led 5 of them.');
  // A record across two years has a side for each.
  await user.click(buttons[2]);
  const sides = within(liner()).getByRole('group', {
    name: 'Sides of the record',
  });
  const [a, b] = within(sides).getAllByRole('button');
  expect(a).toHaveTextContent('Side A, 2025');
  expect(a).toHaveAttribute('aria-pressed', 'true');
  await user.click(b);
  expect(b).toHaveAttribute('aria-pressed', 'true');
  expect(tracks()).toEqual(['January', 'February']);
});

it('the needle runs month by month, can be lifted, and stops at the end', async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  stub();
  mount();
  const buttons = await spines();
  await user.click(buttons[0]);
  const deck = screen.getByRole('region', { name: 'Turntable' });
  expect(
    within(deck).getByRole('button', { name: 'Lift the needle' }),
  ).toBeInTheDocument();
  act(() => vi.advanceTimersByTime(DROP_MS));
  expect(deck).toHaveTextContent('January 2025');
  expect(deck).toHaveTextContent('Side A, track 1. Month 1 of 5.');
  expect(deck).toHaveTextContent('Alpha led with 40% of 100 listens');
  const playing = within(liner()).getAllByRole('row')[1];
  expect(playing).toHaveAttribute('data-playing');
  expect(playing).toHaveTextContent('Playing, track 1');
  // Five months play in 2.6 seconds, 520ms each.
  act(() => vi.advanceTimersByTime(520));
  expect(deck).toHaveTextContent('February 2025');
  act(() => vi.advanceTimersByTime(4 * 520));
  expect(deck).toHaveTextContent('5 months');
  expect(
    within(deck).getByRole('button', { name: 'Play again' }),
  ).toBeInTheDocument();
  await user.click(within(deck).getByRole('button', { name: 'Play again' }));
  act(() => vi.advanceTimersByTime(DROP_MS + 520));
  expect(deck).toHaveTextContent('February 2025');
  await user.click(
    within(deck).getByRole('button', { name: 'Lift the needle' }),
  );
  expect(deck).toHaveTextContent('5 months');
});

it('pulling another record mid-run restarts from its first month', async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  stub();
  mount();
  const buttons = await spines();
  await user.click(buttons[0]);
  act(() => vi.advanceTimersByTime(DROP_MS + 520));
  const deck = screen.getByRole('region', { name: 'Turntable' });
  expect(deck).toHaveTextContent('February 2025');
  await user.click(buttons[1]);
  expect(deck).toHaveTextContent('5 months');
  act(() => vi.advanceTimersByTime(DROP_MS));
  expect(deck).toHaveTextContent('June 2025');
  // Nothing of the first run is left to fire.
  act(() => vi.advanceTimersByTime(520));
  expect(deck).toHaveTextContent('July 2025');
});

it('plays the open record once on a first visit', async () => {
  vi.useFakeTimers();
  sessionStorage.clear();
  stub();
  mount();
  expect(await screen.findAllByRole('article')).toHaveLength(1);
  const section = document.querySelector('.disco')!;
  expect(section).toHaveAttribute('data-moment', 'play');
  act(() => vi.advanceTimersByTime(DROP_MS + 10));
  expect(screen.getByRole('region', { name: 'Turntable' })).toHaveTextContent(
    'November 2025',
  );
});

it('reduced motion shows the finished record and no needle', async () => {
  localStorage.setItem('spotystats-reduced-motion', 'true');
  const user = userEvent.setup();
  stub();
  mount();
  const buttons = await spines();
  await user.click(buttons[0]);
  const deck = screen.getByRole('region', { name: 'Turntable' });
  expect(deck).toHaveTextContent('5 months');
  expect(within(deck).queryByRole('button')).toBeNull();
  // Every groove lit, the arm at rest.
  const tt = deck.querySelector('.kit-tt')!;
  expect(tt).not.toHaveAttribute('data-playing');
  expect(tt.querySelectorAll('.kit-tt-groove[data-lit]')).toHaveLength(5);
});

it('naming a record posts a chapter with its days and shelves it as one', async () => {
  const user = userEvent.setup();
  const calls = stub();
  mount();
  const buttons = await spines();
  await user.click(buttons[0]);
  await user.click(screen.getByRole('button', { name: 'Name this record' }));
  expect(screen.getByLabelText('From')).toHaveValue('2025-01-01');
  expect(screen.getByLabelText('Through')).toHaveValue('2025-05-31');
  await user.type(screen.getByLabelText('Chapter name'), 'First flat');
  await user.type(screen.getByLabelText('Private note'), 'Boxes everywhere');
  await user.click(screen.getByRole('button', { name: 'Add chapter' }));
  await waitFor(() =>
    expect(
      within(liner()).getByRole('heading', { name: 'First flat' }),
    ).toBeInTheDocument(),
  );
  expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
    title: 'First flat',
    note: 'Boxes everywhere',
    from_day: '2025-01-01',
    to_day: '2025-05-31',
  });
  expect(liner()).toHaveTextContent('A life chapter you named.');
  expect(liner()).toHaveTextContent('Boxes everywhere');
  // Focus lands on the new record's title.
  expect(
    within(liner()).getByRole('heading', { name: 'First flat' }),
  ).toHaveFocus();
  const labels = (await spines()).map((b) => b.getAttribute('aria-label'));
  expect(labels[0]).toBe(
    'First flat, Alpha, a life chapter, an EP, January to May 2025',
  );
  // The chapter keeps its exact figures from its own report.
  await waitFor(() =>
    expect(
      calls.some(
        (c) =>
          c.url.startsWith('/api/chapter-summary?') &&
          c.url.includes('range=custom') &&
          c.url.includes('from=2025-01-03') &&
          c.url.includes('to=2025-05-31'),
      ),
    ).toBe(true),
  );
  expect(await within(liner()).findByText(/321 events/)).toBeInTheDocument();
  // Its facts are its own days', its months' only beside them.
  expect(liner()).toHaveTextContent(
    'Listens in this chapter321on its own days',
  );
  expect(screen.getByRole('region', { name: 'Turntable' })).toHaveTextContent(
    '321 listens',
  );
  expect(
    within(liner()).getByLabelText('Leading artists in this chapter'),
  ).toBeInTheDocument();
});

it('edits and deletes a chapter from its record', async () => {
  const user = userEvent.setup();
  const calls = stub({ chapters: [TRIP] });
  mount();
  const buttons = await spines();
  expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
    'Alpha, a single, January 2025',
    'Trip, Alpha, a life chapter, a single, February to March 2025',
    'Alpha, a single, April to May 2025',
    'Beta, an EP, June to October 2025',
    'Winter tapes, Gamma, an EP, November 2025 to February 2026, now pressing',
  ]);
  expect(screen.queryByText(/No chapters yet/)).not.toBeInTheDocument();
  await user.click(buttons[1]);
  expect(liner()).toHaveTextContent('Private memory');
  await user.click(screen.getByRole('button', { name: 'Edit chapter' }));
  expect(screen.getByLabelText('Chapter name')).toHaveValue('Trip');
  await user.clear(screen.getByLabelText('Chapter name'));
  await user.type(screen.getByLabelText('Chapter name'), 'Road trip');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() =>
    expect(
      within(liner()).getByRole('heading', { name: 'Road trip' }),
    ).toBeInTheDocument(),
  );
  expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
    id: 'trip',
    title: 'Road trip',
    from_day: '2025-02-01',
    to_day: '2025-03-31',
  });
  expect(screen.queryByLabelText('Chapter name')).not.toBeInTheDocument();
  // Saved in place, the record keeps its id, and focus still returns.
  await waitFor(() =>
    expect(
      within(liner()).getByRole('heading', { name: 'Road trip' }),
    ).toHaveFocus(),
  );
  await user.click(screen.getByRole('button', { name: 'Delete chapter' }));
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Delete permanently' }));
  await waitFor(() => expect(spines()).resolves.toHaveLength(3));
  await waitFor(() =>
    expect(within(liner()).getByRole('heading')).toHaveFocus(),
  );
  expect(calls.find((c) => c.method === 'DELETE')?.body).toEqual({
    id: 'trip',
  });
});

it('hands both records’ days to Compare eras', async () => {
  const user = userEvent.setup();
  stub();
  const onCompare = mount();
  const buttons = await spines();
  await user.click(buttons[1]);
  await user.click(screen.getByText('Compare with the record before'));
  expect(liner()).toHaveTextContent('MS 01, Alpha');
  await user.click(
    screen.getByRole('button', { name: 'Open in Compare eras' }),
  );
  expect(onCompare).toHaveBeenCalledWith({
    earlier_from: '2025-01-01',
    earlier_to: '2025-05-31',
    later_from: '2025-06-01',
    later_to: '2025-10-31',
  });
});

it('with no listening months the add form still saves a chapter', async () => {
  const user = userEvent.setup();
  const calls = stub({ stories: { summary: { events: 0 } } });
  mount();
  expect(
    await screen.findByRole('heading', {
      name: 'No listening events in this selection',
    }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Add a chapter' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('list', { name: 'Records, oldest first' }),
  ).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Add a chapter' }));
  expect(
    screen.getByRole('heading', { name: 'Add a chapter' }),
  ).toBeInTheDocument();
  await user.type(screen.getByLabelText('Chapter name'), 'Trip');
  await user.type(screen.getByLabelText('From'), '2025-02-01');
  await user.type(screen.getByLabelText('Through'), '2025-03-31');
  await user.click(screen.getByRole('button', { name: 'Add chapter' }));
  expect(
    await within(await screen.findByRole('article')).findByRole('heading', {
      name: 'Trip',
    }),
  ).toBeInTheDocument();
  expect(calls.some((c) => c.method === 'POST')).toBe(true);
  expect(await spines()).toHaveLength(1);
});

it('refuses a chapter that ends before it starts', async () => {
  const user = userEvent.setup();
  const calls = stub({ stories: {} });
  mount();
  await screen.findByRole('heading', {
    name: 'No listening events in this selection',
  });
  await user.click(screen.getByRole('button', { name: 'Add a chapter' }));
  await user.type(screen.getByLabelText('Chapter name'), 'Backwards');
  await user.type(screen.getByLabelText('From'), '2025-03-01');
  await user.type(screen.getByLabelText('Through'), '2025-02-01');
  await user.click(screen.getByRole('button', { name: 'Add chapter' }));
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Choose a start date on or before the end date.',
  );
  expect(calls.some((c) => c.method === 'POST')).toBe(false);
});

it('edits and deletes a chapter that is not on the shelf', async () => {
  const user = userEvent.setup();
  const typo: LifeChapter = {
    ...TRIP,
    id: 'typo',
    title: 'Typo year',
    from_day: '2052-02-01',
    to_day: '2052-03-31',
  };
  const calls = stub({
    chapters: [
      typo,
      {
        ...TRIP,
        id: 'gone',
        title: 'Gone',
        from_day: '2001-01-01',
        to_day: '2001-01-02',
      },
    ],
  });
  mount();
  await spines();
  expect(screen.getByText(/Not on this shelf/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Typo year' }));
  const panel = screen
    .getByRole('heading', { name: 'Edit chapter' })
    .closest('article')!;
  expect(within(panel).getByLabelText('Chapter name')).toHaveValue('Typo year');
  await user.clear(within(panel).getByLabelText('From'));
  await user.type(within(panel).getByLabelText('From'), '2025-02-01');
  await user.clear(within(panel).getByLabelText('Through'));
  await user.type(within(panel).getByLabelText('Through'), '2025-03-31');
  await user.click(within(panel).getByRole('button', { name: 'Save changes' }));
  await waitFor(() =>
    expect(
      within(liner()).getByRole('heading', { name: 'Typo year' }),
    ).toHaveFocus(),
  );
  expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
    id: 'typo',
    from_day: '2025-02-01',
  });
  await user.click(screen.getByRole('button', { name: 'Gone' }));
  const gone = screen
    .getByRole('heading', { name: 'Edit chapter' })
    .closest('article')!;
  await user.click(
    within(gone).getByRole('button', { name: 'Delete chapter' }),
  );
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  await user.click(
    within(gone).getByRole('button', { name: 'Delete permanently' }),
  );
  await waitFor(() =>
    expect(screen.queryByText(/Not on this shelf/)).not.toBeInTheDocument(),
  );
  await waitFor(() =>
    expect(within(liner()).getByRole('heading')).toHaveFocus(),
  );
  expect(calls.find((c) => c.method === 'DELETE')?.body).toEqual({
    id: 'gone',
  });
});

it('asks for no report when a chapter’s days miss the counted days', async () => {
  const user = userEvent.setup();
  // The archive's last counted day is 20 February; this chapter starts after.
  const calls = stub({
    chapters: [
      {
        ...TRIP,
        id: 'late',
        title: 'Late',
        from_day: '2026-02-21',
        to_day: '2026-02-28',
      },
    ],
  });
  mount();
  const buttons = await spines();
  await user.click(buttons[buttons.length - 1]);
  expect(within(liner()).getByRole('heading', { name: 'Late' })).toBeVisible();
  expect(liner()).toHaveTextContent(
    'No listening recorded on this chapter’s days in this selection.',
  );
  expect(calls.some((c) => c.url.startsWith('/api/chapter-summary'))).toBe(
    false,
  );
});

it('requires inline confirmation to delete a chapter and resets on cancel, Escape, record switch, or panel close', async () => {
  const user = userEvent.setup();
  const offShelf: LifeChapter = {
    ...TRIP,
    id: 'gone',
    title: 'Gone',
    from_day: '2001-01-01',
    to_day: '2001-01-02',
  };
  const calls = stub({ chapters: [TRIP, offShelf] });
  mount();
  const buttons = await spines();
  await user.click(buttons[1]);

  // First click on Liner Delete chapter opens confirmation without deleting.
  const trigger = within(liner()).getByRole('button', {
    name: 'Delete chapter',
  });
  expect(trigger).toHaveClass('is-destructive');
  await user.click(trigger);
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  expect(liner()).toHaveTextContent(/private notes and date span/i);
  expect(within(liner()).getByRole('button', { name: 'Cancel' })).toHaveFocus();

  // Cancel returns focus to Delete chapter.
  await user.click(within(liner()).getByRole('button', { name: 'Cancel' }));
  expect(
    within(liner()).queryByRole('button', { name: 'Delete permanently' }),
  ).not.toBeInTheDocument();
  expect(
    within(liner()).getByRole('button', { name: 'Delete chapter' }),
  ).toHaveFocus();

  // Escape also dismisses confirmation and returns focus.
  await user.click(
    within(liner()).getByRole('button', { name: 'Delete chapter' }),
  );
  await user.keyboard('{Escape}');
  expect(
    within(liner()).queryByRole('button', { name: 'Delete permanently' }),
  ).not.toBeInTheDocument();
  expect(
    within(liner()).getByRole('button', { name: 'Delete chapter' }),
  ).toHaveFocus();

  // Selecting a different record on the shelf resets confirmation state.
  await user.click(
    within(liner()).getByRole('button', { name: 'Delete chapter' }),
  );
  expect(
    within(liner()).getByRole('button', { name: 'Delete permanently' }),
  ).toBeInTheDocument();
  await user.click(buttons[0]);
  await user.click(buttons[1]);
  expect(
    within(liner()).queryByRole('button', { name: 'Delete permanently' }),
  ).not.toBeInTheDocument();
  expect(
    within(liner()).getByRole('button', { name: 'Delete chapter' }),
  ).toBeInTheDocument();

  // Closing the off-shelf chapter edit panel resets its Delete chapter confirmation.
  await user.click(screen.getByRole('button', { name: 'Gone' }));
  const panel = screen
    .getByRole('heading', { name: 'Edit chapter' })
    .closest('article')!;
  await user.click(
    within(panel).getByRole('button', { name: 'Delete chapter' }),
  );
  expect(
    within(panel).getByRole('button', { name: 'Delete permanently' }),
  ).toBeInTheDocument();
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  // Close the edit form via its Cancel button.
  await user.click(within(panel).getAllByRole('button', { name: 'Cancel' })[0]);
  await user.click(screen.getByRole('button', { name: 'Gone' }));
  const reopened = screen
    .getByRole('heading', { name: 'Edit chapter' })
    .closest('article')!;
  expect(
    within(reopened).queryByRole('button', { name: 'Delete permanently' }),
  ).not.toBeInTheDocument();
  expect(
    within(reopened).getByRole('button', { name: 'Delete chapter' }),
  ).toBeInTheDocument();
});

it('never presses a closed chapter as the open record', async () => {
  stub({
    chapters: [
      {
        ...TRIP,
        id: 'short',
        title: 'Short stay',
        from_day: '2026-02-01',
        to_day: '2026-02-03',
      },
    ],
  });
  mount();
  const labels = (await spines()).map((b) => b.getAttribute('aria-label'));
  expect(labels.find((l) => l?.startsWith('Short stay'))).not.toMatch(
    /now pressing/,
  );
  expect(labels.find((l) => l?.startsWith('Winter tapes'))).toMatch(
    /now pressing/,
  );
});

it('says when the chapters could not be read', async () => {
  stub({ failChapters: true });
  mount();
  await spines();
  expect(await screen.findByText('Archive is busy.')).toBeInTheDocument();
  expect(screen.queryByText(/No chapters yet/)).not.toBeInTheDocument();
});

it('shows a failed add in the add panel, not on the record', async () => {
  const user = userEvent.setup();
  stub({ failPost: true });
  mount();
  await spines();
  await user.click(screen.getByRole('button', { name: 'Add a chapter' }));
  const panel = screen
    .getByRole('heading', { name: 'Add a chapter' })
    .closest('article')!;
  await user.type(within(panel).getByLabelText('Chapter name'), 'Trip');
  await user.type(within(panel).getByLabelText('From'), '2025-02-01');
  await user.type(within(panel).getByLabelText('Through'), '2025-02-10');
  await user.click(within(panel).getByRole('button', { name: 'Add chapter' }));
  expect(await within(panel).findByRole('alert')).toHaveTextContent(
    'Archive is busy.',
  );
  expect(within(liner()).queryByRole('alert')).toBeNull();
});

it('keeps a side picked by hand while the needle plays', async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  stub();
  mount();
  const buttons = await spines();
  await user.click(buttons[2]);
  act(() => vi.advanceTimersByTime(DROP_MS));
  const sides = within(liner()).getByRole('group', {
    name: 'Sides of the record',
  });
  const [a, b] = within(sides).getAllByRole('button');
  expect(a).toHaveAttribute('aria-pressed', 'true');
  await user.click(b);
  expect(b).toHaveAttribute('aria-pressed', 'true');
  act(() => vi.advanceTimersByTime(650));
  expect(b).toHaveAttribute('aria-pressed', 'true');
  expect(tracks()).toEqual(['January', 'February']);
});

it('draws the shelf only once both requests are in', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string) =>
      input === '/api/chapters'
        ? Promise.resolve(new Response(JSON.stringify({ chapters: [TRIP] })))
        : new Promise<Response>(() => {}),
    ),
  );
  mount();
  // Chapters alone never start the moment on a half-pressed shelf.
  const add = await screen.findByRole('button', { name: 'Add a chapter' });
  expect(
    screen.queryByRole('list', { name: 'Records, oldest first' }),
  ).toBeNull();
  expect(screen.queryByRole('region', { name: 'Turntable' })).toBeNull();
  await user.click(add);
  expect(screen.getByLabelText('Chapter name')).toBeInTheDocument();
});

it('opens artist details when clicking a leading artist in a life chapter', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input.startsWith('/api/listening-stories'))
        return new Response(JSON.stringify(STORIES));
      if (input === '/api/chapters')
        return new Response(JSON.stringify({ chapters: [TRIP] }));
      if (input.startsWith('/api/chapter-summary'))
        return new Response(
          JSON.stringify({
            summary: { events: 321, measured_ms: 7200000 },
            artists: [{ key: 'alpha', name: 'Alpha' }],
          }),
        );
      if (input.startsWith('/api/entity'))
        return new Response(
          JSON.stringify({
            kind: 'artist',
            key: 'alpha',
            name: 'Alpha',
            artist: 'Alpha',
            music_artist: true,
            catalog: null,
            events: 321,
            measured_ms: 7200000,
            measured_events: 321,
            first: '2025-02-01T00:00:00Z',
            last: '2025-03-31T00:00:00Z',
            tracks: [],
            albums: [],
          }),
        );
      return new Response('{}', { status: 404 });
    }),
  );
  renderWithQuery(
    <EntityDetailsProvider query={ALL} timezone="UTC">
      <LifeChapters active query={ALL} onCompare={vi.fn()} />
    </EntityDetailsProvider>,
  );
  await spines();
  const chapterButton = await screen.findByRole('button', { name: /Trip/ });
  await user.click(chapterButton);
  const artistButton = await within(liner()).findByRole('button', {
    name: 'Alpha',
  });
  await user.click(artistButton);
  const dialog = await screen.findByRole('dialog', { name: 'Alpha' });
  expect(
    within(dialog).getByRole('heading', { level: 2, name: 'Alpha' }),
  ).toBeInTheDocument();
});

it('keeps Delete chapter at its siblings’ size, says Deleting only for its own work and returns focus after a failed delete', async () => {
  const user = userEvent.setup();
  stub({ chapters: [TRIP] });
  const base = globalThis.fetch;
  let releasePost: (() => void) | null = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      if (init?.method === 'DELETE')
        return new Response(JSON.stringify({ error: 'Archive is busy.' }), {
          status: 500,
        });
      if (init?.method === 'POST')
        await new Promise<void>((resolve) => {
          releasePost = resolve;
        });
      return base(input, init);
    }),
  );
  mount();
  const buttons = await spines();
  await user.click(buttons[1]);

  // Same pill size as Edit chapter beside it (see the style contract).
  const trigger = within(liner()).getByRole('button', {
    name: 'Delete chapter',
  });
  expect(trigger).toHaveClass('is-destructive', 'disco-danger');
  expect(
    within(liner()).getByRole('button', { name: 'Edit chapter' }),
  ).toHaveClass('disco-button');

  // A failed delete keeps focus on the trigger, not on <body>.
  await user.click(trigger);
  await user.click(
    within(liner()).getByRole('button', { name: 'Delete permanently' }),
  );
  expect(await within(liner()).findByRole('alert')).toHaveTextContent(
    'Archive is busy.',
  );
  expect(
    within(liner()).getByRole('button', { name: 'Delete chapter' }),
  ).toHaveFocus();

  // A save in flight disables the open confirmation without claiming it is
  // deleting.
  await user.click(
    within(liner()).getByRole('button', { name: 'Edit chapter' }),
  );
  await user.click(
    within(liner()).getByRole('button', { name: 'Delete chapter' }),
  );
  const saving = user.click(
    within(liner()).getByRole('button', { name: 'Save changes' }),
  );
  await waitFor(() => expect(releasePost).not.toBeNull());
  expect(
    within(liner()).getByRole('button', { name: 'Delete permanently' }),
  ).toBeDisabled();
  expect(
    within(liner()).queryByRole('button', { name: 'Deleting…' }),
  ).not.toBeInTheDocument();
  releasePost!();
  await saving;
});

it('opens on the eras of a cached Stories response without reading the archive again', async () => {
  const calls = stub();
  const client = createQueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30000 } },
  });
  // Stories cached its response under its own key just before.
  client.setQueryData(['listening-stories', ALL], STORIES);
  renderWithQuery(
    <LifeChapters active query={ALL} onCompare={vi.fn()} />,
    client,
  );
  expect(screen.queryByText('Reading your archive…')).not.toBeInTheDocument();
  expect(await spines()).not.toHaveLength(0);
  expect(screen.queryByText('Reading your archive…')).not.toBeInTheDocument();
  expect(
    screen.queryByText('Updating your listening data…'),
  ).not.toBeInTheDocument();
  expect(
    calls.some((call) => call.url.startsWith('/api/listening-stories')),
  ).toBe(false);
});

it('fetches fresh eras when the cached Stories response was invalidated while inactive', async () => {
  const updatedStories = {
    ...STORIES,
    era_names: [{ month: '2025-11', name: 'Spring tapes', updated_at: '' }],
  };
  const calls = stub({ stories: updatedStories });
  const client = createQueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30000 } },
  });
  const stop = installAnalyticsFreshness(client);
  try {
    client.setQueryData(['listening-stories', ALL], STORIES);
    await client.invalidateQueries({ queryKey: ['listening-stories'] });
    expect(
      client.getQueryState(['listening-stories', ALL])?.isInvalidated,
    ).toBe(true);

    renderWithQuery(
      <LifeChapters active query={ALL} onCompare={vi.fn()} />,
      client,
    );
    await spines();
    expect(
      within(liner()).getByRole('heading', { name: 'Spring tapes' }),
    ).toBeInTheDocument();
    expect(
      calls.filter((call) => call.url === `/api/listening-stories/eras?${ALL}`),
    ).toHaveLength(1);
  } finally {
    stop();
  }
});

it('focuses and scrolls the add panel when opened, uses the themed Textarea, and returns focus on close', async () => {
  const user = userEvent.setup();
  const scrollIntoView = vi.fn();
  const originalScroll = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = scrollIntoView;
  const rectSpy = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('disco-add')) {
        return {
          top: window.innerHeight + 120,
          bottom: window.innerHeight + 480,
          left: 0,
          right: 600,
          width: 600,
          height: 360,
          x: 0,
          y: window.innerHeight + 120,
          toJSON: () => ({}),
        };
      }
      return {
        top: 0,
        bottom: 100,
        left: 0,
        right: 100,
        width: 100,
        height: 100,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      };
    });

  try {
    stub();
    mount();
    await spines();

    const trigger = screen.getByRole('button', { name: 'Add a chapter' });
    await user.click(trigger);

    const heading = screen.getByRole('heading', { name: 'Add a chapter' });
    expect(heading).toHaveFocus();
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: 'nearest',
      behavior: 'smooth',
    });

    const note = screen.getByLabelText('Private note');
    expect(note.tagName).toBe('TEXTAREA');
    expect(note).toHaveClass('ui-input');

    // Closing via Cancel returns focus to the trigger button.
    const panel = heading.closest('article')!;
    await user.click(within(panel).getByRole('button', { name: 'Cancel' }));
    expect(
      screen.queryByRole('heading', { name: 'Add a chapter' }),
    ).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // Toggling the header button opens, then closes and keeps focus on trigger.
    await user.click(trigger);
    expect(
      screen.getByRole('heading', { name: 'Add a chapter' }),
    ).toHaveFocus();
    await user.click(trigger);
    expect(
      screen.queryByRole('heading', { name: 'Add a chapter' }),
    ).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  } finally {
    rectSpy.mockRestore();
    Element.prototype.scrollIntoView = originalScroll;
  }
});

it('focuses and scrolls the add panel when opening or switching outside chapters', async () => {
  const user = userEvent.setup();
  const scrollIntoView = vi.fn();
  const originalScroll = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = scrollIntoView;
  const rectSpy = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('disco-add')) {
        return {
          top: -80,
          bottom: 200,
          left: 0,
          right: 600,
          width: 600,
          height: 280,
          x: 0,
          y: -80,
          toJSON: () => ({}),
        };
      }
      return {
        top: 0,
        bottom: 100,
        left: 0,
        right: 100,
        width: 100,
        height: 100,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      };
    });

  try {
    stub({
      chapters: [
        {
          ...TRIP,
          id: 'first-out',
          title: 'First outside',
          from_day: '2001-01-01',
          to_day: '2001-01-02',
        },
        {
          ...TRIP,
          id: 'second-out',
          title: 'Second outside',
          from_day: '2002-01-01',
          to_day: '2002-01-02',
        },
      ],
    });
    mount();
    await spines();

    await user.click(screen.getByRole('button', { name: 'First outside' }));
    const heading = screen.getByRole('heading', { name: 'Edit chapter' });
    expect(heading).toHaveFocus();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    // Move focus away, then click the second outside chapter: heading re-focuses.
    await user.click(screen.getByLabelText('Chapter name'));
    expect(heading).not.toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Second outside' }));
    expect(screen.getByRole('heading', { name: 'Edit chapter' })).toHaveFocus();
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  } finally {
    rectSpy.mockRestore();
    Element.prototype.scrollIntoView = originalScroll;
  }
});

it('shows EmptySelectionState on an empty selection without auto-opening ChapterForm, while keeping Add a chapter accessible', async () => {
  const user = userEvent.setup();
  const onAllHistory = vi.fn();
  const onResetFilters = vi.fn();
  const onOpenData = vi.fn();
  stub({
    stories: { from: '2020-01-01', to: '2020-01-31', months: [] },
    chapters: [],
  });
  renderWithQuery(
    <LifeChapters
      active
      query="timezone=UTC&range=custom&from=2020-01-01&to=2020-01-31&content=music&minimum_ms=0"
      archive={{ first_day: '2023-01-01', last_day: '2026-12-16' }}
      recovery={{ onAllHistory, onResetFilters, onOpenData }}
    />,
  );

  expect(
    await screen.findByRole('heading', {
      level: 3,
      name: 'No listening events in this selection',
    }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Add a chapter' }),
  ).not.toBeInTheDocument();

  await user.click(
    screen.getByRole('button', { name: 'Switch to All history' }),
  );
  await user.click(screen.getByRole('button', { name: 'Reset filters' }));
  await user.click(screen.getByRole('button', { name: 'Open your data' }));
  expect(onAllHistory).toHaveBeenCalledOnce();
  expect(onResetFilters).toHaveBeenCalledOnce();
  expect(onOpenData).toHaveBeenCalledOnce();

  // Opening Add a chapter on demand works, and Cancel closes it again.
  await user.click(screen.getByRole('button', { name: 'Add a chapter' }));
  expect(
    screen.getByRole('heading', { name: 'Add a chapter' }),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(
    screen.queryByRole('heading', { name: 'Add a chapter' }),
  ).not.toBeInTheDocument();
});

it('validates inverted chapter dates live with ARIA links and clears immediately on edit', async () => {
  const user = userEvent.setup();
  stub({ stories: {} });
  mount();
  await screen.findByRole('heading', {
    name: 'No listening events in this selection',
  });
  await user.click(screen.getByRole('button', { name: 'Add a chapter' }));

  const name = screen.getByLabelText('Chapter name');
  const from = screen.getByLabelText('From');
  const through = screen.getByLabelText('Through');
  const submit = screen.getByRole('button', { name: 'Add chapter' });

  await user.type(name, 'Summer in Lisbon');
  await user.type(from, '2025-06-15');
  await user.type(through, '2025-05-01');

  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent(
    'Choose a start date on or before the end date.',
  );
  expect(alert).toHaveAttribute('id');
  const alertId = alert.getAttribute('id')!;

  expect(from).toHaveAttribute('aria-invalid', 'true');
  expect(from).toHaveAttribute('aria-describedby', alertId);
  expect(through).toHaveAttribute('aria-invalid', 'true');
  expect(through).toHaveAttribute('aria-describedby', alertId);
  expect(submit).toBeDisabled();
  expect(
    screen.queryByText('Add a chapter name and both dates to continue.'),
  ).not.toBeInTheDocument();

  // Fixing the end date clears the alert and ARIA attributes immediately.
  await user.clear(through);
  await user.type(through, '2025-07-01');

  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(from).not.toHaveAttribute('aria-invalid');
  expect(from).not.toHaveAttribute('aria-describedby');
  expect(through).not.toHaveAttribute('aria-invalid');
  expect(through).not.toHaveAttribute('aria-describedby');
  expect(submit).toBeEnabled();

  // Inverting again and then clearing a date hides the alert and restores the helper text.
  await user.clear(from);
  await user.type(from, '2025-08-01');
  expect(screen.getByRole('alert')).toBeInTheDocument();

  await user.clear(through);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(from).not.toHaveAttribute('aria-invalid');
  expect(through).not.toHaveAttribute('aria-invalid');
  const hint = screen.getByText(
    'Add a chapter name and both dates to continue.',
  );
  expect(submit).toBeDisabled();
  expect(submit).toHaveAttribute('aria-describedby', hint.getAttribute('id'));
});

it('marks required chapter fields and links disabled-submit helper text until filled', async () => {
  const user = userEvent.setup();
  stub({ stories: {} });
  mount();
  await screen.findByRole('heading', {
    name: 'No listening events in this selection',
  });
  await user.click(screen.getByRole('button', { name: 'Add a chapter' }));

  const name = screen.getByLabelText('Chapter name');
  const from = screen.getByLabelText('From');
  const through = screen.getByLabelText('Through');
  const note = screen.getByLabelText('Private note');
  const submit = screen.getByRole('button', { name: 'Add chapter' });

  expect(name).toBeRequired();
  expect(from).toBeRequired();
  expect(through).toBeRequired();
  expect(note).not.toBeRequired();

  const indicators = document.querySelectorAll('.disco-required');
  expect(indicators).toHaveLength(3);
  for (const indicator of indicators) {
    expect(indicator).toHaveAttribute('aria-hidden', 'true');
    expect(indicator).toHaveTextContent('*');
  }

  const hint = screen.getByText(
    'Add a chapter name and both dates to continue.',
  );
  expect(hint).toHaveAttribute('id');
  expect(submit).toBeDisabled();
  expect(submit).toHaveAttribute('aria-describedby', hint.getAttribute('id'));

  await user.type(name, 'Autumn in Kyoto');
  await user.type(from, '2025-10-01');
  await user.type(through, '2025-10-31');

  expect(
    screen.queryByText('Add a chapter name and both dates to continue.'),
  ).not.toBeInTheDocument();
  expect(submit).toBeEnabled();
  expect(submit).not.toHaveAttribute('aria-describedby');
});

it('separates sleeve artwork stage from the title band on pressing and standard records', async () => {
  const user = userEvent.setup();
  stub();
  mount();
  const buttons = await spines();

  // Default open record is now pressing: stage holds center hole and stamp, followed by title band.
  const deck = screen.getByRole('region', { name: 'Turntable' });
  const pressingCover = deck.querySelector('.disco-cover')!;
  expect(pressingCover).toHaveAttribute('data-pressing');
  const pressingChildren = Array.from(pressingCover.children);
  expect(pressingChildren.map((el) => el.className)).toEqual([
    'disco-cover-stage',
    'disco-cover-band',
  ]);
  expect(
    pressingChildren[0].querySelector('.disco-cover-hole'),
  ).toBeInTheDocument();
  expect(
    pressingChildren[0].querySelector('.disco-cover-stamp'),
  ).toHaveTextContent('Now pressing');
  expect(
    pressingChildren[0].querySelector('.disco-cover-eq'),
  ).not.toBeInTheDocument();
  expect(
    pressingChildren[1].querySelector('.disco-cover-name'),
  ).toHaveTextContent('Winter tapes');

  // Pulling a standard record places artwork and monthly bars inside the stage, followed by title band.
  await user.click(buttons[0]);
  const standardCover = deck.querySelector('.disco-cover')!;
  expect(standardCover).not.toHaveAttribute('data-pressing');
  const standardChildren = Array.from(standardCover.children);
  expect(standardChildren.map((el) => el.className)).toEqual([
    'disco-cover-stage',
    'disco-cover-band',
  ]);
  expect(
    standardChildren[0].querySelector('.disco-cover-art'),
  ).toBeInTheDocument();
  expect(
    standardChildren[0].querySelector('.disco-cover-eq'),
  ).toBeInTheDocument();
  expect(
    standardChildren[0].querySelector('.disco-cover-hole'),
  ).not.toBeInTheDocument();
  expect(
    standardChildren[1].querySelector('.disco-cover-name'),
  ).toHaveTextContent('Alpha');
});

it('recovers inverted chapter dates via the inline Swap button between From and Through', async () => {
  const user = userEvent.setup();
  stub({ stories: {} });
  mount();
  await screen.findByRole('heading', {
    name: 'No listening events in this selection',
  });
  await user.click(screen.getByRole('button', { name: 'Add a chapter' }));

  const name = screen.getByLabelText('Chapter name');
  const from = screen.getByLabelText('From');
  const through = screen.getByLabelText('Through');
  const submit = screen.getByRole('button', { name: 'Add chapter' });

  await user.type(name, 'Autumn in Porto');
  await user.type(from, '2025-10-15');
  await user.type(through, '2025-09-01');

  expect(screen.getByRole('alert')).toHaveTextContent(
    'Choose a start date on or before the end date.',
  );
  expect(submit).toBeDisabled();

  const swapButton = screen.getByRole('button', { name: 'Swap' });
  expect(
    from.compareDocumentPosition(swapButton) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    swapButton.compareDocumentPosition(through) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();

  await user.click(swapButton);

  expect(from).toHaveValue('2025-09-01');
  expect(through).toHaveValue('2025-10-15');
  expect(from).toHaveFocus();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Swap' }),
  ).not.toBeInTheDocument();
  expect(from).not.toHaveAttribute('aria-invalid');
  expect(through).not.toHaveAttribute('aria-invalid');
  expect(submit).toBeEnabled();
});

it('shows Filter views by chapter only for saved chapters and passes its date span', async () => {
  const user = userEvent.setup();
  const onFilterChapter = vi.fn();
  stub({ chapters: [TRIP] });
  renderWithQuery(
    <LifeChapters
      active
      query={ALL}
      onCompare={vi.fn()}
      onFilterChapter={onFilterChapter}
    />,
  );

  const buttons = await spines();
  // Default open record is Winter tapes (not a saved chapter): no filter button.
  expect(
    within(liner()).queryByRole('button', { name: 'Filter views by chapter' }),
  ).not.toBeInTheDocument();

  // Pull the saved Trip chapter spine: button renders inside .disco-liner-actions.
  const tripSpine = buttons.find((b) =>
    b.getAttribute('aria-label')?.startsWith('Trip,'),
  )!;
  await user.click(tripSpine);

  const filterBtn = within(liner()).getByRole('button', {
    name: 'Filter views by chapter',
  });
  expect(filterBtn.closest('.disco-liner-actions')).not.toBeNull();
  await user.click(filterBtn);
  expect(onFilterChapter).toHaveBeenCalledTimes(1);
  expect(onFilterChapter).toHaveBeenCalledWith(TRIP.from_day, TRIP.to_day);
});

it('waits for eras to settle before fetching chapter summaries on observed-era and excluded-period landings', async () => {
  // Observed-era landing: pre-warmed chapters must not fire /api/chapter-summary while eras are pending.
  const observedSummaryCalls: string[] = [];
  let resolveObservedEras: ((res: Response) => void) | null = null;
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string) => {
      if (input.startsWith('/api/listening-stories/eras'))
        return new Promise<Response>((resolve) => {
          resolveObservedEras = resolve;
        });
      if (input === '/api/chapters')
        return Promise.resolve(
          new Response(JSON.stringify({ chapters: [TRIP] }), { status: 200 }),
        );
      if (input.startsWith('/api/chapter-summary')) {
        observedSummaryCalls.push(input);
        return Promise.resolve(
          new Response(
            JSON.stringify({
              summary: { events: 321, measured_ms: 7200000 },
              artists: [{ key: 'alpha', name: 'Alpha' }],
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }),
  );

  const observedClient = createQueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30000 } },
  });
  observedClient.setQueryData(['chapters'], { chapters: [TRIP] });
  const firstView = renderWithQuery(
    <LifeChapters active query={ALL} onCompare={vi.fn()} />,
    observedClient,
  );

  await waitFor(() => expect(resolveObservedEras).not.toBeNull());
  expect(observedSummaryCalls).toHaveLength(0);

  resolveObservedEras!(new Response(JSON.stringify(STORIES), { status: 200 }));
  await spines();
  expect(
    within(liner()).getByRole('heading', { name: 'Winter tapes' }),
  ).toBeInTheDocument();
  expect(observedSummaryCalls).toHaveLength(0);
  firstView.unmount();

  // Excluded-period landing: a saved chapter outside the picked period triggers 0 summary requests.
  const excludedChapter: LifeChapter = {
    ...TRIP,
    id: 'old',
    title: 'Old trip',
    from_day: '2024-01-01',
    to_day: '2024-02-28',
  };
  const excludedSummaryCalls: string[] = [];
  let resolveExcludedEras: ((res: Response) => void) | null = null;
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string) => {
      if (input.startsWith('/api/listening-stories/eras'))
        return new Promise<Response>((resolve) => {
          resolveExcludedEras = resolve;
        });
      if (input === '/api/chapters')
        return Promise.resolve(
          new Response(JSON.stringify({ chapters: [excludedChapter] }), {
            status: 200,
          }),
        );
      if (input.startsWith('/api/chapter-summary')) {
        excludedSummaryCalls.push(input);
        return Promise.resolve(
          new Response(
            JSON.stringify({
              summary: { events: 321, measured_ms: 7200000 },
              artists: [{ key: 'alpha', name: 'Alpha' }],
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }),
  );

  const excludedClient = createQueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30000 } },
  });
  excludedClient.setQueryData(['chapters'], { chapters: [excludedChapter] });
  renderWithQuery(
    <LifeChapters
      active
      query="timezone=UTC&range=12m&content=music&minimum_ms=0"
      onCompare={vi.fn()}
    />,
    excludedClient,
  );

  await waitFor(() => expect(resolveExcludedEras).not.toBeNull());
  expect(excludedSummaryCalls).toHaveLength(0);

  resolveExcludedEras!(new Response(JSON.stringify(STORIES), { status: 200 }));
  await spines();
  expect(screen.getByText(/Not on this shelf/)).toBeInTheDocument();
  expect(excludedSummaryCalls).toHaveLength(0);
});

it('fetches a single clamped chapter summary when a period partially overlaps a saved chapter', async () => {
  const summaryCalls: string[] = [];
  let resolveEras: ((res: Response) => void) | null = null;
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string) => {
      if (input.startsWith('/api/listening-stories/eras'))
        return new Promise<Response>((resolve) => {
          resolveEras = resolve;
        });
      if (input === '/api/chapters')
        return Promise.resolve(
          new Response(JSON.stringify({ chapters: [TRIP] }), { status: 200 }),
        );
      if (input.startsWith('/api/chapter-summary')) {
        summaryCalls.push(input);
        return Promise.resolve(
          new Response(
            JSON.stringify({
              summary: { events: 321, measured_ms: 7200000 },
              artists: [{ key: 'alpha', name: 'Alpha' }],
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }),
  );

  const client = createQueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30000 } },
  });
  client.setQueryData(['chapters'], { chapters: [TRIP] });
  renderWithQuery(
    <LifeChapters
      active
      query="timezone=UTC&range=custom&from=2025-02-15&to=2025-03-10&content=music&minimum_ms=0"
      onCompare={vi.fn()}
    />,
    client,
  );

  await waitFor(() => expect(resolveEras).not.toBeNull());
  expect(summaryCalls).toHaveLength(0);

  resolveEras!(
    new Response(
      JSON.stringify({
        from: '2025-02-15',
        to: '2025-03-10',
        months: MONTHS.slice(1, 3),
        turning_points: [],
        era_names: [],
        media: {},
      }),
      { status: 200 },
    ),
  );

  await spines();
  expect(await within(liner()).findByText(/321 events/)).toBeInTheDocument();
  expect(summaryCalls).toHaveLength(1);
  expect(summaryCalls[0]).toContain('range=custom');
  expect(summaryCalls[0]).toContain('from=2025-02-15');
  expect(summaryCalls[0]).toContain('to=2025-03-10');
});

it('still fetches chapter summaries when eras fail to load', async () => {
  const summaryCalls: string[] = [];
  let resolveEras: ((res: Response) => void) | null = null;
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string) => {
      if (input.startsWith('/api/listening-stories/eras'))
        return new Promise<Response>((resolve) => {
          resolveEras = resolve;
        });
      if (input === '/api/chapters')
        return Promise.resolve(
          new Response(JSON.stringify({ chapters: [TRIP] }), { status: 200 }),
        );
      if (input.startsWith('/api/chapter-summary')) {
        summaryCalls.push(input);
        return Promise.resolve(
          new Response(
            JSON.stringify({
              summary: { events: 321, measured_ms: 7200000 },
              artists: [{ key: 'alpha', name: 'Alpha' }],
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }),
  );

  const client = createQueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30000 } },
  });
  client.setQueryData(['chapters'], { chapters: [TRIP] });
  renderWithQuery(
    <LifeChapters active query={ALL} onCompare={vi.fn()} />,
    client,
  );

  await waitFor(() => expect(resolveEras).not.toBeNull());
  expect(summaryCalls).toHaveLength(0);

  resolveEras!(
    new Response(JSON.stringify({ error: 'Archive is busy.' }), {
      status: 500,
    }),
  );

  await spines();
  expect(await within(liner()).findByText(/321 events/)).toBeInTheDocument();
  expect(summaryCalls).toHaveLength(1);
  expect(summaryCalls[0]).toContain('from=2025-02-01');
  expect(summaryCalls[0]).toContain('to=2025-03-31');
});

it('aborts in-flight chapter summary requests on chapter switch and unmount', async () => {
  const user = userEvent.setup();
  const summer: LifeChapter = {
    ...TRIP,
    id: 'summer',
    title: 'Summer',
    from_day: '2025-07-01',
    to_day: '2025-08-31',
  };
  const summaryRequests: { url: string; signal?: AbortSignal }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string, init?: RequestInit) => {
      if (input.startsWith('/api/listening-stories'))
        return Promise.resolve(
          new Response(JSON.stringify(STORIES), { status: 200 }),
        );
      if (input === '/api/chapters')
        return Promise.resolve(
          new Response(JSON.stringify({ chapters: [TRIP, summer] }), {
            status: 200,
          }),
        );
      if (input.startsWith('/api/chapter-summary')) {
        summaryRequests.push({
          url: input,
          signal: init?.signal ?? undefined,
        });
        return new Promise<Response>(() => {});
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }),
  );

  const { unmount } = renderWithQuery(
    <LifeChapters active query={ALL} onCompare={vi.fn()} />,
  );
  const buttons = await spines();
  const tripSpine = buttons.find((b) =>
    b.getAttribute('aria-label')?.startsWith('Trip,'),
  )!;
  const summerSpine = buttons.find((b) =>
    b.getAttribute('aria-label')?.startsWith('Summer,'),
  )!;

  await user.click(tripSpine);
  await waitFor(() => expect(summaryRequests).toHaveLength(1));
  expect(summaryRequests[0].signal).toBeDefined();
  expect(summaryRequests[0].signal?.aborted).toBe(false);

  // Switching to another chapter aborts the first in-flight summary request.
  await user.click(summerSpine);
  await waitFor(() => expect(summaryRequests).toHaveLength(2));
  expect(summaryRequests[0].signal?.aborted).toBe(true);
  expect(summaryRequests[1].signal).toBeDefined();
  expect(summaryRequests[1].signal?.aborted).toBe(false);

  // Unmounting aborts the active in-flight summary request.
  unmount();
  expect(summaryRequests[1].signal?.aborted).toBe(true);
});
