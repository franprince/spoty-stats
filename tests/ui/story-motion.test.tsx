import { afterEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useStoryPlayback } from '../../src/components/motion/useStoryPlayback';
import {
  StoryControls,
  MotionPreference,
} from '../../src/components/motion/StoryControls';
import { calendarJourney } from '../../src/components/motion/journey';
import { clockScale } from '../../src/components/motion/clockScale';
import type { ListeningPatterns } from '../../src/shared/insights';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function timers() {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
    setTimeout(() => callback(performance.now()), 16),
  );
  vi.stubGlobal('cancelAnimationFrame', clearTimeout);
}
it('plays once, pauses, scrubs immediately, replays, and cancels when the dataset changes', () => {
  timers();
  const { result, rerender } = renderHook(
    ({ key }) =>
      useStoryPlayback({ count: 3, datasetKey: key, durationMs: 100 }),
    { initialProps: { key: 'a' } },
  );
  expect(result.current.index).toBe(0);
  expect(result.current.playing).toBe(false);
  act(() => result.current.play());
  act(() => vi.advanceTimersByTime(80));
  expect(result.current.progress).toBeGreaterThan(0);
  act(() => result.current.pause());
  const position = result.current.progress;
  act(() => vi.advanceTimersByTime(200));
  expect(result.current.progress).toBe(position);
  act(() => result.current.seek(1));
  expect(result.current.index).toBe(1);
  act(() => result.current.replay());
  expect(result.current.index).toBe(0);
  act(() => vi.advanceTimersByTime(200));
  expect(result.current.index).toBe(2);
  expect(result.current.playing).toBe(false);
  act(() => result.current.replay());
  rerender({ key: 'b' });
  expect(result.current.playing).toBe(false);
  expect(result.current.index).toBe(0);
});
it('cancels when a mounted panel becomes inactive and does not resume on return', () => {
  timers();
  const { result, rerender } = renderHook(
    ({ active }) => useStoryPlayback({ count: 3, datasetKey: 'a', active }),
    { initialProps: { active: true } },
  );
  act(() => result.current.play());
  rerender({ active: false });
  rerender({ active: true });
  expect(result.current.playing).toBe(false);
});
it('pauses on document and viewport hiding', () => {
  timers();
  let visibility: IntersectionObserverCallback = () => {};
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        visibility = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const { result } = renderHook(() =>
    useStoryPlayback({ count: 3, datasetKey: 'a' }),
  );
  act(() => result.current.play());
  act(() =>
    visibility(
      [{ isIntersecting: false }] as IntersectionObserverEntry[],
      {} as IntersectionObserver,
    ),
  );
  expect(result.current.playing).toBe(false);
  act(() =>
    visibility(
      [{ isIntersecting: true }] as IntersectionObserverEntry[],
      {} as IntersectionObserver,
    ),
  );
  act(() => result.current.play());
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(result.current.playing).toBe(false);
  hidden.mockRestore();
});
it('honors system and app reduced motion with immediate manual controls', async () => {
  const user = userEvent.setup();
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  function Story() {
    const playback = useStoryPlayback({ count: 3, datasetKey: 'a' });
    return (
      <>
        <MotionPreference />
        <StoryControls
          playback={playback}
          valueLabel={String(playback.index)}
        />
      </>
    );
  }
  render(<Story />);
  expect(
    (screen.getByRole('button', { name: 'Play' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  await user.click(screen.getByRole('button', { name: 'Next step' }));
  expect((screen.getByRole('slider') as HTMLInputElement).value).toBe('1');
  await user.click(screen.getByLabelText('Reduce graph motion'));
  expect(localStorage.getItem('spotystats-reduced-motion')).toBe('true');
});
it('handles empty and single-step histories without playback', () => {
  const { result, rerender } = renderHook(
    ({ count }) => useStoryPlayback({ count, datasetKey: 'a' }),
    { initialProps: { count: 0 } },
  );
  act(() => result.current.play());
  expect(result.current.playing).toBe(false);
  rerender({ count: 1 });
  act(() => result.current.play());
  expect(result.current.playing).toBe(false);
});
it('expands missing calendar months without assigning observations to them', () => {
  expect(
    calendarJourney([
      { month: '2024-12', events: 7 },
      { month: '2025-03', events: 2 },
    ]),
  ).toEqual([
    { month: '2024-12', events: 7 },
    { month: '2025-01', events: 0 },
    { month: '2025-02', events: 0 },
    { month: '2025-03', events: 2 },
  ]);
});
it('keeps clock scale common across eligible artists and their baselines of the same type', () => {
  const clocks = [
    {
      entity: { content_type: 'music' },
      hours: [2, 8],
      count: 10,
      baseline_hours: [9, 1],
      baseline_count: 10,
    },
    {
      entity: { content_type: 'music' },
      hours: [5, 5],
      count: 10,
      baseline_hours: [5, 5],
      baseline_count: 10,
    },
    {
      entity: { content_type: 'podcast' },
      hours: [10, 0],
      count: 10,
      baseline_hours: [10, 0],
      baseline_count: 10,
    },
  ] as ListeningPatterns['clocks'];
  expect(clockScale(clocks, 'music')).toBe(0.9);
});
it('starting another visible story pauses the prior story', () => {
  timers();
  const first = renderHook(() =>
    useStoryPlayback({ count: 3, datasetKey: 'first' }),
  );
  const second = renderHook(() =>
    useStoryPlayback({ count: 3, datasetKey: 'second' }),
  );
  act(() => first.result.current.play());
  expect(first.result.current.playing).toBe(true);
  act(() => second.result.current.play());
  expect(first.result.current.playing).toBe(false);
  expect(second.result.current.playing).toBe(true);
});

it('the app motion preference cancels a running story and keeps manual stepping enabled', async () => {
  const user = userEvent.setup({ delay: null });
  timers();
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  function Story() {
    const { attachRef, ...playback } = useStoryPlayback({
      count: 3,
      datasetKey: 'app-preference',
    });
    return (
      <section ref={attachRef}>
        <MotionPreference />
        <StoryControls
          playback={playback}
          valueLabel={String(playback.index)}
        />
      </section>
    );
  }
  render(<Story />);
  await user.click(screen.getByRole('button', { name: 'Play' }));
  expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();
  await user.click(screen.getByLabelText('Reduce graph motion'));
  expect(
    (screen.getByRole('button', { name: 'Play' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  await user.click(screen.getByRole('button', { name: 'Next step' }));
  expect((screen.getByRole('slider') as HTMLInputElement).value).toBe('1');
  await user.click(screen.getByLabelText('Reduce graph motion'));
  expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
});

it('renders large story consumers only when a discrete checkpoint changes', () => {
  timers();
  const renderCount = vi.fn();
  const { result } = renderHook(() => {
    renderCount();
    return useStoryPlayback({
      count: 3,
      datasetKey: 'large-story',
      durationMs: 1000,
    });
  });
  act(() => result.current.play());
  // Separate frame commits detect per-frame rerenders instead of React batching them.
  for (let frame = 0; frame < 70; frame++)
    act(() => vi.advanceTimersByTime(16));
  expect(result.current.index).toBe(2);
  expect(result.current.progress).toBe(1);
  expect(result.current.playing).toBe(false);
  expect(renderCount.mock.calls.length).toBeLessThanOrEqual(4);
});

it('preserves fractional elapsed time through pause and resets it on manual seek and replay', () => {
  timers();
  const { result } = renderHook(() =>
    useStoryPlayback({ count: 5, datasetKey: 'timing', durationMs: 1000 }),
  );
  act(() => result.current.play());
  act(() => vi.advanceTimersByTime(224));
  expect(result.current.index).toBe(0);
  act(() => result.current.pause());
  act(() => vi.advanceTimersByTime(1000));
  act(() => result.current.play());
  act(() => vi.advanceTimersByTime(80));
  expect(result.current.index).toBe(1);
  act(() => result.current.seek(2));
  expect(result.current.playing).toBe(false);
  act(() => result.current.play());
  act(() => vi.advanceTimersByTime(240));
  expect(result.current.index).toBe(2);
  act(() => vi.advanceTimersByTime(48));
  expect(result.current.index).toBe(3);
  act(() => result.current.replay());
  expect(result.current.index).toBe(0);
  act(() => vi.advanceTimersByTime(240));
  expect(result.current.index).toBe(0);
});

it('preserves a valid playback position when a refreshed timeline grows and clamps when it shrinks', () => {
  timers();
  const { result, rerender } = renderHook(
    ({ count, key }) =>
      useStoryPlayback({
        count,
        datasetKey: key,
        preservePositionOnResize: true,
      }),
    { initialProps: { count: 3, key: 'same-filter' } },
  );
  act(() => result.current.seek(1));
  rerender({ count: 4, key: 'same-filter' });
  expect(result.current.index).toBe(1);
  act(() => result.current.play());
  expect(result.current.index).toBe(1);
  rerender({ count: 1, key: 'same-filter' });
  expect(result.current.index).toBe(0);
  expect(result.current.playing).toBe(false);
  rerender({ count: 4, key: 'other-filter' });
  expect(result.current.index).toBe(0);
});

it('groups playback and step buttons in .story-controls-actions and slider and value readout in .story-controls-scrubber', () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  function Story() {
    const playback = useStoryPlayback({ count: 3, datasetKey: 'grouped' });
    return (
      <StoryControls
        playback={playback}
        label="Shared era timeline"
        valueLabel="2022-01"
      />
    );
  }
  const { container } = render(<Story />);
  const controls = container.querySelector('.story-controls')!;
  const actions = controls.querySelector('.story-controls-actions')!;
  const scrubber = controls.querySelector('.story-controls-scrubber')!;

  expect(actions).not.toBeNull();
  expect(scrubber).not.toBeNull();

  const play = screen.getByRole('button', { name: 'Play' });
  const replay = screen.getByRole('button', { name: 'Replay' });
  const prev = screen.getByRole('button', { name: 'Previous step' });
  const next = screen.getByRole('button', { name: 'Next step' });

  for (const button of [play, replay, prev, next]) {
    expect(actions.contains(button)).toBe(true);
    expect(button.classList.contains('story-controls-button')).toBe(true);
  }
  expect(play.classList.contains('story-controls-play')).toBe(true);

  const slider = screen.getByRole('slider', { name: 'Shared era timeline' });
  const label = scrubber.querySelector('.story-controls-label');
  const value = scrubber.querySelector('.story-controls-value');
  expect(label?.contains(slider)).toBe(true);
  expect(value?.textContent).toBe('2022-01');
  expect(scrubber.contains(slider)).toBe(true);
  expect(scrubber.contains(value!)).toBe(true);

  // Announcement and reduced-motion hint stay outside the paired rows.
  const status = screen.getByRole('status');
  const hint = controls.querySelector(':scope > small');
  expect(controls.contains(status)).toBe(true);
  expect(actions.contains(status)).toBe(false);
  expect(scrubber.contains(status)).toBe(false);
  expect(hint?.textContent).toContain('Reduced motion');
});
