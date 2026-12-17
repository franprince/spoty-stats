import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { TapeDeck } from '../../src/components/motion/TapeDeck';
import {
  scrollDeckIntoView,
  TapeDeckTransport,
  TapeYearScrub,
  type TapeYearMarker,
} from '../../src/components/motion/TapeDeckTransport';
import { TapeSpine } from '../../src/components/motion/TapeSpine';
import { renderKitStyles } from './fixtures/kit-styles';
import { leaveView, stubObserver } from './fixtures/observer';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('TapeDeck draws a counter, a labelled cassette, reels and a level', () => {
  const io = stubObserver();
  const { container } = render(
    <TapeDeck
      title="2016"
      subtitle="Saturday · Pearl Jam"
      picture={<span>P</span>}
      color="var(--identity-4)"
      counter="2016"
      reels="rewind"
      progress={0.25}
      level={0.4}
    />,
  );
  const root = container.firstElementChild as HTMLElement;
  const v = (name: string) => root.style.getPropertyValue(name);
  expect(root).toHaveClass('kit-deck');
  // The drawn parts are hidden one by one, so slot content stays read.
  expect(root).not.toHaveAttribute('aria-hidden');
  expect(root).toHaveAttribute('data-reels', 'rewind');
  expect(root).not.toHaveAttribute('data-blank');
  expect([
    v('--deck-left'),
    v('--deck-right'),
    v('--deck-level'),
    v('--deck-color'),
  ]).toEqual(['0.75', '0.25', '0.4', 'var(--identity-4)']);
  expect(root.querySelector('.kit-deck-counter .kit-odo')).toHaveAttribute(
    'data-roll',
  );
  expect(root.querySelector('.kit-deck-counter')).toHaveTextContent('2016');
  expect(root.querySelector('.kit-deck-photo')).toHaveTextContent('P');
  expect(root.querySelector('.kit-deck-title')).toHaveTextContent('2016');
  expect(root.querySelector('.kit-deck-subtitle')).toHaveTextContent(
    'Saturday · Pearl Jam',
  );
  expect(root.querySelectorAll('.kit-deck-reel > .kit-deck-hub')).toHaveLength(
    2,
  );
  expect(
    root.querySelector('.kit-deck-meter > .kit-deck-needle'),
  ).not.toBeNull();
  expect(root.querySelectorAll('*:not(span)')).toHaveLength(0);
  expect(io.observe).toHaveBeenCalledWith(root);
  leaveView(io, root);
  expect(root).toHaveAttribute('data-offscreen');
});

it("TapeDeck keeps a blank tape's slots and clamps its numbers", () => {
  const io = stubObserver();
  const { container } = render(
    <TapeDeck
      title="2019"
      subtitle="No records on this date"
      color="var(--identity-1)"
      blank
      progress={NaN}
      level={2}
    />,
  );
  const root = container.firstElementChild as HTMLElement;
  expect(root).toHaveAttribute('data-blank');
  expect(root).toHaveAttribute('data-reels', 'still');
  expect(root.style.getPropertyValue('--deck-color')).toBe('');
  expect(root.querySelector('.kit-deck-photo')).toBeEmptyDOMElement();
  expect(root.querySelector('.kit-deck-stripe')).not.toBeNull();
  expect(root.style.getPropertyValue('--deck-right')).toBe('0');
  expect(root.style.getPropertyValue('--deck-level')).toBe('1');
  expect(root.querySelector('.kit-deck-counter')).toBeNull();
  // Nothing for the header or the controls row: neither is drawn.
  expect(root.querySelector('.kit-deck-head')).toBeNull();
  expect(root.querySelector('.kit-deck-meter')).not.toBeNull();
  expect(io.instances).toBe(0);
  const { container: bare } = render(<TapeDeck title="Import" reels="wind" />);
  expect(bare.querySelector('.kit-deck-meter')).toBeNull();
  expect(bare.querySelector('.kit-deck-head')).toBeNull();
  expect(bare.querySelector('.kit-deck-controls')).toBeNull();
  expect(
    (bare.firstElementChild as HTMLElement).style.getPropertyValue(
      '--deck-turn',
    ),
  ).toBe('');
  expect(
    (bare.firstElementChild as HTMLElement).style.getPropertyValue(
      '--deck-right',
    ),
  ).toBe('0.5');
});

it("TapeDeck holds a name plate and a row of the page's controls", async () => {
  const user = userEvent.setup();
  const earlier = vi.fn();
  const { container } = render(
    <TapeDeck
      title="2016"
      counter="2016"
      level={0.5}
      plate={
        <>
          <span>Time machine</span>
          <span>19 November, every year</span>
        </>
      }
    >
      <span role="group" aria-label="Transport">
        <button type="button" onClick={earlier}>
          Earlier
        </button>
        <button type="button">Later</button>
      </span>
    </TapeDeck>,
  );
  const root = container.firstElementChild as HTMLElement;
  // Header (plate opposite the counter), cassette, then the controls row
  // with the meter first: the order they are seen and tabbed in.
  expect([...root.children].map((el) => el.className)).toEqual([
    'kit-deck-head',
    'kit-deck-cassette',
    'kit-deck-controls',
  ]);
  const head = root.querySelector('.kit-deck-head')!;
  expect([...head.children].map((el) => el.className)).toEqual([
    'kit-deck-plate',
    'kit-deck-counter',
  ]);
  expect(head.querySelector('.kit-deck-plate')).toHaveTextContent(
    'Time machine19 November, every year',
  );
  expect(head.querySelector('.kit-deck-plate')).not.toHaveAttribute(
    'aria-hidden',
  );
  const controls = root.querySelector('.kit-deck-controls')!;
  expect(controls.firstElementChild).toHaveClass('kit-deck-meter');
  // The slots are read and operable; the drawn parts stay hidden.
  expect(screen.getByText('Time machine').closest('[aria-hidden]')).toBeNull();
  expect(screen.getByRole('group', { name: 'Transport' })).toBe(
    controls.lastElementChild,
  );
  await user.click(screen.getByRole('button', { name: 'Earlier' }));
  expect(earlier).toHaveBeenCalledTimes(1);
  expect(screen.getAllByRole('button')).toHaveLength(2);
  for (const part of [
    '.kit-deck-counter',
    '.kit-deck-cassette',
    '.kit-deck-meter',
  ])
    expect(root.querySelector(part)).toHaveAttribute('aria-hidden', 'true');

  // Controls without a level: the row holds only the page's.
  const { container: keys } = render(
    <TapeDeck title="Import">
      <button type="button">Stop</button>
    </TapeDeck>,
  );
  const row = keys.querySelector('.kit-deck-controls')!;
  expect(row.children).toHaveLength(1);
  expect(row.firstElementChild).toHaveTextContent('Stop');
  expect(keys.querySelector('.kit-deck-head')).toBeNull();
});

it('TapeDeck plays at its own turn and fills its host', () => {
  const { container } = render(
    <TapeDeck title="On repeat" reels="play" turn="1800ms" />,
  );
  expect(
    (container.firstElementChild as HTMLElement).style.getPropertyValue(
      '--deck-turn',
    ),
  ).toBe('1800ms');
  const css = readFileSync('src/components/motion/tape-deck.css', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ');
  const deck = css.match(/(?:^| )\.kit-deck \{([^}]*)\}/)?.[1] ?? '';
  // 2400ms unless the page sets a turn; winding keeps its own pace.
  expect(deck).toContain('--deck-turn: 2400ms;');
  // A size container, so its insides scale with it; it fills its host's
  // width rather than shrinking to its contained (zero) content, and never
  // goes under the cassette's smallest size in a shrink-to-fit host.
  expect(deck).toContain('container-type: inline-size;');
  expect(deck).toContain('width: 100%;');
  expect(deck).toMatch(/min-width: 180px;/);
  expect(css).toContain(
    '.kit-deck-cassette { container-type: inline-size; position: relative; display: block; width: 100%; max-width: 470px;',
  );
});

it('winds both ways at the same speed and stops when still', () => {
  renderKitStyles('tape-deck');
  const { container, rerender } = render(<TapeDeck title="Mix" reels="play" />);
  const hub = () => getComputedStyle(container.querySelector('.kit-deck-hub')!);
  expect(hub().animation).toMatch(
    /kit-deck-turn .*var\(--deck-turn\).*infinite/,
  );
  rerender(<TapeDeck title="Mix" reels="wind" />);
  const winding = hub().animation;
  expect(winding).toMatch(/kit-deck-turn .*480ms.*infinite/);
  expect(hub().animationDirection).not.toBe('reverse');
  rerender(<TapeDeck title="Mix" reels="rewind" />);
  expect(hub().animation).toBe(winding);
  expect(hub().animationDirection).toBe('reverse');
  rerender(<TapeDeck title="Mix" />);
  expect(hub().animation).toBe('');
});

it('wraps long names and respects reduced motion', () => {
  const css = readFileSync(
    'src/components/motion/tape-deck.css',
    'utf8',
  ).replace(/\s+/g, ' ');
  expect(css).toMatch(/\.kit-deck-subtitle \{[^}]*-webkit-line-clamp: 2;/);
  expect(css).toMatch(/\.kit-deck-subtitle \{[^}]*overflow-wrap: anywhere;/);
  // As specific as the turning rules ([data-reels='…']) and after them, so the OS setting stops the hubs too.
  expect(css).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.kit-deck\[data-reels\] \.kit-deck-hub \{ animation: none; \}/,
  );
  expect(
    css.indexOf('@media (prefers-reduced-motion: reduce)'),
  ).toBeGreaterThan(
    css.lastIndexOf(".kit-deck[data-reels='rewind'] .kit-deck-hub {"),
  );
  expect(css).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.kit-deck-pack, \.kit-deck-needle \{ transition: none; \}/,
  );
});

it('TapeSpine labels a tape and is read inside a button', () => {
  render(
    <button type="button" aria-current="true">
      <TapeSpine
        title="2016"
        sub="Saturday, 10 years ago"
        color="var(--identity-3)"
        current
        index={2}
      >
        97 listens
      </TapeSpine>
    </button>,
  );
  const button = screen.getByRole('button', {
    name: '2016 Saturday, 10 years ago 97 listens',
  });
  const spine = button.firstElementChild as HTMLElement;
  expect(spine).toHaveClass('kit-spine');
  expect(spine).toHaveAttribute('data-current');
  expect(spine).not.toHaveAttribute('aria-hidden');
  expect(spine.style.getPropertyValue('--spine-color')).toBe(
    'var(--identity-3)',
  );
  expect(spine.style.getPropertyValue('--i')).toBe('2');
  expect(spine.querySelector('.kit-spine-stripe')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  expect(spine.querySelector('.kit-spine-body')).toHaveTextContent(
    '97 listens',
  );
  expect(spine.querySelectorAll('*:not(span)')).toHaveLength(0);
});

it('TapeSpine marks blanks, keeps long names whole, and 300 spines observe nothing', () => {
  const io = stubObserver();
  const long =
    'ずっと真夜中でいいのに。と植田真梨恵とハンバート ハンバートの夜';
  render(
    <ol>
      {Array.from({ length: 300 }, (_, i) => (
        <li key={i}>
          <TapeSpine
            title={i === 0 ? long : String(2000 + i)}
            blank={i === 1}
            color={i === 1 ? 'var(--identity-1)' : undefined}
            index={i}
          />
        </li>
      ))}
    </ol>,
  );
  const spines = [...document.querySelectorAll('.kit-spine')] as HTMLElement[];
  expect(spines).toHaveLength(300);
  expect(spines[0].querySelector('.kit-spine-title')).toHaveTextContent(long);
  expect(spines[1]).toHaveAttribute('data-blank');
  expect(spines[1].style.getPropertyValue('--spine-color')).toBe('');
  expect(spines[299].style.getPropertyValue('--i')).toBe('299');
  expect(io.instances).toBe(0);
  const css = readFileSync('src/components/motion/tape-spine.css', 'utf8');
  expect(css).toMatch(/\.kit-spine-title \{[^}]*overflow-wrap: anywhere;/);
  expect(css).toMatch(/\.kit-spine-title \{[^}]*-webkit-line-clamp: 2;/);
  expect(css).toMatch(
    /\.kit-spine\[data-blank\] \.kit-spine-stripe \{[^}]*repeating-linear-gradient/,
  );
});

it("TapeSpine draws 02's tower: a large year, a side and a level", () => {
  render(
    <button type="button">
      <TapeSpine
        title="2016"
        sub="Saturday, 10 years ago"
        color="var(--identity-3)"
        size="large"
        level={0.42}
        side={<span>97 listens</span>}
      >
        Pearl Jam
      </TapeSpine>
    </button>,
  );
  // Read in order: title, sub, body, side.
  const button = screen.getByRole('button', {
    name: '2016 Saturday, 10 years ago Pearl Jam 97 listens',
  });
  const spine = button.firstElementChild as HTMLElement;
  expect(spine).toHaveAttribute('data-size', 'large');
  expect(spine.querySelector('.kit-spine-side')).toHaveTextContent(
    '97 listens',
  );
  const level = spine.querySelector('.kit-spine-level') as HTMLElement;
  expect(level).toHaveAttribute('aria-hidden', 'true');
  expect(level.style.getPropertyValue('--level')).toBe('0.42');
  expect(spine.querySelectorAll('*:not(span)')).toHaveLength(0);

  // Small by default; no side, no level: neither is drawn.
  const { container } = render(<TapeSpine title="2019" level={7} />);
  const small = container.firstElementChild as HTMLElement;
  expect(small).not.toHaveAttribute('data-size');
  expect(small.querySelector('.kit-spine-side')).toBeNull();
  expect(
    (
      small.querySelector('.kit-spine-level') as HTMLElement
    ).style.getPropertyValue('--level'),
  ).toBe('1');
  const { container: none } = render(<TapeSpine title="2018" />);
  expect(none.querySelector('.kit-spine-level')).toBeNull();

  const css = readFileSync('src/components/motion/tape-spine.css', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ');
  expect(css).toMatch(
    /\.kit-spine\[data-size='large'\] \.kit-spine-title \{[^}]*font-size: 28px; font-weight: 800;/,
  );
  expect(css).toMatch(
    /\.kit-spine-level \{[^}]*bottom: 0;[^}]*width: calc\(\(100% - 10px\) \* var\(--level\)\);/,
  );
  expect(css).toContain(
    ".kit-spine[data-size='large'] { min-height: 68px; padding: 10px 14px 12px 26px; }",
  );
  expect(css).toContain(
    ".kit-spine[data-size='large'] .kit-spine-label { flex: 0 0 148px; }",
  );
  // From 361px of content the body sits beside the label, names from its
  // start; under that it takes the next line (with room for the side).
  expect(css).toContain(
    ".kit-spine[data-size='large'] .kit-spine-body { flex: 1 1 0; min-width: min(calc(100% - 163px), calc((361px - 100%) * 999)); text-align: start; }",
  );
  expect(css).toMatch(
    /\.kit-spine-body \{ flex: 0 1 auto; min-width: min\(100%, calc\(\(361px - 100%\) \* 999\)\);/,
  );
  expect(css).toMatch(/\.kit-spine-side \{[^}]*margin-left: auto;/);
});

it('TapeSpine sizes to its content, so a plain button host keeps it whole', () => {
  // A size container has no width of its own content, so in a shrink-to-fit
  // host (a default button) it folds to its padding. The spine wraps by
  // flex instead.
  const css = readFileSync('src/components/motion/tape-spine.css', 'utf8');
  expect(css).not.toMatch(/container-type|@container/);
  expect(css).toMatch(/\.kit-spine \{[^}]*flex-wrap: wrap;/);
  // Its own z-index (an overlaid load button, names over it) stays inside.
  expect(css).toMatch(/\.kit-spine \{[^}]*isolation: isolate;/);
});

it('TapeSpine holds name buttons under an overlaid load button', async () => {
  const user = userEvent.setup();
  const load = vi.fn();
  const open = vi.fn();
  render(
    <ol>
      <li>
        <TapeSpine
          title="2016"
          sub="Saturday, 10 years ago"
          size="large"
          current
          side={<span>In the deck</span>}
        >
          <button type="button" aria-current="true" onClick={load}>
            Load 2016 into the deck
          </button>
          <button type="button" onClick={() => open('Pearl Jam')}>
            Pearl Jam
          </button>
        </TapeSpine>
      </li>
    </ol>,
  );
  // The spine is in no button: each name is its own, beside the load button.
  await user.click(screen.getByRole('button', { name: 'Pearl Jam' }));
  expect(open).toHaveBeenCalledWith('Pearl Jam');
  expect(load).not.toHaveBeenCalled();
  await user.click(
    screen.getByRole('button', { name: 'Load 2016 into the deck' }),
  );
  expect(load).toHaveBeenCalledTimes(1);
  expect(
    screen.getByRole('button', { name: 'Load 2016 into the deck' }),
  ).toHaveAttribute('aria-current', 'true');
  expect(screen.getByRole('listitem')).toHaveTextContent(/^2016/);
});

it('TapeSpine slides in from the left, so a rack needs no clip', () => {
  const css = readFileSync('src/components/motion/tape-spine.css', 'utf8');
  expect(css).toMatch(
    /@keyframes kit-spine-in \{\s*from \{\s*opacity: 0;\s*translate: -24px 0;/,
  );
});

it("TapeDeck draws a blank tape's rules in the label's ink, in both themes", () => {
  const css = readFileSync('src/components/motion/tape-deck.css', 'utf8');
  // The label is paper in both themes, so the theme's --line can vanish on it.
  expect(css).not.toContain('var(--line)');
  const rule = (selector: string) =>
    css.match(
      new RegExp(`\\n\\s*${selector.replace(/[.[\]]/g, '\\$&')} \\{([^}]*)\\}`),
    )?.[1] ?? '';
  expect(rule('.kit-deck-label')).toMatch(
    /--deck-rule: color-mix\(\s*in srgb,\s*var\(--object-paper-ink\) \d+%,\s*var\(--object-paper\)\s*\);/,
  );
  expect(rule('.kit-deck-stripe')).toContain(
    'background: var(--deck-color, var(--deck-rule));',
  );
  expect(rule('.kit-deck[data-blank] .kit-deck-stripe')).toContain(
    'var(--deck-rule) 0 6px',
  );
  expect(rule('.kit-deck[data-blank] .kit-deck-photo')).toContain(
    'border: 1.5px dashed var(--deck-rule);',
  );
});

it('TapeDeckTransport hands focus to the opposite key at boundaries and renders extra keys', async () => {
  const user = userEvent.setup();
  const extraClick = vi.fn();
  function Harness() {
    const [index, setIndex] = useState(1);
    return (
      <TapeDeckTransport
        disableEarlier={index <= 0}
        disableLater={index >= 2}
        onEarlier={() => setIndex((i) => Math.max(0, i - 1))}
        onLater={() => setIndex((i) => Math.min(2, i + 1))}
      >
        <button type="button" className="kit-deck-key" onClick={extraClick}>
          Rewind from today
        </button>
      </TapeDeckTransport>
    );
  }
  render(<Harness />);
  const group = screen.getByRole('group', { name: 'Transport' });
  const earlier = screen.getByRole('button', { name: 'Earlier' });
  const later = screen.getByRole('button', { name: 'Later' });
  const extra = screen.getByRole('button', { name: 'Rewind from today' });
  expect(group).toContainElement(earlier);
  expect(group).toContainElement(later);
  expect(group).toContainElement(extra);

  await user.click(extra);
  expect(extraClick).toHaveBeenCalledTimes(1);

  // Stepping onto the earliest boundary disables Earlier and moves focus to Later.
  await user.click(earlier);
  expect(earlier).toBeDisabled();
  expect(later).toHaveFocus();

  // Stepping to the middle leaves focus on Later.
  await user.click(later);
  expect(earlier).toBeEnabled();
  expect(later).toBeEnabled();
  expect(later).toHaveFocus();

  // Stepping onto the latest boundary disables Later and moves focus to Earlier.
  await user.click(later);
  expect(later).toBeDisabled();
  expect(earlier).toHaveFocus();
});

it('TapeYearScrub renders all four dot states oldest-first and picks years', () => {
  const items: TapeYearMarker[] = [
    { year: 2025, state: 'recorded' },
    { year: 2024, state: 'blank' },
    { year: 2023, state: 'unread' },
    { year: 2022, state: 'off' },
  ];
  const onPick = vi.fn();
  const { container, rerender } = render(
    <TapeYearScrub
      items={items}
      year={2024}
      valueText="2024: no records"
      onPick={onPick}
    />,
  );
  const slider = screen.getByRole('slider', { name: 'Wind to a year' });
  expect(slider).toHaveAttribute('min', '0');
  expect(slider).toHaveAttribute('max', '3');
  expect(slider).toHaveValue('2');
  expect(slider).toHaveAttribute('aria-valuetext', '2024: no records');
  expect(slider).toBeEnabled();

  expect(
    [...container.querySelectorAll('.kit-deck-scrub-dots > span')].map((dot) =>
      dot.getAttribute('data-state'),
    ),
  ).toEqual(['off', 'unread', 'blank', 'recorded']);
  expect(
    [...container.querySelectorAll('.kit-deck-scrub-ends > span')].map(
      (el) => el.textContent,
    ),
  ).toEqual(['2022', '2025']);

  fireEvent.change(slider, { target: { value: '0' } });
  expect(onPick).toHaveBeenCalledWith(2022);
  fireEvent.change(slider, { target: { value: '3' } });
  expect(onPick).toHaveBeenCalledWith(2025);

  rerender(
    <TapeYearScrub
      items={[{ year: 2025, state: 'recorded' }]}
      year={2025}
      valueText="2025: 1 recorded day"
      onPick={onPick}
    />,
  );
  expect(screen.getByRole('slider', { name: 'Wind to a year' })).toBeDisabled();
});

it('scrollDeckIntoView scrolls only when outside the top half and respects reducedMotion', () => {
  const scrollIntoView = vi.fn();
  const el = document.createElement('div');
  el.scrollIntoView = scrollIntoView;
  let top = 100;
  vi.spyOn(el, 'getBoundingClientRect').mockImplementation(
    () => ({ top }) as DOMRect,
  );
  vi.stubGlobal('innerHeight', 800);

  // Inside the top half (0 <= 100 <= 400): does not scroll.
  scrollDeckIntoView(el, false);
  expect(scrollIntoView).not.toHaveBeenCalled();

  // Above the viewport (top < 0): smooth scroll when motion is allowed.
  top = -200;
  scrollDeckIntoView(el, false);
  expect(scrollIntoView).toHaveBeenLastCalledWith({
    behavior: 'smooth',
    block: 'start',
  });

  // Below the top half (top > 400): auto scroll when reduced motion is enabled.
  top = 500;
  scrollDeckIntoView(el, true);
  expect(scrollIntoView).toHaveBeenLastCalledWith({
    behavior: 'auto',
    block: 'start',
  });

  // Null element is a safe no-op.
  scrollDeckIntoView(null, false);
  expect(scrollIntoView).toHaveBeenCalledTimes(2);
});
