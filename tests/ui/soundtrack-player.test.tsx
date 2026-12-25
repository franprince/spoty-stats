import { useState, type ComponentType, type CSSProperties } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import SoundtrackPlayer from '../../src/components/SoundtrackPlayer';
import type { SoundtrackData } from '../../src/shared/soundtrack';

interface CapturedPlayerProps {
  inputProps?: { data: SoundtrackData };
  style?: CSSProperties;
  durationInFrames?: number;
}

const playerRenderSpy = vi.fn<(props: CapturedPlayerProps) => void>();

vi.mock('@remotion/player', () => ({
  Player: (props: CapturedPlayerProps) => {
    playerRenderSpy(props);
    return (
      <div data-testid="remotion-player">
        {props.inputProps?.data.options.title}
      </div>
    );
  },
}));

function makeSoundtrackData(title: string, seconds = 45): SoundtrackData {
  return {
    revision: 2,
    options: {
      period: 'full',
      from: '2020-01-01',
      to: '2025-12-31',
      timezone: 'UTC',
      mode: 'rolling',
      metric: 'hours',
      top: 7,
      seconds,
      theme: 'mixtape',
      title,
      language: 'en',
      exclude_genres: [],
      exclude_artists: [],
    },
    bounds: {
      revision: 2,
      timezone: 'UTC',
      from: '2020-01-01',
      to: '2025-12-31',
      first: '2020-01-01T00:00:00Z',
      last: '2025-12-31T00:00:00Z',
    },
    events: 100,
    unknown_events: 0,
    steps: [],
  };
}

afterEach(() => {
  cleanup();
  playerRenderSpy.mockClear();
});

describe('SoundtrackPlayer', () => {
  it('skips Player re-renders on unrelated parent updates and re-renders when data changes', () => {
    const initialData = makeSoundtrackData('Initial title', 45);
    const updatedData = makeSoundtrackData('Updated title', 60);

    function Harness() {
      const [unrelated, setUnrelated] = useState(0);
      const [data, setData] = useState(initialData);
      return (
        <div>
          <span data-testid="unrelated-count">{unrelated}</span>
          <button type="button" onClick={() => setUnrelated((c) => c + 1)}>
            Update unrelated state
          </button>
          <button type="button" onClick={() => setData(updatedData)}>
            Replace preview data
          </button>
          <SoundtrackPlayer data={data} />
        </div>
      );
    }

    render(<Harness />);
    expect(playerRenderSpy).toHaveBeenCalledTimes(1);
    const firstCall = playerRenderSpy.mock.calls[0][0];
    expect(firstCall.inputProps?.data).toBe(initialData);
    expect(firstCall.style).toEqual({ width: '100%', aspectRatio: '9 / 16' });

    const unrelatedButton = screen.getByRole('button', {
      name: 'Update unrelated state',
    });
    for (let i = 0; i < 5; i += 1) {
      fireEvent.click(unrelatedButton);
    }

    expect(screen.getByTestId('unrelated-count').textContent).toBe('5');
    expect(playerRenderSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(
      screen.getByRole('button', { name: 'Replace preview data' }),
    );
    expect(playerRenderSpy).toHaveBeenCalledTimes(2);
    const secondCall = playerRenderSpy.mock.calls[1][0];
    expect(secondCall.inputProps?.data).toBe(updatedData);
    expect(secondCall.inputProps).not.toBe(firstCall.inputProps);
    expect(secondCall.style).toBe(firstCall.style);
  });

  it('keeps inputProps and style referentially stable when re-rendered with the same data', () => {
    const data = makeSoundtrackData('Stable data', 30);
    const PlayerWithExtraProp = SoundtrackPlayer as ComponentType<{
      data: SoundtrackData;
      extraTick: number;
    }>;

    const { rerender } = render(
      <PlayerWithExtraProp data={data} extraTick={0} />,
    );
    rerender(<PlayerWithExtraProp data={data} extraTick={1} />);

    expect(playerRenderSpy).toHaveBeenCalledTimes(2);
    const firstCall = playerRenderSpy.mock.calls[0][0];
    const secondCall = playerRenderSpy.mock.calls[1][0];
    expect(secondCall.inputProps).toBe(firstCall.inputProps);
    expect(secondCall.style).toBe(firstCall.style);
  });
});
