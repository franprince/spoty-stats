import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MilestoneYear } from '../../src/components/moments/MilestoneYear';
import type { Milestone } from '../../src/shared/milestones';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const artists = (year: string, count: number): Milestone[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `artist:1000:a${year}${i}`,
    kind: 'artist',
    threshold: 1000,
    day: `${year}-0${(i % 9) + 1}-01`,
    artist: { key: `a${year}${i}`, name: `Artist ${year} ${i}` },
  }));

const list = (year: string) =>
  screen.getByRole('list', { name: `More milestones in ${year}` });
const grid = (year: string) => [
  list(year).dataset.columns,
  list(year).style.getPropertyValue('--ms-track'),
  list(year).style.getPropertyValue('--ms-gap'),
];

it("leaves the stylesheet's own fill without ResizeObserver", () => {
  expect(typeof ResizeObserver).toBe('undefined');
  render(
    <MilestoneYear
      year="2024"
      items={artists('2024', 3)}
      media={{}}
      open={vi.fn()}
    />,
  );
  expect(list('2024')).not.toHaveAttribute('data-columns');
});

it('gives every year one column width from the list width, and follows it', () => {
  const callbacks: ResizeObserverCallback[] = [];
  const observe = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: ResizeObserverCallback) {
        callbacks.push(callback);
      }
      observe = observe;
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  let width = 974;
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(
    function (this: Element) {
      return this.classList.contains('ms-badges') ? width : 0;
    },
  );
  render(
    <>
      <MilestoneYear
        year="2024"
        items={artists('2024', 8)}
        media={{}}
        open={vi.fn()}
      />
      <MilestoneYear
        year="2025"
        items={artists('2025', 3)}
        media={{}}
        open={vi.fn()}
      />
    </>,
  );
  expect(observe).toHaveBeenCalledWith(list('2024'));
  expect(observe).toHaveBeenCalledWith(list('2025'));
  // 974px fits six columns: seven badges take four, two take two, and every
  // column is 149px whatever the year's count.
  expect(grid('2024')).toEqual(['4', '149px', '16px']);
  expect(grid('2025')).toEqual(['2', '149px', '16px']);
  // Narrower: two columns fit, at most 168px each.
  width = 400;
  act(() => callbacks.forEach((resize) => resize([], {} as ResizeObserver)));
  expect(grid('2024')).toEqual(['2', '168px', '16px']);
  expect(grid('2025')).toEqual(['2', '168px', '16px']);
});
