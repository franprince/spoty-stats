import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MomentReplay } from '../../src/components/motion/MomentReplay';
import { useReduceMotionAttribute } from '../../src/components/motion/motion-preference';
import { MotionPreference } from '../../src/components/motion/StoryControls';
import { useInView } from '../../src/components/motion/useInView';
import {
  MOMENT_MS,
  useMoment,
  type MomentScope,
} from '../../src/components/motion/useMoment';
import { leaveView, stubObserver } from './fixtures/observer';

function Seen({ id = 'seen' }: { id?: string }) {
  const ref = useInView<HTMLDivElement>();
  return <div data-testid={id} ref={ref} />;
}

function Pair({ both }: { both: boolean }) {
  return (
    <>
      <Seen id="a" />
      {both && <Seen id="b" />}
    </>
  );
}

function Probe({
  id = 'probe',
  ready = true,
  scope,
}: {
  id?: string;
  ready?: boolean;
  scope?: MomentScope;
}) {
  const root = useRef<HTMLDivElement>(null);
  const moment = useMoment(id, root, { ready, scope });
  return (
    <div ref={root} data-testid="root" data-moment={moment.state}>
      <MomentReplay moment={moment} />
    </div>
  );
}

const key = 'spotystats-moment:probe';

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function AppRoot() {
  useReduceMotionAttribute();
  return <MotionPreference />;
}

describe('useReduceMotionAttribute', () => {
  it('marks <html> while the in-app preference is on', async () => {
    const user = userEvent.setup();
    const html = document.documentElement;
    const { unmount } = render(<AppRoot />);
    expect(html).not.toHaveAttribute('data-reduce-motion');
    await user.click(
      screen.getByRole('checkbox', { name: 'Reduce graph motion' }),
    );
    expect(html).toHaveAttribute('data-reduce-motion');
    await user.click(
      screen.getByRole('checkbox', { name: 'Reduce graph motion' }),
    );
    expect(html).not.toHaveAttribute('data-reduce-motion');
    localStorage.setItem('spotystats-reduced-motion', 'true');
    unmount();
    render(<AppRoot />);
    expect(html).toHaveAttribute('data-reduce-motion');
  });
});

describe('useInView', () => {
  it('does nothing without IntersectionObserver', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    render(<Seen />);
    expect(screen.getByTestId('seen')).not.toHaveAttribute('data-offscreen');
  });

  it('marks a node off-screen and back', () => {
    const io = stubObserver();
    const { unmount } = render(<Seen />);
    const node = screen.getByTestId('seen');
    expect(io.observe).toHaveBeenCalledWith(node);
    act(() =>
      io.callback(
        [
          { target: node, isIntersecting: false },
        ] as IntersectionObserverEntry[],
        {} as IntersectionObserver,
      ),
    );
    expect(node).toHaveAttribute('data-offscreen');
    act(() =>
      io.callback(
        [{ target: node, isIntersecting: true }] as IntersectionObserverEntry[],
        {} as IntersectionObserver,
      ),
    );
    expect(node).not.toHaveAttribute('data-offscreen');
    unmount();
    expect(io.disconnect).toHaveBeenCalledTimes(1);
  });

  it('shares one observer between nodes and lets each go', () => {
    const io = stubObserver();
    const { rerender, unmount } = render(<Pair both />);
    const [a, b] = [screen.getByTestId('a'), screen.getByTestId('b')];
    expect(io.instances).toBe(1);
    expect(io.observe.mock.calls.map(([node]) => node)).toEqual([a, b]);
    leaveView(io, a);
    expect(a).toHaveAttribute('data-offscreen');
    expect(b).not.toHaveAttribute('data-offscreen');
    rerender(<Pair both={false} />);
    expect(io.unobserve).toHaveBeenCalledWith(b);
    expect(io.disconnect).not.toHaveBeenCalled();
    unmount();
    expect(io.disconnect).toHaveBeenCalledTimes(1);
    render(<Seen id="c" />);
    expect(io.instances).toBe(2);
  });

  it('clears a stale off-screen mark when it stops watching a node', () => {
    const io = stubObserver();
    function Maybe({ watch }: { watch: boolean }) {
      const ref = useInView<HTMLDivElement>();
      return <div data-testid="maybe" ref={watch ? ref : undefined} />;
    }
    const { rerender } = render(<Maybe watch />);
    const node = screen.getByTestId('maybe');
    leaveView(io, node);
    expect(node).toHaveAttribute('data-offscreen');
    // The loop stopped while off-screen: nothing would ever unmark it, and
    // the mark would pause the node's later animations.
    rerender(<Maybe watch={false} />);
    expect(io.unobserve).toHaveBeenCalledWith(node);
    expect(node).not.toHaveAttribute('data-offscreen');
  });

  it('watches 200 nodes with one observer', () => {
    const io = stubObserver();
    render(
      <>
        {Array.from({ length: 200 }, (_, i) => (
          <Seen key={i} id={`n${i}`} />
        ))}
      </>,
    );
    expect(io.instances).toBe(1);
    expect(io.observe).toHaveBeenCalledTimes(200);
  });
});

describe('useMoment', () => {
  it('plays once per session, then opens finished', () => {
    render(<Probe />);
    expect(screen.getByTestId('root')).toHaveAttribute('data-moment', 'play');
    expect(sessionStorage.getItem(key)).toBe('1');
    cleanup();
    render(<Probe />);
    expect(screen.getByTestId('root')).toHaveAttribute('data-moment', 'still');
  });

  it('leaves play after MOMENT_MS', () => {
    vi.useFakeTimers();
    render(<Probe />);
    const root = screen.getByTestId('root');
    expect(root).toHaveAttribute('data-moment', 'play');
    act(() => vi.advanceTimersByTime(MOMENT_MS - 1));
    expect(root).toHaveAttribute('data-moment', 'play');
    act(() => vi.advanceTimersByTime(1));
    expect(root).toHaveAttribute('data-moment', 'still');
  });

  it('replays on request and finishes again', async () => {
    sessionStorage.setItem(key, '1');
    vi.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Probe />);
    const root = screen.getByTestId('root');
    expect(root).toHaveAttribute('data-moment', 'still');
    await user.click(screen.getByRole('button', { name: 'Replay' }));
    expect(root).toHaveAttribute('data-moment', 'play');
    act(() => vi.advanceTimersByTime(MOMENT_MS));
    expect(root).toHaveAttribute('data-moment', 'still');
  });

  it('waits until ready', () => {
    const { rerender } = render(<Probe ready={false} />);
    expect(screen.getByTestId('root')).toHaveAttribute('data-moment', 'play');
    expect(sessionStorage.getItem(key)).toBeNull();
    rerender(<Probe ready />);
    expect(sessionStorage.getItem(key)).toBe('1');
  });

  it('shows the final state under reduced motion', () => {
    localStorage.setItem('spotystats-reduced-motion', 'true');
    render(<Probe />);
    expect(screen.getByTestId('root')).toHaveAttribute('data-moment', 'still');
    expect(screen.queryByRole('button', { name: 'Replay' })).toBeNull();
  });

  // Each storage-throwing test uses its own id: the in-memory fallback lasts
  // for the page load, which here is the whole file.
  const denyStorage = () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
  };

  it('plays and survives when storage throws', () => {
    denyStorage();
    expect(() => render(<Probe id="denied" />)).not.toThrow();
    expect(screen.getByTestId('root')).toHaveAttribute('data-moment', 'play');
  });

  it('remembers a played moment in memory when storage throws', () => {
    denyStorage();
    render(<Probe id="denied-remount" />);
    expect(screen.getByTestId('root')).toHaveAttribute('data-moment', 'play');
    cleanup();
    // A remount in the same page load, as on a new period, opens finished.
    render(<Probe id="denied-remount" />);
    expect(screen.getByTestId('root')).toHaveAttribute('data-moment', 'still');
  });

  it('starts over when the id changes', () => {
    sessionStorage.setItem('spotystats-moment:seen', '1');
    const { rerender } = render(<Probe id="seen" />);
    const root = screen.getByTestId('root');
    expect(root).toHaveAttribute('data-moment', 'still');
    // An unseen id plays, and is remembered.
    rerender(<Probe id="unseen" />);
    expect(root).toHaveAttribute('data-moment', 'play');
    expect(sessionStorage.getItem('spotystats-moment:unseen')).toBe('1');
    // Back to a seen id: finished again, though the last one was playing.
    rerender(<Probe id="seen" />);
    expect(root).toHaveAttribute('data-moment', 'still');
  });

  it('remembers a local moment in localStorage', () => {
    render(<Probe id="import" scope="local" />);
    expect(screen.getByTestId('root')).toHaveAttribute('data-moment', 'play');
    expect(localStorage.getItem('spotystats-moment:import')).toBe('1');
    expect(sessionStorage.getItem('spotystats-moment:import')).toBeNull();
    cleanup();
    render(<Probe id="import" scope="local" />);
    expect(screen.getByTestId('root')).toHaveAttribute('data-moment', 'still');
    // A session moment of the same id is a different record.
    cleanup();
    render(<Probe id="import" />);
    expect(screen.getByTestId('root')).toHaveAttribute('data-moment', 'play');
  });

  it('opens a local moment finished once localStorage has it', () => {
    localStorage.setItem('spotystats-moment:import', '1');
    render(<Probe id="import" scope="local" />);
    expect(screen.getByTestId('root')).toHaveAttribute('data-moment', 'still');
  });

  it('never marks a moment seen under the app setting, and plays once motion is back', async () => {
    localStorage.setItem('spotystats-reduced-motion', 'true');
    const user = userEvent.setup();
    render(
      <>
        <MotionPreference />
        <Probe id="import" scope="local" />
      </>,
    );
    const root = screen.getByTestId('root');
    expect(root).toHaveAttribute('data-moment', 'still');
    expect(localStorage.getItem('spotystats-moment:import')).toBeNull();
    await user.click(
      screen.getByRole('checkbox', { name: 'Reduce graph motion' }),
    );
    expect(root).toHaveAttribute('data-moment', 'play');
    expect(localStorage.getItem('spotystats-moment:import')).toBe('1');
  });

  it('never marks a moment seen under the system setting', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      addEventListener() {},
      removeEventListener() {},
    }));
    render(<Probe />);
    expect(screen.getByTestId('root')).toHaveAttribute('data-moment', 'still');
    expect(sessionStorage.getItem(key)).toBeNull();
    cleanup();
    vi.unstubAllGlobals();
    render(<Probe />);
    expect(screen.getByTestId('root')).toHaveAttribute('data-moment', 'play');
  });

  it('restarts the entrances in place when a playing moment gives way to another', () => {
    vi.useFakeTimers();
    const { rerender } = render(<Probe id="first" />);
    const root = screen.getByTestId('root');
    const replay = screen.getByRole('button', { name: 'Replay' });
    const watch = new MutationObserver(() => {});
    watch.observe(root, {
      attributeFilter: ['data-moment'],
      attributeOldValue: true,
    });
    rerender(<Probe id="second" />);
    // jsdom cannot see an animation restart; a 'still' between two 'play's is one.
    expect(watch.takeRecords().map((r) => r.oldValue)).toEqual([
      'play',
      'still',
    ]);
    expect(root).toHaveAttribute('data-moment', 'play');
    expect(screen.getByTestId('root')).toBe(root);
    expect(screen.getByRole('button', { name: 'Replay' })).toBe(replay);
    expect(sessionStorage.getItem('spotystats-moment:second')).toBe('1');
    act(() => vi.advanceTimersByTime(MOMENT_MS));
    expect(root).toHaveAttribute('data-moment', 'still');
    watch.disconnect();
  });
});

it('MomentReplay takes a label and a class, so a page can place and dress it', () => {
  render(
    <MomentReplay
      moment={{ state: 'still', replay: vi.fn(), canReplay: true }}
      label="Replay since 2015"
      className="home-deck-play"
    />,
  );
  expect(screen.getByRole('button', { name: 'Replay since 2015' })).toHaveClass(
    'kit-replay',
    'home-deck-play',
  );
});
