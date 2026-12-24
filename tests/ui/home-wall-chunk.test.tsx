import { afterEach, expect, it, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { Home } from '../../src/components/home/Home';
import { homeReply } from './fixtures/home-panels';
import { renderWithQuery } from './fixtures/query-harness';

// The record wall's chunk cannot be fetched (offline, stale deploy).
vi.mock('../../src/components/home/RecordWall', () => {
  throw new Error('Chunk unavailable.');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('renders Home as before when the wall cannot be loaded', async () => {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return homeReply(url);
    }),
  );
  renderWithQuery(
    <Home
      query="range=12m&timezone=UTC"
      timezone="UTC"
      onPlayStory={vi.fn()}
      recovery={{ onAllHistory: vi.fn() }}
    />,
  );
  await screen.findByRole('heading', { name: 'Now playing · Last 12 months' });
  expect(
    screen.getByRole('region', { name: 'Who led each month' }),
  ).toBeInTheDocument();
  // Give the failed import time to settle: nothing appears, nothing breaks.
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('region', { name: /^Every month since/ }),
  ).toBeNull();
  expect(document.querySelector('.home-wall')).toBeNull();
  // Nor does the wall's own answer get asked for.
  expect(calls).not.toContain('/api/home-timeline?range=all&timezone=UTC');
  expect(
    screen.getByRole('button', {
      name: 'February 2025: artist unknown, 50 listens',
    }),
  ).toBeInTheDocument();
});
