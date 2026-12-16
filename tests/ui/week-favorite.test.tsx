import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { WeekFavorite } from '../../src/components/home/WeekFavorite';
import type { WeeklyFavorite } from '../../src/shared/types';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const week = (
  start: string,
  title: string,
  count: number,
  outside: number[] = [],
): WeeklyFavorite => ({
  week: start,
  key: title,
  title,
  artist: 'wagamama',
  artist_key: 'wagamama',
  album: null,
  music: true,
  count,
  tied_tracks: 1,
  daily: Array.from({ length: 7 }, (_, i) => ({
    date: `day-${i}`,
    count: i === 0 ? count : 0,
    in_period: !outside.includes(i),
  })),
});

function mount(weekly: WeeklyFavorite[], onOpenWeekly = vi.fn()) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify({ weekly }));
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WeekFavorite
        query="range=all&timezone=UTC"
        timezone="UTC"
        onOpenWeekly={onOpenWeekly}
      />
    </QueryClientProvider>,
  );
  return { calls, onOpenWeekly };
}

it('shows the latest full weeks as shareable cards and links to every week', async () => {
  const user = userEvent.setup();
  const { calls, onOpenWeekly } = mount([
    week('2026-11-09', 'NO PLAN NOISE', 15),
    week('2026-11-02', 'Older', 9),
    week('2026-10-26', 'Oldest', 7),
  ]);
  const cards = await screen.findByRole('list', {
    name: 'Latest weekly favorites',
  });
  // Three full weeks, newest first, rendered directly from /api/weekly-favorites.
  expect(
    within(cards)
      .getAllByRole('article')
      .map((card) => card.getAttribute('aria-label')),
  ).toEqual([
    'NO PLAN NOISE · week of 2026-11-09',
    'Older · week of 2026-11-02',
    'Oldest · week of 2026-10-26',
  ]);
  expect(
    screen.getByRole('button', {
      name: 'Save card for NO PLAN NOISE, week of 2026-11-09',
    }),
  ).toBeEnabled();
  expect(calls).toEqual([
    '/api/weekly-favorites?range=all&timezone=UTC&limit=3&full_first=1',
  ]);
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
  await user.click(screen.getByRole('button', { name: 'See every week' }));
  expect(onOpenWeekly).toHaveBeenCalledOnce();
});

it('falls back to the week in progress, and says when there is nothing to show', async () => {
  const { calls } = mount([week('2026-11-16', 'Barely started', 2, [6])]);
  expect(
    await screen.findByRole('article', {
      name: 'Barely started · week of 2026-11-16',
    }),
  ).toBeInTheDocument();
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
  cleanup();
  mount([]);
  expect(
    await screen.findByText('No recorded songs in this selection yet.'),
  ).toBeInTheDocument();
});
