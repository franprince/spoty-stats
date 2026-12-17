import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import {
  PosterChromeDefs,
  PosterFooterBackdrop,
  PosterFooterBar,
  PosterRecordSleeve,
  SaveSpinner,
  fitPosterLines,
} from '../../src/components/share-poster-chrome';

afterEach(() => {
  cleanup();
});

describe('fitPosterLines', () => {
  it('picks the largest font size that fits without an ellipsis and falls back to the smallest', () => {
    expect(fitPosterLines('NO PLAN NOISE', 600, [48, 42, 36, 32])).toEqual({
      size: 48,
      lines: ['NO PLAN NOISE'],
    });

    const medium = fitPosterLines(
      'An unusually long favorite song title tonight',
      600,
      [48, 42, 36, 32],
    );
    expect(medium.size).toBe(36);
    expect(medium.lines.at(-1)?.endsWith('…')).toBe(false);

    const overflow = fitPosterLines(
      'A favorite song with an extraordinarily long title that exceeds every size threshold available',
      600,
      [48, 42, 36, 32],
    );
    expect(overflow.size).toBe(32);
    expect(overflow.lines.at(-1)?.endsWith('…')).toBe(true);
  });
});

describe('PosterChromeDefs', () => {
  it('renders background and sleeve gradients plus the 720x900 backdrop rect', () => {
    const { container } = render(
      <svg viewBox="0 0 720 900">
        <PosterChromeDefs id="poster" accent="#d4bdff" />
      </svg>,
    );
    const bgGrad = container.querySelector('#poster-background');
    const sleeveGrad = container.querySelector('#poster-sleeve');
    expect(bgGrad).not.toBeNull();
    expect(sleeveGrad).not.toBeNull();
    expect(
      Array.from(bgGrad!.querySelectorAll('stop')).map((stop) =>
        stop.getAttribute('stop-color'),
      ),
    ).toEqual(['#292635', '#13151c']);
    expect(
      Array.from(sleeveGrad!.querySelectorAll('stop')).map((stop) =>
        stop.getAttribute('stop-color'),
      ),
    ).toEqual(['#d4bdff', '#696080']);
    const rect = container.querySelector('rect');
    expect(rect).toHaveAttribute('width', '720');
    expect(rect).toHaveAttribute('height', '900');
    expect(rect).toHaveAttribute('fill', 'url(#poster-background)');
  });
});

describe('PosterRecordSleeve', () => {
  it('preserves exact 416px and 300px vinyl groove geometry and falls back on image error', () => {
    const { container } = render(
      <svg viewBox="0 0 720 900">
        <PosterRecordSleeve
          id="fav"
          x={44}
          y={130}
          size={416}
          src="https://i.scdn.co/image/test"
          fallbackCaption="A RECORD WORTH REPEATING"
        />
      </svg>,
    );
    const circles416 = Array.from(container.querySelectorAll('circle')).map(
      (c) => ({
        cx: c.getAttribute('cx'),
        cy: c.getAttribute('cy'),
        r: c.getAttribute('r'),
        strokeWidth: c.getAttribute('stroke-width'),
      }),
    );
    expect(circles416).toEqual([
      { cx: '252', cy: '338', r: '152', strokeWidth: '2' },
      { cx: '252', cy: '338', r: '137', strokeWidth: '1' },
      { cx: '252', cy: '338', r: '117', strokeWidth: '1' },
      { cx: '252', cy: '338', r: '53', strokeWidth: '32' },
      { cx: '252', cy: '338', r: '6', strokeWidth: null },
    ]);
    expect(
      screen.queryByText('A RECORD WORTH REPEATING'),
    ).not.toBeInTheDocument();
    fireEvent.error(container.querySelector('image')!);
    expect(container.querySelector('image')).toBeNull();
    expect(screen.getByText('A RECORD WORTH REPEATING')).toHaveAttribute(
      'y',
      '515',
    );

    cleanup();
    const month = render(
      <svg viewBox="0 0 720 900">
        <PosterRecordSleeve id="month" x={44} y={144} size={300} src={null} />
      </svg>,
    );
    const circles300 = Array.from(
      month.container.querySelectorAll('circle'),
    ).map((c) => ({
      cx: c.getAttribute('cx'),
      cy: c.getAttribute('cy'),
      r: c.getAttribute('r'),
      strokeWidth: c.getAttribute('stroke-width'),
    }));
    expect(circles300).toEqual([
      { cx: '194', cy: '294', r: '110', strokeWidth: '2' },
      { cx: '194', cy: '294', r: '99', strokeWidth: '1' },
      { cx: '194', cy: '294', r: '84', strokeWidth: '1' },
      { cx: '194', cy: '294', r: '38', strokeWidth: '23' },
      { cx: '194', cy: '294', r: '4', strokeWidth: null },
    ]);
  });
});

describe('PosterFooterBackdrop and PosterFooterBar', () => {
  it('renders the y=724 footer backdrop, divider, wordmark, and attribution', () => {
    const { container } = render(
      <svg viewBox="0 0 720 900">
        <PosterFooterBackdrop accent="#ffbd97" />
        <PosterFooterBar attribution="FROM MY LISTENING ARCHIVE · UTC" />
      </svg>,
    );
    const rect = container.querySelector('rect');
    expect(rect).toHaveAttribute('y', '724');
    expect(rect).toHaveAttribute('height', '176');
    expect(rect).toHaveAttribute('fill', '#ffbd97');
    expect(container.querySelector('path')).toHaveAttribute('d', 'M44 856H676');
    expect(screen.getByText('MUSIC STATS')).toBeInTheDocument();
    expect(
      screen.getByText('FROM MY LISTENING ARCHIVE · UTC'),
    ).toBeInTheDocument();
  });
});

describe('SaveSpinner', () => {
  it('toggles between idle label and saving spinner', () => {
    const { container, rerender } = render(
      <button type="button">
        <SaveSpinner saving={false} label="Save card" size={16} />
      </button>,
    );
    expect(screen.getByRole('button')).toHaveTextContent('Save card');
    expect(container.querySelector('.weekly-saving')).toBeNull();

    rerender(
      <button type="button">
        <SaveSpinner saving label="Save card" size={16} />
      </button>,
    );
    expect(screen.getByRole('button')).toHaveTextContent('Saving…');
    expect(container.querySelector('.weekly-saving')).not.toBeNull();
  });
});
