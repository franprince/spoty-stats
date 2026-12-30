import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { ArchiveImportPanel } from '../../src/components/archive/ArchiveImportPanel';
import { renderWithQuery } from './fixtures/query-harness';
import {
  importedOn,
  milestonesHref,
  rangeLines,
  shortCount,
} from '../../src/components/archive/import-summary';
import type {
  CoverageSnapshot,
  StoredSummary,
} from '../../src/components/archive/import-tape';
import {
  planUnlocks,
  readFresh,
  readSeen,
  seenKey,
} from '../../src/components/moments/unlock-seen';
import { MOMENT_MS } from '../../src/components/motion/useMoment';
import type { Milestone } from '../../src/shared/milestones';

const SUMMARY = 'spotystats-import-summary';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const snap = (
  first: string | null,
  last: string | null,
  effective = 1000,
): CoverageSnapshot => ({ first, last, effective });

function finished(overrides: Partial<StoredSummary> = {}): StoredSummary {
  return {
    key: 'job-2@2026-11-20T10:00:00.000Z',
    files: 2,
    name: '',
    inserted: 300,
    records: 320,
    rejected: 2,
    catalog: 0,
    before: snap('2017-01-01T09:00:00Z', '2026-09-01T09:00:00Z', 1000),
    at: '2026-11-20T10:00:00.000Z',
    ...overrides,
  };
}

/** Artist marks, newest first, as `/api/milestones` lists them. */
const reached: Milestone[] = Array.from({ length: 10 }, (_, i) => ({
  id: `artist:1000:a${i}`,
  kind: 'artist' as const,
  threshold: 1000,
  day: `2026-10-${String(20 - i).padStart(2, '0')}`,
  artist: { key: `a${i}`, name: `Artist ${i}` },
}));

function stub({
  after = snap('2015-09-06T09:00:00Z', '2026-09-12T09:00:00Z', 1250),
  milestones = { reached } as unknown,
}: { after?: CoverageSnapshot; milestones?: unknown } = {}) {
  const fetcher = vi.fn(async (url: string) => {
    const body = url.startsWith('/api/import-jobs')
      ? { jobs: [] }
      : url === '/api/archive'
        ? {
            coverage: {
              ...after,
              observations: 0,
              sources: [],
              reconciled: 0,
              review: 0,
              rejected: 0,
            },
          }
        : url.startsWith('/api/milestones')
          ? milestones
          : {};
    if (body === null)
      return new Response('{"error":"Down."}', { status: 503 });
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

function mount(
  summary: StoredSummary | null = finished(),
  {
    query = 'timezone=UTC&content=music&range=12m',
    onOpenMilestones,
  }: { query?: string; onOpenMilestones?: () => void } = {},
) {
  if (summary) localStorage.setItem(SUMMARY, JSON.stringify(summary));
  return renderWithQuery(
    <ArchiveImportPanel query={query} onOpenMilestones={onOpenMilestones} />,
  );
}

const plaque = () => screen.findByRole('article');
const summaryRoot = () =>
  document.querySelector<HTMLElement>('.import-summary');

describe('the summary copy', () => {
  it('says what the import did to the range', () => {
    const after = snap('2015-09-06T09:00:00Z', '2026-09-12T09:00:00Z');
    expect(rangeLines(null, after)).toEqual([
      'The tape now runs from Sep 6, 2015 to Sep 12, 2026.',
    ]);
    expect(rangeLines(snap('2017-01-06', '2026-08-31'), after)).toEqual([
      'The tape now runs from Sep 6, 2015 to Sep 12, 2026.',
      'It reaches back 1 year and 4 months further than before.',
      'It runs 12 days later than before.',
    ]);
    expect(rangeLines(snap('2015-09-06', '2026-09-12'), after)).toEqual([
      'The tape now runs from Sep 6, 2015 to Sep 12, 2026.',
      'Everything fell inside the range you already had.',
    ]);
    expect(rangeLines(snap(null, null), after)).toEqual([
      'The tape now runs from Sep 6, 2015 to Sep 12, 2026.',
      'Your archive was empty before.',
    ]);
    expect(rangeLines(snap('2016-09-06', '2026-09-12'), after)[1]).toBe(
      'It reaches back 1 year further than before.',
    );
  });

  it('shortens a count for the medal', () => {
    expect([999, 12_345, 999_600, 1_250_000].map(shortCount)).toEqual([
      '999',
      '12K',
      '1M',
      '1.3M',
    ]);
  });

  it("dates the import in the app's timezone", () => {
    const late = '2026-11-21T00:30:00.000Z';
    expect(importedOn(late, 'America/Argentina/Buenos_Aires')).toBe(
      'Nov 20, 2026',
    );
    expect(importedOn(late, 'UTC')).toBe('Nov 21, 2026');
    expect(importedOn(late, 'Not/AZone')).toBe('Nov 21, 2026');
  });

  it('builds a filter-preserving Milestones href and falls back safely on invalid params', () => {
    expect(milestonesHref('')).toBe('?tab=moments&section=milestones');
    expect(
      milestonesHref('timezone=UTC&content=all&minimum_ms=30000&range=12m'),
    ).toBe(
      '?tab=moments&section=milestones&range=12m&content=all&minimum_ms=30000',
    );
    expect(
      milestonesHref(
        'range=custom&from=2025-01-01&to=2025-12-31&content=podcast&minimum_ms=30000',
      ),
    ).toBe(
      '?tab=moments&section=milestones&range=custom&from=2025-01-01&to=2025-12-31&content=podcast&minimum_ms=30000',
    );
    expect(milestonesHref('range=bogus&content=invalid&minimum_ms=999')).toBe(
      '?tab=moments&section=milestones',
    );
  });
});

describe('the certified summary', () => {
  it('certifies the listens added, from the archive before and after', async () => {
    stub();
    mount();
    const card = await plaque();
    expect(
      within(card).getByRole('heading', {
        name: 'Import certified: 250 listens added from 2 files',
      }),
    ).toBeInTheDocument();
    expect(card).toHaveTextContent(
      'The tape now runs from Sep 6, 2015 to Sep 12, 2026.',
    );
    expect(card).toHaveTextContent(
      '320 records read · 2 rejected records retained.',
    );
  });

  it('counts records added when the archive before is unknown', async () => {
    stub();
    mount(finished({ before: null, files: 1, name: 'history.json' }));
    expect(
      await screen.findByRole('heading', {
        name: 'Import certified: 300 records added from history.json',
      }),
    ).toBeInTheDocument();
  });

  it('plays once per import, then opens still with Replay', async () => {
    stub();
    const first = mount();
    await plaque();
    expect(summaryRoot()).toHaveAttribute('data-moment', 'play');
    first.unmount();
    mount(null);
    await plaque();
    expect(summaryRoot()).toHaveAttribute('data-moment', 'still');
    expect(screen.getByRole('button', { name: 'Replay' })).toBeInTheDocument();
  });

  it('settles after the moment', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stub();
    mount();
    await plaque();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MOMENT_MS + 10);
    });
    expect(summaryRoot()).toHaveAttribute('data-moment', 'still');
  });

  it('never floods: shows three unlocks, seeds the rest, and Milestones has none left', async () => {
    localStorage.setItem(seenKey('music'), JSON.stringify(['listens:1000']));
    stub();
    mount();
    const card = await plaque();
    const list = within(card).getByRole('list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(card).toHaveTextContent('7 more recorded quietly in Milestones.');
    expect(list).toHaveTextContent('1,000 counted listens of Artist 0');
    expect(list).toHaveTextContent('Bronze milestone:');
    expect(planUnlocks(reached, readSeen('music')).queue).toEqual([]);
    expect(readFresh('music')).toEqual([
      'artist:1000:a0',
      'artist:1000:a1',
      'artist:1000:a2',
    ]);
    expect(
      screen.getByRole('link', { name: 'See them in Milestones' }),
    ).toHaveAttribute('href', '?tab=moments&section=milestones&range=12m');
  });

  it('preserves non-default content and minimum_ms on the Milestones link and routes plain left-clicks via callback', async () => {
    localStorage.setItem(seenKey('all'), JSON.stringify(['listens:1000']));
    stub();
    const onOpenMilestones = vi.fn();
    const popstate = vi.fn();
    window.addEventListener('popstate', popstate);
    try {
      mount(finished(), {
        query: 'timezone=UTC&content=all&minimum_ms=30000&range=12m',
        onOpenMilestones,
      });
      await plaque();
      const link = screen.getByRole('link', { name: 'See them in Milestones' });
      expect(link).toHaveAttribute(
        'href',
        '?tab=moments&section=milestones&range=12m&content=all&minimum_ms=30000',
      );

      const plainNotPrevented = fireEvent.click(link, { button: 0 });
      expect(plainNotPrevented).toBe(false);
      expect(onOpenMilestones).toHaveBeenCalledTimes(1);
      expect(popstate).not.toHaveBeenCalled();

      for (const init of [
        { button: 0, ctrlKey: true },
        { button: 0, metaKey: true },
        { button: 0, shiftKey: true },
        { button: 0, altKey: true },
        { button: 1 },
      ]) {
        const notPrevented = fireEvent.click(link, init);
        expect(notPrevented).toBe(true);
      }
      expect(onOpenMilestones).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('popstate', popstate);
    }
  });

  it('falls back to native link navigation when onOpenMilestones is omitted', async () => {
    localStorage.setItem(seenKey('podcast'), JSON.stringify(['listens:1000']));
    stub();
    mount(finished(), {
      query: 'timezone=UTC&content=podcast&minimum_ms=30000',
    });
    await plaque();
    const link = screen.getByRole('link', { name: 'See them in Milestones' });
    expect(link).toHaveAttribute(
      'href',
      '?tab=moments&section=milestones&content=podcast&minimum_ms=30000',
    );
    const notPrevented = fireEvent.click(link, { button: 0 });
    expect(notPrevented).toBe(true);
  });

  it('celebrates nothing on a first run and seeds every milestone', async () => {
    stub();
    mount();
    const card = await plaque();
    expect(within(card).queryByRole('list')).not.toBeInTheDocument();
    expect(readSeen('music')?.size).toBe(10);
    expect(
      screen.queryByRole('link', { name: 'See them in Milestones' }),
    ).not.toBeInTheDocument();
  });

  it('leaves the seen set alone when milestones cannot be read', async () => {
    localStorage.setItem(seenKey('music'), JSON.stringify([]));
    stub({ milestones: null });
    mount();
    const card = await plaque();
    expect(within(card).queryByRole('list')).not.toBeInTheDocument();
    expect(readSeen('music')?.size).toBe(0);
  });

  it('keeps what it read, so a later visit lists the same unlocks', async () => {
    localStorage.setItem(seenKey('music'), JSON.stringify([]));
    stub();
    const first = mount();
    await plaque();
    first.unmount();
    mount(null);
    const card = await plaque();
    expect(within(card).getAllByRole('listitem')).toHaveLength(3);
  });

  it('puts the summary away on Done, with focus on the panel heading', async () => {
    const user = userEvent.setup();
    stub();
    const first = mount();
    await plaque();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Add your listening history' }),
    ).toHaveFocus();
    first.unmount();
    mount(null);
    await screen.findByRole('button', { name: 'Import JSON files' });
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });
});

describe('from import to summary', () => {
  it('certifies a watched import as soon as it settles', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    localStorage.setItem(seenKey('music'), JSON.stringify([]));
    let job: Record<string, unknown> = {
      id: 'job-9',
      name: 'Streaming_History_Audio_0.json',
      stage: 'importing',
      bytes: 2,
      created_at: '2026-11-20T10:00:00.000Z',
      updated_at: '2026-11-20T10:01:00.000Z',
      processed: 1,
      total: 4,
      retryable: false,
    };
    const fetcher = stub();
    fetcher.mockImplementation(async (url: string) => {
      const body = url.startsWith('/api/import-jobs')
        ? { jobs: [job] }
        : url === '/api/archive'
          ? {
              coverage: {
                first: '2015-09-06T09:00:00Z',
                last: '2026-09-12T09:00:00Z',
                effective: 1004,
                revision: 8,
              },
            }
          : url.startsWith('/api/milestones')
            ? { reached }
            : {};
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    renderWithQuery(
      <ArchiveImportPanel
        query="timezone=UTC"
        coverage={{
          first: '2017-01-01T09:00:00Z',
          last: '2026-09-01T09:00:00Z',
          observations: 0,
          effective: 1000,
          sources: [],
          reconciled: 0,
          review: 0,
          rejected: 0,
          revision: 7,
        }}
      />,
    );
    await screen.findByText(/1 \/ 4 rows processed/);
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    job = {
      ...job,
      stage: 'complete',
      updated_at: '2026-11-20T10:02:00.000Z',
      result: {
        name: 'Streaming_History_Audio_0.json',
        source: 'extended',
        records: 4,
        inserted: 4,
        rejected: 0,
        already_imported: false,
      },
    };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(
      await screen.findByRole('heading', {
        name: 'Import certified: 4 listens added from Streaming_History_Audio_0.json',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('article')).toHaveTextContent(
      'It reaches back 1 year and 3 months further than before.',
    );
    expect(
      within(screen.getByRole('article')).getAllByRole('listitem'),
    ).toHaveLength(3);
  });
});
