import '@testing-library/jest-dom/vitest';
import {
  useState,
  type ComponentProps,
  type ComponentType,
  type MemoExoticComponent,
  type ReactNode,
} from 'react';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const onShelfRender = vi.fn();
const onSleeveRender = vi.fn();
const onEraCoverRender = vi.fn();
const onTurntableRender = vi.fn();

/**
 * Instruments a React component's render function without introducing any
 * memoization of its own. If the real component is wrapped in `React.memo`,
 * its own memo wrapper is preserved and only its inner render function is
 * observed; if `React.memo` is removed from the real component, the returned
 * spy is a plain unmemoized function so redundant renders are observed.
 */
function spyOnComponent<P extends object>(
  component: ComponentType<P>,
  onRender: (props: P) => void,
): ComponentType<P> {
  if (typeof component === 'function') {
    const Render = component as (props: P) => ReactNode;
    return function Instrumented(props: P) {
      onRender(props);
      return Render(props);
    };
  }
  const memoized = component as MemoExoticComponent<ComponentType<P>> & {
    type?: ComponentType<P>;
  };
  if (memoized && typeof memoized.type === 'function') {
    const Inner = memoized.type as (props: P) => ReactNode;
    return {
      ...memoized,
      type: function Instrumented(props: P) {
        onRender(props);
        return Inner(props);
      },
    } as unknown as ComponentType<P>;
  }
  throw new Error('Expected a function or memoized React component');
}

vi.mock('../../src/components/motion/Shelf', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../src/components/motion/Shelf')>();
  return {
    ...actual,
    Shelf: spyOnComponent(actual.Shelf, (props) => onShelfRender(props.spines)),
  };
});

vi.mock('../../src/components/motion/Sleeve', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../src/components/motion/Sleeve')>();
  return {
    ...actual,
    Sleeve: spyOnComponent(actual.Sleeve, () => onSleeveRender()),
  };
});

vi.mock(
  '../../src/components/explore/discography/EraCover',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../src/components/explore/discography/EraCover')
      >();
    return {
      ...actual,
      EraCover: spyOnComponent(actual.EraCover, () => onEraCoverRender()),
    };
  },
);

vi.mock('../../src/components/motion/Turntable', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/motion/Turntable')
    >();
  const ActualTurntable = actual.Turntable;
  return {
    ...actual,
    Turntable: function SpyTurntable(
      props: ComponentProps<typeof ActualTurntable>,
    ) {
      onTurntableRender(props.grooves);
      return <ActualTurntable {...props} />;
    },
  };
});

import * as copy from '../../src/components/explore/discography/copy';
import { EraCover } from '../../src/components/explore/discography/EraCover';
import {
  pressRecords,
  readStories,
} from '../../src/components/explore/discography/eras';
import { LifeChapters } from '../../src/components/explore/LifeChapters';
import {
  DROP_MS,
  runMs,
} from '../../src/components/explore/discography/useNeedle';
import { leader } from './fixtures/home-timeline';
import { renderWithQuery } from './fixtures/query-harness';

const ALL = 'timezone=UTC&range=all&content=music&minimum_ms=0';

const storyLeader = (key: string, events: number, share: number) =>
  leader(key, events, share, {
    name: key[0].toUpperCase() + key.slice(1),
    measured_ms: events * 60000,
    time_share: share,
  });

// Two eras: a 6-month earlier era (Jul–Dec 2022) and a 36-month box-set era
// (Jan 2023 – Dec 2025, 3 full calendar years -> Sides A, B, C).
const EARLIER_MONTHS = Array.from({ length: 6 }, (_, k) => {
  const month = new Date(Date.UTC(2022, 6 + k, 1)).toISOString().slice(0, 7);
  return {
    month,
    events: 80 + k,
    measured_ms: (80 + k) * 180000,
    leaders: [storyLeader('alpha', 40, 0.5)],
  };
});

const BOX_SET_MONTHS = Array.from({ length: 36 }, (_, k) => {
  const month = new Date(Date.UTC(2023, k, 1)).toISOString().slice(0, 7);
  const lead = k % 12 === 5 ? 'guest' : 'beta';
  return {
    month,
    events: 100 + k,
    measured_ms: (100 + k) * 180000,
    leaders: [storyLeader(lead, 45, 0.45), storyLeader('delta', 15, 0.15)],
  };
});

const STORIES_36 = {
  from: '2022-07-01',
  to: '2025-12-31',
  months: [...EARLIER_MONTHS, ...BOX_SET_MONTHS],
  turning_points: [{ month: '2023-01' }],
  era_names: [{ month: '2023-01', name: 'Three-year box', updated_at: '' }],
  media: {},
};

function stubStories36() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const value = input.startsWith('/api/listening-stories')
        ? STORIES_36
        : { chapters: [] };
      return new Response(JSON.stringify(value), { status: 200 });
    }),
  );
}

beforeEach(() => {
  onShelfRender.mockClear();
  onSleeveRender.mockClear();
  onEraCoverRender.mockClear();
  onTurntableRender.mockClear();
  sessionStorage.setItem('spotystats-moment:explore-discography', '1');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

it('skips Shelf, Sleeve, EraCover, and CompareTable rebuilds across a full 36-month playback run', async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const sidesSpy = vi.spyOn(copy, 'sidesOf');
  const leadShareSpy = vi.spyOn(copy, 'leadShare');
  const coverYearsSpy = vi.spyOn(copy, 'coverYears');

  stubStories36();
  renderWithQuery(<LifeChapters active query={ALL} />);

  const shelf = await screen.findByRole('list', {
    name: 'Records, oldest first',
  });
  const spineButtons = within(shelf).getAllByRole('button');
  expect(spineButtons).toHaveLength(2);
  // The 36-month box set is already selected on initial load.
  expect(spineButtons[1]).toHaveAttribute('aria-pressed', 'true');

  const deck = screen.getByRole('region', { name: 'Turntable' });
  const liner = screen.getByRole('article');

  // Open the comparison table before playback to verify it stays mounted and
  // does not rebuild or recalculate while playing.
  await user.click(within(liner).getByText('Compare with the record before'));
  expect(liner.querySelector('details.disco-compare')).toHaveAttribute('open');
  expect(liner).toHaveTextContent('MS 01, Alpha');

  // Reset counters right before starting playback via "Play again".
  const groovesRefBefore = onTurntableRender.mock.calls.at(-1)?.[0];
  const spinesRefBefore = onShelfRender.mock.calls.at(-1)?.[0];
  onShelfRender.mockClear();
  onSleeveRender.mockClear();
  onEraCoverRender.mockClear();
  onTurntableRender.mockClear();
  sidesSpy.mockClear();
  leadShareSpy.mockClear();
  coverYearsSpy.mockClear();

  await user.click(within(deck).getByRole('button', { name: 'Play again' }));
  expect(
    within(deck).getByRole('button', { name: 'Lift the needle' }),
  ).toBeInTheDocument();

  const step = runMs(36) / 36;
  // Advance to groove 0 (January 2023, Side A).
  act(() => vi.advanceTimersByTime(DROP_MS));
  expect(deck).toHaveTextContent('January 2023');
  expect(deck).toHaveTextContent('Side A, track 1. Month 1 of 36.');
  expect(
    within(liner).getByRole('button', { name: 'Side A, 2023' }),
  ).toHaveAttribute('aria-pressed', 'true');

  // Step tick-by-tick through all remaining 35 months so every playback tick
  // commits individually, checking year-boundary side switches along the way.
  for (let m = 1; m < 36; m++) {
    act(() => vi.advanceTimersByTime(step));
    if (m === 12) {
      expect(deck).toHaveTextContent('January 2024');
      expect(deck).toHaveTextContent('Side B, track 1. Month 13 of 36.');
      expect(
        within(liner).getByRole('button', { name: 'Side B, 2024' }),
      ).toHaveAttribute('aria-pressed', 'true');
    } else if (m === 24) {
      expect(deck).toHaveTextContent('January 2025');
      expect(deck).toHaveTextContent('Side C, track 1. Month 25 of 36.');
      expect(
        within(liner).getByRole('button', { name: 'Side C, 2025' }),
      ).toHaveAttribute('aria-pressed', 'true');
    }
  }
  expect(deck).toHaveTextContent('December 2025');
  expect(deck).toHaveTextContent('Side C, track 12. Month 36 of 36.');
  const activeRow = liner.querySelector('tbody tr[data-playing]');
  expect(activeRow).toHaveTextContent('December');

  act(() => vi.advanceTimersByTime(step + 50));
  expect(deck).toHaveTextContent('36 months');
  expect(
    within(deck).getByRole('button', { name: 'Play again' }),
  ).toBeInTheDocument();

  // Zero redundant updates to Shelf, Sleeve, EraCover, or CompareTable figures.
  expect(onShelfRender).toHaveBeenCalledTimes(0);
  expect(onSleeveRender).toHaveBeenCalledTimes(0);
  expect(onEraCoverRender).toHaveBeenCalledTimes(0);
  expect(coverYearsSpy).toHaveBeenCalledTimes(0);
  expect(leadShareSpy).toHaveBeenCalledTimes(0);
  expect(sidesSpy).toHaveBeenCalledTimes(0);

  // Turntable updated across all 38 playback commits while grooves stayed stable.
  expect(onTurntableRender).toHaveBeenCalledTimes(38);
  for (const [grooves] of onTurntableRender.mock.calls) {
    expect(grooves).toBe(groovesRefBefore);
  }
  expect(spinesRefBefore).toBeDefined();

  // Comparison disclosure remained open throughout playback.
  expect(liner.querySelector('details.disco-compare')).toHaveAttribute('open');
});

it('preserves shelf keyboard focus and spine controls while a record is playing', async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  stubStories36();
  renderWithQuery(<LifeChapters active query={ALL} />);

  const shelf = await screen.findByRole('list', {
    name: 'Records, oldest first',
  });
  const [firstSpine, secondSpine] = within(shelf).getAllByRole('button');
  const deck = screen.getByRole('region', { name: 'Turntable' });

  await user.click(within(deck).getByRole('button', { name: 'Play again' }));
  act(() => vi.advanceTimersByTime(DROP_MS));
  expect(deck).toHaveTextContent('January 2023');

  // Move focus to the shelf and navigate with ArrowLeft while playback ticks.
  act(() => secondSpine.focus());
  await user.keyboard('{ArrowLeft}');
  expect(firstSpine).toHaveFocus();
  expect(firstSpine).toHaveAttribute('tabindex', '0');

  onShelfRender.mockClear();
  const step = runMs(36) / 36;
  for (let m = 0; m < 5; m++) {
    act(() => vi.advanceTimersByTime(step));
  }

  // Playback advanced without re-rendering the shelf or disturbing focus.
  expect(deck).toHaveTextContent('June 2023');
  expect(firstSpine).toHaveFocus();
  expect(firstSpine).toHaveAttribute('tabindex', '0');
  expect(onShelfRender).toHaveBeenCalledTimes(0);
});

it('skips EraCover rebuilds when a parent re-renders with identical cover props', async () => {
  const user = userEvent.setup();
  const parsed = readStories(STORIES_36);
  const { records } = pressRecords({
    months: parsed?.months ?? [],
    turns: parsed?.turns ?? [],
    names: parsed?.names ?? {},
    chapters: [],
  });
  const record = records[1];
  const media = {};

  function Host() {
    const [tick, setTick] = useState(0);
    return (
      <div>
        <button type="button" onClick={() => setTick((n) => n + 1)}>
          Tick {tick}
        </button>
        <EraCover
          record={record}
          color="var(--accent)"
          media={media}
          most={135}
          pressing={false}
        />
      </div>
    );
  }

  render(<Host />);
  expect(onEraCoverRender).toHaveBeenCalledTimes(1);
  onEraCoverRender.mockClear();

  await user.click(screen.getByRole('button', { name: 'Tick 0' }));
  await user.click(screen.getByRole('button', { name: 'Tick 1' }));

  expect(screen.getByRole('button', { name: 'Tick 2' })).toBeInTheDocument();
  expect(onEraCoverRender).toHaveBeenCalledTimes(0);
});
