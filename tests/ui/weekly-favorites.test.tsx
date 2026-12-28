import { afterEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { EntityDetailsProvider } from '../../src/components/entity-details-context';
import { WeeklyFavorites } from '../../src/components/WeeklyFavorites';
import { runBands } from '../../src/components/weekly-board';
import { MOMENT_MS } from '../../src/components/motion/useMoment';
import * as exporter from '../../src/components/weekly-favorites';
import {
  favoriteWeekLabel,
  posterLines,
} from '../../src/components/weekly-favorites';
import type { WeeklyFavorite } from '../../src/shared/types';
import { renderWithQuery } from './fixtures/query-harness';

const week: WeeklyFavorite = {
  week: '2026-09-21',
  key: 'track',
  title: 'NO PLAN NOISE',
  artist: 'wagamama',
  artist_key: 'wagamama',
  album: 'NO PLAN NOISE',
  music: true,
  count: 15,
  tied_tracks: 2,
  image: 'https://i.scdn.co/image/test',
  daily: [2, 0, 5, 3, 5, 0, 0].map((count, i) => ({
    date: `2026-09-${21 + i}`,
    count,
    in_period: i < 5,
  })),
};

/** A full week in the selection, by `artist`, with one song per `key`. */
const at = (
  start: string,
  title: string,
  artist: string,
  extra: Partial<WeeklyFavorite> = {},
): WeeklyFavorite => ({
  week: start,
  key: title.toLowerCase(),
  title,
  artist,
  artist_key: artist.toLowerCase(),
  album: null,
  music: true,
  count: 9,
  tied_tracks: 1,
  daily: Array.from({ length: 7 }, (_, i) => ({
    date: `${start}+${i}`,
    count: 1,
    in_period: true,
  })),
  ...extra,
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

/** The words on the flap board, each read from its tiles' characters. */
const board = (container: HTMLElement) =>
  [...container.querySelectorAll('.weeks-board .kit-flaps')]
    .map((word) =>
      [...word.querySelectorAll('.kit-flap[data-char]')]
        .map((tile) => tile.getAttribute('data-char'))
        .join(''),
    )
    .join(' ');
const spoken = (container: HTMLElement) =>
  container.querySelector('.weeks-flap [aria-live="polite"]');

it('shows accessible daily values, ties and partial weeks and survives missing artwork', () => {
  const { container } = render(
    <WeeklyFavorites weeks={[week]} timezone="UTC" />,
  );
  expect(screen.getByRole('img')).toHaveAccessibleDescription(
    /2026-09-22: 0.*2026-09-26: outside selected period/,
  );
  expect(screen.getByText('JOINT FAVORITE')).toBeInTheDocument();
  expect(screen.getByText(/PARTIAL WEEK.*2 TRACKS TIED/)).toBeInTheDocument();
  expect(container.querySelector('image')).toHaveAttribute('href', week.image);
  // The browser reports load failures; user-event has no equivalent.
  fireEvent.error(container.querySelector('image')!);
  expect(container.querySelector('image')).toBeNull();
  expect(screen.getByText('15')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Save card/ })).toBeEnabled();
  // The board says the same in words, ties and partial weeks included.
  expect(spoken(container)).toHaveTextContent(
    'Week of Sep 21 – Sep 27, 2026: NO PLAN NOISE by wagamama. The oldest week shown here. Tied with 1 other song. Partial week.',
  );
});

it('restores the save button and shows a plain alert when artwork and sleeve retry fail', async () => {
  const user = userEvent.setup();
  // The host answers 503 and the sleeve-only retry cannot rasterize in jsdom.
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response('', { status: 503 })),
  );
  render(<WeeklyFavorites weeks={[week]} timezone="UTC" />);
  await user.click(screen.getByRole('button', { name: /Save card/ }));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(
    'This browser could not export the card. Try another browser.',
  );
  expect(alert).toHaveClass('weekly-export-error', 'ui-notice', 'is-error');
  expect(fetch).toHaveBeenCalledWith(
    week.image,
    expect.objectContaining({ credentials: 'omit' }),
  );
  expect(screen.getByRole('button', { name: /Save card/ })).toBeEnabled();
});

it('saves FavoriteCard with the record sleeve when external artwork fails and keeps on-screen artwork', async () => {
  const user = userEvent.setup();
  const names: string[] = [];
  URL.createObjectURL = vi.fn(() => 'blob:weekly-card');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
  const png = vi
    .spyOn(exporter, 'favoritePng')
    .mockRejectedValueOnce(
      new Error('The artwork could not be downloaded. Please try again.'),
    )
    .mockResolvedValueOnce(new Blob(['png'], { type: 'image/png' }));

  const { container } = render(
    <WeeklyFavorites weeks={[week]} timezone="UTC" />,
  );
  await user.click(screen.getByRole('button', { name: /Save card/ }));
  expect(
    await screen.findByText(
      'Card saved with the record sleeve: the artwork could not be downloaded.',
    ),
  ).toHaveRole('status');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(png).toHaveBeenCalledTimes(2);
  expect(png.mock.calls[1][0].querySelector('image')).toBeNull();
  expect(container.querySelector('image')).not.toBeNull();
  expect(names).toEqual(['music-stats-week-2026-09-21.png']);
});

it('renders FavoriteCard export errors in role="alert" and sanitizes TypeError messages', async () => {
  const user = userEvent.setup();
  vi.spyOn(exporter, 'favoritePng').mockRejectedValue(
    new Error('Image export is unavailable in this browser.'),
  );
  render(<WeeklyFavorites weeks={[week]} timezone="UTC" />);
  await user.click(screen.getByRole('button', { name: /Save card/ }));
  const plainAlert = await screen.findByRole('alert');
  expect(plainAlert).toHaveTextContent(
    'Image export is unavailable in this browser.',
  );
  expect(plainAlert).toHaveClass(
    'weekly-export-error',
    'ui-notice',
    'is-error',
  );
  expect(screen.getByRole('status')).toHaveTextContent('');
  expect(screen.getByRole('button', { name: /Save card/ })).toBeEnabled();

  cleanup();
  vi.spyOn(exporter, 'favoritePng').mockRejectedValue(
    new TypeError('x is not a function'),
  );
  render(<WeeklyFavorites weeks={[week]} timezone="UTC" />);
  await user.click(screen.getByRole('button', { name: /Save card/ }));
  const typeAlert = await screen.findByRole('alert');
  expect(typeAlert).toHaveTextContent(
    'This browser could not export the card. Try another browser.',
  );
  expect(typeAlert).not.toHaveTextContent('x is not a function');
  expect(screen.getByRole('button', { name: /Save card/ })).toBeEnabled();
});

it('formats cross-year weeks and fits long Latin and Japanese titles', () => {
  expect(favoriteWeekLabel('2025-12-29')).toBe('Dec 29 – Jan 4, 2026');
  expect(posterLines('NO PLAN NOISE', 12.5)).toEqual(['NO PLAN NOISE']);
  expect(
    posterLines('夜明けの音楽をいつまでも聴いていたい夜明けの音楽', 12.5),
  ).toHaveLength(2);
  const title = posterLines(
    'A favorite song with a very long title and many more words',
    12.5,
  );
  expect(title).toHaveLength(2);
  expect(title[1]).toMatch(/…$/);
});

it('puts the latest week on the flap board and steps through weeks', async () => {
  const user = userEvent.setup();
  const { container } = render(
    <WeeklyFavorites
      weeks={[
        at('2026-09-21', 'Alpha', 'One'),
        at('2026-09-14', 'Beta', 'Two'),
        at('2026-09-07', 'Gamma', 'Three'),
      ]}
      timezone="UTC"
    />,
  );
  expect(
    screen.getByRole('heading', { level: 2, name: 'Weeks at number one' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      'Your most-played song in each Monday to Sunday week, for the latest 3 weeks in this selection.',
    ),
  ).toBeInTheDocument();
  const earlier = screen.getByRole('button', { name: 'Earlier week' });
  const later = screen.getByRole('button', { name: 'Later week' });
  const pressed = () => screen.getByRole('button', { pressed: true });
  expect(board(container)).toBe('Alpha');
  expect(spoken(container)).toHaveTextContent(
    'Week of Sep 21 – Sep 27, 2026: Alpha by One. Took the top spot from Two.',
  );
  expect(screen.getByText('Latest week')).toBeInTheDocument();
  expect(pressed()).toHaveTextContent(/Alpha.*Latest/);
  expect(later).toBeDisabled();
  expect(earlier).toBeEnabled();
  expect(screen.getByRole('img', { name: /Alpha by One/ })).toBeInTheDocument();

  await user.click(earlier);
  expect(board(container)).toBe('Beta');
  expect(spoken(container)).toHaveTextContent(
    'Week of Sep 14 – Sep 20, 2026: Beta by Two. Took the top spot from Three.',
  );
  expect(screen.getByText('1 week before the latest')).toBeInTheDocument();
  expect(pressed()).toHaveTextContent('Beta');
  expect(screen.getByRole('img', { name: /Beta by Two/ })).toBeInTheDocument();
  expect(later).toBeEnabled();

  await user.click(earlier);
  expect(spoken(container)).toHaveTextContent(
    'Week of Sep 7 – Sep 13, 2026: Gamma by Three. The oldest week shown here.',
  );
  expect(screen.getByText('2 weeks before the latest')).toBeInTheDocument();
  expect(earlier).toBeDisabled();

  await user.click(later);
  expect(pressed()).toHaveTextContent('Beta');
  // A tile in the run picks its week too.
  await user.click(
    screen.getByRole('button', { name: /Alpha/, pressed: false }),
  );
  expect(pressed()).toHaveTextContent('Alpha');
  expect(spoken(container)).toHaveTextContent(/^Week of Sep 21 – Sep 27, 2026/);
});

it('flips the board again for each week picked', async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const { container } = render(
    <WeeklyFavorites
      weeks={[
        at('2026-09-21', 'Alpha', 'One'),
        at('2026-09-14', 'Beta', 'Two'),
      ]}
      timezone="UTC"
    />,
  );
  const root = container.querySelector('.weeks-flap')!;
  expect(root).toHaveAttribute('data-moment', 'play');
  act(() => vi.advanceTimersByTime(MOMENT_MS));
  expect(root).toHaveAttribute('data-moment', 'still');
  await user.click(screen.getByRole('button', { name: 'Earlier week' }));
  // Picking a week flips the new title in on its own; the moment stays put.
  expect(root).toHaveAttribute('data-moment', 'still');
  const flaps = [...root.querySelectorAll('.kit-flaps')];
  expect(flaps.length).toBeGreaterThan(0);
  for (const row of flaps) expect(row).toHaveAttribute('data-enter');
  // Only the board is the moment: the poster card sits outside it.
  expect(root.querySelector('svg[role="img"]')).toBeNull();
  expect(screen.getByRole('button', { name: 'Replay' })).toBeInTheDocument();
});

it('counts runs only across consecutive weeks', async () => {
  const user = userEvent.setup();
  const { container } = render(
    <WeeklyFavorites
      weeks={[
        at('2026-09-21', 'One', 'Same'),
        at('2026-09-14', 'Two', 'Same'),
        // No records in the week of Sep 7: the run starts again after it.
        at('2026-08-31', 'Three', 'Same'),
        at('2026-08-24', 'Four', 'Other'),
      ]}
      timezone="UTC"
    />,
  );
  expect(screen.getByText('Same, 2 weeks in a row')).toBeInTheDocument();
  expect(screen.queryByText(/3 weeks in a row/)).not.toBeInTheDocument();
  expect(spoken(container)).toHaveTextContent(
    'One by Same. Same’s 2nd week in a row.',
  );
  await user.click(screen.getByRole('button', { name: 'Earlier week' }));
  // The week before Sep 14 had no records, so nobody handed it over.
  expect(spoken(container)).toHaveTextContent(
    'Two by Same. No recorded events the week before.',
  );
  await user.click(screen.getByRole('button', { name: 'Earlier week' }));
  expect(spoken(container)).toHaveTextContent(
    'Three by Same. Took the top spot from Other.',
  );
  expect(
    screen.getByText('No song held the top spot twice in these 4 weeks.'),
  ).toBeInTheDocument();
});

it('caps long flap titles at 40 characters', async () => {
  const user = userEvent.setup();
  const long = 'A favorite song with a very long title and many more words';
  const japanese =
    '夜明けの音楽をいつまでも聴いていたい夜明けの音楽をいつまでも聴いていたい夜明けの音楽';
  const { container } = render(
    <WeeklyFavorites
      weeks={[
        at('2026-09-21', long, 'One'),
        at('2026-09-14', japanese, 'Two'),
        at('2026-09-07', 'Short   and spaced ', 'Three'),
      ]}
      timezone="UTC"
    />,
  );
  expect(board(container)).toBe('A favorite song with a very long title a…');
  // The full title is still read out.
  expect(spoken(container)).toHaveTextContent(`${long} by One.`);
  await user.click(screen.getByRole('button', { name: 'Earlier week' }));
  expect(board(container)).toBe(
    `${Array.from(japanese).slice(0, 40).join('')}…`,
  );
  await user.click(screen.getByRole('button', { name: 'Earlier week' }));
  expect(board(container)).toBe('Short and spaced');
});

it('tallies weeks by artist', () => {
  render(
    <WeeklyFavorites
      weeks={[
        at('2026-09-21', 'Again', 'Often'),
        at('2026-09-14', 'Between', 'Often'),
        at('2026-09-07', 'Once', 'Rarely'),
        at('2026-08-31', 'Again', 'Often'),
      ]}
      timezone="UTC"
    />,
  );
  const tallies = within(
    screen.getByRole('list', { name: 'Weeks at the top, by artist' }),
  ).getAllByRole('listitem');
  expect(tallies).toHaveLength(2);
  expect(tallies[0]).toHaveTextContent('Often3 of 4 weeks');
  expect(tallies[1]).toHaveTextContent('Rarely1 of 4 weeks');
  expect(screen.getByText('Again, 2 weeks')).toBeInTheDocument();
  expect(
    screen.getByText('Often, weeks of Aug 31 and Sep 21, never two in a row.'),
  ).toBeInTheDocument();
});

it('says "at least" for a run that reaches the oldest of the weeks kept', () => {
  // Twelve weeks, the most the report keeps, all by one artist: the run may
  // go back further than the list shows.
  const weeks = Array.from({ length: 12 }, (_, i) =>
    at(
      new Date(Date.UTC(2026, 8, 21 - i * 7)).toISOString().slice(0, 10),
      `Song ${i}`,
      'Same',
    ),
  );
  const { container } = render(
    <WeeklyFavorites weeks={weeks} timezone="UTC" />,
  );
  expect(container.querySelector('.weeks-bracket')).toHaveTextContent(
    'Same, at least 12 weeks in a row',
  );
  expect(container.querySelector('.weeks-flap-fact')).toHaveTextContent(
    'At least Same’s 12th week in a row.',
  );
  // Fewer weeks than the report keeps: the list is whole, the run exact.
  cleanup();
  const { container: short } = render(
    <WeeklyFavorites weeks={weeks.slice(0, 3)} timezone="UTC" />,
  );
  expect(short.querySelector('.weeks-bracket')).toHaveTextContent(
    'Same, 3 weeks in a row',
  );
});

it('opens song and artist details from the featured week, callout, and tallies', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input.startsWith('/api/entity')) {
        const isArtist = input.includes('kind=artist');
        return new Response(
          JSON.stringify({
            kind: isArtist ? 'artist' : 'track',
            key: isArtist ? 'often' : 'again',
            name: isArtist ? 'Often' : 'Again',
            artist: 'Often',
            catalog: null,
            events: 18,
            measured_ms: 120000,
            measured_events: 1,
            first: '2026-08-31T00:00:00Z',
            last: '2026-09-21T00:00:00Z',
            tracks: [],
            albums: [],
          }),
        );
      }
      return new Response('{}', { status: 404 });
    }),
  );
  renderWithQuery(
    <EntityDetailsProvider query="timezone=UTC&range=all" timezone="UTC">
      <WeeklyFavorites
        weeks={[
          at('2026-09-21', 'Again', 'Often'),
          at('2026-09-14', 'Between', 'Often'),
          at('2026-08-31', 'Again', 'Often'),
        ]}
        timezone="UTC"
      />
    </EntityDetailsProvider>,
  );

  await user.click(screen.getByRole('button', { name: 'Song details' }));
  const songDialog = await screen.findByRole('dialog', { name: 'Again' });
  expect(
    within(songDialog).getByRole('heading', { level: 2, name: 'Again' }),
  ).toBeInTheDocument();
  await user.click(
    within(songDialog).getByRole('button', { name: 'Close details' }),
  );

  const tallies = screen.getByRole('list', {
    name: 'Weeks at the top, by artist',
  });
  await user.click(within(tallies).getByRole('button', { name: 'Often' }));
  const artistDialog = await screen.findByRole('dialog', { name: 'Often' });
  expect(
    within(artistDialog).getByRole('heading', { level: 2, name: 'Often' }),
  ).toBeInTheDocument();
});

it('chunks weeks into 6-column bands and slices cross-band streaks', () => {
  const oldest12 = Array.from({ length: 12 }, (_, i) =>
    at(
      new Date(Date.UTC(2026, 6, 6 + i * 7)).toISOString().slice(0, 10),
      `Track ${i + 1}`,
      i >= 4 && i <= 7 ? 'Bridge' : `Artist ${i + 1}`,
    ),
  );

  // 1 to 6 weeks stay in a single band with no empty second row.
  expect(runBands(oldest12.slice(0, 6))).toHaveLength(1);
  expect(runBands(oldest12.slice(0, 1))).toHaveLength(1);

  const bands = runBands(oldest12);
  expect(bands).toHaveLength(2);
  expect(bands[0].offset).toBe(0);
  expect(bands[0].weeks).toHaveLength(6);
  expect(bands[1].offset).toBe(6);
  expect(bands[1].weeks).toHaveLength(6);

  expect(bands[0].brackets).toEqual([
    {
      from: 4,
      to: 5,
      key: 'bridge',
      text: 'Bridge, 4 weeks in a row',
      continuesFromPrevious: false,
      continuesToNext: true,
      primary: true,
    },
  ]);
  expect(bands[1].brackets).toEqual([
    {
      from: 0,
      to: 1,
      key: 'bridge',
      text: 'Bridge, 4 weeks in a row',
      continuesFromPrevious: true,
      continuesToNext: false,
      primary: false,
    },
  ]);
});

it('renders 12 weeks in two 6-column bands with row-aware brackets and keyboard selection', async () => {
  const user = userEvent.setup();
  // Oldest first: indices 4..7 (weeks 5..8) form a 4-week cross-band streak.
  const oldest12 = Array.from({ length: 12 }, (_, i) =>
    at(
      new Date(Date.UTC(2026, 6, 6 + i * 7)).toISOString().slice(0, 10),
      `Track ${i + 1}`,
      i >= 4 && i <= 7 ? 'Bridge' : `Artist ${i + 1}`,
    ),
  );
  const newest12 = [...oldest12].reverse();

  const { container } = render(
    <WeeklyFavorites weeks={newest12} timezone="UTC" />,
  );

  const bands = [...container.querySelectorAll('.weeks-run-band')];
  expect(bands).toHaveLength(2);

  for (const band of bands) {
    const tiles = [...band.querySelectorAll<HTMLButtonElement>('.weeks-tile')];
    expect(tiles).toHaveLength(6);
    expect(tiles.map((tile) => tile.style.getPropertyValue('--col'))).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
    ]);
  }

  // Primary bracket on band 0 has open right edge; continuation on band 1 is aria-hidden with open left edge.
  const firstBracket = bands[0].querySelector<HTMLElement>('.weeks-bracket')!;
  const secondBracket = bands[1].querySelector<HTMLElement>('.weeks-bracket')!;
  expect(firstBracket).toHaveAttribute('data-continues', 'end');
  expect(firstBracket).not.toHaveAttribute('aria-hidden');
  expect(firstBracket.style.getPropertyValue('--span')).toBe('5 / 7');
  expect(firstBracket).toHaveTextContent('Bridge, 4 weeks in a row');

  expect(secondBracket).toHaveAttribute('data-continues', 'start');
  expect(secondBracket).toHaveAttribute('aria-hidden', 'true');
  expect(secondBracket.style.getPropertyValue('--span')).toBe('1 / 3');
  expect(secondBracket).toHaveTextContent('');
  expect(screen.getAllByText('Bridge, 4 weeks in a row')).toHaveLength(1);

  // Keyboard selection works across both bands.
  const bandOneFirst = within(bands[0]).getByRole('button', {
    name: /Track 1/,
  });
  bandOneFirst.focus();
  await user.keyboard('{Enter}');
  expect(bandOneFirst).toHaveAttribute('aria-pressed', 'true');
  expect(board(container)).toBe('Track 1');

  const bandTwoThird = within(bands[1]).getByRole('button', {
    name: /Track 9/,
  });
  bandTwoThird.focus();
  await user.keyboard(' ');
  expect(bandTwoThird).toHaveAttribute('aria-pressed', 'true');
  expect(bandOneFirst).toHaveAttribute('aria-pressed', 'false');
  expect(board(container)).toBe('Track 9');

  // 12-week single-artist streak shows full label on band 0 (open right) and continuation on band 1 (open left).
  cleanup();
  const allSame = Array.from({ length: 12 }, (_, i) =>
    at(
      new Date(Date.UTC(2026, 8, 21 - i * 7)).toISOString().slice(0, 10),
      `Same Song ${i}`,
      'Solo',
    ),
  );
  const { container: soloContainer } = render(
    <WeeklyFavorites weeks={allSame} timezone="UTC" />,
  );
  const soloBands = [...soloContainer.querySelectorAll('.weeks-run-band')];
  expect(soloBands).toHaveLength(2);
  const soloFirst = soloBands[0].querySelector<HTMLElement>('.weeks-bracket')!;
  const soloSecond = soloBands[1].querySelector<HTMLElement>('.weeks-bracket')!;
  expect(soloFirst).toHaveAttribute('data-continues', 'end');
  expect(soloFirst).not.toHaveAttribute('aria-hidden');
  expect(soloFirst.style.getPropertyValue('--span')).toBe('1 / 7');
  expect(soloFirst).toHaveTextContent('Solo, at least 12 weeks in a row');
  expect(soloSecond).toHaveAttribute('data-continues', 'start');
  expect(soloSecond).toHaveAttribute('aria-hidden', 'true');
  expect(soloSecond.style.getPropertyValue('--span')).toBe('1 / 7');
  expect(soloSecond).toHaveTextContent('');
  expect(screen.getAllByText('Solo, at least 12 weeks in a row')).toHaveLength(
    1,
  );
});

it('labels a cross-band streak on its longest segment, not a sliver before the break', () => {
  // Oldest first: indices 5..9 are one artist, so band 0 holds a single week
  // of the run and band 1 holds four.
  const oldest = Array.from({ length: 12 }, (_, i) =>
    at(
      new Date(Date.UTC(2026, 6, 6 + i * 7)).toISOString().slice(0, 10),
      `Track ${i + 1}`,
      i >= 5 && i <= 9 ? 'Paper Lanterns' : `Artist ${i + 1}`,
    ),
  );
  const { container } = render(
    <WeeklyFavorites weeks={[...oldest].reverse()} timezone="UTC" />,
  );
  const bands = [...container.querySelectorAll('.weeks-run-band')];
  expect(bands).toHaveLength(2);
  const sliver = bands[0].querySelector<HTMLElement>('.weeks-bracket')!;
  const longest = bands[1].querySelector<HTMLElement>('.weeks-bracket')!;
  expect(sliver.style.getPropertyValue('--span')).toBe('6 / 7');
  expect(sliver).toHaveAttribute('aria-hidden', 'true');
  expect(sliver).toHaveTextContent('');
  expect(longest.style.getPropertyValue('--span')).toBe('1 / 5');
  expect(longest).not.toHaveAttribute('aria-hidden');
  expect(
    within(longest).getByText('Paper Lanterns, 5 weeks in a row'),
  ).toHaveAttribute('title', 'Paper Lanterns, 5 weeks in a row');
  expect(screen.getAllByText('Paper Lanterns, 5 weeks in a row')).toHaveLength(
    1,
  );
});
