import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import ListeningTrend from '../../src/components/ListeningTrend';

afterEach(cleanup);

const HOUR_MS = 3600000;

function makeDays(count: number, startYear = 2025) {
  const start = new Date(Date.UTC(startYear, 0, 1));
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(start.getTime() + i * 86400000)
      .toISOString()
      .slice(0, 10);
    return { date, count: 1, measured_ms: ((i % 4) + 1) * HOUR_MS };
  });
}

describe('ListeningTrend', () => {
  it('renders daily buckets and preserves accessibility attributes', () => {
    const daily = [
      { date: '2026-01-01', count: 3, measured_ms: 1.5 * HOUR_MS },
      { date: '2026-01-02', count: 5, measured_ms: 3 * HOUR_MS },
      { date: '2026-01-03', count: 2, measured_ms: 2 * HOUR_MS },
    ];
    const { container } = render(<ListeningTrend daily={daily} />);

    expect(
      screen.getByRole('heading', { name: 'Your listening over time' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Daily measured hours. Archive gaps may exist.'),
    ).toBeInTheDocument();
    const chart = screen.getByRole('img', {
      name: 'Measured listening hours over the selected period',
    });
    expect(chart).toHaveClass('chart');

    const paths = container.querySelectorAll('svg path');
    expect(paths).toHaveLength(2);
    for (const path of paths) {
      expect(path.getAttribute('d')).not.toContain('NaN');
    }
    expect(screen.getByText('2026-01-01')).toBeInTheDocument();
  });

  it('switches to monthly buckets when daily data exceeds 180 days', () => {
    const daily = makeDays(200, 2025);
    const { container } = render(<ListeningTrend daily={daily} />);

    expect(
      screen.getByText('Monthly measured hours. Archive gaps may exist.'),
    ).toBeInTheDocument();
    expect(screen.getByText('2025-01')).toBeInTheDocument();
    expect(screen.queryByText('2025-01-01')).not.toBeInTheDocument();

    const svg = container.querySelector('svg')!;
    fireEvent.mouseMove(svg, { clientX: 42 });
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('2025-01');
    // 31 days in Jan: (1+2+3+4)*7 + 1+2+3 = 76 hours
    expect(tooltip).toHaveTextContent('Measured hours : 76');
  });

  it('handles empty data without NaN coordinates', () => {
    const { container } = render(<ListeningTrend daily={[]} />);

    const svg = container.querySelector('svg')!;
    expect(svg.innerHTML).not.toContain('NaN');
    expect(container.querySelectorAll('svg path')).toHaveLength(0);

    fireEvent.mouseMove(svg, { clientX: 150 });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('renders single-point data centered without division by zero', () => {
    const daily = [
      { date: '2026-02-14', count: 4, measured_ms: 2.5 * HOUR_MS },
    ];
    const { container } = render(<ListeningTrend daily={daily} />);

    const svg = container.querySelector('svg')!;
    expect(svg.innerHTML).not.toContain('NaN');
    expect(container.querySelectorAll('svg path')).toHaveLength(0);
    expect(container.querySelector('svg circle')).toBeInTheDocument();
    expect(container.querySelector('svg rect')).toBeInTheDocument();

    fireEvent.mouseMove(svg, { clientX: 300 });
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('2026-02-14');
    expect(tooltip).toHaveTextContent('Measured hours : 2.5');
  });

  it('clamps Y-axis maximum to at least 1 for all-zero series', () => {
    const daily = [
      { date: '2026-03-01', count: 1, measured_ms: 0 },
      { date: '2026-03-02', count: 2, measured_ms: 0 },
    ];
    const { container } = render(<ListeningTrend daily={daily} />);

    const svg = container.querySelector('svg')!;
    expect(svg.innerHTML).not.toContain('NaN');
    expect(screen.getByText('1')).toBeInTheDocument();
  });

  it('updates hover tooltip across buckets, clamps edge placement, and clears on leave', () => {
    const daily = [
      { date: '2026-04-01', count: 1, measured_ms: 1 * HOUR_MS },
      { date: '2026-04-02', count: 2, measured_ms: 4 * HOUR_MS },
      { date: '2026-04-03', count: 3, measured_ms: 2.25 * HOUR_MS },
    ];
    const { container } = render(<ListeningTrend daily={daily} />);
    const svg = container.querySelector('svg')!;

    // Hover near left edge
    fireEvent.mouseMove(svg, { clientX: 42 });
    const leftTooltip = screen.getByRole('tooltip');
    expect(leftTooltip).toHaveTextContent('2026-04-01');
    expect(leftTooltip).toHaveTextContent('Measured hours : 1');
    expect(parseFloat(leftTooltip.style.left)).toBeGreaterThanOrEqual(92);

    // Hover near middle
    fireEvent.mouseMove(svg, { clientX: 315 });
    expect(screen.getByRole('tooltip')).toHaveTextContent('2026-04-02');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Measured hours : 4');

    // Hover near right edge
    fireEvent.mouseMove(svg, { clientX: 588 });
    const rightTooltip = screen.getByRole('tooltip');
    expect(rightTooltip).toHaveTextContent('2026-04-03');
    expect(rightTooltip).toHaveTextContent('Measured hours : 2.25');
    expect(parseFloat(rightTooltip.style.left)).toBeLessThanOrEqual(508);

    // Clear on leave
    fireEvent.mouseLeave(svg);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });
});
