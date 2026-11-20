# Site Motion, Phase 1 (Kit and Home): Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the shared style tokens and the motion kit (`Odometer`, `Flaps`,
`Equalizer`, `Record`, `Waveform`, `useMoment`, `useInView`, `MomentReplay`).
Move Milestones onto the kit with no change in what it shows. Turn Home into a
Now Playing view: a waveform month scrubber with an odometer clock and the
page's one moment, then the leader on the deck, an Up next queue, and albums as
certified records.

**Architecture:** Kit parts live once in `src/components/motion/`. Each part
has its own CSS file with the `kit-` class prefix, and pure helpers sit in `.ts`
modules. Motion tokens and two global rules (pause while off-screen, and the
reduced-motion guard) live in `motion.css`, which `main.tsx` imports. Entrance
animations run only under an ancestor with `data-moment="play"`; loops run
while in view.

On Home, the waveform is a Home-level section placed **above** the summary or
month view. It never remounts when a month is picked, so focus and the moment
survive. `LeaderDetail` stays the one view for both the selection and a month,
and `MonthDetail` is untouched.

**Tech Stack:** React 19, TypeScript 5.9, Vite 7, TanStack Query 5, Vitest 4,
jsdom, Testing Library with user-event 14, lucide-react, and plain CSS.

**Spec:** `specs/2026-11-19-site-motion/spec.md` (binding: "The style contract"
and "Phases → 1"). Behaviour reference:
`specs/2026-11-19-site-motion/reference/01-now-playing.{html,md}`.

## Global Constraints

- Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never add a "Generated with Claude Code" line.
- Before each commit, all of these pass: `bun run lint`, `npx tsc -b`, `bun run format:check` (fix with `bun run format`) and `npx vitest run`.
- Never use bare `git stash`. Use a WIP commit, or `git stash push -u -m "<tag>"` and apply by SHA.
- No text under 13px. At 375px, no sideways scroll. Check both themes (`:root` and `:root[data-theme='dark']`).
- Reduced motion: `prefers-reduced-motion: reduce` shows final states, with no loops and no moments, through CSS in each part plus the `[data-moment]` guard. The in-app "Reduce graph motion" toggle reaches only `useMoment`, via `useMotionPreference`, so Home opens finished with no Replay. Loops, and Milestones' constant `data-moment="play"`, follow the OS query only in Phase 1.
- Shape tokens are `--poster-radius-panel: 22px`, `--poster-radius-card: 14px`, `--poster-radius-control: 10px` and `--radius-art: 10px`. Pills are `--radius-pill`. Records, badges, avatars and medals are round.
- Object tokens, defined once in `index.css` `:root`, are `--object-vinyl: #121014`, `--object-groove: #211e24`, `--object-flap: #141215` and `--object-flap-ink: #f5f3ee`.
- Motion tokens in `motion.css` are `--motion-quick: 160ms`, `--motion-base: 320ms`, `--motion-moment: 1200ms`, `--ease-out: cubic-bezier(0.2, 0.8, 0.2, 1)`, `--ease-spring: cubic-bezier(0.3, 1.4, 0.5, 1)` and `--ease-roll: cubic-bezier(0.15, 0.8, 0.2, 1)`.
- Component CSS contains no hex colour. An artist's colour is always `identityColor(key)`. Goal colours are `--accent` → `--peach` for listens and `--purple` → `--blue` for hours.
- Type: `--font-display` figures at weight 400 with tight tracking, headings at 800, and Inter for body text. CJK names must fit.
- Each page has one moment per session (`useMoment`), pure CSS under `[data-moment='play']`, with a `MomentReplay` button. Loops pause through `data-offscreen` from `useInView`.
- Kit parts render spans only, because a part may sit inside a `<button>`. Decorative parts (`Odometer`'s roll, `Flaps`, `Equalizer`) are `aria-hidden` and add no text. `Odometer` reads its value once, in an `sr-only` copy.
- `.tsx` component files export components and types only (`react-refresh/only-export-components`). Hooks and helpers go in `.ts` files.
- The mockups are behaviour references only. Take no number, palette or CSS from them, and build every figure from Home's own `/api/home-timeline`.
- UI tests drive interactions with `@testing-library/user-event`. Use `fireEvent` only for image errors and range inputs.
- Lifetime is the default, and a picked period limits everything. Home already follows the period, so keep that.

## Review Focus

1. **The moment replays when it should not.** Going Back to summary, picking a month, or changing the period must not replay it. `useMoment` leaves `play` after `MOMENT_MS`, and a new `HomeView` reads the session flag. Pinned in Task 2 (hook) and Task 5 (`a new selection opens on the finished timeline`).
2. **Storage is unavailable.** In private mode or with blocked storage, `sessionStorage` throws. The moment must still play, without crashing. Pinned in Task 2 (`plays and survives when storage throws`).
3. **A thin timeline.** A single listened month, months with no leaders (`oneMonthTimeline`), or a summary with no leaders still draws one bar. The bar is muted, the playhead sits on it, and the clock still shows. Pinned in Task 4 (`a single bar`) and Task 5 (`monthBars` with no leader).
4. **Gaps at the edges.** When the first or last month has no listening, Home, End and the arrows must land on the nearest enabled bar, never on a gap. Pinned in Task 4 (`keyTarget` with disabled edges).
5. **Ties and thresholds.** A leader level with the one above shows "Level with X" and a fully lit meter. An album exactly at 1,000, 5,000 or 10,000 listens is certified at that mark; one above 10,000 shows no next mark; one under 1,000 is uncertified. Pinned in Task 6 (gallery queue gaps, `albumCertification`).

---

## File Structure

| File                                                                                            | Task    | Responsibility                                                                                               |
| ----------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------ |
| `src/poster-ui.css`                                                                             | 1       | Radius token values, `--radius-art`, artwork and picture-button radii, and 13px labels                       |
| `src/index.css`                                                                                 | 1       | `--object-*` and `--tier-*` tokens (both themes), and the `.tier-*` → `--tier` mapping                       |
| `src/main.tsx`                                                                                  | 1       | Imports `./components/motion/motion.css`                                                                     |
| `src/components/motion/motion.css`                                                              | 1, 2    | Motion tokens, the `[data-offscreen]` pause rule, the `[data-moment]` reduced-motion guard and `.kit-replay` |
| `src/components/motion/useInView.ts`                                                            | 2       | `useInView`                                                                                                  |
| `src/components/motion/useMoment.ts`                                                            | 2       | `useMoment`, `MOMENT_MS` and `type Moment`                                                                   |
| `src/components/motion/MomentReplay.tsx`                                                        | 2       | `MomentReplay`                                                                                               |
| `src/components/motion/Odometer.tsx`, `odometer.css`                                            | 3       | Moved from `MilestoneWidgets.tsx`                                                                            |
| `src/components/motion/Flaps.tsx`, `flaps.css`                                                  | 3       | Moved from `MilestoneWidgets.tsx`                                                                            |
| `src/components/motion/Equalizer.tsx`, `equalizer.css`, `equalizer-bars.ts`                     | 3       | Generalised from `GoalCard`                                                                                  |
| `src/components/motion/Record.tsx`, `record.css`                                                | 3       | Vinyl, generalised from the year-headline CSS record. Exports `type Tier`                                    |
| `src/components/motion/Waveform.tsx`, `waveform.css`, `wave-geometry.ts`                        | 4       | Waveform scrubber                                                                                            |
| `src/components/moments/*`                                                                      | 1, 3, 6 | Milestones on the tokens and the kit, and `albumCertification` (Task 6)                                      |
| `src/components/home/MonthScrubber.tsx`, `month-wave.ts`                                        | 5       | Home's waveform section and clock, and the month → bar mapping                                               |
| `src/components/home/MonthStrip.tsx`                                                            | 5       | **Deleted**                                                                                                  |
| `src/components/home/Home.tsx`                                                                  | 5       | `useMoment`, scrubber first, strip removed                                                                   |
| `src/components/home/ChapterMarks.tsx`, `TimelineNames.tsx`, `names-types.ts`, `home-names.css` | 5       | Drop `Tile` / `TileChapters`, which no longer have a consumer                                                |
| `src/components/home/LeaderDetail.tsx`, `home.css`                                              | 1, 5, 6 | Deck, Up next queue, certified records, scrubber styles                                                      |
| `tests/ui/style-contract.test.ts`                                                               | 1       | Token and CSS-contract checks                                                                                |
| `tests/ui/motion-hooks.test.tsx`                                                                | 2       | `useInView`, `useMoment`, `MomentReplay`                                                                     |
| `tests/ui/motion-kit.test.tsx`                                                                  | 3       | `Odometer`, `Flaps`, `Equalizer`, `Record`, `equalizer-bars`                                                 |
| `tests/ui/waveform.test.tsx`                                                                    | 4       | `Waveform`, `wave-geometry`                                                                                  |
| `tests/ui/home-wave.test.ts`                                                                    | 5       | `monthBars`, `monthReigns`                                                                                   |
| `tests/ui/{milestones,home,home-names,gallery}.test.tsx`, `milestone-badges.test.ts`            | 3, 5, 6 | The conscious edits listed in each task                                                                      |

CSS ownership: each kit part's CSS file owns its `.kit-*` selectors and
`kit-*` keyframes. Pages own layout only, and never restyle a part's internals
beyond setting its custom properties (`--eq-a`, `--eq-b`, `--record-size`) or
its outer size.

---

### Task 1: Style tokens

**Files:**

- Modify: `src/poster-ui.css:12-14` (token values), plus the artwork block "Artwork keeps its edges", the picture-buttons block at the end, and the font sizes at lines 60, 69, 256 and 350
- Modify: `src/index.css`: `:root` (line 14) and `:root[data-theme='dark']` (line 148)
- Modify: `src/components/motion/motion.css` (tokens at the top; `.journey-story text` 12px → 13px)
- Modify: `src/main.tsx` (add `import './components/motion/motion.css';` after `./poster-ui.css`)
- Modify: `src/components/moments/moments.css:277-306` (tier block and `.tier-*` classes out), `:317` (`22px`), and the 12px/11px sizes at 44, 74 and 187
- Modify: `src/components/moments/milestone-widgets.css:5-11` (`--widget-radius`, `--flap-*` out), `99px` → `var(--radius-pill)`, and `#141215` / `#f5f3ee` uses → `--object-flap` / `--object-flap-ink`
- Modify: `src/components/moments/moments.css:380` (`#121014` / `#211e24` → `var(--object-vinyl)` / `var(--object-groove)`)
- Modify: `src/components/home/home.css` (every 12px font size → 13px)
- Test: `tests/ui/style-contract.test.ts`

**Interfaces:**

- Produces: CSS custom properties `--radius-art`, `--object-vinyl|groove|flap|flap-ink`, `--tier-bronze|silver|gold|archive|ink` on `:root` (light and dark), `--motion-*` and `--ease-*`, and the classes `.tier-bronze|silver|gold|archive|plain`, which set `--tier`. Every later task uses these names.

- [ ] **Step 1: Write the failing test** `tests/ui/style-contract.test.ts`

```ts
import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
const block = (css: string, start: RegExp) => css.match(start)?.[1] ?? '';
const motion = () =>
  readdirSync('src/components/motion')
    .filter((file) => file.endsWith('.css'))
    .map((file) => `src/components/motion/${file}`);
const OWNED = () => [
  ...motion(),
  'src/components/moments/moments.css',
  'src/components/moments/milestone-widgets.css',
  'src/components/home/home.css',
];

it('defines the shape tokens in poster-ui.css', () => {
  const css = read('src/poster-ui.css');
  for (const token of [
    '--poster-radius-panel: 22px;',
    '--poster-radius-card: 14px;',
    '--poster-radius-control: 10px;',
    '--radius-art: 10px;',
  ])
    expect(css).toContain(token);
});

it('defines object colours once and tiers for both themes in index.css', () => {
  const css = read('src/index.css');
  const light = block(css, /\n:root \{([^}]*)\}/);
  const dark = block(css, /\n:root\[data-theme='dark'\] \{([^}]*)\}/);
  for (const token of [
    '--object-vinyl: #121014;',
    '--object-groove: #211e24;',
    '--object-flap: #141215;',
    '--object-flap-ink: #f5f3ee;',
    '--tier-bronze: #9a5a2a;',
    '--tier-silver: #66707c;',
    '--tier-gold: #8a6a00;',
    '--tier-archive: var(--accent);',
    '--tier-ink: #fffdf9;',
  ])
    expect(light).toContain(token);
  for (const token of [
    '--tier-bronze: #d9925a;',
    '--tier-silver: #b8c0ca;',
    '--tier-gold: #e8c44f;',
    '--tier-ink: #0c0b0d;',
  ])
    expect(dark).toContain(token);
  expect(css.match(/--object-vinyl:/g)).toHaveLength(1);
  expect(css).toMatch(/\.tier-gold \{\s*--tier: var\(--tier-gold\);/);
});

it('keeps the motion tokens in motion.css and loads it on every page', () => {
  const css = read('src/components/motion/motion.css');
  for (const token of [
    '--motion-quick: 160ms;',
    '--motion-base: 320ms;',
    '--motion-moment: 1200ms;',
    '--ease-out: cubic-bezier(0.2, 0.8, 0.2, 1);',
    '--ease-spring: cubic-bezier(0.3, 1.4, 0.5, 1);',
    '--ease-roll: cubic-bezier(0.15, 0.8, 0.2, 1);',
  ])
    expect(css).toContain(token);
  expect(read('src/main.tsx')).toContain(
    "import './components/motion/motion.css';",
  );
});

it('leaves no tier, radius or flap definitions in Milestones', () => {
  const css =
    read('src/components/moments/moments.css') +
    read('src/components/moments/milestone-widgets.css');
  expect(css).not.toMatch(/--tier-(bronze|silver|gold|archive|ink):/);
  expect(css).not.toMatch(/--widget-radius|--flap-bg|--flap-ink/);
});

it('sets no shared label under 13px in poster-ui.css', () => {
  const sizes = [
    ...read('src/poster-ui.css').matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g),
  ].map((m) => Number(m[1]));
  expect(sizes.filter((n) => n < 13)).toEqual([]);
});

it.each(OWNED())(
  '%s: no hex colour, no tile-sized literal radius, no text under 13px',
  (path) => {
    const css = read(path);
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
    const radii = [...css.matchAll(/border-radius:\s*([^;]+);/g)]
      .flatMap((m) => m[1].trim().split(/\s+/))
      .filter((v) => /^\d+(\.\d+)?px$/.test(v) && parseFloat(v) >= 8);
    expect(radii).toEqual([]);
    const sizes = [...css.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].map(
      (m) => Number(m[1]),
    );
    expect(sizes.filter((n) => n < 13)).toEqual([]);
  },
);
```

Literal radii under 8px stay allowed. They draw a physical object's detail,
such as bar caps (4px) and flap corners (6px), not a tile.

- [ ] **Step 2: Run the test and see it fail.** Run `npx vitest run tests/ui/style-contract.test.ts`. Expected: FAIL on the missing tokens, the moments tier block, `--widget-radius`, the hex colours in the moments CSS, `22px`/`99px`, and the 11–12px sizes.

- [ ] **Step 3: Edit the tokens and their users.**
  - **`poster-ui.css`:**
    - Set the three radius tokens to the spec values and add `--radius-art: 10px` beside them.
    - In "Artwork keeps its edges", change `border-radius: 0` → `var(--radius-art)`.
    - In the final picture-buttons block, change `0` → `var(--radius-art)` for every selector except `.rhythm-bars button` and `.shift-column`, which are chart marks and stay at `0` in a block of their own.
    - Raise `.eyebrow` (11px), `.page-heading .eyebrow` (12px), `.metric > span` (11px) and `.track-count small` (10px) to `13px`.
    - Leave `.filters` and `.overview-details` (bands, not tiles) and the table header radius at `0`.
  - **`index.css`:**
    - Add the four object tokens and the five light tier tokens to `:root`, and the four dark tier values to `:root[data-theme='dark']`. `--tier-archive` is defined in light only and follows `--accent`.
    - Add the five `.tier-*` classes moved from `moments.css`: `bronze|silver|gold|archive` → `--tier: var(--tier-…)`, and `plain` → `--tier: var(--line)`.
  - **`motion.css`:** add a `:root { … }` with the six motion tokens at the top. Raise `.journey-story text` to `13px`. Drop the `#5d9c81` fallbacks so it reads `var(--accent)`.
  - **Milestones CSS:**
    - Replace every `var(--widget-radius)` and the `.ms-year` `22px` with `var(--poster-radius-panel)`.
    - Remove the `.milestones { --widget… --flap… }` declarations, and keep `--widget: var(--surface-soft)`.
    - Use the object tokens wherever the hex values appeared.
    - Change the `99px` pills to `var(--radius-pill)`.
    - Raise the 11–12px sizes in `moments.css` to `13px`.
  - **`home.css`:** raise every `12px` to `13px`.

- [ ] **Step 4: Run the test and see it pass.** Run `npx vitest run tests/ui/style-contract.test.ts`. Expected: PASS. Then run `npx vitest run`. Expected: all green, since no test pins sharp edges (`grep -rn radius tests` finds none).

- [ ] **Step 5: Commit**

```bash
git add src/poster-ui.css src/index.css src/main.tsx src/components/motion/motion.css src/components/moments/moments.css src/components/moments/milestone-widgets.css src/components/home/home.css tests/ui/style-contract.test.ts
git commit -m "feat(style): shape, object, tier and motion tokens

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Moment and in-view hooks, and the replay button

**Files:**

- Create: `src/components/motion/useInView.ts`, `src/components/motion/useMoment.ts`, `src/components/motion/MomentReplay.tsx`
- Modify: `src/components/motion/motion.css` (global rules and `.kit-replay`)
- Test: `tests/ui/motion-hooks.test.tsx`

**Interfaces:**

- Consumes: `useMotionPreference()` from `src/components/motion/useStoryPlayback.ts`, which returns `{ reducedMotion }` and honours both the OS query and the app toggle (`localStorage['spotystats-reduced-motion'] === 'true'`).
- Produces:
  - `useInView<T extends Element>(): (node: T | null) => (() => void) | void`. This is a stable React 19 ref callback. It toggles the `data-offscreen` attribute on the node from an `IntersectionObserver`, and is a no-op when `IntersectionObserver` is undefined.
  - `export const MOMENT_MS = 2000`. Every moment animation (1200ms plus at most 800ms of stagger) ends within it.
  - `export type Moment = { state: 'play' | 'still'; replay: () => void; canReplay: boolean }`
  - `useMoment(id: string, root: RefObject<HTMLElement | null>, ready = true): Moment`
  - `MomentReplay({ moment, label = 'Replay' }: { moment: Moment; label?: string })`. It renders `<button type="button" className="kit-replay">` with a lucide `RotateCcw` (`aria-hidden`) and `label`, and renders `null` when `!moment.canReplay`.

- [ ] **Step 1: Write the failing tests** `tests/ui/motion-hooks.test.tsx`

Probes:

- `function Seen() { const ref = useInView<HTMLDivElement>(); return <div data-testid="seen" ref={ref} />; }`
- `function Probe({ ready = true }) { const root = useRef<HTMLDivElement>(null); const moment = useMoment('probe', root, ready); return <div ref={root} data-testid="root" data-moment={moment.state}><MomentReplay moment={moment} /></div>; }`

`afterEach`: `cleanup()`, `sessionStorage.clear()`, `localStorage.clear()`, `vi.useRealTimers()`, `vi.restoreAllMocks()`, `vi.unstubAllGlobals()`.

Stub `IntersectionObserver` with a class that saves its callback and exposes `observe`, `disconnect` and `unobserve` spies, as `tests/ui/story-motion.test.tsx:75-101` does.

| Test                                                  | Assertions                                                                                                                                                                                                                                                         |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `useInView does nothing without IntersectionObserver` | `screen.getByTestId('seen')` has no `data-offscreen`                                                                                                                                                                                                               |
| `useInView marks a node off-screen and back`          | `observe` called with the node. Callback `[{ isIntersecting: false }]` → `toHaveAttribute('data-offscreen')`. `[{ isIntersecting: true }]` → `not.toHaveAttribute('data-offscreen')`. `unmount()` → `disconnect` called once                                       |
| `plays once per session, then opens finished`         | `render(<Probe />)` → `data-moment` `'play'`, and `sessionStorage.getItem('spotystats-moment:probe')` is `'1'`. `cleanup(); render(<Probe />)` → `'still'`                                                                                                         |
| `leaves play after MOMENT_MS`                         | `vi.useFakeTimers()`, render → `'play'`. `act(() => vi.advanceTimersByTime(MOMENT_MS - 1))` → `'play'`. `act(() => vi.advanceTimersByTime(1))` → `'still'`                                                                                                         |
| `replays on request and finishes again`               | Seed `sessionStorage.setItem('spotystats-moment:probe', '1')`, `vi.useFakeTimers()`, `userEvent.setup({ advanceTimers: vi.advanceTimersByTime })`. Render → `'still'`. Click `getByRole('button', { name: 'Replay' })` → `'play'`. Advance `MOMENT_MS` → `'still'` |
| `waits until ready`                                   | `render(<Probe ready={false} />)` → `'play'`, and `sessionStorage.getItem(...)` is `null`. Rerender `ready` → `'1'`                                                                                                                                                |
| `shows the final state under reduced motion`          | `localStorage.setItem('spotystats-reduced-motion', 'true')` → `'still'`, and `queryByRole('button', { name: 'Replay' })` is `null`                                                                                                                                 |
| `plays and survives when storage throws`              | `vi.spyOn(Storage.prototype, 'getItem')` and `setItem` both throw `new Error('denied')`. `render(<Probe />)` does not throw, and the result is `'play'`                                                                                                            |

- [ ] **Step 2: Run the tests and see them fail.** Run `npx vitest run tests/ui/motion-hooks.test.tsx`. Expected: FAIL (modules not found).

- [ ] **Step 3: Implement the hooks and the button.**
  - **`useInView`:**
    - Use one observer per node (`threshold: 0`).
    - Set the attribute with `node.toggleAttribute('data-offscreen', !entry.isIntersecting)`, taking the last entry.
    - Return a cleanup that disconnects.
    - Wrap it in `useCallback(…, [])`.
  - **`useMoment`:**
    - Choose the initial state in the `useState` initializer: `'still'` if the session key `spotystats-moment:${id}` is `'1'`, else `'play'`. A throwing `getItem` counts as unseen.
    - While `ready` and the state is `'play'`, an effect writes the key (try/catch) and starts a `setTimeout(MOMENT_MS)` that sets `'still'`.
    - `replay()`: `flushSync(() => setState('still'))`, read `root.current?.getBoundingClientRect()` to force a style flush so CSS animations restart, then `setState('play')`. Bump a counter state so the timer effect restarts.
    - The returned `state` is `reducedMotion ? 'still' : state`, and `canReplay` is `!reducedMotion`.
    - Never call `setState` synchronously in an effect body (react-hooks 7).
  - **`motion.css`:**
    - Add `[data-offscreen], [data-offscreen] *, [data-offscreen] *::before, [data-offscreen] *::after { animation-play-state: paused !important; }`. The `!important` is needed because parts set the `animation` shorthand on more specific selectors.
    - Add `@media (prefers-reduced-motion: reduce) { [data-moment] *, [data-moment] *::before, [data-moment] *::after { animation: none !important; } }`.
    - Add `.kit-replay`: an inline-flex pill with `gap: 6px`, `font-size: 13px` and `min-height: 40px`.

- [ ] **Step 4: Run the tests and see them pass.** Run `npx vitest run tests/ui/motion-hooks.test.tsx`. Expected: PASS. Then run `npx vitest run`. Expected: all green.

- [ ] **Step 5: Commit** with message `feat(motion): useMoment, useInView and MomentReplay` and the Co-Authored-By trailer.

---

### Task 3: Kit parts, with Milestones moved onto them

**Files:**

- Create: `src/components/motion/Odometer.tsx` + `odometer.css`, `Flaps.tsx` + `flaps.css`, `Equalizer.tsx` + `equalizer.css` + `equalizer-bars.ts`, `Record.tsx` + `record.css`
- Modify: `src/components/moments/MilestoneWidgets.tsx` (delete `Odometer`, `Flaps` and `bars`, and import from the kit), `milestone-widgets.css` (delete `.ms-odo*`, `.ms-flap*`, `.ms-eq*` and their keyframes), `milestone-badges.ts` (delete `EQUALIZER_BARS` and `litBars`; replace the local `Tier` with `import type { Tier } from '../motion/Record';` plus `export type { Tier };`, so that `tierOf` still sees the name), `Badge.tsx`, `moments.css` (delete the `.ms-badge-large .ms-ring` record rules and `ms-record-spin`), and `Milestones.tsx`
- Test: `tests/ui/motion-kit.test.tsx`, and modify `tests/ui/milestones.test.tsx`

**Interfaces:**

- Consumes: `useInView` (Task 2), the tier and object tokens (Task 1), and `.tier-*` classes.
- Produces:
  - `Odometer({ value }: { value: string })`. The DOM is `span.kit-odo > span.kit-odo-roll[aria-hidden] > (span.kit-odo-digit[style --n,--i] | span.kit-odo-sep[data-char])` plus `span.sr-only{value}`.
  - `Flaps({ text }: { text: string })`. The DOM is `span.kit-flaps[aria-hidden] > span.kit-flap[data-char][style --i]`.
  - `equalizer-bars.ts`:
    - `EQUALIZER_BARS = 32`
    - `barShapes(count: number): { height: number; tempo: number }[]`, where height is `30 + Math.round(70 * |sin(i*1.7) * cos(i*0.6)|)` and tempo is `380 + (i*137) % 420`
    - `litBars(share: number, count = EQUALIZER_BARS): number`, which is `Math.round(clamp01(share) * count)`
    - `sizedHeights(values: readonly number[]): number[]`, which is `Math.max(4, Math.round(v / max * 100))`, and all 4 when `max <= 0`
  - `Equalizer(props: ({ share: number; bars?: number } | { values: readonly number[] }) & { fast?: boolean; className?: string })`:
    - The DOM is `span.kit-eq[aria-hidden][.is-fast]` (ref `useInView`) `> span[style --h,--tempo]`.
    - Share mode: the first `litBars` bars get `is-lit`, and the last lit bar also gets `is-head`.
    - Values mode: every bar gets `is-lit` and none gets a head.
    - The lit gradient is `var(--eq-a, var(--accent))` → `var(--eq-b, var(--peach))`.
  - `type Tier = 'bronze' | 'silver' | 'gold' | 'archive'` (exported from `Record.tsx`).
  - `Record({ label, size = '100%', tier, progress, spin = false, className = '' }: { label: ReactNode; size?: string; tier?: Tier; progress?: number; spin?: boolean; className?: string })`:
    - The DOM is `span.kit-record[.tier-<tier>][data-spin][style --record-size,--progress] > span.kit-record-disc > span.kit-record-label{label}`, plus `span.kit-record-sheen`, plus `span.kit-record-progress` only when `progress !== undefined`.
    - `--progress` is clamped to [0, 1].
    - The `useInView` ref is attached when `spin`.
    - The root is **not** `aria-hidden`; consumers decide.

- [ ] **Step 1: Write the failing kit tests** `tests/ui/motion-kit.test.tsx`

| Test                                                               | Assertions                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `barShapes, litBars and sizedHeights`                              | `barShapes(32).slice(0, 3)` equals `[{height:30,tempo:380},{height:87,tempo:517},{height:36,tempo:654}]`. `barShapes(32)[31]` equals `{height:74,tempo:427}`. `litBars(0.34)` is 11, `litBars(0.8458)` is 27, `litBars(0.75, 12)` is 9, `litBars(-1)` is 0, `litBars(2)` is 32. `sizedHeights([0,5,10])` equals `[4,50,100]` and `sizedHeights([0,0])` equals `[4,4]`                                         |
| `Odometer reads its value once and draws digits from their values` | `render(<Odometer value="12,345" />)`: `container.textContent` is `'12,345'`. The `.kit-odo-digit` `--n` values are `['1','2','3','4','5']` and their `--i` values are `['0','1','3','4','5']`. `.kit-odo-sep` has `data-char=","`. `.kit-odo-roll` is `aria-hidden="true"`                                                                                                                                   |
| `Flaps are decorative tiles, one per character`                    | `<Flaps text="13" />`: the `.kit-flap` `data-char` values are `['1','3']`, the root is `aria-hidden`, and `textContent` is `''`                                                                                                                                                                                                                                                                               |
| `Equalizer lights to a share and ends on a head bar`               | `<Equalizer share={0.34} />`: 32 child spans, 11 `.is-lit`, the last lit bar has `is-head` and is the only one. Bar 1 has `--h` `'87'` and `--tempo` `'517'`. `share={0}` → no `.is-lit` and no `.is-head`. `fast` → the root has `is-fast`                                                                                                                                                                   |
| `Equalizer sizes bars by values`                                   | `<Equalizer values={[0,5,10]} />`: 3 bars, all `.is-lit`, no `.is-head`, `--h` values `['4','50','100']`                                                                                                                                                                                                                                                                                                      |
| `Record carries its label, tier, progress and spin`                | `<Record label={<span>L</span>} tier="gold" progress={1.4} spin />`: the root has `kit-record` and `tier-gold`, has `data-spin`, `--progress` is `'1'`, `.kit-record-progress` is present, `.kit-record-label` has text `'L'`, and `root.querySelectorAll('*:not(span)')` has length 0. `<Record label="L" />` → no `data-spin`, no `.kit-record-progress`, no `tier-` class, and `--record-size` is `'100%'` |
| `Record pauses its spin off-screen`                                | With the stubbed `IntersectionObserver` (as in Task 2), callback `isIntersecting: false` → `.kit-record` has `data-offscreen`                                                                                                                                                                                                                                                                                 |

- [ ] **Step 2: Edit the Milestones tests consciously** (`tests/ui/milestones.test.tsx`)
  - `:239` and `:243`: `.ms-flap` → `.kit-flap`.
  - `:435`: `.ms-eq > .is-lit` → `.kit-eq > .is-lit`.
  - Add to the first test: `expect(region).toHaveAttribute('data-moment', 'play')`. In Phase 1, Milestones always plays its arrival, as it does today; Phase 2 moves it to `useMoment`.
  - Add to the first test: `expect(y2026.querySelector('.ms-headline .kit-record')).toHaveClass('tier-archive')`, the same element `toHaveAttribute('data-spin')`, and `expect(more.querySelector('.kit-record')).toBeNull()`.
  - Every other assertion stays as written, including the exact `textContent` of the goal cards, `.ms-ring img`, `.ms-ring .frame-empty` and `.ms-ring-icon svg`.

- [ ] **Step 3: Run the tests and see them fail.** Run `npx vitest run tests/ui/motion-kit.test.tsx tests/ui/milestones.test.tsx`. Expected: the kit tests fail (missing modules), and the Milestones tests fail on `.kit-flap`, `.kit-eq` and `data-moment`.

- [ ] **Step 4: Build the parts and move Milestones onto them.**
  - **Part CSS**, all in the parts' own files:
    - **Odometer:** the column content `'0\A 1\A … 9' / ''`. `[data-moment='play'] .kit-odo-digit::before` animates `kit-odo-roll var(--motion-moment) var(--ease-roll) both`, with delay `calc(var(--i) * 60ms)`.
    - **Flaps:** tiles in `--object-flap` / `--object-flap-ink` with the hinge, and `font-size: 26px`. Under play they flip with `kit-flip calc(2 * var(--motion-base)) var(--ease-spring) both`, with delay `calc(var(--motion-base) + var(--i) * 120ms)`.
    - **Equalizer:** `.kit-eq` is a flex row with `height: 100%`. Unlit bars are `var(--line)`. `.is-lit` uses the gradient with a glow and loops `kit-eq-dance calc(var(--tempo) * 1ms) ease-in-out infinite alternate`. Under play, `kit-eq-rise var(--motion-moment) var(--ease-out) both` comes first, with the dance delayed by `var(--motion-moment)`. `.is-head` is `var(--text)`. `.is-fast` sets the dance duration to `calc(var(--tempo) * 0.55ms)`.
    - **Record:** the grooves are `repeating-radial-gradient(circle, var(--object-vinyl) 0 2px, var(--object-groove) 2px 4px)`. The label is round, with `inset: 26%` (48%), and its child fills it (`.kit-record-label > * { width: 100%; height: 100%; }`). This replaces `.ms-ring > .frame` for the large badge. The tier ring is 4px of `var(--tier)` with the glow `0 10px 30px -12px var(--tier)`. The sheen is the existing conic gradient, held still. `[data-spin] .kit-record-label` loops `kit-record-spin 12s linear infinite`. The progress ring is an outer 4px band, `conic-gradient(var(--tier, var(--accent)) calc(var(--progress) * 1turn), var(--line) 0)`.
    - Each file ends with a `prefers-reduced-motion` block that sets `animation: none`.
  - **Milestones:**
    - **`GoalCard`** renders `<Equalizer share={done} fast={near} />` in place of the `.ms-eq` span. `milestone-widgets.css` sets `.ms-goal { --eq-a: var(--goal-a); --eq-b: var(--goal-b); }` and `.ms-goal .kit-eq { height: 84px; }`. Retarget `.ms-widget-count .ms-odo` and `.ms-goal-left .ms-odo` to `.kit-odo`.
    - **`ArrivalBoard`** puts `ref={useInView<HTMLDivElement>()}` on `.ms-board`, so the live dot and the Today pill pause off-screen.
    - **`Badge`:** when `size === 'large'`, `.ms-ring` wraps `<Record label={picture} tier={tier === 'plain' ? undefined : tier} size="132px" spin />`. A small badge keeps the plain ring. In `moments.css`, scope the 56px ring rule to `.ms-badge-small .ms-ring`, and add `.ms-badge-large .ms-ring { display: block; flex: none; }`.
    - **`Milestones`:** `<section … data-moment="play">`.

- [ ] **Step 5: Run the tests and see them pass.** Run `npx vitest run tests/ui/motion-kit.test.tsx tests/ui/milestones.test.tsx tests/ui/milestone-badges.test.ts tests/ui/style-contract.test.ts`. Expected: PASS. Then run `npx vitest run`. Expected: all green. Confirm with `grep -rn "ms-odo\|ms-flap\|ms-eq\|ms-record-spin" src` that nothing is left.

- [ ] **Step 6: Commit** with message `feat(motion): Odometer, Flaps, Equalizer and Record; Milestones on the kit` and the trailer.

---

### Task 4: Waveform

**Files:**

- Create: `src/components/motion/Waveform.tsx`, `waveform.css`, `wave-geometry.ts`
- Test: `tests/ui/waveform.test.tsx`

**Interfaces:**

- Produces:
  - `wave-geometry.ts`:
    - `barAt(clientX: number, left: number, width: number, count: number): number`: the index under the pointer, clamped to `[0, count-1]`, and `0` when `width <= 0`.
    - `nearestEnabled(disabled: readonly boolean[], index: number): number`: the nearest enabled index, preferring the later one on a tie, or `-1` when none is enabled.
    - `keyTarget(disabled: readonly boolean[], from: number, key: string): number | null`: `ArrowLeft`/`ArrowRight` go to the previous or next enabled index, and `Home`/`End` to the first or last enabled. It returns `null` when there is nothing to move to or the key is another key.
  - `type WaveBar = { key: string; value: number; label: string; color?: string; hollow?: boolean; faded?: boolean; disabled?: boolean; tick?: string }`
  - `type WaveBand = { start: number; span: number; color: string; label: string }`
  - `Waveform({ bars, bands = [], selected, onSelect, label, describedBy, className = '' }: { bars: WaveBar[]; bands?: WaveBand[]; selected: string | null; onSelect: (key: string, how: 'pointer' | 'keys') => void; label: string; describedBy?: string; className?: string })`
  - The DOM:
    - `div.kit-wave[style --count, --at]`, containing:
      - `div.kit-wave-bars[role=group][aria-label][aria-describedby]`, containing:
        - per bar, `button.kit-wave-bar[.is-hollow][.is-faded][type=button][aria-label][aria-pressed][disabled][tabIndex][style --i, --h, --bar-color] > span.kit-wave-fill`;
        - then `span.kit-wave-playhead[aria-hidden]`.
      - `div.kit-wave-ticks[aria-hidden] > span[style --start]{tick}`.
      - `div.kit-wave-bands[aria-hidden] > span.kit-wave-band[style --start,--span,--band-color][title]{label}`.
  - Values:
    - `--h` is `String(value / max)`, or `'0'` when `max` is 0.
    - `--at` is the selected index, else the last enabled index, else 0.
    - The tab stop is the selected bar, else the last enabled bar. Every other bar has `tabIndex = -1`.
  - Selection:
    - A click on a bar calls `onSelect(key, 'pointer')`.
    - Arrows, Home and End call `onSelect(target, 'keys')`, focus the target, and `preventDefault` those four keys.
    - Dragging: `pointerdown` (primary button) records the baseline `barAt(…)` index and selects nothing. While the button is held, `pointermove` starts scrubbing once the index differs from the baseline. From then on, each change of `nearestEnabled(…, barAt(…))` calls `onSelect(key, 'keys')`. `pointerup`, `pointercancel` and `pointerleave` end the drag.
    - **No pointer capture.** Chromium retargets `click` to a capturing element, so capturing would stop a plain click from reaching the bar's `onClick`. jsdom cannot show this, which is why Task 7 checks it by hand.
    - `touch-action: pan-y` on the group.

- [ ] **Step 1: Write the failing tests** `tests/ui/waveform.test.tsx`

Harness: `function Wave(props: { initial?: string | null; bars?: WaveBar[]; bands?: WaveBand[]; onSelect?: Mock })`. It holds `selected` in state and renders `<Waveform bars bands selected label="Months" describedBy="key" onSelect={(k, how) => { spy(k, how); setSelected(k); }} />`.

Fixture `bars`:

- `{key:'a', value:10, label:'A', color:'red', tick:'2024'}`
- `{key:'b', value:0, label:'B gap', disabled:true}`
- `{key:'c', value:5, label:'C', color:'blue', hollow:true, tick:'2025'}`
- `{key:'d', value:2, label:'D', faded:true}`

| Test                                                                        | Assertions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wave geometry`                                                             | `barAt(0,0,400,4)` is 0, `barAt(100,0,400,4)` is 1, `barAt(399,0,400,4)` is 3, `barAt(-5,0,400,4)` is 0, `barAt(999,0,400,4)` is 3, `barAt(50,0,0,4)` is 0. `nearestEnabled([false,true,false,false],1)` is 2, `nearestEnabled([true,true],0)` is -1. `keyTarget([false,true,false,false],0,'ArrowRight')` is 2, `keyTarget(…,2,'ArrowLeft')` is 0, `keyTarget(…,0,'ArrowLeft')` is `null`, `keyTarget(…,0,'Tab')` is `null`. With gaps at the edges, `keyTarget([true,false,false,true],2,'Home')` is 1 and `keyTarget([true,false,false,true],1,'End')` is 2 |
| `one pressable, text-free bar per item, sized and coloured`                 | `getByRole('group', { name: 'Months' })` holds 4 buttons, named `'A'`, `'B gap'`, `'C'`, `'D'`. `'B gap'` `toBeDisabled()`. Every bar has `textContent === ''`. The `--h` values are `['1','0','0.5','0.2']`. `'A'` has `--bar-color: red`. `'C'` has `is-hollow` and `'D'` has `is-faded`. The group's `aria-describedby` is `'key'`                                                                                                                                                                                                                          |
| `the tab stop and playhead sit on the selection, else the last enabled bar` | `initial: null` → only `'D'` has `tabIndex === 0`, and `.kit-wave` has `--at: '3'`. `initial: 'a'` → only `'A'` has tabIndex 0, and `--at` is `'0'`                                                                                                                                                                                                                                                                                                                                                                                                            |
| `arrows skip gaps, Home and End jump, focus follows`                        | Click `'A'` → the spy is called with `('a','pointer')`. `{ArrowRight}` → `('c','keys')`, `'C'` `toHaveFocus()` and is `aria-pressed="true"`. `{End}` → `('d','keys')`. `{Home}` → `('a','keys')`. `{ArrowLeft}` on `'A'` → no new call                                                                                                                                                                                                                                                                                                                         |
| `ticks and bands are hidden from the reading order and placed by index`     | `.kit-wave-ticks` is `aria-hidden`, with the texts `['2024','2025']` and `--start` values `['0','2']`. With `bands=[{start:0,span:1,color:'red',label:'ALPHA'},{start:2,span:2,color:'blue',label:'BETA'}]`, `.kit-wave-band` maps to `[['ALPHA','0','1'],['BETA','2','2']]` (text, `--start`, `--span`), each with a `title` equal to its label                                                                                                                                                                                                               |
| `dragging selects the bar under the pointer without scrolling`              | `vi.spyOn(group, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 400 } as DOMRect)`. `await user.pointer([{ keys: '[MouseLeft>]', target: group, coords: { clientX: 10 } }, { coords: { clientX: 390 } }, { keys: '[/MouseLeft]' }])`. The last spy call is `('d','keys')`. A drag over the gap (`clientX: 150`) selects `'c'` (nearest enabled, later on a tie)                                                                                                                                                                                    |
| `a single bar`                                                              | `bars=[{key:'x', value:0, label:'X'}]`: one enabled button, `--h` `'0'`, `--at` `'0'`, tabIndex 0, and no `--bar-color`                                                                                                                                                                                                                                                                                                                                                                                                                                        |

The drag test starts at `clientX: 10` (bar `a`), which sets the baseline. If
`user.pointer` cannot deliver `clientX` in jsdom, drop that row, rely on the
`wave geometry` row plus the Task 7 check, and say so in the commit. Never fall
back to `fireEvent`.

- [ ] **Step 2: Run the tests and see them fail.** Run `npx vitest run tests/ui/waveform.test.tsx`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement `Waveform` and `wave-geometry`.**
  - **Button reset (required):** the bars are `<button>`s inside `.main`, so they inherit the base `button` rule in `src/index.css` (~`:270-300`: padding `11px 16px`, a border, a radius, a background, hover and disabled opacity) and poster-ui's pill rule, whose specificity is `(0,2,1)`. Reset them under `html .kit-wave button.kit-wave-bar`, which is `(0,2,2)`: `padding: 0; border: 0; border-radius: 0; background: transparent; box-shadow: none; min-width: 0; min-height: 0; height: 100%; transition: none;`. Give `:hover` and `:disabled` the same background, and `opacity: 1` (the gap stub draws a disabled bar). Without the reset, 240 bars overflow 375px.
  - **Layout:** bars are flex items with `flex: 1 1 0`. The gap is `1px`, and `0` with the class `is-dense`, which the component sets when there are more than 120 bars. The group height is `120px`, and `96px` under `max-width: 750px`. Focus-visible gets an outline.
  - **Fills:** a fill's height is `max(calc(var(--h) * 100%), 3px)` for an enabled bar, and a 2px `var(--line)` stub for a disabled one. The colour is `var(--bar-color, var(--muted))`. A hollow fill is transparent with a 1.5px inset ring in the bar colour. A faded fill has `opacity: 0.45`.
  - **Selection:** when a bar is pressed, the others dim to `opacity: 0.55` (`.kit-wave:has([aria-pressed='true'])`).
  - **Playhead:** `left: calc((var(--at) + 0.5) / var(--count) * 100%)`, a 2px `var(--text)` line with a round knob.
  - **Moment:** `[data-moment='play']` gives `.kit-wave-fill` `kit-wave-rise var(--motion-base) var(--ease-out) both` with delay `calc(var(--i) / var(--count) * var(--motion-moment))`. It gives `.kit-wave-playhead` `kit-wave-sweep var(--motion-moment) var(--ease-roll) both`, starting `from { left: 0 }`.
  - **Ticks and bands** are absolutely placed at `calc(var(--start) / var(--count) * 100%)`. A band's width is `calc(var(--span) / var(--count) * 100%)`. Its 13px label is clipped with an ellipsis, and the band shows a 3px rule in `--band-color`.
  - **Reduced motion:** a block sets `animation: none`.

- [ ] **Step 4: Run the tests and see them pass.** Run `npx vitest run tests/ui/waveform.test.tsx tests/ui/style-contract.test.ts`. Expected: PASS. Then run `npx vitest run`. Expected: all green.

- [ ] **Step 5: Commit** with message `feat(motion): Waveform scrubber` and the trailer.

---

### Task 5: Home's timeline as a waveform, with the page's moment

**Files:**

- Create: `src/components/home/month-wave.ts`, `src/components/home/MonthScrubber.tsx`
- Delete: `src/components/home/MonthStrip.tsx`
- Modify: `src/components/home/Home.tsx`, `home.css` (delete the `.home-sheet*`, `.home-strip`, `.home-year*`, `.home-tile*`, `.home-reign`, `.home-legend` and `.home-swatch*` rules, and add `.home-scrub`, `.home-wave*` and `.home-clock`), `ChapterMarks.tsx` (delete `TileChapters`), `TimelineNames.tsx` and `names-types.ts` (drop `Tile`), and `home-names.css` (delete the `.home-tile-chapters` rules)
- Test: `tests/ui/home-wave.test.ts`, and modify `tests/ui/home.test.tsx`, `tests/ui/home-names.test.tsx` and `tests/ui/gallery.test.tsx`

**Interfaces:**

- Consumes: `Waveform`, `WaveBar` and `WaveBand` (Task 4), `Odometer` (Task 3), `useMoment`, `Moment` and `MomentReplay` (Task 2), `tileLabel` and `monthName` from `./format`, `identityColor`, `TimelineNames` (`label` and `Year`), `dayName` from `../moments/panel-query`, and `isAllHistory` and `selectionPhrase` from `../filters/selection-label`.
- Produces:
  - `monthBars(months: HomeMonth[], names?: TimelineNames | null): WaveBar[]`:
    - Sorted ascending by `month`, with `key = month`, `value = events`, and `label = tileLabel(m) + (names?.label(m.month) ?? '')`.
    - `color = identityColor(leaders[0].key)` when there is a leader.
    - `disabled = !events`, `hollow = events > 0 && partial`, and `faded = events > 0 && !partial && !supported`.
    - `tick = month.slice(0, 4)` on the first bar and on every `-01` month.
  - `monthReigns(months: HomeMonth[]): WaveBand[]`: runs of consecutive bars led by the same artist, broken by any month without listening or without a leader. Each run has `color = identityColor(key)` and `label = name`.
  - `MonthScrubber({ months, selected, onSelect, names, total, since, moment }: { months: HomeMonth[]; selected: string | null; onSelect: (month: string, how: 'pointer' | 'keys') => void; names?: TimelineNames | null; total: number; since: string; moment: Moment })`

- [ ] **Step 1: Write the failing mapping tests** `tests/ui/home-wave.test.ts`

Use the `timeline.months` fixture shape from `home.test.tsx`:

| Month   | Fixture                       |
| ------- | ----------------------------- |
| 2024-11 | partial, alpha                |
| 2024-12 | gap                           |
| 2025-01 | unsupported, 12 events, alpha |
| 2025-02 | partial, gamma                |

The fixture is defined inline. Expected `monthBars(...)` output:

| key       | disabled | hollow  | faded   | tick        | color                    | label                                    |
| --------- | -------- | ------- | ------- | ----------- | ------------------------ | ---------------------------------------- |
| `2024-11` | `false`  | `true`  | `false` | `'2024'`    | `identityColor('alpha')` | `tileLabel(m)`                           |
| `2024-12` | `true`   | `false` | `false` | `undefined` | `undefined`              | `'December 2024: no recorded listening'` |
| `2025-01` | `false`  | `false` | `true`  | `'2025'`    | `identityColor('alpha')` | `tileLabel(m)`                           |
| `2025-02` | `false`  | `true`  | `false` | `undefined` | `identityColor('gamma')` | `tileLabel(m)`                           |

Further cases:

- **Unsorted input:** the same months given in reverse come back in the same ascending order.
- **Names:** with `names = { label: (m) => (m === '2025-01' ? ', chapter: Berlin' : '') } as TimelineNames`, the third label ends with `', chapter: Berlin'`.
- **No leader:** `monthBars(oneMonthTimeline.months)[0]` has `color: undefined`, `tick: '2025'` and `label: 'February 2025: artist unknown, 50 listens'`.
- **Reigns:** `monthReigns(months)` equals `[{start:0,span:1,label:'ALPHA',color:identityColor('alpha')},{start:2,span:1,label:'ALPHA',color:…},{start:3,span:1,label:'GAMMA',color:identityColor('gamma')}]`. Two consecutive alpha months give one band with `span: 2`.

- [ ] **Step 2: Edit the Home tests consciously, and add the new ones.**
  - **Existing tests in `tests/ui/home.test.tsx`:**
    - **`selects a month on request, groups by year…`:** replace the two `getByRole('heading', { name: '2025' | '2024' })` lines with `within(strip()).getByText('2025')` and `within(strip()).getByText('2024')`. These are axis ticks now.
    - **`reports truncation…`:** replace the final `queryByRole('heading', { name: '2025' })` assertion with `expect(screen.queryByRole('region', { name: 'Who led each month' })).toBeNull()`.
    - **`names each run of months under the timeline…`:** rewrite it as `draws each month as a bar in its leader's colour, with a band under each run`:
      - The bands, mapped as `[...strip().querySelectorAll('.kit-wave-band')].map((b) => [b.textContent, b.style.getPropertyValue('--start'), b.style.getPropertyValue('--span')])`, equal `[['ALPHA','0','1'],['ALPHA','2','1'],['GAMMA','3','1']]`.
      - The February bar has `--bar-color` equal to `identityColor('gamma')`, `--h` `'1'`, and `textContent` `''`.
      - The January bar has `--h` `'0.24'`.
  - **New tests in `tests/ui/home.test.tsx`:**
    - **`puts the timeline above the summary and counts the selection on the clock`:**
      - `strip().compareDocumentPosition(view) & Node.DOCUMENT_POSITION_FOLLOWING` is truthy.
      - `document.querySelector('.home-clock')` `toHaveTextContent('112 counted listens since Nov 3, 2024')`.
      - With query `range=12m&timezone=UTC`, the clock reads `'112 counted listens in the last 12 months'`.
      - `strip()` contains no `Replay` button. The `.home-clock` does.
    - **`plays the timeline once per session and replays it on request`:** `sessionStorage.clear()`.
      - After mount and `findByRole('region', { name: 'All history' })`: `document.querySelector('.home')` has `data-moment="play"`, and `sessionStorage.getItem('spotystats-moment:home')` is `'1'`.
      - `cleanup()` and mount → `'still'`.
      - Click `getByRole('button', { name: 'Replay' })` → `'play'`.
    - **`a new selection opens on the finished timeline`:** `sessionStorage.clear()`, mount, then `await screen.findByRole('region', { name: 'All history' })`, then `rerender('range=12m&timezone=UTC')`. After `findByRole('heading', { name: 'Last 12 months · Your leading artist' })`, `.home` has `data-moment="still"`.
    - **`reduced motion shows the finished timeline with no replay`:** `localStorage.setItem('spotystats-reduced-motion','true')` → `'still'`, and no `Replay` button. Clear `localStorage` in `afterEach`.
  - **Unchanged:** every other `home.test.tsx` test stays as written, including `strip()`, `pressed()`, the tab stop and the arrow, Home and End tests.
  - **`tests/ui/home-names.test.tsx`, `marks the right months…`:** delete the assertions on `.home-tile-chapters` (`'34+1'`, its `title`, March `'5'`, December `null`). Replace the tile colour comparison with `expect(color(year2025, '3')).toBeTruthy()`, and add `expect(screen.getByRole('region', { name: 'Who led each month' })).toContainElement(year2025)`. Keep the label and "Life chapters in YYYY" assertions as written.
  - **`tests/ui/home-names.test.tsx`, `says "+N more"…`:** replace the `.home-tile-chapters` `'12+6'` assertion with `expect(tile(/^March 2025: .*chapters: Chapter 1, Chapter 2 and 6 more$/)).toBeInTheDocument()`.
  - **`tests/ui/gallery.test.tsx`, `loads the hero image first…`:** delete the "small frames of the timeline" block (the `110px` assertion). Change `expect(others.length).toBeGreaterThan(1)` to `toBeGreaterThan(0)`, because the strip's portraits are gone.

- [ ] **Step 3: Run the tests and see them fail.** Run `npx vitest run tests/ui/home-wave.test.ts tests/ui/home.test.tsx tests/ui/home-names.test.tsx tests/ui/gallery.test.tsx`. Expected: FAIL on the missing module, the ticks, the bands, the clock and the moment.

- [ ] **Step 4: Implement the scrubber and wire Home.**
  - **`MonthScrubber`** renders:
    - `div.home-scrub`, containing:
      - `section.home-wave[aria-labelledby]`, containing:
        - `div.home-section-head` with `<h2>Who led each month</h2>` and `<p id={keyId}>`, whose exact copy is: "Each bar is one month, as tall as its counted listens and coloured by the artist who led it. Outlined bars are partial months, faded bars had few listens, and a gap had none. A band runs under the months one artist kept the lead. Choose a month, or use the arrow keys, to see it below."
        - `<Waveform bars={monthBars(months, names)} bands={monthReigns(months)} selected onSelect label={`Months from ${monthName(first)} to ${monthName(last)}`} describedBy={keyId} />`.
        - When `names` is set, `div.home-wave-chapters` with `<names.Year names year months />` for each year, ascending.
      - `div.home-clock` (outside the section), containing `<p><span className="home-clock-figure"><Odometer value={number(total)} /></span> <span>{since}</span></p>` and `<MomentReplay moment={moment} />`.
  - **`Home.tsx`:**
    - Add `const moment = useMoment('home', top, shown)`, and put `data-moment={moment.state}` on `.home`.
    - Render `<MonthScrubber>` when `shown`, directly after the truncation notice and before the summary or month view. Pass `total = data.summary.events` and `since = isAllHistory(query) && data.from ? `counted listens since ${dayName(data.from)}` : `counted listens in ${selectionPhrase(query)}``.
    - Keep `select` (scroll on `'pointer'`, browse in place on `'keys'`) and `back` unchanged.
  - **`home.css`:**
    - The clock figure is `font-family: var(--font-display); font-weight: 400; font-size: clamp(40px, 6vw, 72px); letter-spacing: -0.05em; color: var(--home-accent)`.
    - The scrubber is a tile: `background: var(--surface); border-radius: var(--poster-radius-panel); padding: 20px` (16px at 750px and below).
    - `.home-notice` drops its `-48px` margin.

- [ ] **Step 5: Run the tests and see them pass.** Run `npx vitest run`. Expected: all green, including `home-names-chunk`, `month-card` and `prefetch`.

- [ ] **Step 6: Commit** with message `feat(home): waveform month scrubber with an odometer clock and the page's moment` and the trailer.

---

### Task 6: The deck: leader, Up next, certified records

**Files:**

- Modify: `src/components/moments/milestone-badges.ts` (add `albumCertification`), `src/components/home/LeaderDetail.tsx` and `src/components/home/home.css`
- Test: modify `tests/ui/milestone-badges.test.ts`, `tests/ui/home.test.tsx` and `tests/ui/gallery.test.tsx`

**Interfaces:**

- Consumes: `tierOf`, `pillText` and `MILESTONE_RULES.artist` (`[1000, 5000, 10000]`), and `Odometer`, `Equalizer`, `Record` and `Tier`.
- Produces:
  - `albumCertification(events: number): { tier: Tier | null; mark: number | null; next: number | null; progress: number }`:
    - `mark` is the highest artist mark reached and `next` is the following one.
    - `progress` is `(events - (mark ?? 0)) / (next - (mark ?? 0))`, and `1` when `next` is `null`.
    - `tier` is `tierOf({ kind: 'artist', threshold: mark })`, or `null` below 1,000.

- [ ] **Step 1: Write the failing tests**
  - **`tests/ui/milestone-badges.test.ts`, `certifies an album count at the artist marks`:**

    | Call                        | Expected                                              |
    | --------------------------- | ----------------------------------------------------- |
    | `albumCertification(999)`   | `{tier:null, mark:null, next:1000, progress:0.999}`   |
    | `albumCertification(1000)`  | `{tier:'bronze', mark:1000, next:5000, progress:0}`   |
    | `albumCertification(3000)`  | `{tier:'bronze', mark:1000, next:5000, progress:0.5}` |
    | `albumCertification(5000)`  | `{tier:'silver', mark:5000, next:10000, progress:0}`  |
    | `albumCertification(12000)` | `{tier:'gold', mark:10000, next:null, progress:1}`    |
    | `albumCertification(0)`     | `progress` is 0                                       |

  - **`tests/ui/home.test.tsx`, `puts the leader on the deck with Up next behind it`:**
    - In `view`, the dd of `figure('of the selection’s counted listens')` contains a `.kit-odo` and still has text `'35.7%'`.
    - `view.querySelector('.home-kicker .kit-eq')` is not null.
    - `within(view).getByRole('heading', { name: 'Up next' })` exists.
    - In the `Next leaders in your whole history` list, BETA's `li` `.home-queue-gap` has text `'10 listens behind ALPHA'`, and `li.querySelectorAll('.kit-eq .is-lit')` has length 9.
  - **`tests/ui/home.test.tsx`, `certifies the selection's albums at 1,000, 5,000 and 10,000 listens`:** the summary albums are `Gold LP` 12000, `Silver LP` 5000, `Bronze LP` 2500 and `Demo` 400, each `{ artist:'ALPHA', image:null, measured_ms:0 }`. The `Top albums` items are:

    | Album     | `.kit-record` classes | `.home-cert [aria-hidden]` | `.home-cert-next` |
    | --------- | --------------------- | -------------------------- | ----------------- |
    | Gold LP   | `tier-gold`           | `'10K'`                    | absent            |
    | Silver LP | `tier-silver`         | `'5K'`                     | `'5,000 to 10K'`  |
    | Bronze LP | `tier-bronze`         | `'1K'`                     | `'2,500 to 5K'`   |
    | Demo      | no `tier-` class      | no `.home-cert`            | `'600 to 1K'`     |

    Further assertions:
    - The Gold LP item has the sr-only text `'Certified at 10,000 counted listens'`.
    - Only the first record has `data-spin`.
    - `within(view).getByText('An album is certified at 1,000, 5,000 and 10,000 counted listens, the marks an artist passes.')` exists.
    - After clicking the February bar in a timeline whose February has `albums: [{ …, events: 1200 }]`, the `February 2025` region has a `.kit-record`, and no `.home-cert`, `.home-cert-next` or `.kit-record-progress`. Months are not certified.

  - **`tests/ui/gallery.test.tsx`, `shows every next leader as a card…`:** add `within(leaders).getAllByRole('listitem').map((li) => li.querySelector('.home-queue-gap')!.textContent)` equal to `['20 listens behind ALPHA','8 listens behind BETA','3 listens behind GAMMA','3 listens behind DELTA','Level with EPSILON']`. Also add that ZETA's `.kit-eq .is-lit` has length 12. The button `textContent` assertions stay as written.
  - **`tests/ui/gallery.test.tsx`, `shows the albums…`:** add `expect(album.firstElementChild).toHaveClass('kit-record')`. Change `sizes` `'auto, 200px'` → `'auto, 120px'`; the label is about half the record.

- [ ] **Step 2: Run the tests and see them fail.** Run `npx vitest run tests/ui/milestone-badges.test.ts tests/ui/home.test.tsx tests/ui/gallery.test.tsx`. Expected: FAIL (`albumCertification` undefined, no `.kit-odo` / `.home-queue-gap` / `.kit-record`).

- [ ] **Step 3: Implement `albumCertification` and restyle `LeaderDetail`.** Every existing heading, aria-label and figure string stays. New copy never contains "month" in the selection view, or the exact text "counted listens".
  - **Kicker:** `<span className="home-kicker">` wraps `<Equalizer share={1} bars={4} />` and the existing `h2.home-eyebrow`, when there is a leader.
  - **Share figure:** the share `dd` becomes `<dd className="home-figure-share"><Odometer value={share(lead.share)} /></dd>`.
  - **Up next:**
    - The subhead is `Up next`, or `Up next in ${name}` for a month.
    - The `ol` is `className="home-cards home-queue"`.
    - Each `li` keeps its button unchanged, then adds `<p className="home-queue-gap"><Equalizer share={item.events / above.events} bars={12} /><span>{gap ? `${listens(gap)} behind ${above.name}`:`Level with ${above.name}`}</span></p>`, where `above = counts.leaders[index]` (the row before it) and `gap = above.events - item.events`.
  - **Albums:**
    - `li.home-card.home-cover` starts with `<Record className="home-card-art" label={<Frame … width="120px" />} spin={index === 0} {...cert} />`. Here `cert` is `{ tier, progress }` from `albumCertification(item.events)` when `noun === 'selection'`; `tier` is passed only when not null and `progress` only when `next` is not null. For a month it is `{}`.
    - For the selection, the text adds `<span className={`home-cert tier-${tier}`}><span aria-hidden="true">{pillText({ kind: 'artist', threshold: mark })}</span><span className="sr-only">Certified at {number(mark)} counted listens</span></span>` when certified, and `<small className="home-cert-next">{number(next - events)} to {pillText({ kind: 'artist', threshold: next })}</small>` when `next`.
    - The records head adds `<p className="home-records-note">` with the certification sentence (selection only).
  - **`home.css`:**
    - `.home-hero` is a tile: `var(--surface)`, `var(--poster-radius-panel)`, padding `20px`, and a glow from `radial-gradient(… color-mix(in srgb, var(--home-accent) 22%, transparent) …)`.
    - The hero art and the song art take `border-radius: var(--radius-art)`.
    - `.home-figures dd` weight is `400`.
    - `.home-figure-share` is `clamp(56px, 7vw, 96px)` with `letter-spacing: -0.05em`.
    - The queue is a list of rows on `var(--surface-soft)` tiles with round avatars (`.home-queue .home-card-art { border-radius: 50%; }`), two columns from 750px up and one below.
    - `.home-queue-gap .kit-eq` is `height: 24px`, and the gap text is 13px.
    - `.home-cert` is a `--radius-pill` pill in `var(--tier)` / `var(--tier-ink)`.
    - Delete the `border-radius: 0` on `.home-card > button` and `.home-cover`.

- [ ] **Step 4: Run the tests and see them pass.** Run `npx vitest run`. Expected: all green.

- [ ] **Step 5: Commit** with message `feat(home): Now Playing deck with Up next and certified records` and the trailer.

---

### Task 7 (controller): Size check and visual QA

- [ ] **Step 1: Build and compare.** Run `npx vitest run && npx tsc -b && npx vite build`, then compare with this baseline (`f31934a`, `npx vite build`, kB raw / gzip):

| Chunk                         | Baseline                                       |
| ----------------------------- | ---------------------------------------------- |
| `index-*.js` (entry)          | 263.98 / 83.78                                 |
| `index-*.css` (entry)         | 54.08 / 11.71                                  |
| `Home-*.js`                   | 15.81 / 5.74                                   |
| `Home-*.css`                  | 9.44 / 2.34                                    |
| `Moments-*.js`                | 19.71 / 6.57                                   |
| `Moments-*.css`               | 14.16 / 3.55                                   |
| `TimelineNames-*.js` / `.css` | 3.98 / 1.68, 1.80 / 0.63                       |
| `MonthCard-*.js`              | 9.26 / 3.55                                    |
| `Frame-*.js` / `.css`         | 0.88 / 0.56, 0.63 / 0.35                       |
| `ListeningStories-*.css`      | 20.52 / 4.53 (loses `motion.css` to the entry) |
| `EntityDetails-*.js`          | 16.52 / 5.39                                   |

Expected:

- The entry JS stays within ±0.5 kB gzip. The entry CSS grows by at most 1 kB gzip (`motion.css` tokens and global rules).
- Home and any new shared kit chunk Home loads together grow by at most 5 kB gzip JS and 2 kB gzip CSS.
- `Moments` does not grow by more than 0.5 kB gzip.

Report the table with the after column to the owner. Explain any overshoot instead of hiding it.

- [ ] **Step 2: Do the visual QA in the running app** (`bun run server` and `bun run dev`), and send screenshots to the owner.
  - [ ] Check Home, Moments → Milestones, and every other section (Favorites, Explore, Your data, sign-in), side by side, in **dark and light** at **1280px and 375px**. Look for rounded tiles, `--radius-art` artwork, round records and avatars, and no sharp-edged leftovers that look wrong.
  - [ ] At 375px, nothing scrolls sideways on any page. With up to 240 bars, the waveform fits and can still be dragged.
  - [ ] **Home moment:** on the first visit in a fresh tab, the bars rise, the playhead sweeps and the clock and share odometers roll once. Reload in the same tab: everything opens finished. Replay plays it again. Back to summary and changing the period do not replay it.
  - [ ] Under the **OS reduced-motion setting**, Home and Milestones show final states, with no dancing bars, no spin, no live-dot blink and no Replay button. Under the app's "Reduce graph motion" alone, Home opens finished with no Replay button; loops may still run.
  - [ ] Scroll the Milestones board and the goal equalizers off-screen and back. Their loops pause and resume (`data-offscreen` toggles in DevTools).
  - [ ] Milestones looks as before, apart from the token radii and timings: odometers roll, flaps flip, equalizers rise and dance, and the headline record spins.
  - [ ] **Certified records:** the tiers read in both themes, the pills are legible (≥ 13px), and a CJK album or artist name fits in the deck, the queue and the records.
  - [ ] **Pointer (Chromium, Firefox and a phone):** a single click or tap on a bar selects it. A horizontal drag scrubs through the months. A vertical swipe over the waveform still scrolls the page.
  - [ ] **Keyboard:** Tab reaches one bar. The arrows, Home and End move and the deck follows. Back returns focus to the summary heading.
  - [ ] No text under 13px (DevTools computed styles on the eyebrows, ranks, ticks and band labels).
