import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { CompareEras } from '../../src/components/explore/CompareEras';
import { searchDelayMs } from '../../src/retained-query';
import type { RecordedSpan } from '../../src/components/filters/period-years';
import type { ComparePeriods } from '../../src/components/explore/discography/Liner';
import { renderWithQuery } from './fixtures/query-harness';

const ARCHIVE: RecordedSpan = {
  day: '2026-12-25',
  first_day: '2023-03-10',
  last_day: '2026-12-24',
};

const CHAPTERS = [
  {
    id: 'ch-college',
    title: 'College years',
    note: '',
    from_day: '2023-09-01',
    to_day: '2024-05-31',
  },
  {
    id: 'ch-new-job',
    title: 'New job',
    note: '',
    from_day: '2025-02-01',
    to_day: '2026-08-31',
  },
];

function makeCompareResponse(params: URLSearchParams) {
  return {
    earlier: {
      from: params.get('earlier_from') ?? '2025-01-01',
      to: params.get('earlier_to') ?? '2025-12-31',
      events: 1200,
      measured_ms: 3_600_000,
      measured_events: 1000,
      active_days: 220,
    },
    later: {
      from: params.get('later_from') ?? '2026-01-01',
      to: params.get('later_to') ?? '2026-12-24',
      events: 1450,
      measured_ms: 4_200_000,
      measured_events: 1200,
      active_days: 240,
    },
    relationship: {
      shared_artists: 12,
      new_artists: 8,
      past_artists: 6,
      overlap_percent: 46,
    },
    leaders: [
      {
        key: 'artist-a',
        name: 'Artist A',
        earlier: 120,
        later: 180,
        change: 60,
        earlier_rank: 1,
        later_rank: 1,
        music_artist: true,
      },
    ],
  };
}

interface RecordedRequest {
  url: string;
  signal?: AbortSignal | null;
}

function stubCompareFetch() {
  const compareRequests: RecordedRequest[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      if (input.startsWith('/api/chapters')) {
        return Response.json({ chapters: CHAPTERS });
      }
      if (input.startsWith('/api/explore/compare')) {
        compareRequests.push({ url: input, signal: init?.signal });
        const params = new URLSearchParams(input.split('?')[1] ?? '');
        return Response.json(makeCompareResponse(params));
      }
      return new Response('Not found', { status: 404 });
    }),
  );
  return compareRequests;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('CompareEras debounced date edits and AbortSignal forwarding', () => {
  it('debounces 12 rapid date steps at 10 ms intervals into 1 request for the final date while retaining previous data', async () => {
    vi.useFakeTimers();
    const compareRequests = stubCompareFetch();
    const onPeriodsChange = vi.fn<(periods: ComparePeriods) => void>();

    renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onPeriodsChange={onPeriodsChange}
        onArtistJourney={vi.fn()}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(compareRequests).toHaveLength(1);
    expect(compareRequests[0].signal).toBeInstanceOf(AbortSignal);
    expect(
      screen.getByText('EARLIER · 2025 · 2025-01-01 to 2025-12-31'),
    ).toBeInTheDocument();

    const earlierDeck = screen.getByRole('group', { name: 'Earlier era' });
    const earlierThrough = within(earlierDeck).getByLabelText('Through');

    // Step through 12 valid dates spaced 10 ms apart.
    for (let day = 1; day <= 12; day++) {
      const value = `2025-06-${String(day).padStart(2, '0')}`;
      fireEvent.change(earlierThrough, { target: { value } });
      if (day < 12) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(10);
        });
      }
    }

    // Input reflects the final draft immediately, previous readout stays visible, and no extra request has fired yet.
    expect(earlierThrough).toHaveValue('2025-06-12');
    expect(
      screen.getByText('EARLIER · 2025 · 2025-01-01 to 2025-12-31'),
    ).toBeInTheDocument();
    expect(compareRequests).toHaveLength(1);
    expect(onPeriodsChange).not.toHaveBeenCalled();

    // Still no request right before searchDelayMs elapses.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(searchDelayMs - 1);
    });
    expect(compareRequests).toHaveLength(1);

    // At searchDelayMs, exactly 1 request fires for the final stepped date.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(compareRequests).toHaveLength(2);
    expect(compareRequests[1].url).toContain('earlier_to=2025-06-12');
    expect(compareRequests[1].signal).toBeInstanceOf(AbortSignal);
    expect(onPeriodsChange).toHaveBeenCalledTimes(1);
    expect(onPeriodsChange).toHaveBeenLastCalledWith({
      earlier_from: '2025-01-01',
      earlier_to: '2025-06-12',
      later_from: '2026-01-01',
      later_to: '2026-12-24',
    });
    expect(
      screen.getByText('EARLIER · 2025-01-01 to 2025-06-12'),
    ).toBeInTheDocument();
  });

  it('flushes valid pending drafts immediately on blur or Enter and leaves invalid/inverted drafts uncommitted', async () => {
    vi.useFakeTimers();
    const compareRequests = stubCompareFetch();

    renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(compareRequests).toHaveLength(1);

    const earlierDeck = screen.getByRole('group', { name: 'Earlier era' });
    const earlierThrough = within(earlierDeck).getByLabelText('Through');

    // Edit date and blur before debounce expires -> commits immediately.
    fireEvent.change(earlierThrough, { target: { value: '2025-07-15' } });
    expect(compareRequests).toHaveLength(1);
    fireEvent.blur(earlierThrough);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(compareRequests).toHaveLength(2);
    expect(compareRequests[1].url).toContain('earlier_to=2025-07-15');
    expect(new URL(window.location.href).searchParams.get('earlier_to')).toBe(
      '2025-07-15',
    );

    // Edit date and press Enter before debounce expires -> commits immediately.
    fireEvent.change(earlierThrough, { target: { value: '2025-08-20' } });
    expect(compareRequests).toHaveLength(2);
    fireEvent.keyDown(earlierThrough, { key: 'Enter' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(compareRequests).toHaveLength(3);
    expect(compareRequests[2].url).toContain('earlier_to=2025-08-20');

    // Pending valid draft followed by inverted draft cancels timer and stays uncommitted even on blur/Enter.
    fireEvent.change(earlierThrough, { target: { value: '2025-09-10' } });
    fireEvent.change(earlierThrough, { target: { value: '2024-12-01' } });
    fireEvent.blur(earlierThrough);
    fireEvent.keyDown(earlierThrough, { key: 'Enter' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(searchDelayMs + 50);
    });
    expect(compareRequests).toHaveLength(3);
    expect(within(earlierDeck).getByRole('alert')).toHaveTextContent(
      /Earlier era start date must be on or before its end date/i,
    );
  });

  it('commits preset chips, year/chapter selects, and Swap dates immediately without debounce delay', async () => {
    vi.useFakeTimers();
    const compareRequests = stubCompareFetch();

    renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(compareRequests).toHaveLength(1);

    // Quick era preset chip commits immediately.
    const firstVsLatest = screen.getByRole('button', {
      name: 'First year vs latest',
    });
    fireEvent.click(firstVsLatest);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(compareRequests).toHaveLength(2);
    expect(compareRequests[1].url).toContain('earlier_from=2023-01-01');

    // Year select commits immediately.
    const earlierDeck = screen.getByRole('group', { name: 'Earlier era' });
    const earlierPreset = within(earlierDeck).getByLabelText('Preset');
    fireEvent.change(earlierPreset, { target: { value: 'year:2024' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(compareRequests).toHaveLength(3);
    expect(compareRequests[2].url).toContain('earlier_from=2024-01-01');

    // Chapter select commits immediately.
    fireEvent.change(earlierPreset, {
      target: { value: 'chapter:ch-college' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(compareRequests).toHaveLength(4);
    expect(compareRequests[3].url).toContain('earlier_from=2023-09-01');

    // Invert dates, then click Swap dates -> commits immediately.
    const earlierThrough = within(earlierDeck).getByLabelText('Through');
    fireEvent.change(earlierThrough, { target: { value: '2023-01-15' } });
    const swapButton = within(earlierDeck).getByRole('button', {
      name: 'Swap dates',
    });
    fireEvent.click(swapButton);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(compareRequests).toHaveLength(5);
    expect(compareRequests[4].url).toContain('earlier_from=2023-01-15');
    expect(compareRequests[4].url).toContain('earlier_to=2023-09-01');
  });

  it('aborts superseded in-flight compare requests without surfacing a QueryFeedback error banner', async () => {
    const signals: AbortSignal[] = [];
    const resolvers: Array<() => void> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((input: string, init?: RequestInit) => {
        if (input.startsWith('/api/chapters')) {
          return Promise.resolve(Response.json({ chapters: [] }));
        }
        if (input.startsWith('/api/explore/compare')) {
          const signal = init?.signal;
          if (signal) signals.push(signal);
          const params = new URLSearchParams(input.split('?')[1] ?? '');
          return new Promise<Response>((resolve, reject) => {
            const onAbort = () => {
              reject(new DOMException('Aborted', 'AbortError'));
            };
            if (signal?.aborted) {
              onAbort();
              return;
            }
            signal?.addEventListener('abort', onAbort, { once: true });
            resolvers.push(() => {
              signal?.removeEventListener('abort', onAbort);
              resolve(Response.json(makeCompareResponse(params)));
            });
          });
        }
        return Promise.resolve(new Response('Not found', { status: 404 }));
      }),
    );

    const { rerender } = renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    // First request is in-flight with a live AbortSignal.
    await act(async () => {
      await Promise.resolve();
    });
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    // Superseding the in-flight request by switching a global filter cancels it via AbortSignal.
    rerender(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=podcast&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(signals).toHaveLength(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    // Resolving the replacement request completes cleanly without any error alert.
    await act(async () => {
      resolvers[1]?.();
    });

    expect(
      await screen.findByText('EARLIER · 2025 · 2025-01-01 to 2025-12-31'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
