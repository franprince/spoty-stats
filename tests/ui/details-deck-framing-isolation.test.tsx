import '@testing-library/jest-dom/vitest';
import { Profiler } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  original,
  useArtistFrame,
  type ArtistFrame,
  type FrameControl,
} from '../../src/components/artwork/frames';
import { DetailsDeck } from '../../src/components/details/DetailsDeck';
import type {
  EntityDetailItem,
  EntityDetails as Detail,
  EntityMonth,
} from '../../src/shared/types';
import { createQueryClient, renderWithQuery } from './fixtures/query-harness';

const {
  waveformRenderSpy,
  monthBarsSpy,
  numberOneRunsSpy,
  busiestMonthSpy,
  chartPeakSpy,
  waveSummarySpy,
} = vi.hoisted(() => ({
  waveformRenderSpy: vi.fn(),
  monthBarsSpy: vi.fn(),
  numberOneRunsSpy: vi.fn(),
  busiestMonthSpy: vi.fn(),
  chartPeakSpy: vi.fn(),
  waveSummarySpy: vi.fn(),
}));

vi.mock('../../src/components/motion/Waveform', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/motion/Waveform')
    >();
  return {
    ...actual,
    Waveform: (props: Parameters<typeof actual.Waveform>[0]) => {
      waveformRenderSpy();
      return actual.Waveform(props);
    },
  };
});

vi.mock('../../src/components/details/deck-model', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/details/deck-model')
    >();
  return {
    ...actual,
    monthBars: (...args: Parameters<typeof actual.monthBars>) => {
      monthBarsSpy(...args);
      return actual.monthBars(...args);
    },
    numberOneRuns: (...args: Parameters<typeof actual.numberOneRuns>) => {
      numberOneRunsSpy(...args);
      return actual.numberOneRuns(...args);
    },
    busiestMonth: (...args: Parameters<typeof actual.busiestMonth>) => {
      busiestMonthSpy(...args);
      return actual.busiestMonth(...args);
    },
    chartPeak: (...args: Parameters<typeof actual.chartPeak>) => {
      chartPeakSpy(...args);
      return actual.chartPeak(...args);
    },
    waveSummary: (...args: Parameters<typeof actual.waveSummary>) => {
      waveSummarySpy(...args);
      return actual.waveSummary(...args);
    },
  };
});

function buildMonths(count: number): EntityMonth[] {
  const months: EntityMonth[] = [];
  let year = 2011;
  let month = 1;
  for (let i = 0; i < count; i++) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    const events = i % 11 === 0 ? 0 : 25 + ((i * 17) % 120);
    months.push({
      month: key,
      events,
      measured_ms: events * 180_000,
      rank: events === 0 ? null : i % 7 === 0 ? 1 : 2 + (i % 8),
    });
    month++;
    if (month > 12) {
      year++;
      month = 1;
    }
  }
  return months;
}

function makeArtistDetail(monthCount: number): Detail {
  const months = buildMonths(monthCount);
  const events = months.reduce((sum, m) => sum + m.events, 0);
  return {
    kind: 'artist',
    key: 'alpha',
    name: 'Alpha',
    artist: 'Alpha',
    music_artist: true,
    catalog: null,
    events,
    measured_ms: events * 180_000,
    measured_events: events,
    first: `${months[0].month}-01T12:00:00Z`,
    last: `${months[months.length - 1].month}-20T12:00:00Z`,
    tracks: [],
    albums: [],
    selection_events: events * 4,
    months,
  };
}

const ARTIST_ITEM: EntityDetailItem = {
  key: 'alpha',
  name: 'Alpha',
  artist: 'Alpha',
  uri: null,
};

function clearModelSpies() {
  waveformRenderSpy.mockClear();
  monthBarsSpy.mockClear();
  numberOneRunsSpy.mockClear();
  busiestMonthSpy.mockClear();
  chartPeakSpy.mockClear();
  waveSummarySpy.mockClear();
}

afterEach(() => {
  cleanup();
  clearModelSpies();
  vi.restoreAllMocks();
});

describe('DetailsDeck framing state isolation', () => {
  it.each([
    { months: 120, updates: 60 },
    { months: 180, updates: 120 },
  ])(
    'does not re-render Waveform or recompute deck-model helpers across $updates slider updates on $months months',
    async ({ months, updates }) => {
      const user = userEvent.setup();
      const client = createQueryClient();
      client.setQueryData(['frame', 'default'], null);
      client.setQueryData(['frame', 'artist:alpha'], null);
      const data = makeArtistDetail(months);
      const commitDurations: number[] = [];

      const { container } = renderWithQuery(
        <Profiler
          id="details-deck"
          onRender={(_id, phase, actualDuration) => {
            if (phase === 'update') commitDurations.push(actualDuration);
          }}
        >
          <DetailsDeck
            kind="artist"
            item={ARTIST_ITEM}
            data={data}
            catalog={null}
            albumArtwork={null}
            query="timezone=UTC&range=all&content=music&minimum_ms=0"
            timezone="UTC"
            allHistory
          />
        </Profiler>,
        client,
      );

      expect(waveformRenderSpy).toHaveBeenCalledTimes(1);
      clearModelSpies();

      const frameButton = screen.getByRole('button', {
        name: /frame art/i,
      });
      await user.click(frameButton);

      const sizeSlider = await screen.findByRole('slider', {
        name: /artwork size/i,
      });
      const padSlider = screen.getByRole('slider', { name: /mat width/i });
      const top = container.querySelector('.details-deck-top');
      expect(top).toHaveAttribute('data-framing', '');
      expect(waveformRenderSpy).toHaveBeenCalledTimes(0);
      expect(monthBarsSpy).toHaveBeenCalledTimes(0);

      commitDurations.length = 0;
      clearModelSpies();

      for (let i = 0; i < updates; i++) {
        if (i % 2 === 0) {
          const nextSize = 20 + (i % 13);
          fireEvent.change(sizeSlider, { target: { value: String(nextSize) } });
        } else {
          const nextPad = i % 16;
          fireEvent.change(padSlider, { target: { value: String(nextPad) } });
        }
      }

      expect(waveformRenderSpy).toHaveBeenCalledTimes(0);
      expect(monthBarsSpy).toHaveBeenCalledTimes(0);
      expect(numberOneRunsSpy).toHaveBeenCalledTimes(0);
      expect(busiestMonthSpy).toHaveBeenCalledTimes(0);
      expect(chartPeakSpy).toHaveBeenCalledTimes(0);
      expect(waveSummarySpy).toHaveBeenCalledTimes(0);

      const art = container.querySelector<HTMLElement>('.artist-art');
      expect(art?.style.getPropertyValue('--art-size')).not.toBe('');
      expect(commitDurations.length).toBeGreaterThan(0);

      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => {
        expect(top).not.toHaveAttribute('data-framing');
      });
      const restoredButton = screen.getByRole('button', {
        name: /frame art/i,
      });
      expect(restoredButton).toHaveFocus();
      expect(waveformRenderSpy).toHaveBeenCalledTimes(0);
    },
  );

  it('avoids DOM queries, layout reads, and Waveform renders during unchanged sub-pixel pointer drags while preserving drag math and clamping', async () => {
    const user = userEvent.setup();
    const createUrl = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:local-photo');
    const revokeUrl = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => {});
    const client = createQueryClient();
    const savedPhotoFrame: ArtistFrame = {
      ...original,
      source: 'Photo',
      photo: new Blob(['fake-image'], { type: 'image/png' }),
      fill: true,
      zoom: 150,
      x: 50,
      y: 50,
    };
    client.setQueryData(['frame', 'default'], null);
    client.setQueryData(['frame', 'artist:alpha'], savedPhotoFrame);

    const commitSpy = vi.fn();
    const { container } = renderWithQuery(
      <Profiler
        id="details-deck-drag"
        onRender={(_id, phase) => {
          if (phase === 'update') commitSpy();
        }}
      >
        <DetailsDeck
          kind="artist"
          item={ARTIST_ITEM}
          data={makeArtistDetail(180)}
          catalog={null}
          albumArtwork={null}
          query="timezone=UTC&range=all&content=music&minimum_ms=0"
          timezone="UTC"
          allHistory
        />
      </Profiler>,
      client,
    );

    await user.click(screen.getByRole('button', { name: /frame art/i }));
    await screen.findByRole('slider', { name: /zoom/i });

    const windowEl = container.querySelector<HTMLElement>(
      '.artist-window[data-draggable]',
    );
    expect(windowEl).not.toBeNull();
    const img = windowEl!.querySelector('img');
    expect(img).not.toBeNull();

    Object.defineProperty(img!, 'naturalWidth', {
      value: 1600,
      configurable: true,
    });
    Object.defineProperty(img!, 'naturalHeight', {
      value: 900,
      configurable: true,
    });

    const clientWidthSpy = vi.fn(() => 220);
    Object.defineProperty(windowEl!, 'clientWidth', {
      get: clientWidthSpy,
      configurable: true,
    });

    const capturedPointers = new Set<number>();
    windowEl!.setPointerCapture = (id: number) => {
      capturedPointers.add(id);
    };
    windowEl!.hasPointerCapture = (id: number) => capturedPointers.has(id);

    const querySelectorSpy = vi.spyOn(windowEl!, 'querySelector');

    fireEvent.pointerDown(windowEl!, {
      pointerId: 1,
      clientX: 100,
      clientY: 100,
    });

    expect(querySelectorSpy).toHaveBeenCalledTimes(1);
    expect(clientWidthSpy).toHaveBeenCalledTimes(1);

    clearModelSpies();
    querySelectorSpy.mockClear();
    clientWidthSpy.mockClear();
    commitSpy.mockClear();

    for (let i = 0; i < 60; i++) {
      const jitter = (i % 5) * 0.1;
      fireEvent.pointerMove(windowEl!, {
        pointerId: 1,
        clientX: 100 + jitter,
        clientY: 100 + jitter,
      });
    }

    expect(waveformRenderSpy).toHaveBeenCalledTimes(0);
    expect(monthBarsSpy).toHaveBeenCalledTimes(0);
    expect(querySelectorSpy).toHaveBeenCalledTimes(0);
    expect(clientWidthSpy).toHaveBeenCalledTimes(0);
    expect(commitSpy).toHaveBeenCalledTimes(0);

    // Move enough to change rounded coordinates:
    // ratio = 1600/900; overflowX = 220 * (1.5 * (1600/900) - 1) = 366.666...
    // overflowY = 220 * (1.5 * 1 - 1) = 110
    // dx = 55 -> x = round(50 - 5500 / 366.666...) = 35
    // dy = -22 -> y = round(50 - (-2200) / 110) = 70
    fireEvent.pointerMove(windowEl!, {
      pointerId: 1,
      clientX: 155,
      clientY: 78,
    });

    const art = container.querySelector<HTMLElement>('.artist-art');
    expect(art?.style.getPropertyValue('--art-x')).toBe('35%');
    expect(art?.style.getPropertyValue('--art-y')).toBe('70%');
    expect(waveformRenderSpy).toHaveBeenCalledTimes(0);
    expect(querySelectorSpy).toHaveBeenCalledTimes(0);
    expect(clientWidthSpy).toHaveBeenCalledTimes(0);

    // Drag far beyond bounds to verify [0, 100] clamping.
    fireEvent.pointerMove(windowEl!, {
      pointerId: 1,
      clientX: 2000,
      clientY: -2000,
    });
    expect(art?.style.getPropertyValue('--art-x')).toBe('0%');
    expect(art?.style.getPropertyValue('--art-y')).toBe('100%');
    expect(waveformRenderSpy).toHaveBeenCalledTimes(0);
    expect(querySelectorSpy).toHaveBeenCalledTimes(0);
    expect(clientWidthSpy).toHaveBeenCalledTimes(0);

    expect(createUrl).toHaveBeenCalled();
    revokeUrl.mockClear();
  });

  it('skips React state updates in useArtistFrame.update when patched fields already match', () => {
    const renderSpy = vi.fn();

    function FrameHarness({
      onControl,
    }: {
      onControl: (control: FrameControl) => void;
    }) {
      const control = useArtistFrame('alpha');
      renderSpy(control.frame);
      onControl(control);
      return <span data-testid="size">{control.frame.size}</span>;
    }

    const controls: FrameControl[] = [];
    const client = createQueryClient();
    client.setQueryData(['frame', 'default'], null);
    client.setQueryData(['frame', 'artist:alpha'], null);

    renderWithQuery(
      <FrameHarness onControl={(control) => controls.push(control)} />,
      client,
    );
    const getControl = () => controls[controls.length - 1];
    act(() => {
      getControl().open();
    });

    renderSpy.mockClear();
    const current = getControl().frame;
    act(() => {
      getControl().update({ size: current.size, pad: current.pad });
      getControl().update({ x: current.x, y: current.y });
    });
    expect(renderSpy).toHaveBeenCalledTimes(0);

    act(() => {
      getControl().update({ size: current.size - 2 });
    });
    expect(renderSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('size')).toHaveTextContent(
      String(current.size - 2),
    );

    // Returning to the rendered value before a queued edit renders still wins.
    const stale = getControl();
    const rendered = stale.frame.size;
    act(() => {
      stale.update({ size: rendered - 2 });
      stale.update({ size: rendered });
    });
    expect(screen.getByTestId('size')).toHaveTextContent(String(rendered));
  });

  it('clears pendingReset when choosing an already-active base control and restores Done without the reset notice', async () => {
    const user = userEvent.setup();
    const client = createQueryClient();
    client.setQueryData(['frame', 'default'], null);
    client.setQueryData(['frame', 'artist:alpha'], null);

    renderWithQuery(
      <DetailsDeck
        kind="artist"
        item={ARTIST_ITEM}
        data={makeArtistDetail(120)}
        catalog={null}
        albumArtwork={null}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        timezone="UTC"
        allHistory
      />,
      client,
    );

    clearModelSpies();

    await user.click(screen.getByRole('button', { name: /frame art/i }));
    await screen.findByRole('heading', { name: 'Artwork frame' });

    // Stage a reset: primary action switches to Confirm reset and status notice appears.
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Confirm reset' })).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent(
      /Reset staged for Alpha/,
    );

    // Click an option that already matches the base frame value (Catalog).
    const catalogButton = screen.getByRole('button', { name: 'Catalog' });
    expect(catalogButton).toHaveAttribute('aria-pressed', 'true');
    await user.click(catalogButton);

    expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Confirm reset' })).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();

    // Stage a reset again and click the default style (Sleeve), which also matches base.
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('button', { name: 'Confirm reset' })).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent(
      /Reset staged for Alpha/,
    );

    const sleeveButton = screen.getByRole('button', { name: original.style });
    expect(sleeveButton).toHaveAttribute('aria-pressed', 'true');
    await user.click(sleeveButton);

    expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Confirm reset' })).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
    expect(waveformRenderSpy).toHaveBeenCalledTimes(0);
  });
});
