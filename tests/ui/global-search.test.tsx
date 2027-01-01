import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mountApp } from './fixtures/app-harness';
import { report } from './fixtures/report';
import type { GlobalSearchResponse } from '../../src/shared/search';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

const primarySearchResults: GlobalSearchResponse = {
  query: 'aurora',
  scope: 'all',
  artists: [
    {
      key: 'aurora-band',
      name: 'Aurora Band',
      artist: 'Aurora Band',
      uri: null,
      count: 590,
      measured_ms: 120000000,
      measured_events: 590,
      first_observed: '2023-01-01',
      music_artist: true,
      catalog: null,
    },
  ],
  tracks: [
    {
      key: 'spotify:track:1111111111111111111111',
      name: 'Solar Drift',
      artist: 'Aurora Band',
      uri: 'spotify:track:1111111111111111111111',
      count: 298,
      measured_ms: 60000000,
      measured_events: 298,
      first_observed: '2023-01-01',
      catalog: null,
    },
  ],
  albums: [
    {
      key: 'aurora-band:horizon-suite',
      name: 'Horizon Suite',
      artist: 'Aurora Band',
      uri: null,
      count: 440,
      measured_ms: 90000000,
      measured_events: 440,
      first_observed: '2023-01-01',
      catalog: null,
      album_artwork: null,
    },
  ],
  totals: { artists: 1, tracks: 1, albums: 1 },
};

const albumOnlyResults: GlobalSearchResponse = {
  query: 'nocturne',
  scope: 'all',
  artists: [],
  tracks: [],
  albums: [
    {
      key: 'solaris-duo:nocturne',
      name: 'Nocturne',
      artist: 'Solaris Duo',
      uri: null,
      count: 112,
      measured_ms: 24000000,
      measured_events: 112,
      first_observed: '2023-02-01',
      catalog: null,
      album_artwork: null,
    },
  ],
  totals: { artists: 0, tracks: 0, albums: 1 },
};

function makeEntityDetail(
  kind: string,
  key: string,
  name: string,
  artist: string,
) {
  return {
    kind,
    key,
    name,
    artist,
    catalog: null,
    events: 112,
    measured_ms: 24000000,
    measured_events: 112,
    first: '2023-02-01T12:00:00.000Z',
    last: '2025-11-10T12:00:00.000Z',
    tracks: [],
    albums: [],
  };
}

describe('Global search modal', () => {
  it('opens from the app bar button, /, and Cmd/Ctrl+K, and ignores shortcuts inside inputs or open dialogs', async () => {
    const user = userEvent.setup();
    mountApp({
      path: '/?tab=favorites&section=top',
      responder: (input) => {
        if (input.startsWith('/api/report')) return report;
        if (input.startsWith('/api/rankings'))
          return {
            kind: 'tracks',
            total: 0,
            offset: 0,
            limit: 50,
            items: [],
          };
        return {};
      },
    });

    const trigger = await screen.findByRole('button', {
      name: 'Search artists, songs, or albums',
    });

    // Click button opens dialog and focuses the search input.
    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Search your archive' });
    const searchInput = within(dialog).getByRole('combobox', {
      name: 'Search artists, songs, or albums',
    });
    expect(searchInput).toHaveFocus();
    expect(
      within(dialog).getByText('Jump to any artist, song, or album'),
    ).toBeInTheDocument();

    // Escape closes dialog and restores focus to the trigger.
    await user.keyboard('{Escape}');
    expect(
      screen.queryByRole('dialog', { name: 'Search your archive' }),
    ).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // Pressing "/" opens the modal.
    await user.keyboard('/');
    expect(
      screen.getByRole('dialog', { name: 'Search your archive' }),
    ).toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Pressing Ctrl+K opens the modal.
    await user.keyboard('{Control>}k{/Control}');
    expect(
      screen.getByRole('dialog', { name: 'Search your archive' }),
    ).toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Pressing "/" inside another input does NOT open the global search modal.
    const tableSearch = await screen.findByLabelText('Search these rankings');
    await user.click(tableSearch);
    await user.keyboard('/');
    expect(
      screen.queryByRole('dialog', { name: 'Search your archive' }),
    ).not.toBeInTheDocument();
  });

  it('debounces search requests, displays grouped results for artists, songs, and albums, supports keyboard navigation, and opens EntityDetailsDialog', async () => {
    const user = userEvent.setup();
    const searchCalls: string[] = [];
    const entityCalls: string[] = [];

    mountApp({
      path: '/',
      responder: (input) => {
        if (input.startsWith('/api/report')) return report;
        if (input.startsWith('/api/home-timeline'))
          return {
            months: [],
            days: [],
            last_event: null,
            first_event: null,
          };
        if (input.startsWith('/api/search')) {
          searchCalls.push(input);
          return primarySearchResults;
        }
        if (input.startsWith('/api/entity')) {
          entityCalls.push(input);
          const url = new URL(input, 'http://local');
          return makeEntityDetail(
            url.searchParams.get('kind') ?? 'track',
            url.searchParams.get('key') ?? '',
            'Solar Drift',
            'Aurora Band',
          );
        }
        return {};
      },
    });

    const trigger = await screen.findByRole('button', {
      name: 'Search artists, songs, or albums',
    });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Search your archive' });
    const input = within(dialog).getByRole('combobox', {
      name: 'Search artists, songs, or albums',
    });

    await user.type(input, 'Aurora');

    await waitFor(() => {
      expect(
        within(dialog).getByRole('group', { name: 'Artists' }),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole('group', { name: 'Songs' }),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole('group', { name: 'Albums' }),
      ).toBeInTheDocument();
    });

    // Verify grouped result contents and listen counts inside each section.
    const artistsGroup = within(dialog).getByRole('group', { name: 'Artists' });
    expect(within(artistsGroup).getByText('Aurora Band')).toBeInTheDocument();
    expect(within(artistsGroup).getByText('590 listens')).toBeInTheDocument();

    const songsGroup = within(dialog).getByRole('group', { name: 'Songs' });
    expect(within(songsGroup).getByText('Solar Drift')).toBeInTheDocument();
    expect(within(songsGroup).getByText('298 listens')).toBeInTheDocument();

    const albumsGroup = within(dialog).getByRole('group', { name: 'Albums' });
    expect(within(albumsGroup).getByText('Horizon Suite')).toBeInTheDocument();
    expect(within(albumsGroup).getByText('440 listens')).toBeInTheDocument();

    // Debouncing collapses rapid typing into a single /api/search request.
    expect(searchCalls).toHaveLength(1);
    expect(searchCalls[0]).toContain('q=Aurora');
    expect(searchCalls[0]).toContain('scope=all');

    const options = within(dialog).getAllByRole('option');
    expect(options).toHaveLength(3);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');

    // ArrowDown moves to the Song ("Solar Drift") and Enter opens EntityDetailsDialog.
    await user.keyboard('{ArrowDown}');
    expect(options[1]).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Search your archive' }),
      ).not.toBeInTheDocument();
      expect(entityCalls.length).toBeGreaterThanOrEqual(1);
    });
    expect(entityCalls[0]).toContain('kind=track');
    expect(entityCalls[0]).toContain(
      encodeURIComponent('spotify:track:1111111111111111111111'),
    );
  });

  it('defaults to All history when a narrow period filter is active, opens EntityDetails with All-history scope, and supports no-match recovery', async () => {
    const user = userEvent.setup();
    const entityCalls: string[] = [];

    mountApp({
      path: '/?range=28d',
      responder: (input) => {
        if (input.startsWith('/api/report')) return report;
        if (input.startsWith('/api/home-timeline'))
          return {
            months: [],
            days: [],
            last_event: null,
            first_event: null,
          };
        if (input.startsWith('/api/search')) {
          const url = new URL(input, 'http://local');
          if (url.searchParams.get('scope') === 'period') {
            return {
              query: 'nocturne',
              scope: 'period',
              artists: [],
              tracks: [],
              albums: [],
              totals: { artists: 0, tracks: 0, albums: 0 },
            };
          }
          return albumOnlyResults;
        }
        if (input.startsWith('/api/entity')) {
          entityCalls.push(input);
          const url = new URL(input, 'http://local');
          expect(url.searchParams.get('range')).toBe('all');
          return makeEntityDetail(
            'album',
            'solaris-duo:nocturne',
            'Nocturne',
            'Solaris Duo',
          );
        }
        return {};
      },
    });

    const periodToggle = await screen.findByRole('button', {
      name: /^Period and filters:/,
    });
    expect(periodToggle).toHaveTextContent(/28 days/i);

    const trigger = screen.getByRole('button', {
      name: 'Search artists, songs, or albums',
    });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Search your archive' });
    const allChip = within(dialog).getByRole('button', { name: 'All history' });
    const periodChip = within(dialog).getByRole('button', {
      name: 'Current period',
    });
    expect(allChip).toHaveAttribute('aria-pressed', 'true');
    expect(periodChip).toHaveAttribute('aria-pressed', 'false');

    const input = within(dialog).getByRole('combobox', {
      name: 'Search artists, songs, or albums',
    });
    await user.type(input, 'Nocturne');

    // Switch to Current period -> triggers no-match recovery with "Search all history" button.
    await user.click(periodChip);
    expect(
      await within(dialog).findByText('No matches for “Nocturne”'),
    ).toBeInTheDocument();

    const recoverBtn = within(dialog).getByRole('button', {
      name: 'Search all history',
    });
    await user.click(recoverBtn);

    const albumOption = await within(dialog).findByRole('option', {
      name: /Nocturne/,
    });
    await user.click(albumOption);

    await waitFor(() => {
      expect(entityCalls.length).toBeGreaterThanOrEqual(1);
    });
    expect(entityCalls[0]).toContain('range=all');
    expect(entityCalls[0]).toContain('kind=album');
    // Header period filter stays unchanged (still Last 28 days).
    expect(periodToggle).toHaveTextContent(/28 days/i);
    expect(window.location.search).toContain('range=28d');
  });
});
