import { afterEach, expect, it, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { Home } from '../../src/components/home/Home';
import { homeReply } from './fixtures/home-panels';
import { renderWithQuery } from './fixtures/query-harness';

vi.mock('../../src/components/home/record-wall-loader', () => ({
  useRecordWall: () => null,
}));

// The chapters and era names chunk cannot be fetched (offline, stale deploy).
vi.mock('../../src/components/home/TimelineNames', () => {
  throw new Error('Chunk unavailable.');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('renders the timeline as before when the names chunk cannot be loaded', async () => {
  const user = userEvent.setup();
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
      query="range=all&timezone=UTC"
      timezone="UTC"
      onPlayStory={vi.fn()}
    />,
  );
  const tile = await screen.findByRole('button', {
    name: 'February 2025: artist unknown, 50 listens',
  });
  // Give the failed import time to settle: nothing appears, nothing breaks.
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(calls).not.toContain('/api/chapters');
  expect(calls).not.toContain('/api/listening-era-names');
  await user.click(tile);
  expect(tile).toHaveAttribute('aria-pressed', 'true');
  expect(
    screen.getByRole('region', { name: 'February 2025' }),
  ).toHaveTextContent('counted listens that month50');
  expect(screen.queryByRole('list', { name: /Life chapters/ })).toBeNull();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
