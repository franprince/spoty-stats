# Kit completion (kit 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phases 2–4 will fan out in parallel. Before that, finish the shared motion kit:

- `Turntable`, `TapeDeck`, `TapeSpine` and `Sleeve` exist once, in `src/components/motion/`.
- The parked rulings R19–R22 are settled.
- `useInView` shares one observer.
- A dev-only kit gallery shows every part for visual QA.

**Architecture:**

- Each part is one component and one CSS file with its own `kit-*` prefix. Helpers that carry numbers live in `.ts` files.
- Motion follows one model: entrance, loop and state change, set out in the table below.
- The gallery lives outside the kit, in `src/dev/kit-gallery/`.
  - `main.tsx` mounts it only behind `import.meta.env.DEV`, before the app.
  - It finds one section file per part with `import.meta.glob`, so parallel phases add files instead of editing a shared list.

**Tech Stack:** React 19, Vite 7, plain CSS, TypeScript 5.9, and Vitest 4 with Testing Library and user-event (jsdom).

**Spec:**

- `specs/2026-11-19-site-motion/spec.md` is binding, in particular "The style contract" and "One of each part".
- `specs/2026-11-19-site-motion/phase-1-notes.md` holds rulings R1–R22.
- The frozen phase-1 kit is the source of truth for conventions.
- Behaviour references:
  - `reference/02-time-machine.html`: deck, tower
  - `reference/03-countdown.html`: sleeves
  - `reference/05-discography.html`: turntable, grooves
  - `reference/07-celebrations.html`: drop
- No colour, radius or timing is copied from the mockups.

## Global Constraints

**Every commit**

- Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. It never has a "Generated with Claude Code" line.
- Before each commit, these must pass:
  - `bun run lint`
  - `npx tsc -b`
  - `bun run format:check` (`bun run format` fixes it)
  - `npx vitest run`
- Never use bare `git stash`: the stash stack is shared across worktrees. Use a WIP commit instead.

**Layout and type**

- No text under 13px.
  - Write `font-size` as a longhand. The `font:` shorthand slips past the guard.
  - A `clamp()` minimum is at least 13px.
- At 375px wide, nothing scrolls sideways.
- Both themes.

**Reduced motion**

- Reduced motion means the OS setting `prefers-reduced-motion: reduce` and the app's `<html data-reduce-motion>`.
- Every rule inside a `@media (prefers-reduced-motion: reduce)` block is repeated verbatim under `:root[data-reduce-motion] `. `style-contract.test.ts` enforces this for every motion CSS file.
- `motion.css` stops only animations inside `[data-moment]` roots. Each part guards its own transitions, and its `enter` entrances, itself.
- A guard is at least as specific as the rule it stops, and comes after it in the file. Give it the same selector, with an attribute present rather than equal (for example `[data-reels]` against `[data-reels='play']`). Declare transitions on the plain part class, so `transition: none` on that class wins.

**Kit conventions** (copied from the frozen kit)

- Classes are `kit-*`, with one CSS file per part, and a file names only its own prefix.
- A part that may sit in a button renders only `span`s. An `aria-hidden` inline `svg` is allowed.
- Decorative parts are `aria-hidden="true"`, and the caller says the same thing in words.
- Entrances run under `[data-moment='play']`, never on the moment root itself.
- Loops pause under `[data-offscreen]`, via `useInView`, and a part observes only while it loops.
- Tokens only: no hex, `rgb()` or `hsl()`, and no literal radius of 8px or more, in kit CSS.
- Staggers are `min(var(--i) * Nms, 800ms)`, with `--i` always set inline.
- Every entrance (duration plus delay) ends within `MOMENT_MS` (2000ms).
- `.tsx` files export only components, types and primitive constants (react-refresh is an **error** here). Objects and functions go in `.ts` files.
- Parts take pictures as `ReactNode` slots, like `Vinyl`'s `label`.
- No kit file imports from `../home/`, `../moments/` or `src/dev/`.

**Scope**

- Out of scope:
  - Plaque and Medal (phase 2)
  - Countdown (phase 3)
  - Shelf (phase 4)
- No production page uses the new parts in this step.

## Motion model

| Part      | Entrance (once)                                                                 | Loop (paused off-screen)                | State change (a transition, guarded)                                                    |
| --------- | ------------------------------------------------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------- |
| Turntable | The record drops, then the arm swings on. Runs under the page moment or `enter` | The record turns while `playing`        | The arm follows `progress`; passed grooves light                                        |
| TapeDeck  | None of its own. The counter's `Odometer` rolls in under the moment             | The hubs turn unless `reels` is `still` | The counter rolls from value to value (`roll`), packs resize, and the VU needle settles |
| TapeSpine | Slides into the rack, staggered. Runs under the page moment only                | None, so it creates no observer         | `current` pulls the tape out                                                            |
| Sleeve    | Flips in, staggered. Runs under the page moment or `enter`                      | The record turns when it is `out`       | The record slides between `peek` and `out`                                              |

**`enter`** (on Turntable and Sleeve) is an entrance the user starts:

- It plays the entrance now, outside the page's moment.
- A page sets it in answer to an action, such as pulling a record, flipping the crate, or the next unlock in a queue. It never sets it on page open.
- The page keys the part on the item, so each new item enters.

Parts own no timers. Pages drive sequences, such as stepping year by year, by changing props.

## Review Focus

1. **Long CJK names at 375px**, on spine titles, deck subtitles and sleeve art. The whole name stays in the DOM and wraps (`overflow-wrap: anywhere`, two-line clamp) with no sideways scroll. Tested in Task 4, with a gallery check in Task 6.
2. **A blank tape with no picture or colour.** The photo slot and stripe stay, dashed, so the label never shifts between a blank year and a full one. Tested in Task 4.
3. **Numbers out of range or missing**: progress, level or share below 0, above 1, or NaN. All are clamped to 0–1, and NaN becomes 0. Tested by `clamp01` in Task 3 and by the deck and turntable tests.
4. **Reduced motion switched mid-visit.** A moment is never marked seen while reduced motion is on, and it plays once motion is back. Replay is hidden while motion is reduced. Tested in Task 1 and Task 2.
5. **Hundreds of parts on one page**, such as phase 3 lists or a 300-spine tower:
   - one IntersectionObserver serves every `useInView`
   - spines create none
   - staggers are capped at 800ms

   Tested in Task 1 and Task 4.

---

## File structure

**Create in `src/components/motion/`:**

- `clamp.ts`
- `turntable-geometry.ts`, `Turntable.tsx`, `turntable.css`
- `TapeDeck.tsx`, `tape-deck.css`
- `TapeSpine.tsx`, `tape-spine.css`
- `Sleeve.tsx`, `sleeve.css`

**Create in `src/dev/kit-gallery/`:**

- `KitGallery.tsx`: the page
- `Tile.tsx`: a rounded tile, which can be its own moment root
- `section.ts`: the section module type
- `fixtures.ts`: names
- `Picture.tsx`: a `Frame` with no media
- `kit-gallery.css`
- `sections/<part>.tsx`: one file per part

**Create in `tests/ui/`:**

- `fixtures/observer.ts`
- `motion-turntable.test.tsx`
- `motion-tape.test.tsx`
- `motion-sleeve.test.tsx`
- `kit-gallery.test.tsx`

**Create in `specs/2026-11-19-site-motion/`:**

- `kit-2-notes.md`

**Modify:**

- `useMoment.ts`: R19 and R22
- `useInView.ts`: one shared observer
- `TierPill.tsx` and `tier-pill.css`: R20 and R21
- `Vinyl.tsx` and `vinyl.css`: a turning face, and `turn`
- `Odometer.tsx` and `odometer.css`: `roll`
- `moments/Badge.tsx` and `moments/moments.css`: R20 and R21
- `src/index.css`: object tokens
- `src/main.tsx`: the dev gate
- `tests/ui/motion-hooks.test.tsx`, `motion-kit.test.tsx`, `style-contract.test.ts`
- `spec.md`: in Task 6 only

---

### Task 1: Rulings R19–R22 and one shared observer

**Files:**

- Create: `tests/ui/fixtures/observer.ts`
- Modify:
  - `src/components/motion/useMoment.ts`
  - `src/components/motion/useInView.ts`
  - `src/components/motion/TierPill.tsx`
  - `src/components/motion/tier-pill.css`
  - `src/components/moments/Badge.tsx`
  - `src/components/moments/moments.css` (`.ms-badge-large .ms-pill`)
- Test:
  - `tests/ui/motion-hooks.test.tsx`
  - `tests/ui/motion-kit.test.tsx`
  - `tests/ui/style-contract.test.ts`

**Interfaces:**

- Produces:
  - `useMoment(id, root, { ready, scope })`: the signature is unchanged.
    - **R22:** it never marks a moment seen while `reducedMotion` is on (OS or app). Its internal state stays `play`, so turning motion back on while mounted plays the moment and marks it then.
    - **R19:** an id or scope change from a playing moment to another playing moment restarts the entrances in place. The root passes through `data-moment="still"` for one style flush, so pages need not remount. This supersedes R19's "key on the id".
  - `useInView<T extends Element>(): (node: T | null) => (() => void) | undefined`: the signature is unchanged. It is backed by one lazily created module-level `IntersectionObserver` (`threshold: 0`):
    - The callback toggles `data-offscreen` on each `entry.target`, in order, so the last entry wins.
    - Cleanup calls `unobserve(node)`.
    - When the last node goes, it calls `disconnect()` and drops the instance.
  - `TierPill({ tier?: Tier; text: string; spoken?: string; size?: 'small' | 'large'; className?: string })`:
    - With no tier, there is no `data-tier` and no `--pill-tier`, and the pill wears the surface colours.
    - `size="large"` sets `data-size="large"`. `small`, the default, sets no attribute.
  - `Badge({ tier?: Tier, ... })`: `'plain'` is gone. The class is ``tier ? `tier-${tier}` : 'tier-plain'``, which keeps the literal `'plain'` out of the file for the test below. The `.tier-plain` rule in `index.css` stays, because it colours the small badge's ring. Badge passes `size` to `TierPill`.
  - **R20 rule:** a kit part spells "no tier" by omitting `tier`. This covers Vinyl, TierPill, Turntable and Sleeve now, and Plaque and Medal in phase 2.
    - `albumCertification` stays data: `tier: null` beside `mark: null`.
    - Callers translate with `?? undefined`, as `LeaderDetail` already does.
    - Nothing passes `'plain'` today. Only Badge's type and TierPill allowed it.
  - `stubObserver()` and `leaveView(io, node)`, in `tests/ui/fixtures/observer.ts`:
    - `stubObserver()` returns `{ instances: number; callback; observe; unobserve; disconnect }`. `instances` counts constructions.
    - `leaveView(io, node)` fires `[{ target: node, isIntersecting: false }]`.

- [ ] **Step 1: Move the observer stub to `tests/ui/fixtures/observer.ts` and fire entries with a `target`**

  - Replace the local `stubObserver` and `leaveView` in `motion-hooks.test.tsx` and `motion-kit.test.tsx` with imports.
  - Add `target: node` to every entry those files fire. That includes "marks a node off-screen and back", whose `disconnect` assertion stays 1.
  - Check `grep -rn IntersectionObserver tests/ui`. The stubs in `story-motion` and `listening-stories` have no `unobserve`. If a kit part renders there, add `unobserve() {}` to that stub.

- [ ] **Step 2: Write the failing tests**

In `motion-hooks.test.tsx` (`Seen` takes an `id` for its test id):

```tsx
function Pair({ both }: { both: boolean }) {
  return (
    <>
      <Seen id="a" />
      {both && <Seen id="b" />}
    </>
  );
}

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
  expect(watch.takeRecords().map((r) => r.oldValue)).toEqual(['play', 'still']);
  expect(root).toHaveAttribute('data-moment', 'play');
  expect(screen.getByTestId('root')).toBe(root);
  expect(screen.getByRole('button', { name: 'Replay' })).toBe(replay);
  expect(sessionStorage.getItem('spotystats-moment:second')).toBe('1');
  act(() => vi.advanceTimersByTime(MOMENT_MS));
  expect(root).toHaveAttribute('data-moment', 'still');
  watch.disconnect();
});
```

In `motion-kit.test.tsx`, replace the `tier="plain"` half of "TierPill shows its short text…" with `<TierPill text="250" />`. It asserts the same things: no `data-tier`, no `--pill-tier`, no `.sr-only`, and the text `250`. Then add:

```tsx
it('TierPill comes large, and wears the surface without a tier', () => {
  const { container } = render(
    <TierPill tier="gold" text="10K" size="large" />,
  );
  expect(container.firstElementChild).toHaveAttribute('data-size', 'large');
  const { container: small } = render(<TierPill tier="gold" text="10K" />);
  expect(small.firstElementChild).not.toHaveAttribute('data-size');
  const css = readFileSync('src/components/motion/tier-pill.css', 'utf8');
  expect(css).toMatch(
    /\.kit-pill\[data-size='large'\] \{\s*padding: 3px 10px;\s*font-size: 15px;\s*\}/,
  );
  expect(css).toMatch(
    /\.kit-pill:not\(\[data-tier\]\) \{\s*background: var\(--surface-soft\);\s*color: var\(--text\);\s*\}/,
  );
  expect(css).not.toMatch(/plain/);
});
```

In `style-contract.test.ts`:

```ts
it("leaves the large pill's size to the kit, and 'plain' to no one", () => {
  const css = read('src/components/moments/moments.css');
  expect(block(css, /\n\.ms-badge-large \.ms-pill \{([^}]*)\}/).trim()).toBe(
    'margin-top: -13px;',
  );
  expect(read('src/components/moments/Badge.tsx')).not.toMatch(/'plain'/);
  expect(read('src/components/motion/TierPill.tsx')).not.toMatch(/'plain'/);
});

// One CSS file per part: a part's file names only its own kit classes.
// Each new part registers its prefix here.
const PREFIX: Record<string, string> = {
  equalizer: 'kit-eq',
  flaps: 'kit-flap',
  odometer: 'kit-odo',
  'tier-pill': 'kit-pill',
  vinyl: 'kit-vinyl',
  waveform: 'kit-wave',
};
it.each(motion().filter((path) => !path.endsWith('/motion.css')))(
  '%s names only its own kit classes',
  (path) => {
    const part = path.slice(path.lastIndexOf('/') + 1, -'.css'.length);
    expect(PREFIX[part], `register ${part}'s prefix`).toBeDefined();
    const foreign = [...read(path).matchAll(/\.(kit-[a-z0-9-]+)/g)]
      .map((m) => m[1])
      .filter((name) => !name.startsWith(PREFIX[part]));
    expect(foreign).toEqual([]);
  },
);
```

Also extend the `OWNED` per-file test so that, for each motion CSS file, every `font-size:\s*clamp\(\s*(\d+(?:\.\d+)?)px` minimum is at least 13.

- [ ] **Step 3: Run the tests and see them fail**

Run: `npx vitest run tests/ui/motion-hooks.test.tsx tests/ui/motion-kit.test.tsx tests/ui/style-contract.test.ts`

Expected: FAIL:

- instances is 2, not 1
- storage is `'1'` where null was expected
- the old values come out `[]`, not `['play','still']`
- `data-size` is missing
- the `.ms-badge-large .ms-pill` body still holds the padding and font-size

- [ ] **Step 4: Implement**

- **`useMoment.ts`:**
  - In the marking effect, add `reducedMotion` to the guard and the dependency list (`if (!ready || state !== 'play' || reducedMotion) return;`).
  - Add one `useLayoutEffect([id, scope, shown])`. Here `shown` is the returned state. The effect keeps the last `{ id, scope, shown }` in a ref.
    - When the id or scope changed, and both the last and the current `shown` are `'play'`, it sets the root's `data-moment` to `'still'`, reads `getBoundingClientRect()`, and sets it back to `'play'`.
    - Do not call `flushSync` inside an effect.
  - Update the doc comment. It should say:
    - an id change restarts entrances in place
    - under reduced motion nothing is marked
    - turning motion back on plays the moment
- **`useInView.ts`:** a module-level `{ observer, count }` as described in Interfaces. With no `IntersectionObserver`, it does nothing, as now.
- **`TierPill.tsx` and `tier-pill.css`:**
  - Use `data-tier={tier}`, which is absent when there is no tier.
  - Replace `[data-tier='plain']` with `.kit-pill:not([data-tier])`.
  - Add the `data-size='large'` rule, moving `padding: 3px 10px; font-size: 15px` there from `moments.css`.
- **`Badge.tsx`:**
  - Type it as `tier?: Tier`.
  - Pass `tier={tier}` to Vinyl and `size={size}` to TierPill.
- **`moments.css`:** keep only `margin-top: -13px` in `.ms-badge-large .ms-pill`.

- [ ] **Step 5: Run the whole suite and the gates**

Run: `npx vitest run && bun run lint && npx tsc -b && bun run format:check`

Expected: all pass. The milestone and home tests are unchanged.

- [ ] **Step 6: Commit**

```bash
git add src/components/motion/useMoment.ts src/components/motion/useInView.ts src/components/motion/TierPill.tsx src/components/motion/tier-pill.css src/components/moments/Badge.tsx src/components/moments/moments.css tests/ui
git commit -F - <<'EOF'
fix(motion): moments wait for motion, one observer, one spelling of no tier

R22: no moment is marked seen under reduced motion. R19: a playing id change
restarts entrances in place. R20: no tier is an absent tier. R21: TierPill
size. useInView shares one IntersectionObserver.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 2: Kit gallery (development only)

**Files:**

- Create, in `src/dev/kit-gallery/`:
  - `KitGallery.tsx`, `Tile.tsx`, `section.ts`, `fixtures.ts`, `Picture.tsx`, `kit-gallery.css`
  - `sections/odometer.tsx`, `flaps.tsx`, `equalizer.tsx`, `vinyl.tsx`, `tier-pill.tsx`, `waveform.tsx`
- Modify:
  - `src/main.tsx`
  - `tests/ui/style-contract.test.ts`: add `'src/dev/kit-gallery/kit-gallery.css'` to `OWNED`
- Test: `tests/ui/kit-gallery.test.tsx`. The name `gallery.test.tsx` is already taken.

**Interfaces:**

- Consumes:
  - `TierPill` `size`, from Task 1
  - `useMoment`, `MOMENT_MS`, `MomentReplay`
  - `MotionPreference` (from `StoryControls`)
  - `useReduceMotionAttribute`
  - `useTheme`
  - `ThemeToggle`
  - `Frame` (from `home/Frame`), which the gallery may import because it is not kit
- Produces:
  - `section.ts`: `export type SectionModule = { title: string; order: number; Section: () => ReactNode }`.
  - **Section file contract.** `src/dev/kit-gallery/sections/<part>.tsx` exports:
    - `const title = '<Part>'`
    - `const order = <n>`
    - `function Section()`, which returns that part's `Tile`s
  - **Order slots:**

    | Owner      | Slots                                                                   |
    | ---------- | ----------------------------------------------------------------------- |
    | Frozen kit | Odometer 10, Flaps 20, Equalizer 30, Vinyl 40, TierPill 50, Waveform 60 |
    | Kit 2      | Turntable 70, TapeDeck 80, TapeSpine 90, Sleeve 100                     |
    | Phase 2    | 200–299                                                                 |
    | Phase 3    | 300–399                                                                 |
    | Phase 4    | 400–499                                                                 |
    | Phase 5    | 500–599                                                                 |

  - `Tile({ title, moment, children }: { title: string; moment?: string; children: ReactNode })` renders an `<article class="kit-gallery-tile">` named by its `<h3>`. With `moment`, the tile is its own moment root:
    - `useMoment('kit-gallery:' + moment, ref)`
    - `data-moment` on the article
    - a `MomentReplay` after the `<h3>`

    Split it into two inner components, so that no hook is called conditionally.

  - `fixtures.ts`: `export const NAMES = { short: 'Pearl Jam', long: 'The Smashing Pumpkins', cjk: '植田真梨恵', longCjk: 'ずっと真夜中でいいのに。' }`.
  - `Picture({ name, size = '120px' }: { name: string; size?: string })`: a `Frame` with no media, showing initials on the identity colour (no network).
  - `KitGallery()`, a page:
    - It calls `useTheme()` and `useReduceMotionAttribute()` itself, because it mounts without `App`.
    - Its header has an `<h1>Kit gallery</h1>`, one line ("Development only. Each tile is its own moment; Replay plays it again."), `ThemeToggle` and `MotionPreference`.
    - Then come the sections from `import.meta.glob<SectionModule>('./sections/*.tsx', { eager: true })`, sorted by `order`. Each is a `<section aria-labelledby>` with an `<h2>{title}</h2>` and a tile grid.

- [ ] **Step 1: Write the failing test**

```tsx
// tests/ui/kit-gallery.test.tsx
const KIT = ['Odometer', 'Flaps', 'Equalizer', 'Vinyl', 'TierPill', 'Waveform'];

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  vi.useRealTimers();
});

it('shows each kit part as a section of tiles, in kit order', () => {
  render(<KitGallery />);
  expect(
    screen.getByRole('heading', { level: 1, name: 'Kit gallery' }),
  ).toBeInTheDocument();
  const parts = screen
    .getAllByRole('heading', { level: 2 })
    .map((h) => h.textContent!);
  expect(parts.slice(0, KIT.length)).toEqual(KIT);
  for (const part of parts)
    expect(
      within(screen.getByRole('region', { name: part })).getAllByRole('article')
        .length,
    ).toBeGreaterThan(0);
});

it("replays one tile's moment without touching the others", async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  render(<KitGallery />);
  act(() => vi.advanceTimersByTime(MOMENT_MS));
  expect(document.querySelector("[data-moment='play']")).toBeNull();
  const tile = within(
    screen.getByRole('region', { name: 'Odometer' }),
  ).getAllByRole('article')[0];
  await user.click(within(tile).getByRole('button', { name: 'Replay' }));
  expect(tile).toHaveAttribute('data-moment', 'play');
  expect(document.querySelectorAll("[data-moment='play']")).toHaveLength(1);
});

it('follows the theme and the motion choice', async () => {
  const user = userEvent.setup();
  render(<KitGallery />);
  const html = document.documentElement;
  const before = html.dataset.theme;
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }));
  expect(html.dataset.theme).not.toBe(before);
  expect(
    screen.getAllByRole('button', { name: 'Replay' }).length,
  ).toBeGreaterThan(0);
  await user.click(
    screen.getByRole('checkbox', { name: 'Reduce graph motion' }),
  );
  expect(html).toHaveAttribute('data-reduce-motion');
  expect(screen.queryAllByRole('button', { name: 'Replay' })).toHaveLength(0);
  expect(document.querySelector("[data-moment='play']")).toBeNull();
});

it('is mounted only in development, ahead of the app', () => {
  const main = readFileSync('src/main.tsx', 'utf8');
  expect(main).toMatch(
    /if \(\s*import\.meta\.env\.DEV &&\s*new URLSearchParams\(location\.search\)\.get\('kit'\) === 'gallery'\s*\)/,
  );
  expect(main).toMatch(/import\('\.\/dev\/kit-gallery\/KitGallery'\)/);
  expect(main).not.toMatch(/^import .*dev\/kit-gallery/m);
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run tests/ui/kit-gallery.test.tsx`

Expected: FAIL. The import of `src/dev/kit-gallery/KitGallery` cannot be resolved.

- [ ] **Step 3: Gate the gallery in `src/main.tsx`**

- Create the root once.
- `if (import.meta.env.DEV && new URLSearchParams(location.search).get('kit') === 'gallery')`:
  - `void import('./dev/kit-gallery/KitGallery').then(({ KitGallery }) => root.render(<StrictMode><KitGallery /></StrictMode>))`
- `else` render the app exactly as today.
- Use no top-level `await`. The production build replaces `import.meta.env.DEV` with `false` and drops the branch, along with its chunk.

- [ ] **Step 4: Build the gallery shell and the six frozen-kit sections**

**`kit-gallery.css`**, using tokens only:

- The page is on `var(--bg)`, with 16px gutters, and 24px from 768px up.
- Tiles sit in a grid of `repeat(auto-fill, minmax(min(100%, 300px), 1fr))` with a 16px gap.
- A tile is on `var(--surface)`, with `border-radius: var(--poster-radius-panel)`, 16px padding, and `min-width: 0`.
- A tile's stage is a wrapping flex row with a 12px gap.
- `h3` is 15px.

**Sections:**

| Section   | Order | Tiles                                                                                                                                                                                                                                            |
| --------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Odometer  | 10    | "Rolling in" (moment, `12,345`); "Long" (moment, `1,234,567`)                                                                                                                                                                                    |
| Flaps     | 20    | "Flipping in" (moment, `13`); "A date" (moment, `19 NOV`)                                                                                                                                                                                        |
| Equalizer | 30    | "Near" (moment, `share={0.92} fast`); "Far" (`share={0.12}`); "Full" (`share={1}`); "Sized by values" (`values={[3, 9, 4, 12, 7]}`). Each sits in a 64px-high box                                                                                |
| Vinyl     | 40    | "Tiers": bronze, silver, gold, archive and none, at 96px, each with its `TierPill`. "Band near" (gold, `progress={0.92}`); "Band far" (`progress={0.08}`); "Room for a band" (`band`); "Spinning" (`spin`, label `<Picture name={NAMES.cjk} />`) |
| TierPill  | 50    | "Tiers": `1K`, `5K`, `10K`, `100K` and no tier `250`, with `spoken`. "Large": `size="large"`                                                                                                                                                     |
| Waveform  | 60    | "Scrubber" (moment): 36 bars over three years, coloured by `identityColor`, with a year `tick` on each January, one `disabled` gap and a `hollow` last bar. Two bands, one labelled `NAMES.longCjk`. The selection is held in `useState`         |

- [ ] **Step 5: Run the test and the gates**

Run: `npx vitest run tests/ui/kit-gallery.test.tsx tests/ui/style-contract.test.ts && bun run lint && npx tsc -b && bun run format:check`

Expected: PASS. Then run the full `npx vitest run`.

- [ ] **Step 6: Commit**

```bash
git add src/main.tsx src/dev/kit-gallery tests/ui/kit-gallery.test.tsx tests/ui/style-contract.test.ts
git commit -F - <<'EOF'
feat(dev): a kit gallery at ?kit=gallery, in development only

Each part is a section file, so phases add files instead of editing a list;
each tile is its own moment with a Replay.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 3: Turntable

**Files:**

- Create:
  - `src/components/motion/clamp.ts`
  - `src/components/motion/turntable-geometry.ts`
  - `src/components/motion/Turntable.tsx`
  - `src/components/motion/turntable.css`
  - `src/dev/kit-gallery/sections/turntable.tsx`
- Modify:
  - `src/components/motion/Vinyl.tsx` and `vinyl.css`
  - `src/index.css`: tokens
  - `tests/ui/style-contract.test.ts`: tokens; `PREFIX.turntable = 'kit-tt'`
  - `tests/ui/motion-kit.test.tsx`: Vinyl
  - `tests/ui/kit-gallery.test.tsx`: add `'Turntable'` to `KIT`
- Test: `tests/ui/motion-turntable.test.tsx`

**Interfaces:**

- Consumes: `useInView` (Task 1) through Vinyl; `Tier`.
- Produces:
  - `clamp01(value: number): number`: clamps to 0–1, and NaN becomes 0.
  - `type Groove = { share: number; color: string }`: one month. The share (0–1) of its leader sets the arc's length. The colour is a CSS colour such as `identityColor(key)`.
  - `GROOVE_OUTER = 47` and `GROOVE_INNER = 27`, in units of a 100-unit disc whose label edge is at 24.
  - `grooveRings(count: number): { r: number; stroke: number }[]`, outermost first:
    - `pitch = 20 / max(count, 6)`
    - `r_k = 47 − (k + 0.5) · pitch`
    - `stroke = 0.8 · pitch`
    - both rounded to 2 decimals
  - `litGrooves(progress: number, count: number): number` returns `ceil(clamp01(progress) · count)`.
  - `needleReach(progress: number, count: number): number` is the share of the 47→27 band the needle has crossed: `clamp01(progress) · (count ? count / max(count, 6) : 1)`.
  - `TURN = { 33: '1800ms', 45: '1333ms' } as const`: one turn at 33⅓ and at 45 rpm.
  - `Vinyl({ ..., face?: ReactNode, turn?: string })`:
    - `face` is drawn on the record, under the label, and turns with it.
    - `turn` is the duration of one turn. It is set inline as `--vinyl-turn`. `vinyl.css` declares `--vinyl-turn: 12s` on `.kit-vinyl`.
    - The DOM becomes `.kit-vinyl-disc > .kit-vinyl-face > [face, .kit-vinyl-label]`.
    - `spin` now turns `.kit-vinyl-face`, so the sheen and the tier's drop shadow stay put.
    - `z-index: 1` moves from `.kit-vinyl-label` to `.kit-vinyl-face`, which keeps the label above the sheen. A turning face is a stacking context, and a z-index on the label would be trapped inside it, so the sheen would paint over turning labels on Home and Milestones.
  - `Turntable(props)`:

    ```ts
    {
      label?: ReactNode;
      tier?: Tier;
      grooves?: readonly Groove[];
      progress?: number;
      playing?: boolean;
      rpm?: 33 | 45;
      enter?: boolean;
      size?: string;
      className?: string;
    }
    ```

    - Omitting `label` gives an empty platter.
    - `playing` counts only with a record.
    - The DOM:

      ```
      span.kit-tt[aria-hidden][data-playing?][data-enter?][data-empty?]
        style: --tt-size (default 100%), --tt-reach
        span.kit-tt-platter
          span.kit-tt-record          (only with a label)
            Vinyl(label, tier, spin=playing, turn=TURN[rpm], size="100%",
                  face=<svg class="kit-tt-grooves" viewBox="-50 -50 100 100">)
              one circle.kit-tt-groove per groove: r, stroke-width, pathLength="1",
              stroke-dasharray="<clamp01(share)> 1", style --groove,
              data-lit when k < litGrooves(progress, count)
        span.kit-tt-arm
          span.kit-tt-head
      ```

    - The doc comment says:
      - `enter` plays the drop now
      - the page keys the Turntable on its record, so each pulled record drops
      - the part is decorative, and the page names the record in words

- [ ] **Step 1: Write the failing tests** (`tests/ui/motion-turntable.test.tsx`)

```tsx
it('clamp01 and the groove geometry', () => {
  expect([clamp01(-1), clamp01(0.4), clamp01(2), clamp01(NaN)]).toEqual([
    0, 0.4, 1, 0,
  ]);
  expect(grooveRings(0)).toEqual([]);
  expect(grooveRings(2)).toEqual([
    { r: 45.33, stroke: 2.67 },
    { r: 42, stroke: 2.67 },
  ]);
  const forty = grooveRings(40);
  expect([forty[0], forty[39]]).toEqual([
    { r: 46.75, stroke: 0.4 },
    { r: 27.25, stroke: 0.4 },
  ]);
  expect([
    litGrooves(0, 4),
    litGrooves(0.01, 40),
    litGrooves(0.5, 2),
    litGrooves(1, 4),
    litGrooves(NaN, 4),
  ]).toEqual([0, 1, 1, 4, 0]);
  expect(needleReach(1, 4)).toBeCloseTo(2 / 3);
  expect([
    needleReach(0.5, 40),
    needleReach(2, 40),
    needleReach(-1, 4),
    needleReach(0.5, 0),
  ]).toEqual([0.5, 1, 0, 0.5]);
  expect(TURN).toEqual({ 33: '1800ms', 45: '1333ms' });
});

it('Turntable plays a record with its grooves', () => {
  const grooves = [
    { share: 0.5, color: 'var(--identity-1)' },
    { share: 1.4, color: 'var(--identity-2)' },
  ];
  const { container } = render(
    <Turntable
      label={<span>L</span>}
      tier="gold"
      grooves={grooves}
      progress={0.5}
      playing
      rpm={45}
      enter
      size="240px"
    />,
  );
  const root = container.firstElementChild as HTMLElement;
  expect(root).toHaveClass('kit-tt');
  expect(root).toHaveAttribute('aria-hidden', 'true');
  expect(root).toHaveAttribute('data-playing');
  expect(root).toHaveAttribute('data-enter');
  expect(root).not.toHaveAttribute('data-empty');
  expect(root.style.getPropertyValue('--tt-size')).toBe('240px');
  expect(Number(root.style.getPropertyValue('--tt-reach'))).toBeCloseTo(
    needleReach(0.5, 2),
  );
  const record = root.querySelector('.kit-tt-record .kit-vinyl') as HTMLElement;
  expect(record).toHaveAttribute('data-tier', 'gold');
  expect(record).toHaveAttribute('data-spin');
  expect(record.style.getPropertyValue('--vinyl-turn')).toBe('1333ms');
  const rings = [
    ...record.querySelectorAll(
      '.kit-vinyl-face svg.kit-tt-grooves circle.kit-tt-groove',
    ),
  ] as SVGElement[];
  expect(record.querySelectorAll('circle')).toHaveLength(2);
  expect(rings.map((c) => c.getAttribute('r'))).toEqual(['45.33', '42']);
  expect(rings.map((c) => c.getAttribute('stroke-width'))).toEqual([
    '2.67',
    '2.67',
  ]);
  expect(rings.map((c) => c.getAttribute('stroke-dasharray'))).toEqual([
    '0.5 1',
    '1 1',
  ]);
  expect(rings.every((c) => c.getAttribute('pathLength') === '1')).toBe(true);
  expect(rings.map((c) => c.hasAttribute('data-lit'))).toEqual([true, false]);
  expect(rings[0].style.getPropertyValue('--groove')).toBe('var(--identity-1)');
  expect(root.querySelector('.kit-tt-arm > .kit-tt-head')).not.toBeNull();
  expect(root.querySelectorAll(':not(span):not(svg):not(circle)')).toHaveLength(
    0,
  );
});

it('Turntable rests its arm when stopped, and holds an empty platter', () => {
  const io = stubObserver();
  const { container } = render(<Turntable label="L" />);
  const root = container.firstElementChild as HTMLElement;
  expect(root).not.toHaveAttribute('data-playing');
  const vinyl = root.querySelector('.kit-vinyl') as HTMLElement;
  expect(vinyl).not.toHaveAttribute('data-spin');
  expect(vinyl.style.getPropertyValue('--vinyl-turn')).toBe('1800ms');
  expect(root.querySelector('.kit-tt-grooves')).toBeNull();
  expect(io.instances).toBe(0);
  const { container: empty } = render(<Turntable playing />);
  const bare = empty.firstElementChild as HTMLElement;
  expect(bare).toHaveAttribute('data-empty');
  expect(bare).not.toHaveAttribute('data-playing');
  expect(bare.querySelector('.kit-tt-record')).toBeNull();
  expect(bare.style.getPropertyValue('--tt-size')).toBe('100%');
});

it('Turntable pauses its turning record off-screen', () => {
  const io = stubObserver();
  const { container } = render(<Turntable label="L" playing />);
  const vinyl = container.querySelector('.kit-vinyl')!;
  expect(io.observe).toHaveBeenCalledWith(vinyl);
  leaveView(io, vinyl);
  expect(vinyl).toHaveAttribute('data-offscreen');
});

it('Turntable drops the record, then swings the arm on, within MOMENT_MS', () => {
  const css = readFileSync(
    'src/components/motion/turntable.css',
    'utf8',
  ).replace(/\s+/g, ' ');
  // 640ms drop; the arm runs 560ms after it: 1200ms in all.
  expect(css).toContain(
    "[data-moment='play'] .kit-tt-record, .kit-tt[data-enter] .kit-tt-record { animation: kit-tt-drop calc(2 * var(--motion-base)) var(--ease-out) both; }",
  );
  expect(css).toContain(
    "[data-moment='play'] .kit-tt[data-playing] .kit-tt-arm, .kit-tt[data-enter][data-playing] .kit-tt-arm { animation: kit-tt-arm calc(var(--motion-moment) - 2 * var(--motion-base)) var(--ease-spring) calc(2 * var(--motion-base)) both; }",
  );
  expect(css).toMatch(
    /\.kit-tt-arm \{[^}]*transition: rotate var\(--motion-base\) var\(--ease-out\);/,
  );
  expect(css).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.kit-tt\[data-enter\] \.kit-tt-record[^{]*\{ animation: none; \}/,
  );
  expect(css).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.kit-tt-arm[^{]*\{ transition: none; \}/,
  );
});
```

In `motion-kit.test.tsx`:

```tsx
it('Vinyl turns its face, label and all, at its own speed', () => {
  const { container } = render(
    <Vinyl label="L" spin turn="1800ms" face={<svg data-testid="face" />} />,
  );
  const root = container.firstElementChild as HTMLElement;
  expect(root.style.getPropertyValue('--vinyl-turn')).toBe('1800ms');
  const face = root.querySelector('.kit-vinyl-disc > .kit-vinyl-face')!;
  expect(face.querySelector('[data-testid="face"]')).not.toBeNull();
  expect(face.querySelector('.kit-vinyl-label')).toHaveTextContent('L');
  const css = readFileSync('src/components/motion/vinyl.css', 'utf8');
  expect(css).toMatch(/\.kit-vinyl \{[^}]*--vinyl-turn: 12s;/);
  expect(css).toMatch(
    /\.kit-vinyl\[data-spin\] \.kit-vinyl-face \{\s*animation: kit-vinyl-spin var\(--vinyl-turn\) linear infinite;/,
  );
  expect(css).not.toMatch(/\[data-spin\] \.kit-vinyl-label/);
  // The label stays above the sheen while it turns: the z-index is on the turning layer.
  expect(css).toMatch(/\.kit-vinyl-face \{[^}]*z-index: 1;/);
  expect(css).not.toMatch(/\.kit-vinyl-label \{[^}]*z-index/);
  const { container: still } = render(<Vinyl label="L" />);
  expect(
    (still.firstElementChild as HTMLElement).style.getPropertyValue(
      '--vinyl-turn',
    ),
  ).toBe('');
});
```

In `style-contract.test.ts`:

- Add `turntable: 'kit-tt'` to `PREFIX`.
- The object-token test expects each of these in the first `:root` block, each defined exactly once:
  - `--object-shell: #26232b;`
  - `--object-platter: #19171b;`
  - `--object-metal: #c9c3ba;`
  - `--object-shadow: rgb(0 0 0 / 55%);`

In `kit-gallery.test.tsx`, append `'Turntable'` to `KIT`.

- [ ] **Step 2: Run the tests and see them fail**

Run: `npx vitest run tests/ui/motion-turntable.test.tsx tests/ui/motion-kit.test.tsx tests/ui/style-contract.test.ts tests/ui/kit-gallery.test.tsx`

Expected: FAIL. The modules are missing, there is no `.kit-vinyl-face`, the tokens are missing, and there is no Turntable section.

- [ ] **Step 3: Implement**

**`clamp.ts` and `turntable-geometry.ts`:** as in Interfaces.

**Vinyl:**

- Add the `.kit-vinyl-face` span (`position: absolute; inset: 0; border-radius: 50%`).
- Add the `face` and `turn` props.
- Move the spin, and both of its reduced-motion guards, from `.kit-vinyl-label` to `.kit-vinyl-face`.
- Move `z-index: 1` from the label to the face.

**`turntable.css`:**

- Shape and colours:
  - The plinth is `aspect-ratio: 5 / 4` and `width: var(--tt-size)`, on `--object-shell`, with `border-radius: var(--poster-radius-card)` and a shadow in `--object-shadow`.
  - The platter is a circle on `--object-platter`, on the plinth's left. The record nearly fills it.
  - The arm is `--object-metal`, and pivots near the top right.
- The arm's angle:
  - `.kit-tt` declares the starting values `--tt-arm-rest: -34deg; --tt-arm-out: -6deg; --tt-arm-in: 16deg`. Tune them in the gallery so the head sits over the outer groove at a reach of 0, and over radius 27 at a reach of 1.
  - At rest, the arm is `rotate: var(--tt-arm-rest)`.
  - While `[data-playing]`, it is `rotate: calc(var(--tt-arm-out) + var(--tt-reach) * (var(--tt-arm-in) - var(--tt-arm-out)))`.
  - It has `transition: rotate var(--motion-base) var(--ease-out)`.
- The grooves:
  - The `svg` is rotated −90deg, so arcs start at 12 o'clock.
  - `.kit-tt-groove` has `fill: none`, `stroke: var(--groove)`, opacity 0.35 (1 when `[data-lit]`) and `transition: opacity var(--motion-base) var(--ease-out)`.
- The entrance rules: exactly as the test pins them.
  - `@keyframes kit-tt-drop { from { opacity: 0; translate: 0 -12%; scale: 1.08; } }`
  - `@keyframes kit-tt-arm { from { rotate: var(--tt-arm-rest); } }`
- The reduced-motion guards, plus their mirrors:
  - `animation: none` for the two `[data-enter]` selectors
  - `transition: none` for `.kit-tt-arm, .kit-tt-groove`

**`index.css`:** the four tokens.

**`sections/turntable.tsx` (order 70):**

- "Drop" (moment): playing, gold tier, 14 grooves, `progress={0.4}`.
- "Pull a record": a button "Pull a record" that bumps a `key` and moves to the next name. The Turntable is keyed, with `enter` and `playing`.
- "Stopped".
- "Empty platter".
- "Near the end": 40 grooves, `progress={0.95}`, playing.
- "45 rpm single": 2 grooves, `rpm={45}`, playing.
- "Side by side": two turntables in a two-column grid, as Compare eras will be at 375px.

- [ ] **Step 4: Run the tests and the gates**

Run: `npx vitest run && bun run lint && npx tsc -b && bun run format:check`

Expected: all pass. That includes the reduced-motion mirror test for `turntable.css` and the existing Vinyl and Home tests.

- [ ] **Step 5: Commit**

```bash
git add src/components/motion/clamp.ts src/components/motion/turntable-geometry.ts src/components/motion/Turntable.tsx src/components/motion/turntable.css src/components/motion/Vinyl.tsx src/components/motion/vinyl.css src/index.css src/dev/kit-gallery/sections/turntable.tsx tests/ui
git commit -F - <<'EOF'
feat(motion): Turntable, a record that drops onto a platter and plays

Grooves per month light as the needle tracks in; enter replays the drop on a
pulled record. Vinyl turns a face layer so grooves turn with the label.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 4: TapeDeck and TapeSpine

**Files:**

- Create:
  - `src/components/motion/TapeDeck.tsx` and `tape-deck.css`
  - `src/components/motion/TapeSpine.tsx` and `tape-spine.css`
  - `src/dev/kit-gallery/sections/tape-deck.tsx` and `tape-spine.tsx`
- Modify:
  - `src/components/motion/Odometer.tsx` and `odometer.css`
  - `src/index.css`: tokens
  - `tests/ui/style-contract.test.ts`: tokens; `PREFIX['tape-deck'] = 'kit-deck'`, `PREFIX['tape-spine'] = 'kit-spine'`
  - `tests/ui/motion-kit.test.tsx`: Odometer; add `tape-spine` to the stagger-cap list
  - `tests/ui/kit-gallery.test.tsx`: add `'TapeDeck', 'TapeSpine'` to `KIT`
- Test: `tests/ui/motion-tape.test.tsx`

**Interfaces:**

- Consumes: `clamp01` (Task 3), `useInView` (Task 1), `Odometer`.
- Produces:
  - `Odometer({ value: string; roll?: boolean })`. `roll` sets `data-roll`, and a changed value then rolls digit by digit along 0–9, in place: `.kit-odo[data-roll] .kit-odo-digit::before { transition: transform var(--motion-base) var(--ease-roll); }`, with a guard and its mirror. Without `roll`, Home's odometer is unchanged.
  - `export type Reels = 'still' | 'play' | 'wind' | 'rewind'`.
  - `TapeDeck(props)`:

    ```ts
    {
      title: string;
      subtitle?: string;
      picture?: ReactNode;
      color?: string;
      blank?: boolean;
      counter?: string;
      reels?: Reels;      // default 'still'
      progress?: number;  // default 0.5: the share of tape on the right reel
      level?: number;     // omit for no meter
      className?: string;
    }
    ```

    - The part is decorative (`aria-hidden`).
    - `blank` ignores `color`.
    - The DOM:

      ```
      span.kit-deck[aria-hidden][data-reels][data-blank?]
        style: --deck-left (1 − p), --deck-right (p), --deck-level?, --deck-color?
        ref = useInView only while reels !== 'still'
        span.kit-deck-counter                      (only with a counter)
          Odometer(value=counter, roll)
        span.kit-deck-cassette
          span.kit-deck-label
            span.kit-deck-stripe
            span.kit-deck-photo                    (always present; empty when blank or no picture)
            span.kit-deck-text
              span.kit-deck-title
              span.kit-deck-subtitle?
          span.kit-deck-window
            span.kit-deck-reel.is-left             (span.kit-deck-pack + span.kit-deck-hub)
            span.kit-deck-reel.is-right            (the same)
        span.kit-deck-meter                        (only with a level)
          span.kit-deck-needle
      ```

  - `TapeSpine(props)`:

    ```ts
    {
      title: string;
      sub?: string;
      color?: string;
      blank?: boolean;
      current?: boolean;
      index?: number;     // default 0
      children?: ReactNode;
      className?: string;
    }
    ```

    - It is read, not `aria-hidden`, and renders spans only.
    - `blank` ignores `color`. There is no observer.
    - A page that marks a spine `current` also puts `aria-current` on its own button, so colour and offset are never the only signal.
    - The DOM:

      ```
      span.kit-spine[data-blank?][data-current?]
        style: --spine-color?, --i
        span.kit-spine-stripe[aria-hidden]
        span.kit-spine-label
          span.kit-spine-title
          " "                       (a space text node)
          span.kit-spine-sub?
        " "                         (a space text node, when there is a body)
        span.kit-spine-body?        (children)
      ```

      The space text nodes make the accessible name read "title sub body".

- [ ] **Step 1: Write the failing tests** (`tests/ui/motion-tape.test.tsx`)

```tsx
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
  expect(root).toHaveAttribute('aria-hidden', 'true');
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
  expect(io.instances).toBe(0);
  const { container: bare } = render(<TapeDeck title="Import" reels="wind" />);
  expect(bare.querySelector('.kit-deck-meter')).toBeNull();
  expect(
    (bare.firstElementChild as HTMLElement).style.getPropertyValue(
      '--deck-right',
    ),
  ).toBe('0.5');
});

it('TapeDeck turns its hubs by mode and wraps long names', () => {
  const css = readFileSync(
    'src/components/motion/tape-deck.css',
    'utf8',
  ).replace(/\s+/g, ' ');
  expect(css).toContain(
    ".kit-deck[data-reels='play'] .kit-deck-hub { animation: kit-deck-turn 2400ms linear infinite; }",
  );
  expect(css).toContain(
    ".kit-deck[data-reels='wind'] .kit-deck-hub, .kit-deck[data-reels='rewind'] .kit-deck-hub { animation: kit-deck-turn 480ms linear infinite; }",
  );
  expect(css).toContain(
    ".kit-deck[data-reels='rewind'] .kit-deck-hub { animation-direction: reverse; }",
  );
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
```

In `motion-kit.test.tsx`:

```tsx
it('Odometer rolls a changed value in place only when asked', () => {
  const { container, rerender } = render(<Odometer value="2016" roll />);
  expect(container.firstElementChild).toHaveAttribute('data-roll');
  const before = container.querySelectorAll('.kit-odo-digit')[3];
  rerender(<Odometer value="2015" roll />);
  const after = container.querySelectorAll('.kit-odo-digit')[3] as HTMLElement;
  expect(after).toBe(before);
  expect(after.style.getPropertyValue('--n')).toBe('5');
  const { container: home } = render(<Odometer value="12" />);
  expect(home.firstElementChild).not.toHaveAttribute('data-roll');
  expect(readFileSync('src/components/motion/odometer.css', 'utf8')).toMatch(
    /\.kit-odo\[data-roll\] \.kit-odo-digit::before \{\s*transition: transform var\(--motion-base\) var\(--ease-roll\);\s*\}/,
  );
});
```

Also add `'tape-spine'` to the files read by the stagger-cap test, "Flaps and Odometer cap their stagger…". Rename it to "staggered parts cap their stagger…".

In `style-contract.test.ts`:

- Add the two prefixes to `PREFIX`.
- The object-token test expects, in the first `:root` block, each defined exactly once:
  - `--object-tape: #3d2a1f;`
  - `--object-tape-groove: #4c3527;`
  - `--object-paper: #f1ece2;`
  - `--object-paper-ink: #17151a;`
  - `--object-meter: #f7c178;`
  - `--object-meter-ink: #3a2414;`

In `kit-gallery.test.tsx`, append `'TapeDeck', 'TapeSpine'` to `KIT`.

- [ ] **Step 2: Run the tests and see them fail**

Run: `npx vitest run tests/ui/motion-tape.test.tsx tests/ui/motion-kit.test.tsx tests/ui/style-contract.test.ts tests/ui/kit-gallery.test.tsx`

Expected: FAIL. The modules are missing, there is no `data-roll`, the tokens are missing, and the sections are missing.

- [ ] **Step 3: Implement**

**`Odometer`:** the `roll` prop, the transition rule, and the guard with its mirror.

**`tape-deck.css`** (`.kit-deck` is `container-type: inline-size`, so internals scale in `cqw` from about 160px to 470px):

- The body is `--object-shell`, with `border-radius: var(--poster-radius-card)`.
- The counter window is `--object-flap` with `--object-flap-ink` digits in the display font. Its `font-size` is a `clamp()` whose minimum is at least 20px.
- The cassette is `aspect-ratio: 100 / 64`.
- The label:
  - The label is `--object-paper` with `--object-paper-ink` text. Muted ink is a `color-mix()` of the two.
  - The stripe is `var(--deck-color, var(--line))`. On a blank tape it is a `repeating-linear-gradient` of `--line`, and the photo slot is a dashed `--line` box of the same size.
  - The title uses `font-size: clamp(20px, 10cqw, 44px)`.
  - The subtitle uses `font-size: clamp(13px, 3.6cqw, 17px)`, with `overflow-wrap: anywhere` and a two-line clamp.
- The window is `--object-vinyl`.
- Packs are a `repeating-radial-gradient` of `--object-tape-groove` and `--object-tape`. A pack's diameter grows with `--deck-left` or `--deck-right`, with `transition: width var(--motion-base) linear`.
- Hubs have six spokes drawn with a `conic-gradient` and turn with `kit-deck-turn`, as the test pins.
- The meter face is `--object-meter`. The needle is `--object-meter-ink`, at `rotate: calc(-50deg + var(--deck-level) * 100deg)`, with `transition: rotate var(--motion-base) var(--ease-spring)`. The meter has no text.
- Guards, plus mirrors:
  - `.kit-deck[data-reels] .kit-deck-hub { animation: none; }`. This is as specific as the turning rules and comes after them, so it wins under the OS setting too.
  - `.kit-deck-pack, .kit-deck-needle { transition: none; }`

**`tape-spine.css`:**

- Shape:
  - `min-height: 56px`, on `--surface-soft`, with `border-radius: var(--poster-radius-control)`.
  - A 10px stripe on the left, in `var(--spine-color, var(--line))`.
- Text:
  - The title is 15px, weight 650, with `overflow-wrap: anywhere` and a two-line clamp.
  - The sub is 13px and muted, with a two-line clamp.
- Layout: the spine is `container-type: inline-size`. Below 360px, the body drops under the label.
- `[data-blank]`: a transparent background, an inset 1px `--line` ring, a dashed `repeating-linear-gradient` stripe and a muted title.
- `[data-current]`: `translate: -8px 0` and `box-shadow: inset 0 0 0 2px var(--text)`. `.kit-spine` has `transition: translate var(--motion-base) var(--ease-out)`.
- Entrance: `[data-moment='play'] .kit-spine { animation: kit-spine-in calc(2 * var(--motion-base)) var(--ease-out) both; animation-delay: min(var(--i) * 40ms, 800ms); }`, with `@keyframes kit-spine-in { from { opacity: 0; translate: 24px 0; } }`.
- Guard, plus mirror: `.kit-spine { transition: none; }`.

**`index.css`:** the six tokens.

**Sections:**

- **`tape-deck.tsx` (order 80):**
  - "Rewinding" (moment): the counter is a year.
    - Buttons "Earlier" and "Later" step the year. They set `reels` to `rewind` or `wind` for 600ms, using a timer in the gallery, not in the part.
    - Range inputs "Level" and "Tape" set `level` and `progress`.
  - "Blank year".
  - "Fast-forward": `counter="42%"`, `reels="wind"`, no picture and no level.
  - "Cassette only": at most 180px wide, `reels="play"`, with `subtitle={NAMES.longCjk}`.
- **`tape-spine.tsx` (order 90):**
  - "Rack" (moment): eight spines in buttons in an `<ol>`. One is blank. One is current, with `aria-current` on its button. One has a long CJK title. `index` gives the stagger.
  - "Narrow": a 200px column with a long CJK title and a body.

- [ ] **Step 4: Run the tests and the gates**

Run: `npx vitest run && bun run lint && npx tsc -b && bun run format:check`

Expected: all pass. That includes the mirror and 13px guards for both new CSS files.

- [ ] **Step 5: Commit**

```bash
git add src/components/motion/Odometer.tsx src/components/motion/odometer.css src/components/motion/TapeDeck.tsx src/components/motion/tape-deck.css src/components/motion/TapeSpine.tsx src/components/motion/tape-spine.css src/index.css src/dev/kit-gallery/sections tests/ui
git commit -F - <<'EOF'
feat(motion): TapeDeck and TapeSpine, a cassette deck and its labelled tapes

The deck's counter rolls from value to value, its reels play, wind and
rewind, and a VU needle settles; spines carry an identity stripe, with blank
tapes for gaps.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 5: Sleeve

**Files:**

- Create:
  - `src/components/motion/Sleeve.tsx` and `sleeve.css`
  - `src/dev/kit-gallery/sections/sleeve.tsx`
- Modify:
  - `tests/ui/style-contract.test.ts`: `PREFIX.sleeve = 'kit-sleeve'`
  - `tests/ui/motion-kit.test.tsx`: add `sleeve` to the stagger-cap list
  - `tests/ui/kit-gallery.test.tsx`: add `'Sleeve'` to `KIT`
- Test: `tests/ui/motion-sleeve.test.tsx`

**Interfaces:**

- Consumes: `Vinyl` (Task 3) and `Tier`.
- Produces: `Sleeve(props)`:

  ```ts
  {
    art: ReactNode;
    record?: 'peek' | 'out';
    label?: ReactNode;
    tier?: Tier;
    index?: number;     // default 0
    enter?: boolean;
    size?: string;      // default '100%'
    className?: string;
  }
  ```

  - The part is not `aria-hidden`: the caller's art decides what is read. The record is a decorative duplicate, wrapped in an `aria-hidden` span.
  - The DOM:

    ```
    span.kit-sleeve[data-record?][data-enter?]
      style: --sleeve-size, --i
      span.kit-sleeve-record[aria-hidden]     (only with a record)
        Vinyl(label ?? null, tier, spin = record === 'out')
      span.kit-sleeve-art                     (art)
    ```

  - Layout:
    - Without a record, the root is square.
    - With a record, the root is `aspect-ratio: 3 / 2` and the case takes two-thirds of its width.
    - The record is 92% of the case's side. It starts centred behind the case.
    - `peek` slides it 22% of the side to the right. `out` slides it 50%, still inside the root's box, so moving between peek and out never reflows.
  - The doc comment says:
    - `index` is the order of the reveal; the Countdown passes it bottom-up
    - `enter` flips the sleeve in now
    - the page keys the sleeve to replay it

- [ ] **Step 1: Write the failing tests**

```tsx
it('Sleeve holds its art, and a record when asked', () => {
  const { container } = render(<Sleeve art={<span>A</span>} />);
  const root = container.firstElementChild as HTMLElement;
  expect(root).toHaveClass('kit-sleeve');
  expect(root).not.toHaveAttribute('aria-hidden');
  expect(root).not.toHaveAttribute('data-record');
  expect(root).not.toHaveAttribute('data-enter');
  expect(root.querySelector('.kit-sleeve-art')).toHaveTextContent('A');
  expect(root.querySelector('.kit-vinyl')).toBeNull();
  expect(root.style.getPropertyValue('--sleeve-size')).toBe('100%');
  expect(root.style.getPropertyValue('--i')).toBe('0');

  const { container: peek } = render(
    <Sleeve
      art={<span>A</span>}
      record="peek"
      label={<span>L</span>}
      tier="gold"
      index={3}
      enter
      size="120px"
    />,
  );
  const sleeve = peek.firstElementChild as HTMLElement;
  expect(sleeve).toHaveAttribute('data-record', 'peek');
  expect(sleeve).toHaveAttribute('data-enter');
  expect(sleeve.style.getPropertyValue('--sleeve-size')).toBe('120px');
  expect(sleeve.style.getPropertyValue('--i')).toBe('3');
  const record = sleeve.querySelector('.kit-sleeve-record')!;
  expect(record).toHaveAttribute('aria-hidden', 'true');
  expect(record.querySelector('.kit-vinyl')).toHaveAttribute(
    'data-tier',
    'gold',
  );
  expect(record.querySelector('.kit-vinyl')).not.toHaveAttribute('data-spin');
  expect(record.querySelector('.kit-vinyl-label')).toHaveTextContent('L');
  expect(sleeve.querySelectorAll('*:not(span)')).toHaveLength(0);
});

it('Sleeve turns the record it has pulled out, paused off-screen', () => {
  const io = stubObserver();
  const { container } = render(<Sleeve art="A" record="out" />);
  const vinyl = container.querySelector('.kit-vinyl')!;
  expect(container.firstElementChild).toHaveAttribute('data-record', 'out');
  expect(vinyl).toHaveAttribute('data-spin');
  expect(io.observe).toHaveBeenCalledWith(vinyl);
});

it('Sleeve flips in under the moment or on enter, staggered within MOMENT_MS', () => {
  const css = readFileSync('src/components/motion/sleeve.css', 'utf8').replace(
    /\s+/g,
    ' ',
  );
  // 640ms flip after at most 800ms of stagger: 1440ms.
  expect(css).toContain(
    "[data-moment='play'] .kit-sleeve, .kit-sleeve[data-enter] { animation: kit-sleeve-flip calc(2 * var(--motion-base)) var(--ease-spring) both; animation-delay: min(var(--i) * 70ms, 800ms); }",
  );
  expect(css).toMatch(
    /\.kit-sleeve-record \{[^}]*transition: translate var\(--motion-base\) var\(--ease-out\);/,
  );
  expect(css).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.kit-sleeve\[data-enter\] \{ animation: none; \}/,
  );
  expect(css).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.kit-sleeve-record \{ transition: none; \}/,
  );
  // Slides are shares of the record's own width (92% of the case's side): 22% and 50% of the side.
  expect(css).toMatch(
    /\.kit-sleeve\[data-record='peek'\] \.kit-sleeve-record \{ translate: 24% 0; \}/,
  );
  expect(css).toMatch(
    /\.kit-sleeve\[data-record='out'\] \.kit-sleeve-record \{ translate: 54% 0; \}/,
  );
});
```

Also make the prefix, stagger-cap and `KIT` additions listed under Files.

- [ ] **Step 2: Run the tests and see them fail**

Run: `npx vitest run tests/ui/motion-sleeve.test.tsx tests/ui/motion-kit.test.tsx tests/ui/style-contract.test.ts tests/ui/kit-gallery.test.tsx`

Expected: FAIL. `Sleeve` cannot be resolved, and there is no Sleeve section.

- [ ] **Step 3: Implement**

**`sleeve.css`:**

- The art has `border-radius: var(--radius-art)` and `overflow: hidden`. Children fill it, as the Vinyl label's do. It casts a shadow in `--object-shadow`.
- The record:
  - It sits under the art (z-index).
  - It has `translate: 0 0`, `24% 0` for `[data-record='peek']` and `54% 0` for `[data-record='out']`. These are percentages of the record's own width, which is 92% of the case's side, so they make 22% and 50% of that side. Out, the record's right edge ends about 97% across the root.
  - It has `transition: translate var(--motion-base) var(--ease-out)`.
- The entrance rule is as pinned in the test, with `transform-origin: 50% 100%` and `@keyframes kit-sleeve-flip { from { opacity: 0; transform: perspective(800px) rotateX(-75deg); } }`.
- Guards, plus mirrors:
  - `.kit-sleeve[data-enter] { animation: none; }`
  - `.kit-sleeve-record { transition: none; }`

**`sections/sleeve.tsx` (order 100):**

- "Crate" (moment): six sleeves, `index` 0–5, with mixed and CJK names. Two have their records peeking.
- "Pull out": a toggle button with `aria-pressed` switches one sleeve between peek and out.
- "Flip one in": a button bumps the key, and the Sleeve has `enter`.
- "Sizes": 64px, 120px and 220px, each with a record peeking.

- [ ] **Step 4: Run the tests and the gates**

Run: `npx vitest run && bun run lint && npx tsc -b && bun run format:check`

Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/components/motion/Sleeve.tsx src/components/motion/sleeve.css src/dev/kit-gallery/sections/sleeve.tsx tests/ui
git commit -F - <<'EOF'
feat(motion): Sleeve, artwork that flips in with a record peeking out

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 6 (controller): bundle check, visual QA, notes

- [ ] **Step 1: Run the gates on the branch tip**

Run: `bun run lint && npx tsc -b && bun run format:check && npx vitest run`

Expected: all pass.

- [ ] **Step 2: Compare the bundle against the baseline**

Run: `npx vite build`. Read the gzip column.

The baseline was measured at `21c1d93`, before kit 2. Sizes are kB gzip:

| Chunk                          | Before | Budget |
| ------------------------------ | ------ | ------ |
| Entry `index-*.js`             | 84.07  | ±0.1   |
| `Home-*.js`                    | 8.10   | +0.3   |
| `Moments-*.js`                 | 5.78   | +0.2   |
| Shared kit chunk `Vinyl-*.js`  | 2.04   | +0.3   |
| Shared kit chunk `Vinyl-*.css` | 1.24   | +0.2   |

- Only `useMoment` (in Home), the shared `useInView`, the Vinyl face, the TierPill size and the Odometer `roll` should move anything.
- If a shared chunk is renamed, identify it by which kit files it holds.

- [ ] **Step 3: Prove the gallery and the new parts stay out of production**

Run each of these from the repo root:

- `grep -rlE "KitGallery|kit-gallery|Kit gallery" dist`
- `grep -rlE "kit-(tt|deck|spine|sleeve)" dist`
- `ls dist/assets | grep -iE "kitgallery|turntable|tapedeck|tapespine|sleeve"`

Expected: no output from any of them, because no production page imports the new parts yet. If a new part's class shows up, find the import that pulled it in. Pages must deep-import parts, and there is no barrel file.

- [ ] **Step 4: Visual QA in the gallery**

Start the dev server with the preview tool (`bun run dev`) and open `/?kit=gallery`. Check at 1280px and 375px, in dark and light, with screenshots of each.

General:

- No sideways scroll.
- Every tile is on `--surface` with the panel radius.
- No text looks under 13px. In particular, the counter at 375px and the TierPill.

Moments:

- Each moment tile plays once on first open, and Replay plays it again.
- "Reduce graph motion" shows final states: no Replay, no turning records or hubs, and no slides.
- The OS setting does the same. Emulate it in devtools.

Turntable:

- The record lands, then the needle swings on, in about 1.2s.
- At a progress of 0, the needle is over the outer groove. At 0.95, it is on the last groove. Tune `--tt-arm-*` if not.
- The grooves behind the needle light up.
- 45 rpm turns visibly faster.
- "Pull a record" drops a record every time.
- Two side by side both fit at 375px.

TapeDeck:

- "Earlier" and "Later" roll the counter digit by digit.
- The reels play slowly, wind fast, and rewind fast in reverse.
- The "Tape" slider resizes the packs.
- The VU needle settles with a small overshoot.
- The blank year's label is the same height as a full one.
- The long CJK subtitle wraps to two lines at 180px.

TapeSpine:

- The rack slides in, staggered.
- The blank tape has a dashed stripe and no colour.
- The current tape is pulled out and ringed.
- A long CJK title wraps to two lines with no overflow.

Sleeve:

- The crate flips in, staggered.
- "Pull out" slides the record out and turns it.
- "Flip one in" replays on each click.
- At 64px, 120px and 220px, the record stays inside the part's box.

Old parts, against the running app side by side:

- Odometer.
- Flaps.
- Equalizer, near and far.
- Vinyl tiers and bands, near and far.
- TierPill: every tier, no tier, and large.
- The Waveform's CJK band.

Then the pages themselves:

- **Home:** the odometer does not roll on a month pick.
- **Milestones:** the large badge's pill is the same size as before.
- **Turning labels, before and after:** on Home's first album and on Milestones' large badge, compare against `21c1d93`. The label still turns above the sheen, and the sheen stays put.

Off-screen:

- Scroll a looping tile out of view. It gets `data-offscreen` and its animation pauses.
- `IntersectionObserver` is constructed once. Check with a breakpoint, or by counting instances from the console.

- [ ] **Step 5: Write `specs/2026-11-19-site-motion/kit-2-notes.md` and bring `spec.md` up to date**

**The notes**, in phase 1's format, with a "cost if wrong" on each:

- Rulings K1–K8:
  - K1: R22, nothing is marked seen under reduced motion, and turning motion on plays the moment.
  - K2: R19, superseded by an in-place restart.
  - K3: R20, an absent `tier`.
  - K4: R21, `size`.
  - K5: one observer.
  - K6: `enter`, a user-driven entrance.
  - K7: Vinyl turns a face layer.
  - K8: `Odometer roll` is opt-in.
- How phases add a gallery section: the file contract and the order slots.
- The bundle table from Step 2.
- Parked items:
  - the reels coasting to a stop
  - a counter that wraps backwards like a real one

**`spec.md`:**

- In the kit table, set the "First phase" of Turntable, TapeDeck, TapeSpine and Sleeve to "Kit 2". Sleeve stays a row of its own; Countdown stays phase 3.
- Bring the object-token list up to date: phase 1's hinge and sheen tokens, and kit 2's ten.
- Add a "Motion" bullet: `enter` lets a part replay its entrance on a user action, outside the page's one moment, and it is guarded like any moment.
- Add a "Quality bar" bullet: visual checks start in the kit gallery at `/?kit=gallery`.

- [ ] **Step 6: Commit the docs**

```bash
git add specs/2026-11-19-site-motion/kit-2-notes.md specs/2026-11-19-site-motion/spec.md
git commit -F - <<'EOF'
docs(site-motion): kit 2 notes; the spec names the kit 2 parts and tokens

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```
