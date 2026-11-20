# Home v2 (Now Playing, to mockup 01) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild Home's top as the approved mockup 01 "Now playing" deck. It is one tile with:

- the leader, the transport, the waveform, the clock and the goal
- the mockup's composition, proportions, hierarchy and effects

Everything else below the tile stays as phase 1 built it.

**Architecture:**

- `Home` renders one region, `.home-view`. It holds a stable `NowPlayingDeck` tile, followed by the summary's or the month's content below it.
- Only the content below the tile swaps when a month is chosen. The deck, and the `Waveform` inside it, stay mounted.
  - That is why phase 1's R1 (waveform above the deck) no longer applies.
- The `Waveform` kit part gains these as props, so other pages can use them:
  - a `mirrored` look
  - a goal flag past the last bar
  - a playhead tag
  - band details
  - a live bar
- The next marks, the pace and the deck's words are pure helpers in `.ts` files. They are computed from `/api/home-timeline` and `MILESTONE_RULES`. There is no new request.

**Tech Stack:** React 19, Vite 7, plain CSS, TypeScript 5.9, and Vitest 4 with Testing Library and user-event (jsdom).

**Spec:**

- `specs/2026-11-19-site-motion/spec.md`, the style contract, is binding.
- `specs/2026-11-19-site-motion/reference/01-now-playing.html` and `.md` are the **visual target** for Home. Read the HTML's CSS (lines 99–280 and 378–425) and its markup (lines 453–511) before Task 3.
- `specs/2026-11-19-site-motion/phase-1-notes.md`: R1 and R2 are reversed here.

## Global Constraints

**Every commit**

- Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. It never has a "Generated with Claude Code" line.
- Before each commit, these must pass:
  - `bun run lint`
  - `npx tsc -b`
  - `bun run format:check` (`bun run format` fixes it)
  - `npx vitest run`
- Never use bare `git stash`: the stash stack is shared across worktrees. Use a WIP commit instead.

**Tests**

- UI tests drive interactions with `@testing-library/user-event`. `fireEvent` is only for image errors and range inputs.

**Figures and copy**

- Every figure comes from `/api/home-timeline`. None is copied from the mockup.
- Home never requests `/api/milestones`. The existing test "has no On this day or Milestones panel and never asks for them" must keep passing.
- An artist is one colour everywhere: `identityColor(key)`.
- The goal flag, the gap and the pace show only over All history, and only when `summary.events > 0`.
- The summary's own words never say "month". The scrubber (the waveform, its clock and its key) is about months, so it is exempt.

**Layout and type**

- No text under 13px.
  - Write `font-size` as a longhand.
  - A `clamp()` minimum is at least 13px.
- Figures are display weight 400. Headings and the leader's name are 800.
- At 375px wide, nothing scrolls sideways.
- Both themes. Dark is `:root[data-theme='dark']` and is the default; light is `:root[data-theme='light']`.

**Reduced motion**

- Reduced motion means `prefers-reduced-motion: reduce` and `<html data-reduce-motion>`.
- In kit CSS, every rule in a reduced-motion block is repeated verbatim under `:root[data-reduce-motion] `. `style-contract.test.ts` enforces this.
- A guard is at least as specific as the rule it stops, and comes after it.
- `motion.css` already stops every animation inside a `[data-moment]` root, and `.home` is one. Transitions are not stopped, so each new transition needs its own guard and mirror.

**Kit conventions**

- Classes are `kit-*`, with one CSS file per part.
- Decorative parts are `aria-hidden="true"`, and the page says the same thing in words.
- Entrances run only under `[data-moment='play']`.
  - Each one's duration plus delay is at most 2000ms (`MOMENT_MS`).
  - Staggers are `min(var(--i) * Nms, 800ms)`.
- Loops pause under `[data-offscreen]`, through `useInView`, and a part observes only while it loops. They also pause under the new `[data-paused]`.
- Tokens only in kit CSS and in the `OWNED` files of `style-contract.test.ts`:
  - no hex, `rgb()` or `hsl()`
  - no literal `border-radius` of 8px or more
- `.tsx` files export only components, types and primitive constants. Functions go in `.ts` files.
- No kit file imports from `../home/`, `../moments/` or `src/dev/`.

**Home and the kit**

- Home never names `.kit-wave*` or `.kit-replay` in its CSS. It sets only the documented custom properties (`--wave-accent`, `--wave-ground`, `--wave-goal`), on its own class.

**Independence**

- Nothing here depends on kit 2's unbuilt parts: not Odometer `roll`, and not `src/dev/kit-gallery`. That gallery does not exist today.
- If it exists when Task 1 runs, Task 1 Step 7 applies.
- Kit 2's remaining tasks also edit `style-contract.test.ts`, `motion-hooks.test.tsx` and `spec.md` on this branch. This plan and kit 2 run one after the other, never in parallel.

## Review Focus

1. **A CJK or long leader name at 375px.**
   - The name wraps (`overflow-wrap: anywhere`) and never scrolls sideways.
   - A CJK name keeps letter-spacing 0. A name over 16 characters steps down a size.
   - Tested in Task 2 (`nameFit`) and Task 3 (`data-cjk`), and checked by eye in Task 4.
2. **A next mark years away (a slow pace).**
   - The flag stops at the end of its room, marked `data-beyond`, and the words still give the exact time.
   - Tested in Task 1 (`goalRoom`) and Task 3 (the fixture's 74 months).
3. **Prev or next at the end of the months.**
   - The button reads `aria-disabled="true"`, a press does nothing, and focus stays on it.
   - Tested in Task 3.
4. **An archive with no complete month, or with unknown measured time.**
   - With no complete month, there is no flag on the wave and no pace in the words.
   - With unknown measured time, there is no hours clause.
   - Tested in Task 2.
5. **Pause or reduced motion changed while the moment plays.**
   - Pause freezes the entrances until the moment ends at 2s, then everything rests in its final state.
   - Under reduced motion, Pause and Replay are hidden.
   - Tested in Task 3 for reduced motion, and checked by eye in Task 4.

## Rulings (each needs the controller's yes; recommendation first)

- **H1 Pace window.** Pace is the average counted listens of the **latest 12 complete months with listening** (`events > 0 && !partial`), or fewer if the archive has fewer.
  - The brief says "last 12 listened months". The mockup uses complete months.
  - A partial last month would understate the pace.
  - Cost if wrong: one filter in `homeGoal`.
- **H2 Gold goal.** The flag and the gap use `--tier-gold`, as the brief and mockup do.
  - The spec says listens goals are `--accent` → `--peach`. Task 3 amends the spec for Home's next mark only.
  - Cost if wrong: one custom property (`--wave-goal`) and one colour.
- **H3 Back in the transport.** "Back to <selection>" moves into the deck's transport row, shown only in month view, as in the mockup.
  - The brief's transport list leaves it out.
  - Play as story and Save card stay below the tile, as the brief says.
- **H4 Figure weights.** The mockup's figure weights (350 and 650) become 400, as the contract requires. Labels at 650 become 600.
- **H5 Active days leave Home.** The deck shows only the mockup's figures.
  - The old totals line ("N counted listens · H measured hours · D active days") goes.
  - The clock carries the listens and hours.
- **H6 R1 and R2 are reversed.**
  - The waveform lives inside the deck, under the leader.
  - The goal returns, computed client-side.
  - Task 3 records this in `spec.md` and `phase-1-notes.md`.
- **H7 Not built from 01.** These keep phase 1's behaviour:
  - Up next does not cue the deck. It keeps opening details.
  - The records do not become a turntable shelf. Kit 2's `Turntable` is not used here.
  - There is no hover line or hover readout. The tag follows the selection instead.
  - There is no toast.

## Mockup → app substitutions

| Mockup                                                      | App                                                                                                                                                                                                 |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.deck` radius 28px (22px on phones)                        | `var(--poster-radius-panel)`                                                                                                                                                                        |
| `.readout` radius 10px                                      | `var(--poster-radius-control)`                                                                                                                                                                      |
| bar radius 2px (1px on phones), band rule radius 2px        | literal 2px / 1px (under 8px); the band rule keeps square ends                                                                                                                                      |
| `--amb` (artwork-tinted)                                    | `--deck-color`, `@property`-registered, = `var(--home-accent)` = the leader's `identityColor`                                                                                                       |
| `--amb-wash` 34% / 16%, `--amb-art` .5 / .2, `--glow` 1 / 0 | `--deck-wash`, `--deck-art`, `--deck-glow` on `.home-deck`; `--wave-glow` on `.kit-wave`; light values under `:root[data-theme='light']`                                                            |
| `--gold`                                                    | `var(--tier-gold)` (H2)                                                                                                                                                                             |
| `.play` ink `#111` / `#fff`                                 | `var(--on-accent)`                                                                                                                                                                                  |
| `.disc-ico` `rgb(0 0 0 / 18%)` / `rgb(255 255 255 / 20%)`   | `color-mix(in srgb, var(--on-accent) 18%, transparent)`                                                                                                                                             |
| `.art` second shadow `rgb(0 0 0 / 50%)`                     | dropped; the identity-tinted shadow stays                                                                                                                                                           |
| weights 350 (share), 650 (side figures, pill, labels)       | 400 for figures, 600 for labels and the pill (H4)                                                                                                                                                   |
| `.eq` (four bars, 18×16)                                    | the kit `Equalizer share={1} bars={4}` in an 18×16 box                                                                                                                                              |
| `.odo` (hand-rolled odometer)                               | the kit `Odometer`                                                                                                                                                                                  |
| 5.4s rAF sweep with `finishSweep`                           | the page moment, pure CSS, each entrance ≤ 2000ms. Bars rise, the playhead and tag sweep, the odometers roll, the goal track draws, the flag and gap fade in, the glow blooms, the playhead ripples |
| `--amb` 900ms colour transition                             | `transition: --deck-color 900ms ease`, guarded                                                                                                                                                      |
| art `drop` 420ms / `lift` 300ms on swap                     | `drop` only, on a leader change after first paint (never on page open)                                                                                                                              |
| `.amb img` blurred artwork copy                             | kept: an `aria-hidden` `<img alt="">` with `loading="lazy"` and `sizes="auto, 640px"`                                                                                                               |
| breakpoints 860px / 600px                                   | the same, for the deck and the mirrored wave                                                                                                                                                        |
| `SLOTS = N + 5` (hard-coded)                                | `goalRoom()`: room sized to the goal, capped (Task 1)                                                                                                                                               |
| hover line, hover readout, toast, Up next cueing, turntable | not built (H7)                                                                                                                                                                                      |

## File structure

**Task 1: the kit**

- Modify `src/components/motion/`:
  - `Waveform.tsx`
  - `wave-geometry.ts`
  - `waveform.css`
  - `MomentReplay.tsx`
  - `motion.css`
- Tests:
  - `tests/ui/waveform.test.tsx`
  - `tests/ui/motion-hooks.test.tsx`
  - `tests/ui/style-contract.test.ts`

**Task 2: the helpers**

- Create:
  - `src/components/home/deck-goal.ts`
  - `src/components/home/deck-copy.ts`
  - `tests/ui/home-deck.test.ts`
- Modify:
  - `src/components/home/format.ts`
  - `src/components/home/month-wave.ts`
  - `tests/ui/home-wave.test.ts`

**Task 3: the deck tile on Home**

- Create:
  - `src/components/home/NowPlayingDeck.tsx`
  - `src/components/home/deck.css`
  - `src/components/home/EntityDialog.tsx`
  - `src/components/home/entity-detail.ts`
- Modify:
  - `src/components/home/`: `Home.tsx`, `MonthScrubber.tsx`, `LeaderDetail.tsx`, `MonthDetail.tsx`, `home.css`
  - `specs/2026-11-19-site-motion/`: `spec.md`, `phase-1-notes.md`
- Tests:
  - `tests/ui/home.test.tsx`
  - `tests/ui/gallery.test.tsx`
  - `tests/ui/style-contract.test.ts`
  - `tests/ui/home-names.test.tsx` and `tests/ui/home-names-chunk.test.tsx`: one assertion each

---

### Task 1: Waveform variants, a styled replay, and a pause attribute in the kit

**Files:** as listed above.

**Interfaces:**

- Consumes: nothing new.
- Produces, in `Waveform.tsx`:

```ts
export type WaveBar = {
  /* …unchanged fields… */
  /** The bar of the latest listen: it breathes, a loop that pauses off-screen, under [data-paused] and under reduced motion. */
  live?: boolean;
};
export type WaveBand = {
  /* …unchanged fields… */
  /** Said after the name when both fit, such as ", 31 months in a row". */
  detail?: string;
};
/**
 * A mark past the last bar: a dotted track from `from` to a dashed flag at
 * `at`, labelled. Positions count bars from the left edge (bar i spans i to
 * i + 1). Decorative: the page says the same in words.
 */
export type WaveGoal = { from: number; at: number; label: string };
/** Text over the playhead: `title` in bold, then `text`, with a swatch when `color` is set. Real text, read before the bars. */
export type WaveTag = { title: string; text?: string; color?: string };
// Waveform gains: look?: 'bars' | 'mirrored' (default 'bars'), goal?: WaveGoal, tag?: WaveTag
```

- Produces, in `wave-geometry.ts`:
  - `goalRoom(count: number, at: number): { room: number; at: number; beyond: boolean }`
- Produces, in `MomentReplay.tsx`:
  - `MomentReplay({ moment, label = 'Replay', className }: { moment: Moment; label?: string; className?: string })`
  - The button's class is `kit-replay` plus `className`.
- Produces, in `motion.css`:
  - `[data-paused]` pauses every animation in its subtree, as `[data-offscreen]` does.
- Custom properties a page may set on its own class: `--wave-accent`, `--wave-ground` and `--wave-goal`.
  - `--wave-accent` is the ripple's colour. It defaults to `var(--text)`.
  - `--wave-ground` is the ring around the knob and the selection. It defaults to `var(--surface)`.
  - `--wave-goal` is the flag's colour. It defaults to `var(--tier-gold)`.

**Baseline first:**

- [ ] **Step 0: Record the bundle baseline.** Run `npx vite build` at the commit before this task. Note the gzip sizes of:
  - `Home-*.js` and `Home-*.css`
  - the shared kit chunk that holds `Waveform` (phase 1 measured it as `Vinyl-*.js`)

  Task 4 compares against these numbers.

- [ ] **Step 1: Write the failing tests** in `tests/ui/waveform.test.tsx`.
  - Extend the `Wave` helper so that `look`, `goal` and `tag` pass through to `Waveform`.
  - Import `goalRoom`, `WaveGoal`, `WaveTag`, and `stubObserver` from `./fixtures/observer`.
  - Every existing test stays as it is.

```tsx
it('makes room for a goal past the last bar, and caps it', () => {
  expect(goalRoom(4, 5.2)).toEqual({ room: 2, at: 5.2, beyond: false });
  expect(goalRoom(4, 77.5)).toEqual({ room: 2, at: 5.5, beyond: true });
  expect(goalRoom(10, 9.5)).toEqual({ room: 1, at: 9.5, beyond: false });
  // 133 months and a mark 3.9 months past the last bar: five slots, as in 01.
  expect(goalRoom(133, 136.89)).toEqual({ room: 5, at: 136.89, beyond: false });
  expect(goalRoom(133, 160)).toEqual({ room: 6, at: 138.5, beyond: true });
  expect(goalRoom(240, 241)).toEqual({ room: 2, at: 241, beyond: false });
});

it('the mirrored look is a class on the same bars', () => {
  const { unmount } = render(<Wave />);
  expect(wave()).not.toHaveClass('is-mirrored');
  expect(wave().style.getPropertyValue('--slots')).toBe('4');
  unmount();
  render(<Wave look="mirrored" />);
  expect(wave()).toHaveClass('is-mirrored');
  expect(vars(bars(), '--h')).toEqual(['1', '0', '0.5', '0.2']);
});

it('draws a goal past the last bar, in room of its own, out of the reading order', () => {
  const { unmount } = render(
    <Wave goal={{ from: 3.4, at: 5.2, label: '150,000' }} />,
  );
  expect(wave().style.getPropertyValue('--count')).toBe('4');
  expect(wave().style.getPropertyValue('--slots')).toBe('6');
  const goal = wave().querySelector<HTMLElement>('.kit-wave-goal')!;
  expect(goal).toHaveAttribute('aria-hidden', 'true');
  expect(goal).toHaveTextContent('150,000');
  expect(goal.style.getPropertyValue('--goal-from')).toBe('3.4');
  expect(goal.style.getPropertyValue('--goal-at')).toBe('5.2');
  expect(goal).not.toHaveAttribute('data-beyond');
  expect(bars()).toHaveLength(4);
  unmount();
  render(<Wave goal={{ from: 3.5, at: 77.5, label: '1,000' }} />);
  const far = wave().querySelector<HTMLElement>('.kit-wave-goal')!;
  expect(far.style.getPropertyValue('--goal-at')).toBe('5.5');
  expect(far).toHaveAttribute('data-beyond');
});

it('with room for a goal, the pointer maps over the slots and the room picks the last bar', async () => {
  const user = userEvent.setup();
  const spy = vi.fn();
  render(<Wave onSelect={spy} goal={{ from: 3.4, at: 5.2, label: 'G' }} />);
  vi.spyOn(group(), 'getBoundingClientRect').mockReturnValue({
    left: 0,
    width: 600,
  } as DOMRect);
  // Six slots of 100px: bar C spans 200–300px, the room 400–600px.
  await user.pointer([
    { keys: '[MouseLeft>]', target: group(), coords: { clientX: 550 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(spy.mock.calls).toEqual([['d', 'pointer']]);
  await user.pointer([
    { keys: '[MouseLeft>]', target: group(), coords: { clientX: 550 } },
    { coords: { clientX: 250 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(spy.mock.calls).toEqual([
    ['d', 'pointer'],
    ['c', 'keys'],
  ]);
});

it('names the playhead in a tag that stays inside the wave', () => {
  const tagged = (selected: string | null, tag: WaveTag) => (
    <Waveform
      bars={BARS}
      selected={selected}
      label="Months"
      onSelect={vi.fn()}
      tag={tag}
    />
  );
  const { rerender } = render(
    tagged(null, { title: 'Last listen', text: 'Feb 14, 2025' }),
  );
  const tag = wave().querySelector<HTMLElement>('.kit-wave-tag')!;
  expect(wave()).toHaveClass('has-tag');
  expect(tag).not.toHaveAttribute('aria-hidden');
  expect(tag).toHaveTextContent('Last listen Feb 14, 2025');
  // Placed and anchored at the playhead's share of the width: bar D's middle is 3.5 of 4.
  expect(tag.style.getPropertyValue('--tag-at')).toBe('0.875');
  expect(tag.querySelector('.kit-wave-tag-swatch')).toBeNull();
  rerender(tagged('a', { title: 'Jan 2024', text: 'ALPHA 40%', color: 'red' }));
  expect(tag.style.getPropertyValue('--tag-at')).toBe('0.125');
  expect(tag).toHaveTextContent('Jan 2024 ALPHA 40%');
  const swatch = tag.querySelector<HTMLElement>('.kit-wave-tag-swatch')!;
  expect(swatch).toHaveAttribute('aria-hidden', 'true');
  expect(swatch.style.getPropertyValue('--tag-color')).toBe('red');
});

it('adds a band’s detail when it fits too, else keeps the name alone', () => {
  let resize: ResizeObserverCallback = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: ResizeObserverCallback) {
        resize = callback;
      }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  let barWidth = 20;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      const el = this as HTMLElement;
      // A band is as wide as its bars; its text is 8px a character.
      const width = el.classList.contains('kit-wave-band')
        ? Number(el.style.getPropertyValue('--span')) * barWidth
        : el.closest('.kit-wave-band')
          ? (el.textContent ?? '').length * 8
          : 0;
      return { left: 0, width } as DOMRect;
    },
  );
  const many = Array.from({ length: 12 }, (_, i) => ({
    key: String(i),
    value: 1,
    label: `Bar ${i}`,
  }));
  render(
    <Wave
      bars={many}
      bands={[
        {
          start: 0,
          span: 3,
          color: 'red',
          label: 'ALPHA',
          detail: ', 3 in a row',
        },
        {
          start: 3,
          span: 9,
          color: 'blue',
          label: 'BETA',
          detail: ', 9 in a row',
        },
      ]}
    />,
  );
  const all = [...wave().querySelectorAll('.kit-wave-band')];
  const fit = () =>
    all.map((band) =>
      band.hasAttribute('data-bare')
        ? 'bare'
        : band.hasAttribute('data-short')
          ? 'name'
          : 'all',
    );
  // "ALPHA, 3 in a row" is 136px, or 40px without its detail, in 60px. BETA's 128px fits 180px.
  expect(fit()).toEqual(['name', 'all']);
  expect(all.map((band) => band.textContent)).toEqual([
    'ALPHA, 3 in a row',
    'BETA, 9 in a row',
  ]);
  expect(all.map((band) => band.getAttribute('title'))).toEqual([
    'ALPHA, 3 in a row',
    'BETA, 9 in a row',
  ]);
  barWidth = 10;
  act(() => resize([], {} as ResizeObserver));
  expect(fit()).toEqual(['bare', 'name']);
  barWidth = 60;
  act(() => resize([], {} as ResizeObserver));
  expect(fit()).toEqual(['all', 'all']);
});

it('a live bar breathes, and the wave watches the screen only while one does', () => {
  const io = stubObserver();
  const { unmount } = render(<Wave />);
  expect(io.observe).not.toHaveBeenCalled();
  unmount();
  render(
    <Wave
      bars={BARS.map((bar) => (bar.key === 'd' ? { ...bar, live: true } : bar))}
    />,
  );
  expect(screen.getByRole('button', { name: 'D' })).toHaveAttribute(
    'data-live',
  );
  expect(screen.getByRole('button', { name: 'A' })).not.toHaveAttribute(
    'data-live',
  );
  expect(io.observe).toHaveBeenCalledWith(wave());
});
```

Add these to `tests/ui/motion-hooks.test.tsx`:

```tsx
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
```

Add these to `tests/ui/style-contract.test.ts`:

```ts
it('pauses every loop under [data-paused] as under [data-offscreen]', () => {
  expect(read('src/components/motion/motion.css')).toMatch(
    /\[data-paused\],\s*\[data-paused\] \*,\s*\[data-paused\] \*::before,\s*\[data-paused\] \*::after \{\s*animation-play-state: paused !important;/,
  );
});
```

- [ ] **Step 2: Run the tests to watch them fail**

Run: `npx vitest run tests/ui/waveform.test.tsx tests/ui/motion-hooks.test.tsx tests/ui/style-contract.test.ts`

Expected: the new tests FAIL. `goalRoom` is not exported, the `look`/`goal`/`tag` props are unknown, and there is no `[data-paused]` rule. The old tests pass.

- [ ] **Step 3: Implement `goalRoom` in `wave-geometry.ts`**

- `need = Math.ceil(at - count + 0.5)`
- `cap = Math.min(6, Math.max(2, Math.ceil(count / 20)))`
- `room = clamp(need, 1, cap)`
- `limit = count + room - 0.5`
- Return `{ room, at: Math.min(at, limit), beyond: at > limit }`.

Doc comment: the flag is drawn to scale until it would leave its room. Beyond that it stands at the end of the room, `beyond` marks it, and the page's words give the true distance.

- [ ] **Step 4: Implement the props in `Waveform.tsx`**

**Slots.** One slot scale drives everything:

- `const { room, at: goalAt, beyond } = goal ? goalRoom(count, goal.at) : { room: 0, at: 0, beyond: false }`, and `slots = count + room`.
- The root's inline style always sets `--slots` (`String(Math.max(count, 1) + room)`), beside the unchanged `--count` and `--at`.
- `indexAt` becomes `Math.min(barAt(event.clientX, box.left, box.width, slots), count - 1)`.
- The tick spacing measures in slots: `inBars = px / width * slots`, and `spacedTicks(…, slots)`.

**Classes.**

- `look === 'mirrored'` adds `is-mirrored`.
- A `tag` adds `has-tag`.
- A bar with `live` gets `data-live=""`.

**Live loop.** When any bar is `live`, the root takes `ref={inView}` from `useInView<HTMLDivElement>()`; otherwise it takes no ref.

**DOM order inside `.kit-wave`:**

1. The tag, when given:

   ```
   <span className="kit-wave-tag" style={{ '--tag-at': String((at + 0.5) / slots) }}>
     <b>{title}</b>
     {text !== undefined && <>{' '}{color && swatch}{text}</>}
   </span>
   ```

   The swatch is `<span className="kit-wave-tag-swatch" aria-hidden="true" style={{ '--tag-color': color }} />`.

2. The bars group, unchanged, with two extras after the last bar:

   - When `goal` is set: `<span className="kit-wave-goal" aria-hidden="true" data-beyond={beyond ? '' : undefined} style={{ '--goal-from': String(goal.from), '--goal-at': String(goalAt) }}>`. It holds `<span className="kit-wave-goal-track" />` and `<span className="kit-wave-goal-flag"><span className="kit-wave-goal-label">{label}</span></span>`.
   - Then the playhead, unchanged.

3. The ticks, then the bands, unchanged.

**Bands.**

- A band name holds `{label}{detail && <span className="kit-wave-band-detail">{detail}</span>}`.
- The band's `title` is `label + (detail ?? '')`.
- The row's `key` includes `detail`.

**Fitting bands.**

- First read every band's width, its name's width, and its detail's width. Read the detail only when it exists, so a band without one is still read exactly twice.
- Then write:
  - `full = name + BAND_GAP <= room`
  - `short = name - detail + BAND_GAP <= room`
  - `data-bare` is set when `!short`.
  - `data-short` is set when `short && !full`.
- Observe each detail span too.

- [ ] **Step 5: Style it in `waveform.css`**

**Every look** (`--count` → `--slots` for positions only):

- The playhead's `left` becomes `calc((var(--at) + 0.5) / var(--slots) * 100%)`.
- A tick's `left` uses `/ var(--slots)`. A band's `left` and `width` use `/ var(--slots)`.
- `.kit-wave-bars` takes `padding-right: calc((var(--slots) - var(--count)) / var(--slots) * 100%)`.
- The rise stagger keeps `--count`.

**New defaults on `.kit-wave`:**

- `--wave-glow: 1`
- `:root[data-theme='light'] .kit-wave { --wave-glow: 0; }`

**Mirrored values, from 01's `.wave`, `.slot` and `.playhead`:**

| Selector (under `.kit-wave.is-mirrored`)                                                                   | Values                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.kit-wave-bars`                                                                                           | `height: 128px; gap: 0` (all densities)                                                                                                                                                                                                 |
| `button.kit-wave-bar` (at the shared rule's specificity, `html .kit-wave.is-mirrored button.kit-wave-bar`) | `align-items: center; padding: 0 1px`                                                                                                                                                                                                   |
| `.kit-wave-fill`                                                                                           | `height: max(calc(var(--h) * 100%), 6%); border-radius: 2px; transform-origin: center; box-shadow: 0 0 calc(var(--wave-glow) * 10px) calc(var(--wave-glow) * -1px) color-mix(in srgb, var(--bar-color, var(--muted)) 75%, transparent)` |
| `.kit-wave-bar:disabled > .kit-wave-fill`                                                                  | `height: 2px; box-shadow: none`                                                                                                                                                                                                         |
| unselected bars, while one is selected                                                                     | `opacity: 0.38` (01's `.has-sel`; replaces the plain look's 0.55)                                                                                                                                                                       |
| `[aria-pressed='true'] > .kit-wave-fill`                                                                   | `box-shadow: 0 0 0 2px var(--wave-ground, var(--surface)), 0 0 0 4px var(--text)`                                                                                                                                                       |
| `.kit-wave-playhead`                                                                                       | `bottom: -10px` (top stays −10px)                                                                                                                                                                                                       |
| `.kit-wave-playhead::before` (the knob)                                                                    | moves to the foot: `top: auto; bottom: -7px; width: 14px; height: 14px; margin-left: -7px; box-shadow: 0 0 0 4px var(--wave-ground, var(--surface))`                                                                                    |
| `.kit-wave-playhead::after` (the ripple)                                                                   | the same box as the knob, `border: 2px solid var(--wave-accent, var(--text)); border-radius: 50%; opacity: 0`                                                                                                                           |
| `.kit-wave-bands`                                                                                          | `order: 1; height: 30px` (bands sit above the years, as in 01's `.marks`)                                                                                                                                                               |
| `.kit-wave-ticks`                                                                                          | `order: 2`                                                                                                                                                                                                                              |
| `.kit-wave-band`                                                                                           | `padding-top: 10px`; the rule is 4px: `… top left / calc(100% - 1px) 4px no-repeat`; `color: var(--text)`                                                                                                                               |
| `.kit-wave-band-detail`                                                                                    | `color: var(--muted)`                                                                                                                                                                                                                   |
| `.kit-wave-band[data-short] .kit-wave-band-detail`                                                         | `visibility: hidden`. Not `display: none`, which would change the measured width and make the observer oscillate.                                                                                                                       |
| `@media (max-width: 600px)`                                                                                | bars row `height: 84px`; bar `padding: 0 0.5px`, `0` when `.is-dense`; fill `border-radius: 1px`; `.kit-wave-goal-label { display: none }`                                                                                              |

**Any look:**

| Selector                                    | Values                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.kit-wave.has-tag`                         | `padding-top: 52px`                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `.kit-wave-tag`                             | `position: absolute; top: 0; left: calc(var(--tag-at) * 100%); transform: translateX(calc(var(--tag-at) * -100%)); max-width: 100%; overflow: hidden; text-overflow: ellipsis; padding: 6px 10px; border: 1px solid var(--line); border-radius: var(--poster-radius-control); background: var(--surface-soft); font-size: 13px; line-height: 1.3; white-space: nowrap; pointer-events: none; transition: left var(--motion-quick) var(--ease-out), transform var(--motion-quick) var(--ease-out)` |
| `.kit-wave-tag b`                           | `font-weight: 600`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `.kit-wave-tag-swatch`                      | `display: inline-block; width: 8px; height: 8px; margin: 0 5px 1px 6px; border-radius: 2px; background: var(--tag-color)`                                                                                                                                                                                                                                                                                                                                                                         |
| `.kit-wave-goal`                            | `position: absolute; inset: 0; pointer-events: none`                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `.kit-wave-goal-track`                      | `position: absolute; top: 50%; height: 0; left: calc(var(--goal-from) / var(--slots) * 100%); width: calc((var(--goal-at) - var(--goal-from)) / var(--slots) * 100%); border-top: 2px dotted var(--muted); transform-origin: left`                                                                                                                                                                                                                                                                |
| `[data-beyond] > .kit-wave-goal-track`      | `mask-image: linear-gradient(to right, var(--text) 70%, transparent)`. The track fades before a flag that is not to scale.                                                                                                                                                                                                                                                                                                                                                                        |
| `.kit-wave-goal-flag`                       | `position: absolute; top: -10px; bottom: -40px; left: calc(var(--goal-at) / var(--slots) * 100%); width: 0; border-left: 2px dashed var(--wave-goal, var(--tier-gold))`                                                                                                                                                                                                                                                                                                                           |
| `.kit-wave-goal-label`                      | `position: absolute; bottom: -2px; right: 6px; color: var(--wave-goal, var(--tier-gold)); font-size: 13px; font-weight: 600; white-space: nowrap`                                                                                                                                                                                                                                                                                                                                                 |
| `.kit-wave-bar[data-live] > .kit-wave-fill` | `animation: kit-wave-breathe 2400ms ease-in-out infinite`; keyframes `50% { box-shadow: 0 0 calc(var(--wave-glow) * 18px + 2px) 1px color-mix(in srgb, var(--bar-color, var(--muted)) 85%, transparent), inset 0 0 0 1.5px var(--bar-color, var(--muted)); }`                                                                                                                                                                                                                                     |

**Moment entrances (`[data-moment='play']`), each ≤ 2000ms:**

| Part                       | Animation                                                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| a live fill                | `kit-wave-rise …, kit-wave-breathe …`, declared together so the loop keeps its phase                                                             |
| `.kit-wave-tag`            | `kit-wave-tag-sweep var(--motion-moment) var(--ease-roll) both`, from `left: 0; transform: translateX(0)`                                        |
| `.kit-wave-goal-track`     | `kit-wave-track var(--motion-moment) var(--ease-out) 400ms both`, from `transform: scaleX(0)` (1600ms)                                           |
| `.kit-wave-goal-flag`      | `kit-wave-fade var(--motion-base) linear 1200ms both`, from `opacity: 0` (1520ms)                                                                |
| mirrored `playhead::after` | `kit-wave-ripple 700ms ease-out var(--motion-moment) both`: from `opacity: 1; transform: scale(1)` to `opacity: 0; transform: scale(5)` (1900ms) |

**Guards.**

- Under reduced motion, add `animation: none` for each new animation. Use selectors at least as specific as the rule they stop, for example `[data-moment] .kit-wave-bar[data-live] > .kit-wave-fill` and `.kit-wave-bar[data-live] > .kit-wave-fill`.
- Add `transition: none` for `.kit-wave-tag`.
- Mirror each guard verbatim under `:root[data-reduce-motion] `.

- [ ] **Step 6: Implement the other two kit changes**

- In `MomentReplay.tsx`, add the `className` prop.
- In `motion.css`, extend the `[data-offscreen]` rule's selector list with `[data-paused]`, `[data-paused] *`, `[data-paused] *::before` and `[data-paused] *::after`, in that order.

- [ ] **Step 7 (only if `src/dev/kit-gallery/sections/waveform.tsx` exists): add a mirrored example**

Add one beside the existing one in that section. It has:

- a `goal`
- a `tag`
- a band with a `detail`
- a `live` last bar

Otherwise skip this step and say so in the report.

- [ ] **Step 8: Run the tests to see them pass**

Run: `npx vitest run tests/ui/waveform.test.tsx tests/ui/motion-hooks.test.tsx tests/ui/style-contract.test.ts tests/ui/home.test.tsx`

Expected: all pass. That includes every pre-existing waveform test, unedited, the reduced-motion mirror test for `waveform.css`, and the phase-1 Home tests (Home uses no new prop yet).

- [ ] **Step 9: Commit**

```bash
git add src/components/motion tests/ui/waveform.test.tsx tests/ui/motion-hooks.test.tsx tests/ui/style-contract.test.ts
git commit -m "feat(motion): mirrored waveform with a goal flag, playhead tag and band details; styled replay; data-paused

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Next marks, pace and the deck's words

**Files:**

- Create:
  - `src/components/home/deck-goal.ts`
  - `src/components/home/deck-copy.ts`
  - `tests/ui/home-deck.test.ts`
- Modify:
  - `src/components/home/format.ts`
  - `src/components/home/month-wave.ts`
  - `tests/ui/home-wave.test.ts`

**Interfaces:**

- Consumes from Task 1: `WaveTag`, `WaveBand.detail` and `WaveBar.live`.
- Produces in `format.ts`:
  - `shortMonthName(month: string): string`, which gives "Feb 2025" (en, short month, UTC).
  - `listens(n: number): string`, which gives "1 listen" or "1,234 listens". It moves here from `LeaderDetail.tsx`.
  - `shareText(value: number): string`, which gives "35.7%" (`(value * 100).toFixed(1) + '%'`). It moves here from `LeaderDetail.tsx`, where it was called `share`.
- Produces in `deck-goal.ts`:

```ts
export function nextMark(
  value: number,
  listed: readonly number[],
  every: number,
): number;
export type HomeGoal = {
  threshold: number; // next listens mark
  remaining: number; // listens to it
  pace: {
    perMonth: number;
    months: number;
    first: string;
    last: string;
  } | null;
  eta: number | null; // months to the mark at that pace, rounded to halves
  hours: { threshold: number; remaining: number } | null; // remaining in whole hours, rounded up
  wave: { from: number; at: number } | null; // bars from the left edge; at is unrounded
};
export function homeGoal(
  timeline: HomeTimeline,
  allHistory: boolean,
): HomeGoal | null;
export function etaWords(eta: number): string;
export function goalWords(goal: HomeGoal): string;
export function gapFigure(goal: HomeGoal): string; // "−7,784", with U+2212
export function paceNote(goal: HomeGoal): string | null;
```

- Produces in `deck-copy.ts`:

```ts
export type Segment = string | { strong: string };
export function deckSentence(
  counts: Pick<HomeSummary, 'leaders' | 'songs'>,
  month: string | null,
): Segment[] | null;
export function nameFit(name: string): { cjk: boolean; long: boolean };
export function monthNote(month: HomeMonth): string | null; // moves from MonthDetail.tsx, same strings
export function wholeHours(ms: number): string; // number(Math.round(ms / 3_600_000))
```

- Produces in `month-wave.ts`:
  - `monthBars` marks the last month `live` when it has listens.
  - `monthReigns` adds `detail: \`, ${span} months in a row\``when`span >= 2`.
  - New: `restTag(to: string): WaveTag` returns `{ title: 'Last listen', text: dayName(to) }`. `dayName` comes from `../moments/panel-query`, as `Home.tsx` already imports it.
  - New: `monthTag(m: HomeMonth): WaveTag` returns `{ title: shortMonthName(m.month), text: \`${lead.name} ${pct(lead.share)}\`, color: identityColor(lead.key) }`. A month without a leader gets only `{ title }`.

- [ ] **Step 1: Write the failing tests** in `tests/ui/home-deck.test.ts`.
  - Build each `HomeTimeline` with a local `m(month, events, partial = false)` month factory and a `timelineOf(months, to, summary)` helper.
  - Leaders and songs come from small `lead(key, events)` and `song(name, events)` factories, as in `home.test.tsx`.

```ts
const text = (s: Segment[] | null) =>
  s?.map((x) => (typeof x === 'string' ? x : x.strong)).join('') ?? null;

it('finds the next mark as the server does: the first above the value', () => {
  const { listens, listensEvery, hours, hoursEvery } = MILESTONE_RULES;
  expect(nextMark(0, listens, listensEvery)).toBe(1000);
  expect(nextMark(999, listens, listensEvery)).toBe(1000);
  expect(nextMark(1000, listens, listensEvery)).toBe(5000);
  expect(nextMark(50000, listens, listensEvery)).toBe(100000);
  expect(nextMark(142216, listens, listensEvery)).toBe(150000);
  expect(nextMark(8819.1, hours, hoursEvery)).toBe(9000);
  expect(nextMark(1000, hours, hoursEvery)).toBe(2000);
});

it('paces the next mark by the latest twelve complete months with listening', () => {
  const year = [
    '2025-09',
    '2025-10',
    '2025-11',
    '2025-12',
    '2026-01',
    '2026-02',
    '2026-03',
    '2026-04',
    '2026-05',
    '2026-06',
    '2026-07',
    '2026-08',
  ];
  // An older busy month falls outside the twelve; the partial last month is not counted.
  const months = [
    m('2025-08', 9999),
    ...year.map((month) => m(month, 1733)),
    m('2026-09', 554, true),
  ];
  const goal = homeGoal(
    timelineOf(months, '2026-09-12', {
      events: 142216,
      measured_ms: 31_748_760_000,
      measured_events: 142216,
    }),
    true,
  )!;
  expect(goal).toMatchObject({
    threshold: 150000,
    remaining: 7784,
    pace: { perMonth: 1733, months: 12, first: '2025-09', last: '2026-08' },
    eta: 4.5,
    hours: { threshold: 9000, remaining: 181 },
  });
  // The last listen is 12 days into September's 30: 13.4 bars in.
  expect(goal.wave!.from).toBeCloseTo(13.4);
  expect(goal.wave!.at).toBeCloseTo(13.4 + 7784 / 1733);
  expect(gapFigure(goal)).toBe('−7,784');
  expect(goalWords(goal)).toBe(
    'to 150,000 listens: about 4½ months at the pace of your last 12 months. 181 hours to 9,000 hours.',
  );
  expect(paceNote(goal)).toBe(
    'The pace is the average of your last 12 complete months with listening, September 2025 to August 2026: 1,733 listens a month.',
  );
});

it('paces by fewer months when there are fewer, skipping gaps and partial edges', () => {
  const months = [
    m('2025-01', 30, true),
    m('2025-02', 100),
    m('2025-03', 0),
    m('2025-04', 200),
    m('2025-05', 10, true),
  ];
  const goal = homeGoal(
    timelineOf(months, '2025-05-03', {
      events: 340,
      measured_ms: 0,
      measured_events: 0,
    }),
    true,
  )!;
  expect(goal.pace).toEqual({
    perMonth: 150,
    months: 2,
    first: '2025-02',
    last: '2025-04',
  });
  expect(goal.eta).toBe(4.5);
  expect(goal.hours).toBeNull();
  expect(goal.wave!.from).toBeCloseTo(4 + 3 / 31);
  expect(goalWords(goal)).toBe(
    'to 1,000 listens: about 4½ months at the pace of your last 2 months.',
  );
  expect(paceNote(goal)).toBe(
    'The pace is the average of your last 2 complete months with listening, February 2025 to April 2025: 150 listens a month.',
  );
});

it('says nothing of pace without a complete month, and counts the last hour', () => {
  const goal = homeGoal(
    timelineOf([m('2025-02', 50, true)], '2025-02-20', {
      events: 50,
      measured_ms: 358_200_000,
      measured_events: 50,
    }),
    true,
  )!;
  expect(goal).toMatchObject({
    threshold: 1000,
    remaining: 950,
    pace: null,
    eta: null,
    wave: null,
  });
  expect(goal.hours).toEqual({ threshold: 100, remaining: 1 });
  expect(goalWords(goal)).toBe('to 1,000 listens. 1 hour to 100 hours.');
  expect(paceNote(goal)).toBeNull();
  const full = [
    m('2025-01', 100),
    m('2025-02', 100),
    m('2025-03', 100),
    m('2025-04', 100),
  ];
  // On a mark exactly: the next one; a complete last month ends at its bar's edge.
  const onMark = homeGoal(
    timelineOf(full, '2025-04-30', {
      events: 1000,
      measured_ms: 0,
      measured_events: 0,
    }),
    true,
  )!;
  expect(onMark).toMatchObject({ threshold: 5000, remaining: 4000 });
  expect(onMark.wave!.from).toBe(4);
  expect(
    paceNote(
      homeGoal(
        timelineOf([m('2025-01', 12), m('2025-02', 50, true)], '2025-02-14', {
          events: 112,
          measured_ms: 0,
          measured_events: 0,
        }),
        true,
      )!,
    ),
  ).toBe(
    'The pace is your last complete month with listening, January 2025: 12 listens.',
  );
});

it('has no goal outside All history or without a counted listen', () => {
  const months = [m('2025-01', 100)];
  expect(
    homeGoal(
      timelineOf(months, '2025-01-31', {
        events: 100,
        measured_ms: 0,
        measured_events: 0,
      }),
      false,
    ),
  ).toBeNull();
  // Listened months but an empty summary, as the names fixture has.
  expect(
    homeGoal(
      timelineOf(months, '2025-01-31', {
        events: 0,
        measured_ms: 0,
        measured_events: 0,
      }),
      true,
    ),
  ).toBeNull();
});

it('rounds the time to the mark to halves', () => {
  expect([0, 0.5, 1, 1.5, 4.5, 26].map(etaWords)).toEqual([
    'under a month',
    'under a month',
    'about 1 month',
    'about 1½ months',
    'about 4½ months',
    'about 26 months',
  ]);
});

it('words the deck: the leader, the gap to the next and the top song', () => {
  const pair = {
    leaders: [lead('alpha', 40), lead('beta', 30)],
    songs: [song('Song one', 14)],
  };
  expect(text(deckSentence(pair, null))).toBe(
    'Your leading artist, 10 listens ahead of BETA. Most played song: Song one, 14 listens.',
  );
  expect(
    deckSentence(pair, null)!.filter((s) => typeof s !== 'string'),
  ).toEqual([{ strong: '10 listens' }]);
  expect(
    text(
      deckSentence(
        { leaders: [lead('alpha', 40), lead('beta', 40)], songs: [] },
        null,
      ),
    ),
  ).toBe('Your joint leading artist, level with BETA at 40 listens.');
  expect(
    text(
      deckSentence(
        { leaders: [lead('alpha', 40)], songs: [song('Solo', 1)] },
        null,
      ),
    ),
  ).toBe('Your leading artist. Most played song: Solo, 1 listen.');
  expect(deckSentence({ leaders: [], songs: [] }, null)).toBeNull();
  // The summary's words never say "month"; a month's do.
  for (const counts of [pair, { leaders: [lead('alpha', 40)], songs: [] }])
    expect(text(deckSentence(counts, null))).not.toMatch(/month/i);
  expect(
    text(
      deckSentence(
        {
          leaders: [lead('gamma', 9), lead('delta', 8)],
          songs: [song('Song one', 7)],
        },
        '2025-02',
      ),
    ),
  ).toBe(
    'The leading artist of February 2025, 1 listen ahead of DELTA. Most played song: Song one, 7 listens.',
  );
  expect(
    text(
      deckSentence(
        { leaders: [lead('gamma', 9), lead('delta', 9)], songs: [] },
        '2025-02',
      ),
    ),
  ).toBe(
    'Joint leading artist of February 2025, level with DELTA at 9 listens.',
  );
  expect(
    text(deckSentence({ leaders: [lead('gamma', 9)], songs: [] }, '2025-02')),
  ).toBe('The leading artist of February 2025.');
});

it('sets CJK names in their own spacing and long names a size down', () => {
  expect(nameFit('植田真梨恵')).toEqual({ cjk: true, long: false });
  expect(nameFit('ハートブレイカー')).toEqual({ cjk: true, long: false });
  expect(nameFit('아이유')).toEqual({ cjk: true, long: false });
  expect(nameFit('Flight of the Conchords')).toEqual({
    cjk: false,
    long: true,
  });
  expect(nameFit('ALPHA')).toEqual({ cjk: false, long: false });
});
```

- `nameFit` tests CJK with `/[぀-ヿ㐀-鿿가-힯]/`.
- `long` means `[...name].length > 16`.

Add these to `tests/ui/home-wave.test.ts`:

- In "runs a band under the months…", the reversed case's last band gains `detail: ', 2 months in a row'`. The other bands have a span of 1 and stay as they are.
- Add:

```ts
it('marks the latest month live and tags the playhead', () => {
  expect(monthBars(months).map((bar) => !!bar.live)).toEqual([
    false,
    false,
    false,
    true,
  ]);
  expect(restTag('2025-02-14')).toEqual({
    title: 'Last listen',
    text: 'Feb 14, 2025',
  });
  expect(monthTag(months[3])).toEqual({
    title: 'Feb 2025',
    text: 'GAMMA 60%',
    color: identityColor('gamma'),
  });
  expect(monthTag(month('2025-03', { leaders: [] }))).toEqual({
    title: 'Mar 2025',
  });
  expect(shortMonthName('2025-02')).toBe('Feb 2025');
});
```

- [ ] **Step 2: Run the tests to watch them fail**

Run: `npx vitest run tests/ui/home-deck.test.ts tests/ui/home-wave.test.ts`

Expected: FAIL. The modules and exports do not exist, and `detail` and `live` are missing.

- [ ] **Step 3: Implement**

**`nextMark`** mirrors `threshold()` in `src/server/milestones.ts`. It walks the indexes and returns the first threshold strictly above `value`.

**`homeGoal`:**

- Return `null` unless `allHistory && timeline.summary.events > 0 && timeline.to`.
- Months are sorted ascending.
- `pace` is taken from the last 12 of `sorted.filter((x) => x.events > 0 && !x.partial)` (H1), or `null` if there are none.
- `eta = Math.round((remaining / perMonth) * 2) / 2`.
- `hours`:
  - It is `null` when `summary.measured_events === 0`.
  - Otherwise, `threshold = nextMark(measured_ms / 3_600_000, …)` and `remaining = Math.ceil((threshold * 3_600_000 - measured_ms) / 3_600_000)`.
- `wave`:
  - It is `null` without a pace.
  - `from = (count - 1) + elapsed`. `elapsed` is the day of `to` divided by the days in that month when `to` falls in the last month; otherwise it is 1.
  - `at = from + remaining / perMonth`, unrounded.

**`etaWords`:**

- `eta < 1` gives 'under a month'.
- `eta === 1` gives 'about 1 month'.
- Otherwise it gives `about ${Math.floor(eta)}${eta % 1 ? '½' : ''} months`.

**`goalWords`:**

- `to ${number(threshold)} listens`
- then, with a pace, `: ${etaWords(eta)} at the pace of ${months === 1 ? 'your last month' : `your last ${months} months`}`
- then `.`
- then, with hours, `${remaining === 1 ? '1 hour' :`${number(remaining)} hours`} to ${number(threshold)} hours.`

**`paceNote`:** the two sentence shapes in the tests, using `monthName` and `number(Math.round(perMonth))`.

**`deckSentence`:**

- The segments are `[opening, { strong }, closing]`, then `' Most played song: <name>, <listens(n)>.'` when `songs[0]` exists.
- The openings:

| Case                     | Summary                                                                | Month (`monthName(month)`)                                                   |
| ------------------------ | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| lead and second, gap > 0 | 'Your leading artist, ' **gap** ' ahead of {second}.'                  | 'The leading artist of {Month}, ' **gap** ' ahead of {second}.'              |
| joint (gap 0)            | 'Your joint leading artist, level with {second} at ' **n listens** '.' | 'Joint leading artist of {Month}, level with {second} at ' **n listens** '.' |
| lead only                | 'Your leading artist.'                                                 | 'The leading artist of {Month}.'                                             |
| no leaders               | `null`                                                                 | `null`                                                                       |

**`monthNote`** moves its strings unchanged from `MonthDetail.tsx`.

**The moved helpers:**

- `LeaderDetail.tsx` imports `listens` and `shareText` from `format.ts`, and its local `share` and `listens` go.
- `MonthDetail.tsx` imports `monthNote`.
- Nothing renders differently.

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run tests/ui/home-deck.test.ts tests/ui/home-wave.test.ts tests/ui/home.test.tsx tests/ui/gallery.test.tsx`

Expected: all pass. Home does not use the helpers yet.

- [ ] **Step 5: Commit**

```bash
git add src/components/home/deck-goal.ts src/components/home/deck-copy.ts src/components/home/format.ts src/components/home/month-wave.ts src/components/home/LeaderDetail.tsx src/components/home/MonthDetail.tsx tests/ui/home-deck.test.ts tests/ui/home-wave.test.ts
git commit -m "feat(home): next marks, pace and the deck's words, computed from the timeline

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: The deck tile on Home

**Files:** as listed under File structure.

**Interfaces:**

- Consumes:
  - Task 1: `Waveform` with `look`, `goal`, `tag`, `--wave-accent`, `--wave-ground` and `--wave-goal`; `MomentReplay`'s `className`; `[data-paused]`.
  - Task 2: `homeGoal`, `goalWords`, `gapFigure`, `paceNote`, `deckSentence`, `nameFit`, `monthNote`, `wholeHours`, `restTag`, `monthTag`, `listens` and `shareText`.
- Produces, in `entity-detail.ts`:
  - `type Entity`, moved from `LeaderDetail.tsx`
  - `type Detail = { kind: CatalogKind; item: Ranking }`
  - `detailOf(kind: CatalogKind, row: Entity): Detail`, the old `open` body
- Produces, in `EntityDialog.tsx`:
  - `EntityDialog({ detail, query, timezone, onClose }: { detail: Detail | null; query: string; timezone: string; onClose: () => void })`
  - It wraps the lazy `EntityDetails` in `Suspense` and renders nothing while `detail` is null.
- Produces, in `LeaderDetail.tsx`:
  - `export type LeaderCounts`, as today
  - `LeaderDetail({ counts, name, noun, media, query, timezone })`
  - It renders `<div className="home-month">` with Up next, the records, the songs and its own `EntityDialog`.
  - The hero, `figure`, `aside`, `children` and `headingRef` are gone.
- Produces, in `MonthDetail.tsx`:
  - `MonthDetail({ month, media, query, period, timezone, onPlayStory, names, onOpenChapters })`
  - It renders, in order:
    1. a `.home-actions .home-month-actions` row with Play as story (`.home-play.primary`) and Save card (`.home-play`)
    2. `.home-month-names` (the held line)
    3. the card slot
    4. `LeaderDetail` with `noun="month"`
  - `months`, `bounded`, `selection` and `onBack` are gone, as are the run, the note and Back, which move to the deck.
- Produces, in `MonthScrubber.tsx`:

```ts
export function MonthScrubber(props: {
  months: HomeMonth[];
  selected: string | null;
  onSelect: (month: string, how: 'pointer' | 'keys') => void;
  names?: TimelineNames | null;
  total: number;
  /** After the total: "counted listens since Nov 3, 2024, over 2 measured hours". */
  since: string;
  tag: WaveTag;
  goal: HomeGoal | null;
});
```

`MonthScrubber` renders:

```
<section className="home-scrub" aria-labelledby={headingId}>
  <h3 id={headingId} className="sr-only">Who led each month</h3>
  <Waveform
    look="mirrored"
    className="home-wave"
    bars={monthBars(months, names)}
    bands={monthReigns(months)}
    tag={tag}
    goal={goal?.wave ? { from: goal.wave.from, at: goal.wave.at, label: number(goal.threshold) } : undefined}
    label={`Months from … to …`}
    describedBy={keyId}
    …
  />
  <div className="home-clock">
    <p><span className="home-clock-figure"><Odometer value={number(total)} /></span> <span>{since}</span></p>
    {goal && <p className="home-clock-goal"><span className="home-clock-gap">{gapFigure(goal)}</span> <span>{goalWords(goal)}</span></p>}
  </div>
  <p id={keyId} className="home-wave-key">Each bar is one month, as tall as its counted listens and coloured by the artist who led it. Hollow bars are partial months, faded bars had few listens, and a gap had none. A band runs under the months one artist kept the lead. Choose a month, or use the arrow keys, to put it on the deck.</p>
</section>
```

`.home-wave` sets `--wave-accent: var(--deck-color)`.

- Produces, in `NowPlayingDeck.tsx`:

```ts
export function NowPlayingDeck(props: {
  counts: LeaderCounts; // the summary, or the month on the deck
  month: string | null; // 'YYYY-MM' on a month; null on the summary
  label: string; // the selection's label: "All history"
  nameId: string; // id of the span that names Home's region
  headingRef: Ref<HTMLHeadingElement>;
  media: Record<string, StoryMedia>;
  query: string; // the leader's details open with this (the month's, on a month)
  timezone: string;
  note: string | null; // a month's note
  run: { months: number; atLeast: boolean } | null; // a month's run at the top
  earlier: string | null; // the listened month before; on the summary, the latest month
  later: string | null; // the listened month after; null on the summary
  onStep: (month: string) => void;
  onBack: () => void;
  moment: Moment;
  since: string; // first year: "Replay since 2015"
  children: ReactNode; // the scrubber, drawn inside the tile
});
```

**Deck DOM, in order (as 01's `.deck` markup):**

```
<div className="home-deck" data-view={month ? 'month' : 'summary'} data-paused={paused ? '' : undefined}>
  <div className="home-deck-amb" aria-hidden="true">{the blurred copy of the leader's image, when there is one and it has not failed}</div>
  <div className="home-deck-top">
    <div className={`home-deck-art${swapped ? ' is-swapped' : ''}`}>
      Frame key={lead.key}, eager sizes '(max-width: 860px) 100vw, 420px', or <span className="frame home-deck-blank" />
    </div>
    <div className="home-deck-meta">
      <h2 className="home-kicker" ref={headingRef} tabIndex={-1}><Equalizer share={1} bars={4} /> <strong>{month ? 'On the deck' : 'Now playing'}</strong> · <span id={nameId}>{month ? monthName(month) : label}</span></h2>
      <p className="home-deck-name" data-cjk? data-long?><button className="name-button">{lead.name}</button></p>
         or <p className="home-deck-name home-deck-unknown">No artist names recorded in this {month ? 'month' : 'selection'}.</p>
      {sentence && <p className="home-deck-sub">{segments, the strong one as <b>}</p>}
      {note && <p className="home-note">{note}</p>}
      <dl className="home-deck-figs">…figures below…</dl>
      <div className="home-transport">…below…</div>
    </div>
  </div>
  {children}
  <EntityDialog detail={detail} query={query} timezone={timezone} onClose={() => setDetail(null)} />
</div>
```

- The name button calls `setDetail(detailOf('artist', lead))`.
- The modal dialog renders in the top layer, so the tile's `overflow: hidden` does not clip it.

**The blurred copy:**

- `<img src alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" sizes="auto, 640px" srcSet={spotifySrcSet(src)} onError={hide}>`
- It is keyed on its source.

**Swapped art:**

- `swapped` turns true once `lead.key` differs from the key at first paint, and stays true.
- So the drop animation plays on a leader change, never on page open.

**Figures (DOM order dt, then dd):**

| View    | Figure                     | dt                                                                                                      | dd                                                                                          |
| ------- | -------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| summary | share (`.home-deck-share`) | `of your ${number(counts.events)} counted listens`                                                      | `<Odometer value={shareText(lead.share)} />`                                                |
| summary | listens                    | `counted listens`                                                                                       | `number(lead.events)`                                                                       |
| summary | hours                      | `measured hours`                                                                                        | `wholeHours(lead.measured_ms)`, or `unknown` when `counts.measured_events === 0`            |
| month   | share (`.home-deck-share`) | `of the month’s counted listens`                                                                        | `<Odometer value={shareText(lead.share)} />`                                                |
| month   | listens                    | `counted listens that month`                                                                            | `number(counts.events)`                                                                     |
| month   | hours                      | `measured hours that month`                                                                             | `wholeHours(counts.measured_ms)`, or `unknown`                                              |
| month   | run (when `run`)           | `month at the top` / `months running at the top`, plus `, counted within this selection` when `atLeast` | `number(run.months)`, plus `+` when `atLeast` (the strings are as in today's `MonthDetail`) |

- Without a leader, the share hides.
- On the summary, the listens and hours figures hide too.
- On a month, the month's listens and hours stay.

**Transport (DOM order):**

1. `<button className="home-step home-step-earlier" aria-label={month ? 'Earlier month' : 'Latest month'} aria-disabled={!earlier}>` with a `SkipBack` icon.
2. `<MomentReplay moment={moment} label={`Replay since ${since}`} className="home-deck-play" />`
3. `<button className="home-step home-step-later" aria-label="Later month" aria-disabled={!later}>` with a `SkipForward` icon.
4. In month view only: `<button className="home-deck-pill home-deck-back">` with an `ArrowLeft` icon and `Back to {label}`. It calls `onBack`.
5. Unless `useMotionPreference().reducedMotion`: `<button className="home-deck-pill home-deck-pause">` with a `Pause` icon and "Pause motion", or a `Play` icon and "Play motion". It toggles `paused`.

- A step press with no target does nothing.
- A step never uses the `disabled` attribute, so focus stays put (Review Focus 3).

**`Home.tsx` changes:**

- `const nameId = useId()` and `const deckHeading = useRef<HTMLHeadingElement>(null)`.
- The `<section className="home-view" aria-labelledby={nameId}>` wraps `NowPlayingDeck`. Its child is the `MonthScrubber`. After it comes `selected ? <MonthDetail key={selected.month} …/> : <LeaderDetail counts={data.summary} name={label} noun="selection" …/>`.
- Only `MonthDetail` is keyed.
- The deck's props:
  - `query` is `selected ? monthQuery(query, selected.month, data.period) : query`.
  - `note` is `selected ? monthNote(selected) : null`.
  - `run` comes from `leadRun(data.months, selected.month)`, with `atLeast = run.open && (data.truncated || !!data.period.from)`.
  - `earlier` and `later` come from the sorted listened months. On the summary, `earlier` is the latest listened month and `later` is null.
  - `onStep` is `(m) => select(m, 'keys')`.
  - `since` is `data.from!.slice(0, 4)`.
- The scrubber's props:
  - `tag` is `selected ? monthTag(selected) : restTag(data.to!)`.
  - `goal` is `homeGoal(data, isAllHistory(query))`.
  - `since` is the old phrase plus `, over ${wholeHours(summary.measured_ms)} measured hours`, or `, measured time unknown` when `summary.measured_events === 0`.
- `back()` focuses `deckHeading`.
- The footnote appends ` ${paceNote(goal)}` when it is non-null.
- `select`'s scroll on a pointer pick is unchanged.

**`deck.css`:** imported by `NowPlayingDeck.tsx`. Every value is from 01, with the substitutions above.

| Selector                                  | Values                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@property --deck-color`                  | `syntax: '<color>'; inherits: true; initial-value: transparent`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `.home-view`                              | `display: flex; flex-direction: column; gap: 48px; min-width: 0`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `.home-deck`                              | `--deck-color: var(--home-accent); --deck-wash: 34%; --deck-art: 0.5; --deck-glow: 1; position: relative; isolation: isolate; overflow: hidden; border-radius: var(--poster-radius-panel); background: var(--surface); padding: 32px 32px 28px; transition: --deck-color 900ms ease`                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `:root[data-theme='light'] .home-deck`    | `--deck-wash: 16%; --deck-art: 0.2; --deck-glow: 0`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `.home-deck::before`                      | `content: ''; position: absolute; inset: 0; z-index: -1; pointer-events: none; background: radial-gradient(55% 75% at 16% 26%, color-mix(in srgb, var(--deck-color) var(--deck-wash), transparent), transparent 72%), radial-gradient(45% 55% at 96% 108%, color-mix(in srgb, var(--deck-color) calc(var(--deck-wash) * 0.6), transparent), transparent 70%)`                                                                                                                                                                                                                                                                                                                                                                                     |
| `.home-deck-amb`, its `img`               | `position: absolute; inset: 0; z-index: -2; pointer-events: none; overflow: hidden`; img `position: absolute; left: -8%; top: -18%; width: 62%; aspect-ratio: 1; object-fit: cover; filter: blur(80px) saturate(1.5); opacity: var(--deck-art)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `.home-deck-top`                          | `display: grid; grid-template-columns: minmax(0, 420px) minmax(0, 1fr); gap: 40px; align-items: end`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `.home-deck-art > .frame`                 | `width: 100%; aspect-ratio: 1; border-radius: var(--radius-art); box-shadow: 0 40px 80px -36px color-mix(in srgb, var(--deck-color) calc(var(--deck-glow) * 70%), transparent)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `.home-deck-art .frame-empty`             | `font-size: 46cqi`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `.home-deck-blank`                        | `background: var(--surface-soft);` (alone in its rule; the guard test reads it)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `.home-deck-art.is-swapped > .frame`      | `animation: home-deck-drop 420ms cubic-bezier(0.2, 1.1, 0.3, 1.05) both`, from `opacity: 0; transform: translateY(-18px) scale(1.035)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `.home-deck-meta`                         | `display: flex; flex-direction: column; gap: 18px; min-width: 0; padding-bottom: 4px`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `.home-kicker`                            | `display: flex; align-items: center; gap: 10px; margin: 0; color: var(--muted); font-family: inherit; font-size: 15px; font-weight: 400`; `strong { color: var(--text); font-weight: 600 }`; `.kit-eq` box `flex: 0 0 18px; height: 16px` with `--eq-a: var(--deck-color)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `.home-deck-name`                         | `margin: 0; font-family: var(--font-display); font-weight: 800; font-size: clamp(44px, 6.6vw, 100px); line-height: 0.92; letter-spacing: -0.045em; overflow-wrap: anywhere; font-variation-settings: 'opsz' 96`. The inner `.name-button` inherits font, tracking and line-height.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `.home-deck-name[data-cjk]`               | `letter-spacing: 0; line-height: 1.02`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `.home-deck-name[data-long]`              | `font-size: clamp(38px, 4.8vw, 72px)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `.home-deck-unknown`                      | `font-size: clamp(28px, 3.4vw, 44px); line-height: 1`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `.home-deck-sub`                          | `margin: -6px 0 0; max-width: 46ch; color: var(--muted); font-size: 16px`; `b { color: var(--text); font-weight: 600 }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `.home-deck-figs`                         | `display: flex; flex-wrap: wrap; align-items: flex-end; gap: 14px 40px; margin: 0`; each `div`: `display: flex; flex-direction: column-reverse; min-width: 0`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `.home-deck-figs dt`                      | `margin-top: 6px; max-width: 18ch; color: var(--muted); font-size: 13px; line-height: 1.35`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `.home-deck-figs dd`                      | `margin: 0; font-family: var(--font-display); font-size: 30px; font-weight: 400; letter-spacing: -0.03em; line-height: 1.1; font-variant-numeric: tabular-nums`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `.home-deck-share dd`                     | `font-size: clamp(56px, 6vw, 88px); letter-spacing: -0.04em; line-height: 1` (colour: text, as in 01)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `.home-transport`                         | `display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 6px`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `.home .home-step`                        | `display: inline-grid; place-items: center; width: 48px; height: 48px; padding: 0; border: 1px solid var(--line); border-radius: 50%; background: transparent`; svg `20px`; `:hover:not([aria-disabled='true'])` border `var(--text)`; `[aria-disabled='true']` `opacity: 0.35; cursor: default`                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `.home .home-deck-play`                   | `gap: 12px; min-height: 56px; padding: 0 24px 0 8px; border: 0; border-radius: var(--radius-pill); background: var(--deck-color); color: var(--on-accent); font-size: 15px; font-weight: 600; transition: transform 160ms ease`; `:active` `transform: scale(0.97)`; svg `width: 40px; height: 40px; padding: 10px; border-radius: 50%; background: color-mix(in srgb, var(--on-accent) 18%, transparent)`                                                                                                                                                                                                                                                                                                                                        |
| `.home .home-deck-pill`                   | `gap: 6px; min-height: 36px; padding: 0 14px; border: 1px solid var(--line); border-radius: var(--radius-pill); background: transparent; font-size: 14px`; svg `16px`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `.home-deck-pause`                        | `margin-left: auto`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `.home-scrub`                             | `margin-top: 36px; min-width: 0`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `.home-wave` (the Waveform's own class)   | `--wave-accent: var(--deck-color)` (the playhead's ripple); nothing else                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `.home-clock`                             | `display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 24px; margin-top: 18px`; each `p`: `display: flex; flex-direction: column; gap: 4px; min-width: 0; margin: 0; color: var(--muted); font-size: 13px`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `.home-clock-figure`, `.home-clock-gap`   | `color: var(--text); font-family: var(--font-display); font-size: clamp(30px, 3.4vw, 46px); font-weight: 400; letter-spacing: -0.03em; line-height: 1; font-variant-numeric: tabular-nums`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `.home-clock-goal`                        | `align-items: flex-end; margin-left: auto; text-align: right`; label `max-width: 34ch`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `.home-clock-gap`                         | `color: var(--tier-gold)` (H2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `.home-wave-key`                          | `margin: 14px 0 0; max-width: 70ch; color: var(--muted); font-size: 13px`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `[data-moment='play'] .home-deck::before` | `animation: home-deck-bloom var(--motion-moment) var(--ease-out) 600ms both`; keyframes `18% { filter: brightness(1.9) saturate(1.3); }` (1800ms)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `[data-moment='play'] .home-clock-gap`    | `animation: home-deck-rise var(--motion-base) var(--ease-out) var(--motion-moment) both`, from `opacity: 0; transform: translateY(8px)` (1520ms)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `@media (max-width: 860px)`               | `.home-deck-top { grid-template-columns: minmax(0, 1fr); gap: 24px }`; `.home-deck-art { max-width: 520px }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `@media (max-width: 600px)`               | `.home-deck { padding: 18px 16px 20px }`; `.home-deck-figs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 20px }`; `.home-deck-share { grid-column: 1 / -1 }`; side dd `24px`; `.home-transport { display: grid; grid-template-columns: 44px minmax(0, 1fr) minmax(0, 1fr) 44px; gap: 10px 8px }`; steps `44px`, `.home-step-earlier { grid-column: 1 }`, `.home-step-later { grid-column: 4 }`; `.home-deck-play { grid-column: 2 / 4; min-width: 0; padding-right: 16px }`; `.home-deck-back { grid-column: 1 / 3 }`; `.home-deck-pause { grid-column: 3 / 5; margin-left: 0; justify-content: center }`; `.home-deck[data-view='summary'] .home-deck-pause { grid-column: 1 / -1 }`; `.home-clock { gap: 16px }` |
| reduced motion, plus its mirror           | `.home-deck { transition: none }`, `.home .home-deck-play { transition: none }`. Animations are already stopped by `motion.css` inside `.home`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

**The shared pill rule.**

- The pill rule in `poster-ui.css`, `html :where(.main, …) :where(button, .button):not(.name-button):not(.text-button)`, has specificity 0,2,1. It rounds every button to `--radius-pill`.
- The deck's steps and pills are round anyway, so the `.home .x` selectors (0,2,0) need not beat it on `border-radius`. They do beat `index.css`'s plain `button` rule for background, border and padding.

**`home.css`:**

- Delete the `.home-hero*`, `.home-figures*`, `.home-figure-*`, `.home-totals`, `.home-eyebrow`, `.home-kicker`, `.home-scrub`, `.home-wave`, `.home-clock*` and `.home-hero-name*` rules. `.home-kicker`, `.home-scrub`, `.home-wave` and `.home-clock*` are redefined in `deck.css` with the values above. The rest are gone.
- Keep `.home-note`, `.home-actions`, `.home-play` (WeekFavorite uses it), `.home-month-names` (set `margin-top: 0`) and everything below the tile.

- [ ] **Step 1: Write the failing tests** in `tests/ui/home.test.tsx`.

Add these helpers beside `strip()` and `pressed()`:

```ts
const deck = () => document.querySelector<HTMLElement>('.home-deck')!;
/** A figure on the deck: the words under it, then its value. */
const figure = (root: HTMLElement, term: string) =>
  within(root).getByText(term).parentElement!;
/** The view's own words: all but the scrubber, which is about months. */
const ownText = (view: HTMLElement) =>
  view.textContent!.replace(strip().textContent!, '');
```

Rewrite these existing tests (only the assertions named change):

| Test                                                       | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| opens on a summary of the selection with no month selected | heading `'Now playing · All history'`; `view.querySelector('.home-deck-sub')` has text `'Your leading artist, 10 listens ahead of BETA. Most played song: Song one, 14 listens.'`; `figure(view, 'of your 112 counted listens')` has `'35.7%'`; `figure(view, 'counted listens')` matches `/^counted listens40$/`; `figure(view, 'measured hours')` matches `/^measured hours0$/`; the totals-line assertion becomes `expect(view.querySelector('.home-clock p')).toHaveTextContent('112 counted listens since Nov 3, 2024, over 2 measured hours')`; the heading loop filters `(h) => !strip().contains(h)`; `expect(view).not.toHaveTextContent(/month/i)` becomes `expect(ownText(view)).not.toMatch(/month/i)` |
| puts the leader on the deck with Up next behind it         | the share `dd` is found from `'of your 112 counted listens'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| certifies the selection's albums at 1,000…                 | `expect(view).not.toHaveTextContent(/month/i)` becomes `expect(ownText(view)).not.toMatch(/month/i)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| selecting a month opens it and Back returns…               | after the pick: `within(month).getByRole('heading', { name: 'On the deck · February 2025' })`; after Back: heading `'Now playing · All history'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| names the selection in the summary                         | headings `'Now playing · Last 12 months'` and `'Now playing · 2023'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Back moves keyboard focus to the summary heading           | heading `'Now playing · All history'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| a joint lead is called joint                               | `expect((await screen.findByRole('region', { name: 'All history' })).querySelector('.home-deck-sub')).toHaveTextContent('Your joint leading artist, level with BETA at 40 listens. Most played song: Song one, 14 listens.')`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| a new selection returns to the summary                     | heading `'Now playing · Last 12 months'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| shows month detail, moves with arrow keys…                 | `getByText(/12 counted listens/)` becomes `expect(figure(detail, 'counted listens that month')).toHaveTextContent(/^counted listens that month12$/)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| reports truncation, unknown measured time…                 | `getByText(/measured time unknown/)` in March becomes `expect(figure(screen.getByRole('region', { name: 'March 2025' }), 'measured hours that month')).toHaveTextContent(/unknown$/)`; add `expect(document.querySelector('.home-clock-goal')).toBeNull()` (summary has no listens)                                                                                                                                                                                                                                                                                                                                                                                                                                |
| plays the timeline once per session and replays it         | `name: 'Replay'` becomes `name: 'Replay since 2024'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| reduced motion shows the finished timeline with no replay  | `queryByRole('button', { name: /^Replay/ })` and `queryByRole('button', { name: /motion$/ })` are both null                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

Replace "puts the timeline above the summary and counts the selection on the clock" with this test:

```ts
it('puts the waveform inside the deck, under the leader and above Up next', async () => {
  const { calls, rerender } = mount();
  const view = await screen.findByRole('region', { name: 'All history' });
  expect(deck()).toContainElement(strip());
  const heading = within(view).getByRole('heading', {
    name: 'Now playing · All history',
  });
  expect(
    heading.compareDocumentPosition(strip()) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    strip().compareDocumentPosition(
      within(view).getByRole('heading', { name: 'Up next' }),
    ) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  // Chapters arrive late, so none sit in the tile.
  expect(deck().querySelector('.home-chapters')).toBeNull();
  await vi.waitFor(() => expect(calls).toContain('/api/chapters'));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(document.querySelector('.home-chapters')).toBeNull();
  expect(view.querySelector('.home-clock p')).toHaveTextContent(
    '112 counted listens since Nov 3, 2024, over 2 measured hours',
  );
  // The tag over the playhead says when the last listen was.
  expect(
    within(strip()).getByText('Last listen').parentElement,
  ).toHaveTextContent('Last listen Feb 14, 2025');
  // The moment's replay is the deck's play button, not a control of the waveform.
  expect(within(strip()).queryByRole('button', { name: /^Replay/ })).toBeNull();
  expect(
    within(deck()).getByRole('button', { name: 'Replay since 2024' }),
  ).toBeInTheDocument();
  rerender('range=12m&timezone=UTC');
  await screen.findByRole('heading', { name: 'Now playing · Last 12 months' });
  expect(document.querySelector('.home-clock p')).toHaveTextContent(
    '112 counted listens in the last 12 months, over 2 measured hours',
  );
});
```

Add these new tests:

```ts
it('draws the way to the next listens mark over All history only', async () => {
  const { rerender } = mount();
  const view = await screen.findByRole('region', { name: 'All history' });
  expect(view.querySelector('.home-clock-goal')).toHaveTextContent(
    '−888 to 1,000 listens: about 74 months at the pace of your last month. 98 hours to 100 hours.',
  );
  // From the last listen, half way through February, to a flag held at the end of its room.
  const flag = strip().querySelector<HTMLElement>('.kit-wave-goal')!;
  expect(flag).toHaveAttribute('aria-hidden', 'true');
  expect(flag).toHaveTextContent('1,000');
  expect(flag.style.getPropertyValue('--goal-from')).toBe('3.5');
  expect(flag).toHaveAttribute('data-beyond');
  expect(document.querySelector('.home-footnote')).toHaveTextContent(
    'The pace is your last complete month with listening, January 2025: 12 listens.',
  );
  rerender('range=12m&timezone=UTC');
  await screen.findByRole('heading', { name: 'Now playing · Last 12 months' });
  expect(document.querySelector('.home-clock-goal')).toBeNull();
  expect(strip().querySelector('.kit-wave-goal')).toBeNull();
  expect(document.querySelector('.home-footnote')).not.toHaveTextContent(
    /pace/,
  );
});

it('a month goes on the deck in place: the waveform stays, with focus on its bar', async () => {
  const user = userEvent.setup();
  mount();
  await screen.findByRole('region', { name: 'All history' });
  const group = within(strip()).getByRole('group');
  await user.click(screen.getByRole('button', { name: /^February 2025/ }));
  await user.keyboard('{ArrowLeft}');
  const view = screen.getByRole('region', { name: 'January 2025' });
  expect(
    within(view).getByRole('heading', { name: 'On the deck · January 2025' }),
  ).toBeInTheDocument();
  expect(view).toContainElement(strip());
  expect(within(strip()).getByRole('group')).toBe(group);
  expect(screen.getByRole('button', { name: /^January 2025/ })).toHaveFocus();
  expect(view.querySelector('.home-deck-sub')).toHaveTextContent(
    'The leading artist of January 2025, 10 listens ahead of BETA. Most played song: Song one, 7 listens.',
  );
  expect(figure(view, 'of the month’s counted listens')).toHaveTextContent(
    '40.0%',
  );
  expect(within(strip()).getByText('Jan 2025').parentElement).toHaveTextContent(
    'Jan 2025 ALPHA 40%',
  );
  expect(within(view).getByText(/^Fewer than 40 listens/)).toBeInTheDocument();
});

it('steps through listened months in place, skipping gaps, and keeps focus at the ends', async () => {
  const user = userEvent.setup();
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  mount();
  const view = await screen.findByRole('region', { name: 'All history' });
  const later = within(view).getByRole('button', { name: 'Later month' });
  expect(later).toHaveAttribute('aria-disabled', 'true');
  const earlier = within(view).getByRole('button', { name: 'Latest month' });
  await user.click(earlier);
  expect(
    screen.getByRole('region', { name: 'February 2025' }),
  ).toBeInTheDocument();
  expect(earlier).toHaveAccessibleName('Earlier month');
  expect(earlier).toHaveFocus();
  expect(pressed()).toEqual([
    screen.getByRole('button', { name: /^February 2025/ }),
  ]);
  // December had no listening: the deck skips it.
  await user.click(earlier);
  expect(
    screen.getByRole('region', { name: 'January 2025' }),
  ).toBeInTheDocument();
  expect(later).toHaveAttribute('aria-disabled', 'false');
  await user.click(earlier);
  expect(
    screen.getByRole('region', { name: 'November 2024' }),
  ).toBeInTheDocument();
  expect(earlier).toHaveAttribute('aria-disabled', 'true');
  await user.click(earlier);
  expect(
    screen.getByRole('region', { name: 'November 2024' }),
  ).toBeInTheDocument();
  expect(earlier).toHaveFocus();
  await user.click(later);
  expect(
    screen.getByRole('region', { name: 'January 2025' }),
  ).toBeInTheDocument();
  expect(scroll).not.toHaveBeenCalled();
  // @ts-expect-error jsdom has no scrollIntoView of its own to restore.
  delete Element.prototype.scrollIntoView;
});

it('Pause motion holds the tile’s loops until Play motion', async () => {
  const user = userEvent.setup();
  mount();
  await screen.findByRole('region', { name: 'All history' });
  const pause = within(deck()).getByRole('button', { name: 'Pause motion' });
  expect(deck()).not.toHaveAttribute('data-paused');
  // The loops it holds are inside the tile: the kicker's bars and the live month.
  expect(deck()).toContainElement(
    document.querySelector('.home-kicker .kit-eq'),
  );
  expect(deck()).toContainElement(
    screen.getByRole('button', { name: /^February 2025/ }),
  );
  expect(
    screen.getByRole('button', { name: /^February 2025/ }),
  ).toHaveAttribute('data-live');
  await user.click(pause);
  expect(deck()).toHaveAttribute('data-paused');
  expect(pause).toHaveAccessibleName('Play motion');
  expect(pause).toHaveFocus();
  await user.click(pause);
  expect(deck()).not.toHaveAttribute('data-paused');
});

it('sets a CJK leader in its own spacing', async () => {
  mount(vi.fn(), {
    ...timeline,
    summary: summary({ leaders: [leader('植田真梨恵', 40, 40 / 112)] }),
  });
  const name = (
    await screen.findByRole('button', { name: '植田真梨恵' })
  ).closest('.home-deck-name')!;
  expect(name).toHaveAttribute('data-cjk');
  expect(name).not.toHaveAttribute('data-long');
});
```

Make these changes in `tests/ui/gallery.test.tsx`:

- "opens a month on its leading artist…":
  - The heading becomes `'On the deck · March 2025'`.
  - `figure('counted listens')` with `'40 of 100'` becomes `expect(figure('counted listens that month')).toHaveTextContent(/^counted listens that month100$/)`.
  - The totals-line assertion becomes `expect(figure('measured hours that month')).toHaveTextContent(/^measured hours that month1$/)`.
- "loads the hero image first…":
  - The `sizes` regex becomes `/^\(max-width: 860px\) 100vw, 420px$/`.
  - Add these, before the loop over `others`, which then also covers the blurred copy (it must be lazy, with `sizes="auto, 640px"`):

    ```ts
    const glow = detail.querySelector('.home-deck-amb')!;
    expect(glow).toHaveAttribute('aria-hidden', 'true');
    expect(glow.querySelector('img')).toHaveAttribute('alt', '');
    expect(glow.querySelector('img')).toHaveAttribute('src', portrait);
    ```

- "keeps a month without artist names honest": `getByText(/measured time unknown/)` becomes `expect(figure('measured hours that month')).toHaveTextContent(/unknown$/)`. Define `figure` locally, as that file's first test does.

Make these changes in the names tests. The month's total now reads as a figure, not as a totals line:

- In `tests/ui/home-names.test.tsx`, "keeps the timeline and month detail working when both requests fail": `getByText(/50 counted listens/)` becomes `expect(within(screen.getByRole('region', { name: 'February 2025' })).getByText('counted listens that month').parentElement).toHaveTextContent(/^counted listens that month50$/)`.
- In `tests/ui/home-names-chunk.test.tsx`: `toHaveTextContent('50 counted listens')` becomes `toHaveTextContent('counted listens that month50')`.

Make these changes in `tests/ui/style-contract.test.ts`:

- Add `'src/components/home/deck.css'` to `OWNED`.
- The `.home-hero-blank` test reads `deck.css` and matches `/\.home-deck-blank \{\s*background: var\(--surface-soft\);\s*\}/`.
- In "keeps the pill look and record internals in the kit", add `deck.css` to `pages`, and add `expect(read('src/components/home/home.css') + read('src/components/home/deck.css')).not.toMatch(/\.kit-(wave|replay)/)`.

- [ ] **Step 2: Run the tests to watch them fail**

Run: `npx vitest run tests/ui/home.test.tsx tests/ui/gallery.test.tsx tests/ui/style-contract.test.ts`

Expected: the rewritten and new tests FAIL, because there is no deck tile, no kicker of the new form, and no `deck.css`.

- [ ] **Step 3: Implement**, as specified in this task's Interfaces and tables:

- `entity-detail.ts`
- `EntityDialog.tsx`
- `LeaderDetail.tsx`
- `MonthDetail.tsx`
- `MonthScrubber.tsx`
- `NowPlayingDeck.tsx` with `deck.css`
- `Home.tsx`
- `home.css`

- [ ] **Step 4: Run the whole UI suite**

Run: `npx vitest run`

Expected: all pass.

- `home-names.test.tsx` and `home-names-chunk.test.tsx` need only the two edits above. Their region and strip queries still hold, because the scrubber keeps its region name and the view keeps its name.
- The planner swept every other test that mounts Home, and none asserts a moved or removed string:
  - `month-card.test.tsx` finds Save card inside the month region, which still holds.
  - `music-stats`, `theme`, `period-years` and `analytics-loading` mount an empty timeline.
  - `prefetch` mocks Home.
- If another line fails, fix the code, not the test, unless that line asserts phase 1's layout (R1) or its totals line (H5). Report any such edit.

- [ ] **Step 5: Amend the spec and the notes**

In `specs/2026-11-19-site-motion/spec.md`:

1. In the proposals table, rename the column "Behaviour reference" to "Reference". Row 01 then reads `` `reference/01-now-playing.html` (visual target) ``.
2. After the paragraph that begins "**The mockups are behaviour references…**", add:

   "**Except Home.** The owner approved 01's look as well as its behaviour: "I liked this and it's not there". For Home, `reference/01-now-playing.html` is the visual target.
   - Home matches its composition, proportions, hierarchy and effects.
   - Home adapts only colours (tokens and `identityColor`), the 13px floor, the figures (from `/api/home-timeline`) and the kit parts.
   - Where 01 breaks this contract, the contract wins. `home-v2-plan.md` lists each substitution."

3. In Colour, Goals, append: "Home's next listens mark (01's flag and gap) is gold, `--tier-gold`."
4. In the kit table's `Waveform` row, append: "Home v2 adds a mirrored, glowing look, a goal flag past the last bar, a playhead tag, band details and a live bar."
5. In Phases, under phase 1's "Home as Now Playing" item, add: "Rebuilt to 01's look by Home v2 (`home-v2-plan.md`), which reverses rulings R1 and R2."

In `specs/2026-11-19-site-motion/phase-1-notes.md`, append " — **Reversed by Home v2** (`home-v2-plan.md` H6)." to R1 and to R2.

- [ ] **Step 6: Run every gate**

Run: `bun run lint && npx tsc -b && bun run format:check && npx vitest run`

Expected: all pass.

- [ ] **Step 7: Commit**

```bash
git add src/components/home tests/ui/home.test.tsx tests/ui/gallery.test.tsx tests/ui/home-names.test.tsx tests/ui/home-names-chunk.test.tsx tests/ui/style-contract.test.ts specs/2026-11-19-site-motion/spec.md specs/2026-11-19-site-motion/phase-1-notes.md
git commit -m "feat(home): one Now playing deck, to mockup 01: leader, transport, waveform, clock and goal in one tile

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4 (controller): side by side with 01, bundle, screenshots (blocking)

Phase 1 passed its tests and still failed the owner. This task decides whether the work is done.

- [ ] **Step 1: Bundle.** Run `npx vite build` and compare against the Task 1 Step 0 baseline. Sizes are in kB gzip:

  | Chunk                 | Budget |
  | --------------------- | ------ |
  | entry `index-*.js`    | ±0.1   |
  | `Home-*.js`           | +3.0   |
  | `Home-*.css`          | +1.5   |
  | shared kit chunk (JS) | +0.6   |

  Over budget means a reason in the report, or a cut.

- [ ] **Step 2: Side by side.**
  - Open `reference/01-now-playing.html` and the running app's Home on a real archive, together.
  - Check both at 1280px and at 375px, in dark and in light.
  - Tick each item, or file a fix:
  1. **Deck top.**
     - The art is square on the left, 420px wide, with `--radius-art` and a tinted shadow.
     - The kicker has its equalizer.
     - The name is huge, and a CJK name fits.
     - The sentence is there.
     - The share is the hero figure, with "of your N counted listens" under it.
     - The two side figures are there.
  2. **Transport.**
     - Prev, "Replay since <year>" in the leader's colour, and next.
     - Pause motion sits at the right.
     - Back appears in month view.
     - On phones it is a four-column grid.
  3. **Waveform in the same tile.**
     - Mirrored, rounded bars glow in dark and do not glow in light.
     - Partial months are hollow.
     - The playhead has its knob and the "Last listen" tag.
     - The dashed gold flag and its label sit past the last bar.
     - Bands are labelled "<name>, N months in a row" where they fit.
     - The year axis is there.
  4. **Bottom row.** The odometer total with hours on the left. On the right, the gold gap and its sentence (All history only).
  5. **The how-to-read line** under the tile body.
  6. **Ambient glow.** The two identity-tinted washes plus the blurred art copy. They cross-fade when a month is chosen.

- [ ] **Step 3: Motion.**
  - The moment plays once per session.
  - Replay replays it.
  - Pause freezes the equalizer and the live bar.
  - Pause during the moment rests in the final state after 2s.
  - The OS reduced-motion setting and the app's "Reduce graph motion" both show final states and hide Replay and Pause.
- [ ] **Step 4: Edges at 375px.**
  - There is no sideways scroll on Home in either view.
  - A 240-month archive still scrubs.
  - The flag label is hidden.
  - A CJK name wraps.
- [ ] **Step 5: Screenshots to the owner.**
  - Send the summary and a month, at 1280px and 375px, in both themes.
  - Send them next to the mockup's own screenshot.
  - Include rulings H1–H7 for the owner's yes.
