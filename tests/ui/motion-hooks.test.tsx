import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MomentReplay } from '../../src/components/motion/MomentReplay';
import { useInView } from '../../src/components/motion/useInView';
import { MOMENT_MS, useMoment } from '../../src/components/motion/useMoment';

function Seen() {
  const ref = useInView<HTMLDivElement>();
  return <div data-testid="seen" ref={ref} />;
}

function Probe({ ready = true }: { ready?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const moment = useMoment('probe', root, ready);
  return (
    <div ref={root} data-testid="root" data-moment={moment.state}>
      <MomentReplay moment={moment} />
    </div>
  );
}

const key = 'spotystats-moment:probe';

function stubObserver() {
  const spies = {
    callback: (() => {}) as IntersectionObserverCallback,
    observe: vi.fn(),
    unobserve: vi.fn(),
    disconnect: vi.fn(),
  };
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        spies.callback = callback;
      }
      observe = spies.observe;
      unobserve = spies.unobserve;
      disconnect = spies.disconnect;
    },
  );
  return spies;
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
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
        [{ isIntersecting: false }] as IntersectionObserverEntry[],
        {} as IntersectionObserver,
      ),
    );
    expect(node).toHaveAttribute('data-offscreen');
    act(() =>
      io.callback(
        [{ isIntersecting: true }] as IntersectionObserverEntry[],
        {} as IntersectionObserver,
      ),
    );
    expect(node).not.toHaveAttribute('data-offscreen');
    unmount();
    expect(io.disconnect).toHaveBeenCalledTimes(1);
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

  it('plays and survives when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => render(<Probe />)).not.toThrow();
    expect(screen.getByTestId('root')).toHaveAttribute('data-moment', 'play');
  });
});
