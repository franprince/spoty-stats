import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { useState } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import {
  Shelf,
  SHELF_GAP,
  type ShelfSpine,
} from '../../src/components/motion/Shelf';
import { nameLength } from '../../src/components/motion/shelf-name';
import { leaveView, stubObserver } from './fixtures/observer';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const spine = (id: string, units: number, extra: Partial<ShelfSpine> = {}) =>
  ({
    id,
    cat: id.padStart(2, '0'),
    title: `Record ${id}`,
    years: '2024',
    label: `Record ${id}, an LP`,
    color: 'var(--identity-2)',
    units,
    ...extra,
  }) satisfies ShelfSpine;
const SPINES = [
  spine('1', 4),
  spine('2', 7),
  spine('3', 5, { pressing: true }),
];

function Pull({ onPull }: { onPull?: (id: string) => void }) {
  const [pulled, setPulled] = useState<string | null>('2');
  return (
    <Shelf
      spines={SPINES}
      pulled={pulled}
      onPull={(id, node) => {
        expect(node).toBeInstanceOf(HTMLButtonElement);
        setPulled(id);
        onPull?.(id);
      }}
      label="Records, oldest first"
      legend={{
        title: 'Thicker spine, longer era',
        items: [
          { label: 'Single, 1–2 months', units: 3.5, short: true },
          { label: 'LP, 6–23 months', units: 7.3 },
        ],
      }}
    />
  );
}

it('names each spine and marks the pulled one', () => {
  render(<Pull />);
  const list = screen.getByRole('list', { name: 'Records, oldest first' });
  const buttons = within(list).getAllByRole('button');
  expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
    'Record 1, an LP',
    'Record 2, an LP',
    'Record 3, an LP',
  ]);
  expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual([
    'false',
    'true',
    'false',
  ]);
  // Only the pulled spine is a tab stop.
  expect(buttons.map((b) => b.tabIndex)).toEqual([-1, 0, -1]);
  // The spine's own text is a decorative duplicate of its name.
  expect(buttons[0].querySelectorAll('[aria-hidden="true"]')).toHaveLength(3);
  expect(buttons[0].style.getPropertyValue('--spine')).toBe(
    'var(--identity-2)',
  );
  expect(buttons[0].style.getPropertyValue('--units')).toBe('4');
  // 'Record 1' runs 8 letters down the spine; a CJK name, about twice its count.
  expect(buttons[0].style.getPropertyValue('--len')).toBe('8');
  expect(nameLength('植田真梨恵')).toBeCloseTo(9);
  expect(nameLength('Leo')).toBe(3);
  expect(screen.getByText('Thicker spine, longer era')).toBeInTheDocument();
  expect(screen.getByText('LP, 6–23 months')).toBeInTheDocument();
});

it('arrow keys move focus without pulling; Enter and clicks pull', async () => {
  const user = userEvent.setup();
  const pulls: string[] = [];
  render(<Pull onPull={(id) => pulls.push(id)} />);
  const buttons = screen.getAllByRole('button');
  await user.tab();
  expect(buttons[1]).toHaveFocus();
  await user.keyboard('{ArrowRight}');
  expect(buttons[2]).toHaveFocus();
  expect(buttons[2]).toHaveAttribute('tabindex', '0');
  await user.keyboard('{ArrowRight}');
  expect(buttons[2]).toHaveFocus();
  await user.keyboard('{Home}');
  expect(buttons[0]).toHaveFocus();
  await user.keyboard('{End}');
  expect(buttons[2]).toHaveFocus();
  await user.keyboard('{ArrowUp}');
  expect(buttons[1]).toHaveFocus();
  expect(pulls).toEqual([]);
  await user.keyboard('{ArrowLeft}{Enter}');
  expect(pulls).toEqual(['1']);
  expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
  await user.click(buttons[2]);
  expect(pulls).toEqual(['1', '3']);
});

it('in the pile, up is the newer record', async () => {
  const user = userEvent.setup();
  const { container } = render(<Pull />);
  // The pile's CSS stands the list on its head.
  (
    container.querySelector('.kit-shelf-spines') as HTMLElement
  ).style.flexDirection = 'column-reverse';
  const buttons = screen.getAllByRole('button');
  await user.tab();
  expect(buttons[1]).toHaveFocus();
  await user.keyboard('{ArrowUp}');
  expect(buttons[2]).toHaveFocus();
  await user.keyboard('{ArrowDown}{ArrowDown}');
  expect(buttons[0]).toHaveFocus();
  await user.keyboard('{ArrowRight}');
  expect(buttons[1]).toHaveFocus();
});

it('sizes the unit from the total thickness', () => {
  const { container } = render(<Pull />);
  const shelf = container.querySelector('.kit-shelf') as HTMLElement;
  expect(Number(shelf.style.getPropertyValue('--shelf-units'))).toBeCloseTo(
    4 + 7 + 5 + 2 * SHELF_GAP,
  );
});

it('the pressing spine carries its tag, which pulses only in view', () => {
  const io = stubObserver();
  const { container } = render(<Pull />);
  const [, , pressing] = screen.getAllByRole('button');
  expect(pressing).toHaveAttribute('data-pressing');
  const tag = pressing.parentElement!.querySelector('.kit-shelf-tag')!;
  expect(tag).toHaveTextContent('Now pressing');
  expect(tag).toHaveAttribute('aria-hidden', 'true');
  const shelf = container.querySelector('.kit-shelf')!;
  expect(io.observe).toHaveBeenCalledWith(shelf);
  leaveView(io, shelf);
  expect(shelf).toHaveAttribute('data-offscreen');
});

it('keeps an empty shelf quiet', () => {
  render(<Shelf spines={[]} pulled={null} onPull={() => {}} label="Empty" />);
  expect(screen.getByRole('list', { name: 'Empty' })).toBeEmptyDOMElement();
});

it('marks multi-year spines with data-multi-year', () => {
  render(
    <Shelf
      spines={[
        spine('1', 4, { years: '2024' }),
        spine('2', 7, { years: '2022–24' }),
        spine('3', 5, { years: '2025–26', pressing: true }),
        spine('4', 3.5, { title: 'Muse', years: '2024–25', short: true }),
        spine('5', 3.5, {
          title: 'Cake',
          years: '2025–26',
          short: true,
          pressing: true,
        }),
      ]}
      pulled={null}
      onPull={() => {}}
      label="Multi-year test"
    />,
  );
  const [
    singleYear,
    multiYear,
    multiYearPressing,
    shortMultiYear,
    shortMultiYearPressing,
  ] = screen.getAllByRole('button');
  expect(singleYear).not.toHaveAttribute('data-multi-year');
  expect(multiYear).toHaveAttribute('data-multi-year', '');
  expect(multiYearPressing).toHaveAttribute('data-multi-year', '');
  expect(multiYearPressing).toHaveAttribute('data-pressing', '');
  expect(shortMultiYear).toHaveAttribute('data-short', '');
  expect(shortMultiYear).toHaveAttribute('data-multi-year', '');
  expect(shortMultiYear).not.toHaveAttribute('data-pressing');
  expect(shortMultiYearPressing).toHaveAttribute('data-short', '');
  expect(shortMultiYearPressing).toHaveAttribute('data-multi-year', '');
  expect(shortMultiYearPressing).toHaveAttribute('data-pressing', '');
});

it('styles the shelf from tokens and guards its motion', () => {
  const css = readFileSync('src/components/motion/shelf.css', 'utf8').replace(
    /\s+/g,
    ' ',
  );
  expect(css).toMatch(
    /--u: min\(\s*10px,\s*calc\(\(100cqi - 2 \* var\(--shelf-pad\)\) \/ var\(--shelf-units, 1\)\)\s*\)/,
  );
  expect(css).toMatch(
    /font-size: max\( 13px, min\( calc\(var\(--u\) \* var\(--units\) \* 0\.6\), calc\(var\(--room\) \/ \(var\(--len, 10\) \* 0\.65\)\), 28px \) \);/,
  );
  expect(css).toContain('@container kit-shelf (max-width: 600px)');
  expect(css).toContain(
    "[data-moment='play'] .kit-shelf-spine { animation: kit-shelf-in",
  );
});

it('wraps a long single-word name down the spine instead of clipping it', () => {
  const css = readFileSync('src/components/motion/shelf.css', 'utf8').replace(
    /\s+/g,
    ' ',
  );
  const name = css.match(/ \.kit-shelf-name \{([^}]*)\}/)![1];
  expect(name).toContain('overflow-wrap: anywhere;');
  expect(name).toContain('--room: 132px;');
  expect(css).toContain(
    '.kit-shelf-spine[data-multi-year] .kit-shelf-name { --room: 118px; }',
  );
  expect(css).toContain(
    '.kit-shelf-spine[data-pressing] .kit-shelf-name { --room: 121px; }',
  );
  expect(css).toContain(
    '.kit-shelf-spine[data-multi-year][data-pressing] .kit-shelf-name { --room: 107px; }',
  );
  expect(css).toContain(
    '.kit-shelf-spine[data-short] .kit-shelf-name { --room: 64px; }',
  );
  expect(css).toContain(
    '.kit-shelf-spine[data-short][data-multi-year] .kit-shelf-name { --room: 39px; }',
  );
  expect(css).toContain(
    '.kit-shelf-spine[data-short][data-pressing] .kit-shelf-name { --room: 53px; }',
  );
  expect(css).toContain(
    '.kit-shelf-spine[data-short][data-multi-year][data-pressing] .kit-shelf-name { --room: 28px; }',
  );
  expect(css).not.toMatch(/--room-(years|pressing)/);
  // The pressing bar sits in flow between the name and the years.
  const bar = css.match(
    / \.kit-shelf-spine\[data-pressing\]::after \{([^}]*)\}/,
  )![1];
  expect(bar).not.toContain('position: absolute');
  expect(bar).toContain('order: 1;');
});
