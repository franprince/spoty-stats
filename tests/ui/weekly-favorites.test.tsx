import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { WeeklyFavorites } from '../../src/components/WeeklyFavorites';
import {
  favoriteWeekLabel,
  posterLines,
} from '../../src/components/weekly-favorites';
import type { WeeklyFavorite } from '../../src/shared/types';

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
  image_kind: 'album',
  daily: [2, 0, 5, 3, 5, 0, 0].map((count, i) => ({
    date: `2026-09-${21 + i}`,
    count,
    in_period: i < 5,
  })),
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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
});

it('restores the save button and explains an artwork download failure', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response('', { status: 503 })),
  );
  render(<WeeklyFavorites weeks={[week]} timezone="UTC" />);
  await user.click(screen.getByRole('button', { name: /Save card/ }));
  expect(
    await screen.findByText(/artwork could not be downloaded/),
  ).toBeInTheDocument();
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
