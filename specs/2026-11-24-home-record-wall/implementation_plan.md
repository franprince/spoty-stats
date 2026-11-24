# Record wall Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a section to Home that shows every month of the archive as a
record sleeve whose record stands out by the leader's share, fixed on all
history.

**Architecture:** Two additions to the motion kit (`Vinyl` pressing colour,
`Sleeve` standing record), a pure data module that turns the timeline's months
into year rows, one new section component in its own chunk, and a small
change to `Home` and `App` to mount it and to open a month from it. No server
change: the wall reads `/api/home-timeline` under the deck's cache key.

**Tech Stack:** React 19, TypeScript, TanStack Query 5, plain CSS in cascade
layers with tokens, Vitest with Testing Library and user-event, Bun, Vite.

**Spec:** `specs/2026-11-24-home-record-wall/spec.md`. Visual target:
`specs/2026-11-24-home-record-wall/reference/record-wall.html`.

## Global Constraints

- No text under 13px (`--fs-meta`). Text is under a picture, never on it.
- Component CSS holds no colour value: tokens and `identityColor` only.
- Container thresholds come from the fixed set: 360, 480, 640, 800px. The
  wall uses 800px and 640px.
- New rules go in `@layer sections` (Home) or `@layer kit` (kit parts).
- Nothing on the wall animates on arrival, under Home's moment or its Replay.
  The only motion is a 4px lift on hover and focus over `--motion-quick`,
  with no transition under reduced motion (the system's or
  `:root[data-reduce-motion]`).
- The deck, the waveform, the details, the chapters list and the week
  favorite keep their look and behaviour.
- A kit part exists once: no sleeve or record styles in Home's sheets.
- UI tests drive interactions with user-event; `fireEvent` only for image
  errors and range inputs.
- Tests use no network and no real archive. A single UI test file runs with
  `bunx vitest run <path>`; `bun run test` runs everything.
- Before each commit: `bun run lint`, `npx tsc -b` and `bun run format:check`
  pass (`bun run format` fixes formatting). The work ends with
  `bun run test`, `bun run lint` and `bun run build` passing.
- Work in the worktree `.worktrees/home-record-wall` on branch
  `feat/record-wall`, cut from `main`, and nowhere else: the folder above it
  is another checkout in use. Commits follow
  Conventional Commits with the scopes the repository uses (`feat(kit)`,
  `feat(home)`, `test(ui)`, `docs`), and each message ends with the session's
  `Co-Authored-By` line.
- Copy is fixed by the spec's "Copy" section; quote it exactly.

## Decisions taken while planning

- **The wall may be re-created by React when the period changes.** Home's
  view stays keyed on its query, so the deck's behaviour and its moment are
  untouched. What must not reset lives one level up, in the un-keyed `Home`:
  whether the wall has been asked for, whether all years are open, and the
  month waiting to open after a switch. The wall's answer stays in the query
  cache and never goes stale on its own (`staleTime: Infinity`), so a
  re-creation draws at once with no request. The spec's wording was
  clarified to say this (see its "Where it sits").
- **The wall's chunk loads like the chapter names, not through `lazy`**, so a
  chunk that cannot be fetched costs only the wall.
- **`wallQuery` lives in its own small module.** Home needs it before the
  wall's chunk exists, and a bundler does not split a module: in
  `wall-data.ts` it would drag the rows, bands and leader code into Home's
  first chunk, against D8.
- **Before a switch to All history, Home marks the wall's answer as fresh.**
  The deck's own query goes stale after 30 seconds (the app's default), so
  without this the deck would open on the wall's answer and then print
  "Updating your listening data…" while it asked again. Re-stamping the
  cached answer (`queryClient.setQueryData` with the same data) lets the deck
  open on it with no request and no status line. Freshness in this app comes
  from revision changes, which still invalidate the answer as before.
- **Tests that count requests use the app's query defaults**
  (`staleTime: 30000`), because the default test client treats every answer
  as stale and would hide what the app does.
- **Existing Home test files stub the wall out.** A wall tile and a waveform
  bar carry the same spoken label by design, so unscoped queries in the old
  tests would match twice. The old files keep proving the deck is unchanged;
  a new file tests Home with the wall.

## File structure

| File | Responsibility |
| --- | --- |
| `src/components/motion/Vinyl.tsx`, `vinyl.css` | Modify: optional pressing colour and its paper label |
| `src/components/motion/Sleeve.tsx`, `sleeve.css` | Modify: the standing record position |
| `src/dev/kit-gallery/sections/vinyl.tsx`, `sleeve.tsx` | Modify: one tile each showing the additions |
| `src/components/home/wall-query.ts` | Create: `wallQuery` only; the one wall module Home imports statically |
| `src/components/home/wall-data.ts` | Create: pure helpers for the wall's chunk, no React |
| `src/components/home/RecordWall.tsx` | Create: the section |
| `src/components/home/record-wall.css` | Create: the section's styles |
| `src/components/home/record-wall-loader.ts` | Create: fetches the wall's chunk, tolerates failure |
| `src/components/home/Home.tsx` | Modify: mount the wall, open a month from it |
| `src/App.tsx` | Modify: let Home switch the period to All history |
| `tests/ui/motion-kit.test.tsx`, `motion-sleeve.test.tsx` | Modify: kit additions |
| `tests/ui/wall-data.test.ts`, `record-wall.test.tsx`, `home-wall.test.tsx`, `home-wall-chunk.test.tsx` | Create |
| `tests/ui/style-contract.test.ts` | Modify: gate entry for `record-wall.css` |
| `tests/ui/home.test.tsx`, `home-names.test.tsx`, `home-names-chunk.test.tsx`, `month-card.test.tsx`, `gallery.test.tsx`, `prefetch.test.tsx` | Modify: stub the wall |

## Review Focus

Each line names a condition the spec implies and the test that pins it.

1. **The wall's chunk cannot be fetched** (offline, stale deploy): Home
   renders as before, with no error screen. Test in Task 5
   (`home-wall-chunk.test.tsx`).
2. **The all-history request fails while the deck's succeeded** (a picked
   period): the wall alone shows the shared error with a retry; the deck
   still works. Test in Task 4.
3. **A leader with no saved picture**: the sleeve shows the initials frame and
   the record is still drawn. Test in Task 4.
4. **An archive that starts late in a year, or holds one month**: a December
   start puts the only tile in column 12; one month draws one year with one
   tile and no button. Tests in Task 3 and Task 4.
5. **A share of 1, and a share under 1%**: the record's rise is exactly the
   share (1 and 0.004, never clamped up), and the year's reserved room equals
   its tallest share. Test in Task 4.

---

### Task 0: A clean start and the "before" sizes

**Files:**
- Create: `specs/2026-11-24-home-record-wall/verification.md`

The branch was cut from `main` in a checkout whose dependencies were
installed for an older branch.

- [ ] **Step 1: Run** `bun install`. Expected: the lockfile is unchanged.
- [ ] **Step 2: Run** `bun run test`, `bun run lint` and `npx tsc -b`.
  Expected: all pass before any change. If something fails here, stop and
  report it; it is not this work's to fix.
- [ ] **Step 3: Record the "before" sizes** while `src` still equals `main`:
  `bunx vite build`, then for the Home chunk (the script under `dist/assets`
  that contains `home-deck`) and the stylesheet that holds `.home-deck`,
  `gzip -c <file> | wc -c`. Write both numbers and the commit they were
  measured at into `verification.md`.
- [ ] **Step 4: Commit** `docs(specs): record wall spec, plan and baseline`
  (the spec folder and `specs/INDEX.md`), only once the owner has asked for
  commits.

### Task 1: `Vinyl` pressing colour

**Files:**
- Modify: `src/components/motion/Vinyl.tsx`, `src/components/motion/vinyl.css`
- Modify: `src/dev/kit-gallery/sections/vinyl.tsx`
- Test: `tests/ui/motion-kit.test.tsx`

**Interfaces:**
- Produces: `Vinyl` accepts `pressing?: string`, any CSS colour. When set,
  the root carries `data-pressing=""` and the inline custom property
  `--vinyl-pressing`. Without it nothing changes.

- [ ] **Step 1: Write the failing tests** in `tests/ui/motion-kit.test.tsx`:

```tsx
it('Vinyl is pressed in a colour only when asked', () => {
  const { container, rerender } = render(<Vinyl label={null} />);
  const plain = container.firstElementChild as HTMLElement;
  expect(plain).not.toHaveAttribute('data-pressing');
  expect(plain.style.getPropertyValue('--vinyl-pressing')).toBe('');
  rerender(<Vinyl label={null} pressing="var(--identity-2, #765b9e)" />);
  const pressed = container.firstElementChild as HTMLElement;
  expect(pressed).toHaveAttribute('data-pressing', '');
  expect(pressed.style.getPropertyValue('--vinyl-pressing')).toBe(
    'var(--identity-2, #765b9e)',
  );
});

it('draws a pressing from its colour and the object tokens only', () => {
  const css = readFileSync('src/components/motion/vinyl.css', 'utf8');
  const rules = css.slice(css.indexOf('[data-pressing]'));
  expect(rules).toContain('var(--vinyl-pressing)');
  expect(rules).toContain('var(--mix-dark)');
  expect(rules).toContain('var(--object-paper)');
  expect(css).toMatch(/\[data-pressing\][^{]*\.kit-vinyl-label:empty/);
});
```

- [ ] **Step 2: Run** `bunx vitest run tests/ui/motion-kit.test.tsx`. Expected:
  the two new tests fail.
- [ ] **Step 3: Implement.** In `vinyl.css`, under `[data-pressing]`: the
  disc's grooves become
  `repeating-radial-gradient(circle, color-mix(in srgb, var(--vinyl-pressing) 88%, var(--mix-dark)) 0 2px, color-mix(in srgb, var(--vinyl-pressing) 64%, var(--mix-dark)) 2px 4px)`,
  and an empty label becomes paper with a spindle hole:
  `radial-gradient(circle, var(--object-vinyl) 0 9%, var(--object-paper) 10%)`.
  The sheen, the tier ring and the progress band are untouched.
- [ ] **Step 4: Gallery.** Add a "Pressings" tile to `sections/vinyl.tsx`:
  four 96px records with `label={null}` and
  `pressing={identityColor(name)}` for four fixture names.
- [ ] **Step 5: Run** `bunx vitest run tests/ui/motion-kit.test.tsx tests/ui/kit-gallery.test.tsx tests/ui/style-contract.test.ts`.
  Expected: pass.
- [ ] **Step 6: Commit** `feat(kit): press a record in a colour`.

### Task 2: `Sleeve` standing record

**Files:**
- Modify: `src/components/motion/Sleeve.tsx`, `src/components/motion/sleeve.css`
- Modify: `src/dev/kit-gallery/sections/sleeve.tsx`
- Test: `tests/ui/motion-sleeve.test.tsx`

**Interfaces:**
- Consumes: `Vinyl`'s `pressing` (Task 1).
- Produces:
  - `SleeveRecord = 'in' | 'peek' | 'out' | 'up'`.
  - `Sleeve` accepts `rise?: number` (used with `record="up"`; clamped to
    0–1, anything not finite is 0) and `pressing?: string` (handed to its
    record).
  - With `record="up"` the root carries `data-record="up"` and the inline
    custom property `--sleeve-rise` as a plain number.

- [ ] **Step 1: Write the failing tests** in `tests/ui/motion-sleeve.test.tsx`:

```tsx
it('Sleeve stands its record above the case by a share', () => {
  const sleeve = (rise: number) => {
    const { container } = render(
      <Sleeve art={<span>A</span>} record="up" rise={rise} pressing="red" size="100%" />,
    );
    return container.firstElementChild as HTMLElement;
  };
  const half = sleeve(0.5);
  expect(half).toHaveAttribute('data-record', 'up');
  expect(half.style.getPropertyValue('--sleeve-rise')).toBe('0.5');
  const record = half.querySelector('.kit-vinyl')!;
  expect(record).toHaveAttribute('data-pressing', '');
  expect(record).not.toHaveAttribute('data-spin');
  expect(sleeve(1.7).style.getPropertyValue('--sleeve-rise')).toBe('1');
  expect(sleeve(-1).style.getPropertyValue('--sleeve-rise')).toBe('0');
  expect(sleeve(Number.NaN).style.getPropertyValue('--sleeve-rise')).toBe('0');
  expect(sleeve(0.004).style.getPropertyValue('--sleeve-rise')).toBe('0.004');
});

it('keeps a standing sleeve square, and out of the page moment', () => {
  const css = readFileSync('src/components/motion/sleeve.css', 'utf8');
  const up = css.match(/\.kit-sleeve\[data-record='up'\]\s*\{[^}]*\}/)![0];
  expect(up).toContain('width: var(--sleeve-size)');
  expect(up).toContain('aspect-ratio: 1');
  // The case keeps the whole width: no room is held beside it.
  expect(css).toMatch(
    /\[data-record='up'\]\s+\.kit-sleeve-art\s*\{[^}]*width:\s*100%/,
  );
  expect(css).toMatch(
    /\[data-record='up'\]\s+\.kit-sleeve-record\s*\{[^}]*top:\s*calc\(var\(--sleeve-rise\) \* -92%\)/,
  );
  expect(css).toContain(
    "[data-moment='play'] .kit-sleeve:not([data-record='up'])",
  );
});
```

- [ ] **Step 2: Run** `bunx vitest run tests/ui/motion-sleeve.test.tsx`.
  Expected: the two new tests fail.
- [ ] **Step 3: Implement.** For `[data-record='up']`: the sleeve keeps
  `width: var(--sleeve-size)` and `aspect-ratio: 1`, the case keeps its full
  width, and the record sits at `left: 4%`, `width: 92%`,
  `top: calc(var(--sleeve-rise) * -92%)` with no slide and no transition. The
  room above the case is the caller's to reserve. The page-moment flip
  excludes it; `enter` still works. Extend the doc comment on `Sleeve`.
- [ ] **Step 4: Gallery.** Add a "Standing" tile to `sections/sleeve.tsx`:
  four 96px sleeves with rises 0.13, 0.26, 0.5 and 0.64, each with a
  pressing, in a row that reserves `0.64 * 92%` of a sleeve above them.
- [ ] **Step 5: Run** `bunx vitest run tests/ui/motion-sleeve.test.tsx tests/ui/kit-gallery.test.tsx tests/ui/style-contract.test.ts`.
  Expected: pass.
- [ ] **Step 6: Commit** `feat(kit): stand a sleeve's record up by a share`.

### Task 3: Wall data

**Files:**
- Create: `src/components/home/wall-query.ts` (`wallQuery`, nothing else)
- Create: `src/components/home/wall-data.ts` (everything else below)
- Test: `tests/ui/wall-data.test.ts` (imports from both)

**Interfaces:**
- Consumes: `HomeMonth` from `src/shared/home-timeline.ts`, `StoryValue` from
  `src/shared/listening-stories.ts`.
- Produces:

```ts
/** The deck's query with only `range` set to `all`; order and other values kept. */
export function wallQuery(query: string): string;

export type WallState = 'full' | 'partial' | 'few' | 'none' | 'unknown';
export interface WallMonth {
  month: string; // YYYY-MM
  column: number; // 1 to 12
  data: HomeMonth;
  lead: StoryValue | undefined; // leaders[0] when the month has listening
  share: number; // lead.share, or 0 without a leader
  state: WallState;
}
export interface WallBand {
  key: string;
  name: string;
  start: number; // column
  span: number;
  half: 1 | 2; // January to June, July to December
  joins: boolean; // continues the band that ended in June
}
export interface WallYear {
  year: string;
  months: WallMonth[]; // ascending; only months the timeline lists
  tallest: number; // the largest share in the year
  counted: number; // months with listening
  leader: { key: string; name: string; months: number } | null;
  bands: WallBand[];
}
/** Year rows, newest first. */
export function wallYears(months: HomeMonth[]): WallYear[];
/** Whether the deck lists this month with the same counted listens. */
export function coversWhole(deck: HomeMonth[] | null, month: HomeMonth): boolean;
```

Rules the tests pin:

- `state`: `none` when `events` is 0; else `unknown` without a leader; else
  `partial` when `partial`; else `few` when `supported` is false; else
  `full`. (The waveform's bars use the same order.)
- `leader`: the artist who led the most months of the year. A tie goes to the
  larger sum of that artist's `events` over the months they led; a tie there
  goes to whoever led the later month. `null` when no month has a leader.
- `bands`: runs of consecutive columns with one leader. A month without a
  leader, a missing month and the June to July boundary each end a run; the
  piece after June has `joins: true` when it continues the piece before.

- [ ] **Step 1: Write the failing tests** in `tests/ui/wall-data.test.ts`,
  with `month()` and `leader()` builders shaped like those in
  `tests/ui/home.test.tsx`:

```ts
it('asks for all history and changes nothing else', () => {
  expect(wallQuery('timezone=UTC&range=custom&anchor=latest&from=2025-01-01&to=2025-12-31&content=music&minimum_ms=0'))
    .toBe('timezone=UTC&range=all&anchor=latest&from=2025-01-01&to=2025-12-31&content=music&minimum_ms=0');
  const all = 'timezone=America%2FBuenos_Aires&range=all&anchor=latest&from=&to=&content=music&minimum_ms=0';
  expect(wallQuery(all)).toBe(all);
});

it('rows years newest first and keeps each month in its column', () => {
  const years = wallYears([month('2024-12'), month('2025-01'), month('2025-03')]);
  expect(years.map((y) => y.year)).toEqual(['2025', '2024']);
  expect(years[1].months.map((m) => m.column)).toEqual([12]);
  expect(years[0].months.map((m) => m.column)).toEqual([1, 3]);
});

it('gives each month its state, share and tallest record', () => {
  const [year] = wallYears([
    month('2025-01', { leaders: [leader('a', 32, 0.64)] }),
    month('2025-02', { events: 0, leaders: [] }),
    month('2025-03', { leaders: [] }),
    month('2025-04', { partial: true, supported: false }),
    month('2025-05', { supported: false }),
    month('2025-06', { leaders: [leader('a', 1, 0.004)] }),
  ]);
  expect(year.months.map((m) => m.state)).toEqual(['full', 'none', 'unknown', 'partial', 'few', 'full']);
  expect(year.months[0].share).toBe(0.64);
  expect(year.months[1].share).toBe(0);
  expect(year.months[5].share).toBe(0.004);
  expect(year.tallest).toBe(0.64);
  expect(year.counted).toBe(5);
});

it("names the year's leader, breaking ties by listens, then by the later month", () => {
  const led = (m: string, key: string, events: number) =>
    month(m, { leaders: [leader(key, events, 0.3)] });
  expect(wallYears([led('2025-01', 'a', 9), led('2025-02', 'a', 9), led('2025-03', 'b', 50)])[0].leader)
    .toEqual({ key: 'a', name: 'A', months: 2 });
  expect(wallYears([led('2025-01', 'a', 9), led('2025-02', 'b', 50)])[0].leader?.key).toBe('b');
  expect(wallYears([led('2025-01', 'a', 9), led('2025-02', 'b', 9)])[0].leader?.key).toBe('b');
  expect(wallYears([month('2025-01', { events: 0, leaders: [] })])[0].leader).toBeNull();
});

it('bands runs of one leader, split at June and at gaps', () => {
  const led = (m: string, key: string) => month(m, { leaders: [leader(key, 9, 0.3)] });
  const [year] = wallYears([
    led('2025-04', 'a'), led('2025-05', 'a'), led('2025-06', 'a'), led('2025-07', 'a'),
    month('2025-08', { events: 0, leaders: [] }),
    led('2025-09', 'a'), led('2025-10', 'b'),
  ]);
  expect(year.bands).toEqual([
    { key: 'a', name: 'A', start: 4, span: 3, half: 1, joins: false },
    { key: 'a', name: 'A', start: 7, span: 1, half: 2, joins: true },
    { key: 'a', name: 'A', start: 9, span: 1, half: 2, joins: false },
    { key: 'b', name: 'B', start: 10, span: 1, half: 2, joins: false },
  ]);
});

it('says whether the period covers a month whole', () => {
  const whole = month('2025-02', { events: 50 });
  expect(coversWhole([month('2025-02', { events: 50 })], whole)).toBe(true);
  expect(coversWhole([month('2025-02', { events: 12 })], whole)).toBe(false);
  expect(coversWhole([month('2025-01')], whole)).toBe(false);
  expect(coversWhole([], whole)).toBe(false);
  expect(coversWhole(null, whole)).toBe(false);
});
```

- [ ] **Step 2: Run** `bunx vitest run tests/ui/wall-data.test.ts`. Expected:
  fail, module not found.
- [ ] **Step 3: Implement** `wall-query.ts` and `wall-data.ts` to the
  signatures and rules above. `wallQuery` uses `URLSearchParams` and
  `set('range', 'all')`, which keeps the order `App` wrote. `wall-query.ts`
  imports nothing from `wall-data.ts`.
- [ ] **Step 4: Run** the same command. Expected: pass.
- [ ] **Step 5: Commit** `feat(home): year rows for the record wall`.

### Task 4: The wall

**Files:**
- Create: `src/components/home/RecordWall.tsx`, `src/components/home/record-wall.css`
- Modify: `src/components/home/format.ts` (`monthShort`)
- Modify: `tests/ui/style-contract.test.ts` (add
  `{ path: 'src/components/home/record-wall.css', layer: 'sections', prefixes: ['home-wall', …] }`
  to `MIGRATED`, listing any shared class the sheet places)
- Test: `tests/ui/record-wall.test.tsx`

**Interfaces:**
- Consumes: Task 2's `Sleeve`, Task 3's helpers, `Frame`, `identityColor`,
  `tileLabel`, `pct`, `QueryFeedback`, `useShown`
  (`src/components/use-shown.ts`), `api`, `TimelineNames`.
- Produces: `monthShort(month: string): string` in
  `src/components/home/format.ts` ("Feb" for `2025-02`, formatted in UTC as
  its neighbours are), and:

```ts
export function RecordWall(props: {
  /** The wall's own query: wallQuery(the deck's query). */
  query: string;
  /** The deck asks with the same query, so the wall never waits to ask. */
  shared: boolean;
  /** The months of the deck's answer; null while it has none. */
  deck: HomeMonth[] | null;
  /** The picked period's name outside All history, else null. */
  period: string | null;
  /** The month on the deck. */
  selected: string | null;
  names?: TimelineNames | null;
  /** All years are shown. */
  opened: boolean;
  onOpen: () => void;
  /** `whole`: the period covers the whole of that month. */
  onChoose: (month: string, whole: boolean) => void;
}): JSX.Element | null;
```

What the component does, beyond the spec's "Design":

- **Asking:** `useQuery({ queryKey: ['home-timeline', query], queryFn: () => api<HomeTimeline>('/api/home-timeline?' + query), enabled: shared || shown, staleTime: Infinity })`,
  with `shown` from `useShown` on the section's root.
- **States:** before an answer, `QueryFeedback` with the label "Hanging the
  record wall…" inside a root that holds 480px of height; with an answer that
  has no month with listening, it returns `null`.
- **Structure:** a `<section className="home-wall" aria-labelledby>` with an
  `h2`; one `<section aria-labelledby>` per year with an `h3`; a month with
  listening is a `<button type="button">` with
  `aria-label={tileLabel(m) + (names?.label(m.month) ?? '')}` and
  `aria-pressed`; a month without is a `role="img"` element with the same
  label; bands and captions are `aria-hidden`.
- **Sleeve:** `<Sleeve size="100%" record="up" rise={share} pressing={identityColor(lead.key)} art={<Frame media={media['artist:' + lead.key]} name={lead.name} identity={lead.key} width="96px" />} />`.
  A `none` or `unknown` month draws an empty case and no record.
- **Sizes it passes to CSS** as inline custom properties: the month's column,
  its column and row in the six-wide layout, the year's `tallest`, and the
  year leader's colour. The tile reserves `tallest × 92%` of its own width
  above the sleeve (padding in percent resolves against the column).
- **Lane:** only when `period` is not null; a month is on it when `deck`
  lists it. The first and last of each run are marked so their outer corners
  can be rounded.
- **Years:** the latest six unless `opened`; with more, a button "Show all N
  years" calls `onOpen`.
- **Keyboard:** one tab stop, on `selected` when it is drawn, else on the
  latest month with listening. ArrowLeft, ArrowRight, Home and End move focus
  through the drawn months with listening in time order and call nothing.

- [ ] **Step 1: Write the failing tests** in `tests/ui/record-wall.test.tsx`.
  A `mountWall(props, body)` helper stubs `fetch` to return `body` for
  `/api/home-timeline` and records the URLs, as `mount` does in
  `tests/ui/home.test.tsx`. Tests, by name, with what each asserts:

  1. `'lists every month under its year, newest first, with the copy'`:
     heading "Every month since 2024"; year headings in the order 2025, 2024;
     the lede's three sentences; the three key lines; no "Shaded" line.
  2. `'stands each record by its share and reserves the tallest'`: for
     shares 0.64, 1 and 0.004 the sleeves' `--sleeve-rise` are `0.64`, `1`
     and `0.004`; the year's reserved value equals its largest share; every
     record has `data-pressing`.
  3. `'shows partial, few, empty and unknown months as the key says'`: the
     four states by their data attribute; the empty month is not a button and
     reads "…: no recorded listening"; its caption shows "–", the unknown
     one "?".
  4. `'falls back to initials when a leader has no saved picture'`: with
     `media: {}`, `getAllByRole('img', { name: /No saved artwork for/ })` is
     not empty and the record is still drawn.
  5. `'names the year\'s leader and bands each run'`: "ALPHA led 2 of 3
     months" (the name in a `b`); band texts in order.
  6. `'shades the picked period and names it'`: with `period="Last 6 months"`
     and a `deck` of two months, exactly those two slots are on the lane and
     the key reads "Shaded: Last 6 months, the period on the deck"; with
     `period={null}` no slot is.
  7. `'chooses with a click, Enter or Space, and says whether the period covers the month'`:
     `onChoose` receives `('2025-02', true)` when `deck` lists it with equal
     `events`, `('2025-02', false)` when the deck's count differs, and
     `('2024-11', false)` when the deck does not list it.
  8. `'is one tab stop and moves with the arrow keys without choosing'`:
     after one `user.tab()` focus is on the latest month; ArrowLeft skips an
     empty month; Home and End reach the ends; `onChoose` was never called;
     `selected` moves the tab stop.
  9. `'opens on six years and shows the rest on request'`: with eight years,
     six year headings and a button "Show all 8 years" that calls `onOpen`;
     with `opened`, eight headings and no button; with six years, no button;
     with a one-month archive, one year, one tile and no button.
  10. `'asks once it nears the screen, or at once when the deck shares its answer'`:
      with `stubObserver()` and `shared={false}`, no request until the
      observer callback reports an intersection, then exactly one for
      `/api/home-timeline?` + `query`; with `shared`, one at once.
  11. `'shows the shared error and retries'`: a 500 reply shows the error
      state; "Try again" asks again.
  12. `'draws nothing for an archive with no listening'` and
      `'says when the timeline is cut'` ("The wall shows the latest 240
      months.").
  13. `'holds the layout rules the spec fixes'` (reads `record-wall.css`):
      it is in `@layer sections`; it has `@container home (max-width: 800px)`
      and `(max-width: 640px)` and no other container width; it names no
      `kit-` class except to place `.kit-sleeve`; it has
      `:root[data-reduce-motion]` and `prefers-reduced-motion` rules for the
      lift.

- [ ] **Step 2: Run** `bunx vitest run tests/ui/record-wall.test.tsx`.
  Expected: fail, module not found.
- [ ] **Step 3: Implement the component** to the interface above.
- [ ] **Step 4: Implement `record-wall.css`** to the reference's proportions:
  year tile on `--surface` with `--radius-panel` and a corner light of the
  year leader's colour (26% in the dark theme, 12% in the light one, as the
  reference); year numeral in `--font-display` at weight 800,
  `clamp(44px, 5.4cqi, 76px)`; twelve columns with an 8px gap; caption month
  at `--fs-meta` in `--muted`, share in `--font-display` at weight 400 with
  tabular figures; bands with a 3px top border; under 800px the year head
  above its row; under 640px two rows of six with each row's bands under it.
  A band with `joins` closes the gap to its first half on wide windows and
  shows its name again on phones.
- [ ] **Step 5: Run** `bunx vitest run tests/ui/record-wall.test.tsx tests/ui/style-contract.test.ts`.
  Expected: pass.
- [ ] **Step 6: Commit** `feat(home): the record wall section`.

### Task 5: Home and App

**Files:**
- Create: `src/components/home/record-wall-loader.ts`
- Modify: `src/components/home/Home.tsx`, `src/App.tsx`
- Modify (one line each, first statement after the imports):
  `tests/ui/home.test.tsx`, `home-names.test.tsx`,
  `home-names-chunk.test.tsx`, `month-card.test.tsx`, `gallery.test.tsx`,
  `prefetch.test.tsx`:
  `vi.mock('../../src/components/home/RecordWall', () => ({ RecordWall: () => null }));`
- Test: `tests/ui/home-wall.test.tsx`, `tests/ui/home-wall-chunk.test.tsx`

**Interfaces:**
- Consumes: `RecordWall` (Task 4, through the loader only), `wallQuery` from
  `wall-query.ts` (Task 3), `selectionLabel` and `isAllHistory`. `Home.tsx`
  imports nothing from `wall-data.ts` or `RecordWall.tsx` statically.
- Produces:
  - `useRecordWall(ready: boolean): typeof RecordWall | null` in
    `record-wall-loader.ts`: imports `./RecordWall` once `ready` is true; a
    failed import leaves `null`. Same shape as `useTimelineNames`.
  - `Home`'s props gain `onAllHistory?: () => void`.
  - `Home` (the un-keyed component) holds
    `{ ready: boolean; opened: boolean; pending: { query: string; month: string } | null }`
    and hands it, with its setter, to the keyed view.

Behaviour in the keyed view:

- `ready` becomes true the first time the deck's timeline has an answer, and
  never goes back. From then on the wall is drawn in every state of the
  view: loading a new period, an empty period, and the deck shown.
- The wall is placed after the `home-view` section (or after "No listening in
  this selection." when the period is empty) and before the chapters list.
  It receives `query={wallQuery(query)}`, `shared={wallQuery(query) === query}`,
  `deck={data?.months ?? null}`,
  `period={isAllHistory(query) ? null : selectionLabel(query)}`,
  `selected`, `names`, `opened` and `onOpen`.
- `picked` starts as `pending.month` when `pending.query === query`.
- Choosing `(month, whole)`:
  - `whole`, or the period is All history: put the month on the deck, then
    reveal.
  - otherwise, with `onAllHistory`: mark the wall's answer fresh
    (`queryClient.setQueryData(['home-timeline', wallQuery(query)], (old) => old)`
    re-stamps it; confirm with the request-count test that the stamp moves,
    and write the same data back explicitly if it does not), store
    `pending = { query: wallQuery(query), month }` and call `onAllHistory()`.
    Without `onAllHistory`: nothing.
- A view that opens with its pending month reveals once the deck is drawn,
  then clears `pending`. A view that opens under any other query clears a
  leftover `pending` without opening anything.
- **Reveal:** the deck's heading scrolls into view (`block: 'start'`; smooth
  unless reduced motion) and takes focus without a second scroll.

In `App`: `<Home … onAllHistory={() => update('range', 'all')} />`.

- [ ] **Step 1: Stub the wall** in the six existing files and run
  `bunx vitest run`. Expected: pass, as before. After Step 4, run it again:
  the files that render the whole `App` open on Home and will meet the real
  wall (`analytics-loading`, `archive`, `explore-sessions`, `insights`,
  `spoken`, `music-stats`, `period-years`, `theme`, `on-repeat`, `passkeys`
  and `prefetch` `.test.tsx`). None finds a month button by name today, but
  one that counts requests under a picked period will see the wall's. Add
  the same stub to each file the wall breaks, and name them in the commit.
- [ ] **Step 2: Write the failing tests** in `tests/ui/home-wall.test.tsx`.
  The file does not stub the wall. Its `mount` answers
  `/api/home-timeline?…range=all…` with a four-year timeline and any other
  timeline query with a slice of it, and lets a test hand `Home` a new query
  from `onAllHistory`. Month queries are scoped with
  `within(screen.getByRole('region', { name: /^Every month since/ }))`. Its
  client is the app's: `new QueryClient({ defaultOptions: { queries: { staleTime: 30000 } } })`.

  1. `'draws the wall under the detail and above the chapters, and asks nothing more over All history'`:
     DOM order of `.home-view`, `.home-wall` and the chapters region; the
     only timeline request is the deck's.
  2. `'keeps the wall whole when a period is picked'`: mounted on
     `range=12m`, then rerendered with `range=6m` and `range=28d`: the wall's
     tiles, shares and year sentences never change, and across all three
     periods exactly one request was made for the all-history URL (each
     period's own URL is the deck's and is not counted).
  3. `'opens a month the period covers in place'`: clicking it shows the
     month's region on the deck, moves focus to the deck's heading, and does
     not call `onAllHistory`.
  4. `'switches to All history for a month the period does not cover whole'`:
     for a month outside the period and for a month whose deck count is
     lower, `onAllHistory` is called once; after the query becomes
     `wallQuery(query)` the month's region is on the deck at once with the
     tile's leader and share; no skeleton and no "Updating your listening
     data…" line appears; the all-history URL was still requested only once;
     and focus is on the deck's heading.
  5. `'still draws the wall when the period holds no listening'`: "No
     listening in this selection." and the wall together, with no lane;
     choosing a month calls `onAllHistory`.
  6. `'keeps opened years open across a period change'`: with eight years,
     after "Show all 8 years" and a rerender with another period, eight year
     headings remain.
  7. `'marks the month on the deck'`: choosing a waveform bar presses the
     same month on the wall; Back to the summary releases it.
  8. `'does not flip the wall's sleeves under the moment or Replay'`: with a
     fresh session the root is `data-moment="play"` and every wall sleeve has
     `data-record="up"` and no `data-enter`.
  9. `'follows content and minimum length'`: under a picked period, a
     rerender that changes `content` makes the wall ask once with the new
     content and `range=all`.

  And in `tests/ui/home-wall-chunk.test.tsx`, shaped like
  `tests/ui/home-names-chunk.test.tsx` (a file-level `vi.mock` of
  `../../src/components/home/RecordWall` whose factory throws):
  `'renders Home as before when the wall cannot be loaded'`: the deck and
  the waveform are drawn, no error state appears, and there is no wall
  region.

- [ ] **Step 3: Run** `bunx vitest run tests/ui/home-wall.test.tsx tests/ui/home-wall-chunk.test.tsx`.
  Expected: fail.
- [ ] **Step 4: Implement** `record-wall-loader.ts`, the changes in `Home.tsx`
  and the prop in `App.tsx`.
- [ ] **Step 5: Run** `bun run test`. Expected: pass, the old Home files
  included.
- [ ] **Step 6: Commit** `feat(home): mount the record wall and open months from it`.

### Task 6: Verification and records

**Files:**
- Modify: `specs/2026-11-24-home-record-wall/verification.md` (from Task 0)
- Modify: `README.md` (only if it lists Home's parts), `specs/INDEX.md`,
  `specs/2026-11-24-home-record-wall/spec.md` (status), `tasks.md`

- [ ] **Step 1: Size.** `bunx vite build`, then measure the Home chunk and
  its stylesheet as Task 0 did and compare with the "before" numbers.
  Expected: scripts and styles together grew by at most 1,024 bytes; the
  wall's script is a separate file that also holds `wall-data` and `Sleeve`.
  Record the "after" numbers.
- [ ] **Step 2: Gates.** `bun run test`, `bun run lint`, `bun run build`,
  `bun run format:check`. Expected: all pass.
- [ ] **Step 3: Look.** Run the app on a scratch archive
  (`tests/visual/make_fixture.py`, then one Bun process, as the project's
  visual checks do). Check, in both themes at 1280px and 375px: the wall
  beside the other Home sections; a picked period's lane; choosing inside and
  outside the period; an empty period; "Show all years" on a long fixture;
  keyboard travel; reduced motion; Replay leaving the wall still; the kit
  gallery's two new tiles. Compare with the reference. Send the screenshots
  to the owner.
- [ ] **Step 4: Records.** Complete `verification.md` (sizes, what was checked,
  anything that differs from the reference and why). Set the spec and its
  INDEX row to `Implemented`, with what is and is not deployed. Tick
  `tasks.md`.
- [ ] **Step 5: Commit** `docs(specs): record the record wall's verification`.

## Acceptance coverage

| Spec criterion | Where it is proved |
| --- | --- |
| 1 Placement, deck unchanged | Task 5 test 1; the old Home files still passing |
| 2 All history, no request | Task 5 test 1; Task 4 test 10 |
| 3 Period changes nothing; no rebuild shows | Task 5 tests 2 and 6; Task 4 test 6 |
| 4 Content and minimum length apply | Task 3 `wallQuery` test; Task 5 test 9 |
| 5 Height is the share | Task 2 tests; Task 4 test 2 |
| 6 Pressing colour, `Vinyl` unchanged otherwise | Task 1 tests; Task 4 test 2 |
| 7 Month states and the key | Task 3 state test; Task 4 tests 1 and 3 |
| 8 Choosing, whole or not | Task 4 test 7; Task 5 tests 3 and 4 |
| 9 Empty period | Task 5 test 5 |
| 10 Keyboard | Task 4 test 8 |
| 11 360px, two rows of six, 13px | Task 4 test 13; style contract; Task 6 step 3 |
| 12 Six years, then a button | Task 4 test 9; Task 5 test 6 |
| 13 Chunk and size | Task 5's chunk test; Task 0 step 3 and Task 6 step 1 |
| 14 No arrival animation | Task 2 test 2; Task 5 test 8; Task 6 step 3 |
| 15 Style contract | Task 4 step 5 |
| 16 Tests and gates | every task's last run; Task 6 step 2 |
| 17 Checked in the running app | Task 6 step 3 |
