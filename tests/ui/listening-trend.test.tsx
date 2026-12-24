import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import ListeningTrend from '../../src/components/ListeningTrend';

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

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

  it('switches to monthly buckets when daily data exceeds 180 days', async () => {
    const user = userEvent.setup();
    const daily = makeDays(200, 2025);
    const { container } = render(<ListeningTrend daily={daily} />);

    expect(
      screen.getByText('Monthly measured hours. Archive gaps may exist.'),
    ).toBeInTheDocument();
    expect(screen.getByText('2025-01')).toBeInTheDocument();
    expect(screen.queryByText('2025-01-01')).not.toBeInTheDocument();

    const svg = container.querySelector('svg')!;
    await user.pointer({ target: svg, coords: { clientX: 42 } });
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('2025-01');
    // 31 days in Jan: (1+2+3+4)*7 + 1+2+3 = 76 hours
    expect(tooltip).toHaveTextContent('Measured hours: 76');
  });

  it('handles empty data without NaN coordinates', async () => {
    const user = userEvent.setup();
    const { container } = render(<ListeningTrend daily={[]} />);

    const svg = container.querySelector('svg')!;
    expect(svg.innerHTML).not.toContain('NaN');
    expect(container.querySelectorAll('svg path')).toHaveLength(0);

    await user.pointer({ target: svg, coords: { clientX: 150 } });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('renders single-point data centered without division by zero', async () => {
    const user = userEvent.setup();
    const daily = [
      { date: '2026-02-14', count: 4, measured_ms: 2.5 * HOUR_MS },
    ];
    const { container } = render(<ListeningTrend daily={daily} />);

    const svg = container.querySelector('svg')!;
    expect(svg.innerHTML).not.toContain('NaN');
    expect(container.querySelectorAll('svg path')).toHaveLength(0);
    expect(container.querySelector('svg circle')).toBeInTheDocument();
    expect(container.querySelector('svg rect')).toBeInTheDocument();

    await user.pointer({ target: svg, coords: { clientX: 300 } });
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('2026-02-14');
    expect(tooltip).toHaveTextContent('Measured hours: 2.5');
    expect(tooltip).toHaveClass('chart-tooltip--below');
    expect(parseFloat(tooltip.style.top)).not.toBeNaN();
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

  it('updates hover tooltip across buckets, clamps edge placement, and clears on leave', async () => {
    const user = userEvent.setup();
    const daily = [
      { date: '2026-04-01', count: 1, measured_ms: 1 * HOUR_MS },
      { date: '2026-04-02', count: 2, measured_ms: 4 * HOUR_MS },
      { date: '2026-04-03', count: 3, measured_ms: 2.25 * HOUR_MS },
    ];
    const { container } = render(<ListeningTrend daily={daily} />);
    const svg = container.querySelector('svg')!;

    // Hover near left edge (low point: 1h -> above, clamped clear of MARGIN.left)
    await user.pointer({ target: svg, coords: { clientX: 42 } });
    const leftTooltip = screen.getByRole('tooltip');
    expect(leftTooltip).toHaveTextContent('2026-04-01');
    expect(leftTooltip).toHaveTextContent('Measured hours: 1');
    expect(parseFloat(leftTooltip.style.left)).toBeGreaterThanOrEqual(134);
    expect(leftTooltip).toHaveClass('chart-tooltip--above');
    expect(parseFloat(leftTooltip.style.top)).toBeGreaterThan(0);

    // Hover near middle (peak point: 4h -> below)
    await user.pointer({ target: svg, coords: { clientX: 315 } });
    const peakTooltip = screen.getByRole('tooltip');
    expect(peakTooltip).toHaveTextContent('2026-04-02');
    expect(peakTooltip).toHaveTextContent('Measured hours: 4');
    expect(peakTooltip).toHaveClass('chart-tooltip--below');
    expect(parseFloat(peakTooltip.style.top)).toBeGreaterThan(15);

    // Hover near right edge (upper-half point: 2.25h -> below, clamped clear of MARGIN.right)
    await user.pointer({ target: svg, coords: { clientX: 588 } });
    const rightTooltip = screen.getByRole('tooltip');
    expect(rightTooltip).toHaveTextContent('2026-04-03');
    expect(rightTooltip).toHaveTextContent('Measured hours: 2.25');
    expect(parseFloat(rightTooltip.style.left)).toBeLessThanOrEqual(496);
    expect(rightTooltip).toHaveClass('chart-tooltip--below');

    // Clear on leave
    await user.unhover(svg);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('steps the tooltip with the keyboard and clears it on blur', async () => {
    const user = userEvent.setup();
    const daily = [
      { date: '2026-04-01', count: 1, measured_ms: 1 * HOUR_MS },
      { date: '2026-04-02', count: 2, measured_ms: 4 * HOUR_MS },
      { date: '2026-04-03', count: 3, measured_ms: 2.25 * HOUR_MS },
    ];
    const { container } = render(<ListeningTrend daily={daily} />);
    const chart = screen.getByRole('img', {
      name: 'Measured listening hours over the selected period',
    });
    const status = container.querySelector('[aria-live="polite"]')!;
    expect(status).toHaveClass('sr-only');
    expect(status).toHaveAttribute('aria-atomic', 'true');
    expect(status).toHaveTextContent('');

    await user.tab();
    expect(chart).toHaveFocus();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(status).toHaveTextContent('');

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tooltip')).toHaveTextContent('2026-04-01');
    expect(chart).toHaveAccessibleDescription(/2026-04-01/);
    expect(status).toHaveTextContent('2026-04-01: Measured hours: 1');
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Measured hours: 4');
    expect(status).toHaveTextContent('2026-04-02: Measured hours: 4');
    await user.keyboard('{End}');
    expect(screen.getByRole('tooltip')).toHaveTextContent('2026-04-03');
    expect(status).toHaveTextContent('2026-04-03: Measured hours: 2.25');
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tooltip')).toHaveTextContent('2026-04-03');
    expect(status).toHaveTextContent('2026-04-03: Measured hours: 2.25');
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tooltip')).toHaveTextContent('2026-04-02');
    expect(status).toHaveTextContent('2026-04-02: Measured hours: 4');
    await user.keyboard('{Home}');
    expect(screen.getByRole('tooltip')).toHaveTextContent('2026-04-01');
    expect(status).toHaveTextContent('2026-04-01: Measured hours: 1');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(status).toHaveTextContent('');

    await user.keyboard('{ArrowRight}');
    expect(status).toHaveTextContent('2026-04-01: Measured hours: 1');

    await user.tab();
    expect(chart).not.toHaveFocus();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(status).toHaveTextContent('');
  });

  it('always labels the latest month on the x axis', () => {
    // 8 monthly buckets leave room for every other label at the default
    // width; walking forward from the first month would skip 2025-08.
    render(<ListeningTrend daily={makeDays(243, 2025)} />);
    expect(screen.getByText('2025-08')).toBeInTheDocument();
    expect(screen.queryByText('2025-07')).not.toBeInTheDocument();
  });

  it('centers the tooltip in the plot when the plot is narrower than the tooltip', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 200,
      bottom: 250,
      width: 200,
      height: 250,
      toJSON: () => ({}),
    });
    const daily = [
      { date: '2026-05-01', count: 1, measured_ms: 0 },
      { date: '2026-05-02', count: 2, measured_ms: 0 },
    ];
    const user = userEvent.setup();
    const { container } = render(<ListeningTrend daily={daily} />);
    const svg = container.querySelector('svg')!;

    await user.pointer({
      keys: '[TouchA]',
      target: svg,
      coords: { clientX: 42 },
    });
    const tooltip = screen.getByRole('tooltip');
    // plotWidth = 200 - 42 - 12 = 146; center = 42 + 73 = 115
    expect(parseFloat(tooltip.style.left)).toBe(115);
    expect(tooltip).toHaveClass('chart-tooltip--above');
    expect(tooltip).toHaveTextContent('Measured hours: 0');
  });

  it('selects buckets on touch tap and click and keeps touch tooltips visible across pointerLeave', async () => {
    const user = userEvent.setup();
    const daily = [
      { date: '2026-06-01', count: 1, measured_ms: 1 * HOUR_MS },
      { date: '2026-06-02', count: 2, measured_ms: 5 * HOUR_MS },
      { date: '2026-06-03', count: 3, measured_ms: 2 * HOUR_MS },
    ];
    const { container } = render(<ListeningTrend daily={daily} />);
    const chart = screen.getByRole('img', {
      name: 'Measured listening hours over the selected period',
    });
    const svg = container.querySelector('svg')!;

    // A touch tap selects a bucket. Lifting the finger sends a touch
    // pointerleave, then compatibility mouse events; the tooltip stays.
    await user.pointer({
      keys: '[TouchA]',
      target: svg,
      coords: { clientX: 315 },
    });
    const tappedTooltip = screen.getByRole('tooltip');
    expect(tappedTooltip).toHaveTextContent('2026-06-02');
    expect(tappedTooltip).toHaveTextContent('Measured hours: 5');
    expect(tappedTooltip).toHaveClass('chart-tooltip--below');

    // Escape clears the tapped tooltip
    expect(chart).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    // Click selects the nearest bucket
    await user.pointer({
      keys: '[MouseLeft]',
      target: svg,
      coords: { clientX: 42 },
    });
    const clickedTooltip = screen.getByRole('tooltip');
    expect(clickedTooltip).toHaveTextContent('2026-06-01');
    expect(clickedTooltip).toHaveTextContent('Measured hours: 1');
    expect(clickedTooltip).toHaveClass('chart-tooltip--above');

    // A mouse leaving the chart clears it, unlike a lifted finger
    await user.unhover(svg);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    // Moving focus away clears the tooltip
    await user.hover(svg);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    await user.tab();
    expect(chart).not.toHaveFocus();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('performs one layout read per pointer move and one per click', async () => {
    const user = userEvent.setup();
    const daily = [
      { date: '2026-06-01', count: 1, measured_ms: 1 * HOUR_MS },
      { date: '2026-06-02', count: 2, measured_ms: 5 * HOUR_MS },
      { date: '2026-06-03', count: 3, measured_ms: 2 * HOUR_MS },
    ];
    const { container } = render(<ListeningTrend daily={daily} />);
    const svg = container.querySelector('svg')!;

    const rectSpy = vi
      .spyOn(SVGSVGElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: 600,
        bottom: 300,
        width: 600,
        height: 300,
        toJSON: () => ({}),
      });

    // Pointer move dispatches pointermove + mousemove; only one layout read should occur.
    await user.pointer({ target: svg, coords: { clientX: 315 } });
    expect(rectSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('tooltip')).toHaveTextContent('2026-06-02');

    // Second pointer move at a new x coordinate should trigger one additional layout read.
    rectSpy.mockClear();
    await user.pointer({ target: svg, coords: { clientX: 588 } });
    expect(rectSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('tooltip')).toHaveTextContent('2026-06-03');

    // Click at the current pointer position dispatches pointerdown + click; only one layout read should occur.
    rectSpy.mockClear();
    await user.pointer({
      keys: '[MouseLeft]',
      target: svg,
      coords: { clientX: 588 },
    });
    expect(rectSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('tooltip')).toHaveTextContent('2026-06-03');
  });
});
