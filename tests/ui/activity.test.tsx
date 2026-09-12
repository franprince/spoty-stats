import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Activity } from '../../src/components/Activity';
import type { Observation } from '../../src/shared/types';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const observation: Observation = {
  id: 'event',
  source: 'recent',
  content_type: 'music',
  occurred_at: Date.parse('2026-09-12T12:00:00Z'),
  timestamp_kind: 'reported',
  precision: 'millisecond',
  title: 'Fixture song',
  artist: 'Fixture artist',
  album: 'Fixture album',
  uri: null,
  ms_played: null,
  track_duration_ms: 180000,
  skipped: null,
  reason_end: null,
  match_key: 'fixture',
  identity_key: 'fixture',
  occurrence: 1,
  raw_json: '{}',
};

const cases: {
  name: string;
  values: Partial<Observation>;
  listened: string;
  length: string | null;
  skip: string;
}[] = [
  {
    name: 'recent music with unknown listening time',
    values: {},
    listened: 'Unknown',
    length: '3.00 min',
    skip: 'Skip unknown',
  },
  {
    name: 'music with no saved track length',
    values: { track_duration_ms: null },
    listened: 'Unknown',
    length: null,
    skip: 'Skip unknown',
  },
  {
    name: 'a measured zero-duration extended event',
    values: { source: 'extended', ms_played: 0, skipped: 1 },
    listened: '0.00 min',
    length: '3.00 min',
    skip: 'Reported skipped',
  },
  {
    name: 'a measured partial standard event',
    values: { source: 'standard', ms_played: 45000, skipped: 0 },
    listened: '0.75 min',
    length: '3.00 min',
    skip: 'Not reported skipped',
  },
  {
    name: 'a saved zero track length distinct from measured listening',
    values: { track_duration_ms: 0, ms_played: 15000 },
    listened: '0.25 min',
    length: '0.00 min',
    skip: 'Skip unknown',
  },
  ...(['podcast', 'audiobook', 'unknown'] as const).map((content_type) => ({
    name: `${content_type} content without a music track-length label`,
    values: { content_type },
    listened: 'Unknown',
    length: null,
    skip: 'Skip unknown',
  })),
];

it.each(cases)(
  'keeps listening evidence separate from track length: $name',
  async ({ values, listened, length, skip }) => {
    const fetcher = vi.fn(async (input: string) => {
      if (input !== '/api/history?range=all&offset=0&limit=50&search=')
        throw new Error(`Unexpected request: ${input}`);
      return new Response(
        JSON.stringify({ total: 1, items: [{ ...observation, ...values }] }),
      );
    });
    vi.stubGlobal('fetch', fetcher);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    render(
      <QueryClientProvider client={client}>
        <Activity query="range=all" timezone="UTC" />
      </QueryClientProvider>,
    );
    await screen.findByRole('button', { name: 'Fixture song' });
    const cells = screen.getAllByRole('cell');
    const metadata = cells[1];
    const measured = cells[2];
    expect(within(measured).getByText(listened, { exact: true })).toBeVisible();
    expect(within(measured).getByText(skip, { exact: true })).toBeVisible();
    expect(measured).not.toHaveTextContent('Track length:');
    if (length === null) {
      expect(screen.queryByText(/Track length:/)).not.toBeInTheDocument();
    } else {
      expect(
        within(metadata).getByText(`Track length: ${length}`, { exact: true }),
      ).toBeVisible();
    }
    expect(fetcher).toHaveBeenCalledOnce();
  },
);
