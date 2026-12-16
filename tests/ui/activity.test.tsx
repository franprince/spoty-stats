import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Activity } from '../../src/components/Activity';
import type { CatalogItem, Observation } from '../../src/shared/types';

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

const catalog: CatalogItem = {
  kind: 'track',
  id: 'a'.repeat(22),
  name: 'Fixture song',
  artist: 'Fixture artist',
  album: 'Fixture album',
  album_id: null,
  image: null,
  genres: [],
  release_date: null,
  source: 'recent-api',
  recovered_at: '2026-09-12T12:00:00Z',
  duration_ms: 240000,
};

const cases: {
  name: string;
  values: Partial<Observation & { catalog: CatalogItem }>;
  displayed: string;
  length: string | null;
  fallback?: boolean;
}[] = [
  {
    name: 'recent music with unknown listening time',
    values: {},
    displayed: '3.00 min',
    length: null,
    fallback: true,
  },
  {
    name: 'recent music using saved catalog duration when the observation lacks it',
    values: { track_duration_ms: null, catalog },
    displayed: '4.00 min',
    length: null,
    fallback: true,
  },
  {
    name: 'recent music preferring its observed track duration over catalog duration',
    values: { catalog },
    displayed: '3.00 min',
    length: null,
    fallback: true,
  },
  {
    name: 'music with no saved track length',
    values: { track_duration_ms: null },
    displayed: 'Unknown',
    length: null,
  },
  {
    name: 'a measured zero-duration extended event',
    values: { source: 'extended', ms_played: 0, skipped: 1 },
    displayed: '0.00 min',
    length: '3.00 min',
  },
  {
    name: 'a measured partial standard event',
    values: { source: 'standard', ms_played: 45000, skipped: 0 },
    displayed: '0.75 min',
    length: '3.00 min',
  },
  {
    name: 'a saved zero track length distinct from measured listening',
    values: { track_duration_ms: 0, ms_played: 15000 },
    displayed: '0.25 min',
    length: '0.00 min',
  },
  {
    name: 'recent music with a measured zero rather than a duration fallback',
    values: { ms_played: 0 },
    displayed: '0.00 min',
    length: '3.00 min',
  },
  {
    name: 'recent music with a known zero track duration fallback',
    values: { track_duration_ms: 0 },
    displayed: '0.00 min',
    length: null,
    fallback: true,
  },
  ...(['extended', 'standard'] as const).map((source) => ({
    name: `${source} content without an unrequested listening-time fallback`,
    values: { source },
    displayed: 'Unknown',
    length: '3.00 min',
  })),
  ...(['podcast', 'audiobook', 'unknown'] as const).map((content_type) => ({
    name: `${content_type} content without a music track-length label`,
    values: { content_type },
    displayed: 'Unknown',
    length: null,
  })),
];

it.each(cases)(
  'displays the requested recent-song fallback without changing measured evidence: $name',
  async ({ values, displayed, length, fallback = false }) => {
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
    const time = cells[2];
    expect(within(time).getByText(displayed, { exact: true })).toBeVisible();
    expect(time).not.toHaveTextContent('% listened');
    expect(time).not.toHaveTextContent('Track length:');
    if (fallback) {
      expect(
        within(time).getByText('Track duration', { exact: true }),
      ).toBeVisible();
    } else {
      expect(
        within(time).queryByText('Track duration', { exact: true }),
      ).not.toBeInTheDocument();
    }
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

const renderHistory = (items: unknown[], total = items.length) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ total, items }))),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <Activity query="range=all" timezone="UTC" />
    </QueryClientProvider>,
  );
};

it('labels a listen’s source, content type and timestamp, and counts one event', async () => {
  renderHistory([observation]);
  await screen.findByRole('button', { name: 'Fixture song' });
  const cells = screen.getAllByRole('cell');
  expect(cells[0]).toHaveTextContent('Reported · millisecond precision');
  expect(cells[3]).toHaveTextContent('Recent activityMusic');
  expect(screen.getByText('1 event')).toBeInTheDocument();
});

it('shows values this client does not know instead of failing the table', async () => {
  // An archive written by a newer server can carry values the client lacks.
  renderHistory([
    {
      ...observation,
      source: 'future-source',
      content_type: 'video',
      timestamp_kind: 'started',
      precision: 'day',
    },
  ]);
  await screen.findByRole('button', { name: 'Fixture song' });
  const cells = screen.getAllByRole('cell');
  expect(cells[0]).toHaveTextContent('started · day');
  expect(cells[3]).toHaveTextContent('future-sourcevideo');
});
