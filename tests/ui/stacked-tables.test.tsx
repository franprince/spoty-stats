import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ArchiveCoverage } from '../../src/components/archive/ArchiveCoverage';
import { ExclusionsPanel } from '../../src/components/archive/ExclusionsPanel';
import { ImportHistory } from '../../src/components/archive/ImportHistory';
import { SpotifyConnection } from '../../src/components/archive/SpotifyConnection';
import { EvidenceTable } from '../../src/components/explore/context/EvidenceTable';
import { ArtistDepth } from '../../src/components/insights/ArtistDepth';
import { ArtistClock } from '../../src/components/pattern-lab/ArtistClock';
import { renderWithQuery } from './fixtures/query-harness';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function expectStackedTable(container: HTMLElement) {
  const wrapper = container.querySelector('.ui-table-scroll');
  expect(wrapper).not.toBeNull();
  expect(wrapper).toHaveClass('ui-table-scroll', 'is-stacked');
  const table = wrapper!.querySelector('table');
  expect(table).not.toBeNull();
  expect(table).toHaveClass(
    'ui-table-stacked',
    'ui-table-stacked-list',
    'is-stacked',
  );
  return { wrapper: wrapper!, table: table! };
}

describe('stacked mobile list tables', () => {
  it('renders ExclusionsPanel with stacked list classes, Scope label, action row, and singular/plural badge', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              exclusions: [
                {
                  id: 'a'.repeat(64),
                  kind: 'track',
                  name: 'Paranoid Android',
                  artist: 'Radiohead',
                  members: ['spotify:track:1'],
                  created_at: '2026-12-23T12:00:00Z',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );
    const { container } = renderWithQuery(<ExclusionsPanel />);
    expect(await screen.findByText('1 excluded entry')).toBeInTheDocument();
    const { table } = expectStackedTable(container);
    const cells = table.querySelectorAll('tbody tr:first-child > td');
    expect(cells).toHaveLength(3);
    expect(cells[1]).toHaveAttribute('data-label', 'Scope');
    expect(cells[2]).toHaveClass('ui-table-stacked-action');
  });

  it('renders ImportHistory with stacked list classes and explicit data-label attributes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              total: 1,
              imports: [
                {
                  id: 'imp-1',
                  name: 'Streaming_History_Audio_2026.json',
                  source: 'extended',
                  imported_at: '2026-12-23T12:00:00Z',
                  records: 120,
                  rejected: 0,
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );
    const { container } = renderWithQuery(<ImportHistory />);
    expect(
      await screen.findByText('Streaming_History_Audio_2026.json'),
    ).toBeInTheDocument();
    const { table } = expectStackedTable(container);
    const labels = Array.from(
      table.querySelectorAll('tbody tr:first-child > td'),
    ).map((td) => td.getAttribute('data-label'));
    expect(labels).toEqual(['File', 'Source', 'Records', 'Imported']);
  });

  it('renders ArchiveCoverage with stacked list classes and explicit data-label attributes', () => {
    const { container } = renderWithQuery(
      <ArchiveCoverage
        coverage={{
          first: '2025-01-01T00:00:00Z',
          last: '2026-12-23T00:00:00Z',
          observations: 100,
          effective: 95,
          reconciled: 5,
          review: 0,
          rejected: 0,
          revision: 1,
          sources: [
            {
              source: 'extended',
              count: 95,
              first: '2025-01-01T00:00:00Z',
              last: '2026-12-23T00:00:00Z',
            },
          ],
        }}
      />,
    );
    const { table } = expectStackedTable(container);
    const labels = Array.from(
      table.querySelectorAll('tbody tr:first-child > td'),
    ).map((td) => td.getAttribute('data-label'));
    expect(labels).toEqual([
      'Source',
      'Effective events',
      'First timestamp (UTC)',
      'Last timestamp (UTC)',
    ]);
  });

  it('places SpotifyConnection Recent polling attempts heading outside .ui-table-scroll and stacks rows', () => {
    const { container } = render(
      <SpotifyConnection
        spotify={{
          configured: true,
          connected: true,
          enabled: true,
          interval_minutes: 15,
          cooldown_until: 0,
        }}
        attempts={[
          {
            id: 1,
            started_at: '2026-12-23T12:00:00Z',
            outcome: 'empty',
            received: 0,
            inserted: 0,
            error: null,
          },
        ]}
        busy=""
        spotifyAction={async () => {}}
        togglePolling={async () => {}}
      />,
    );
    const heading = screen.getByRole('heading', {
      level: 3,
      name: 'Recent polling attempts',
    });
    const { wrapper, table } = expectStackedTable(container);
    expect(wrapper.contains(heading)).toBe(false);
    expect(heading.nextElementSibling).toBe(wrapper);
    const labels = Array.from(
      table.querySelectorAll('tbody tr:first-child > td'),
    ).map((td) => td.getAttribute('data-label'));
    expect(labels).toEqual(['Started', 'Outcome', 'Activity']);
  });

  it('renders ArtistDepth with stacked list classes and explicit data-label attributes', () => {
    const { container } = render(
      <ArtistDepth
        artist_depth={[
          {
            entity: {
              content_type: 'music',
              key: 'radiohead',
              name: 'Radiohead',
            },
            count: 42,
            unique_tracks: 12,
            active_months: 6,
            top_track: {
              content_type: 'music',
              key: 'spotify:track:1',
              name: 'Paranoid Android',
            },
            top_track_count: 10,
          },
        ]}
        name={(entity) => entity.name}
      />,
    );
    const { table } = expectStackedTable(container);
    const labels = Array.from(
      table.querySelectorAll('tbody tr:first-child > td'),
    ).map((td) => td.getAttribute('data-label'));
    expect(labels).toEqual([
      'Artist',
      'Tracks explored',
      'Recorded months',
      'Signature track',
    ]);
  });

  it('renders ArtistClock disclosure table with stacked list classes and explicit data-label attributes', () => {
    const hours = Array.from({ length: 24 }, (_, i) => (i === 21 ? 10 : 1));
    const { container } = render(
      <ArtistClock
        clocks={[
          {
            entity: {
              content_type: 'music',
              key: 'radiohead',
              name: 'Radiohead',
            },
            count: 33,
            peak_hour: 21,
            peak_lift: 2.5,
            hours,
            baseline_hours: Array.from({ length: 24 }, () => 5),
            baseline_count: 120,
          },
        ]}
        name={(entity) => entity.name}
      />,
    );
    const { table } = expectStackedTable(container);
    const labels = Array.from(
      table.querySelectorAll('tbody tr:first-child > td'),
    ).map((td) => td.getAttribute('data-label'));
    expect(labels).toEqual([
      'Hour',
      'Artist events',
      'Artist share',
      'Usual share',
    ]);

    const hourSlider = screen.getByLabelText('Select hour');
    expect(hourSlider).toHaveAttribute(
      'aria-valuetext',
      '00:00: 1 events (3.0%)',
    );
    const summary = screen.getByText(/Radiohead · 00:00:/);
    expect(summary).toHaveAttribute('aria-live', 'polite');
    expect(summary).toHaveAttribute('aria-atomic', 'true');
    expect(summary).toHaveTextContent(
      'Radiohead · 00:00: 1 events (3.0%); usual share 4.2%.',
    );

    fireEvent.change(hourSlider, { target: { value: '21' } });
    expect(hourSlider).toHaveAttribute(
      'aria-valuetext',
      '21:00: 10 events (30.3%)',
    );
    expect(summary).toHaveTextContent(
      'Radiohead · 21:00: 10 events (30.3%); usual share 4.2%.',
    );
  });

  it('renders EvidenceTable with caption, stacked list classes, and th[scope="row"] data-label', () => {
    const { container } = render(
      <EvidenceTable
        summary="See export values"
        caption="End reason values recorded in your export."
        rows={[{ name: 'trackdone', label: 'Finished track', count: 48 }]}
        more={{ values: 2, events: 5 }}
        moreLabel="Other reasons"
      />,
    );
    const { table } = expectStackedTable(container);
    expect(table.querySelector('caption')).toHaveTextContent(
      'End reason values recorded in your export.',
    );
    const rowHeaders = table.querySelectorAll('tbody th[scope="row"]');
    expect(rowHeaders).toHaveLength(2);
    for (const th of rowHeaders) {
      expect(th).toHaveAttribute('data-label', 'Export value');
    }
    const firstRowCells = table.querySelectorAll('tbody tr:first-child > td');
    expect(
      Array.from(firstRowCells).map((td) => td.getAttribute('data-label')),
    ).toEqual(['Counted as', 'Events']);
  });
});
