import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { Rankings } from '../../src/components/Rankings';
import type { Report, Ranking } from '../../src/shared/types';

vi.mock('../../src/components/EntityDetails', () => ({
  EntityDetails: ({
    kind,
    item,
    query,
  }: {
    kind: string;
    item: Ranking;
    query: string;
  }) => (
    <div role="dialog" aria-label={item.name}>
      {kind} · {query}
    </div>
  ),
}));
afterEach(cleanup);
it('finds merged artist rankings by either original name and keeps the group explanation separate from Spotify attribution', async () => {
  const artist = {
    key: 'artist-group:test',
    name: '植田真梨恵',
    artist: '植田真梨恵',
    artist_names: ['UEDA MARIE', '植田真梨恵'],
    uri: null,
    count: 18283,
    measured_ms: 4046400000,
    measured_events: 18241,
    first_observed: '2015-01-01',
    catalog: { kind: 'artist', id: 'a'.repeat(22), name: '植田真梨恵' },
  } as Ranking;
  render(
    <Rankings report={{ ...report, artists: [artist] }} query="timezone=UTC" />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'artists', exact: true }));
  fireEvent.change(screen.getByLabelText('Filter these rankings'), {
    target: { value: 'UEDA MARIE' },
  });
  const row = within(screen.getByRole('table'))
    .getByText('植田真梨恵')
    .closest('tr')!;
  expect(within(row).getByText('Merged 2 artist names')).toHaveAttribute(
    'title',
    'UEDA MARIE · 植田真梨恵',
  );
  expect(within(row).getByText('18,283')).toBeInTheDocument();
  expect(
    within(row).getByRole('link', { name: /Open Spotify/ }),
  ).toHaveAttribute(
    'href',
    'https://open.spotify.com/artist/' + 'a'.repeat(22),
  );
  fireEvent.click(within(row).getByRole('button', { name: '植田真梨恵' }));
  expect(
    await screen.findByRole('dialog', { name: '植田真梨恵' }),
  ).toBeInTheDocument();
});
const track: Ranking = {
  key: 'track-a',
  name: 'Favorite song',
  artist: 'Artist A',
  uri: null,
  count: 12,
  measured_ms: 120000,
  measured_events: 1,
  first_observed: '2026-01-01',
};
// The ranking view consumes only filtered entity lists and the timezone.
const report = {
  tracks: [track],
  artists: [{ ...track, key: 'artist-a', name: 'Artist A' }],
  albums: [],
  filters: { timezone: 'UTC' },
} as Report;

it('opens highlighted entities with the selected kind and current filters', async () => {
  render(<Rankings report={report} query="range=28d&timezone=UTC" />);
  fireEvent.click(
    screen.getAllByRole('button', { name: 'Favorite song', exact: true })[0],
  );
  expect(
    await screen.findByRole('dialog', { name: 'Favorite song' }),
  ).toHaveTextContent('track · range=28d&timezone=UTC');
});

it('filters the list, explains no matches, and updates highlights when changing ranking kind', async () => {
  render(<Rankings report={report} query="timezone=UTC" />);
  const input = screen.getByLabelText('Filter these rankings');
  fireEvent.change(input, { target: { value: 'missing' } });
  expect(
    screen.getByText(
      'No rankings match “missing”. Try another artist or title.',
    ),
  ).toBeInTheDocument();
  expect(
    within(screen.getByRole('table')).queryByText('Favorite song'),
  ).not.toBeInTheDocument();
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'artists', exact: true }));
  expect(
    screen.getByRole('button', { name: 'artists', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(
    screen.queryByRole('button', { name: 'Favorite song', exact: true }),
  ).not.toBeInTheDocument();
  fireEvent.click(
    screen.getAllByRole('button', { name: 'Artist A', exact: true })[0],
  );
  expect(
    await screen.findByRole('dialog', { name: 'Artist A' }),
  ).toHaveTextContent('artist · timezone=UTC');
});
