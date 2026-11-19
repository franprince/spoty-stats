# Milestone badges Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Milestones tab shows each year as a full-width card led by its biggest milestone as a large badge, with the rest as smaller tiered badges, a year's 250-listen songs folded into one badge, Next as two tiles and Coming up as badges, and no text below 13px.

**Architecture:** Pure ranking and wording helpers go in a new `milestone-badges.ts`. A presentational `Badge` and the `NameButton` go in `Badge.tsx`, and the year card goes in `MilestoneYear.tsx`. `Milestones.tsx` keeps the panel, Next and Coming up. Styles stay in `moments.css`. The server, the API shape and On this day do not change.

**Tech Stack:** React 19 + TanStack Query (Vite), Vitest + Testing Library + user-event for UI tests, plain CSS.

**Spec:** `specs/2026-11-19-moments-page/milestone-badges.md` (approved by the owner on 2026-11-19). Read it before your task. Its parent spec is `specs/2026-11-19-moments-page/spec.md`.

## Global Constraints

- Scope: Moments → Milestones only. Counting, the server, `src/shared/milestones.ts` and On this day (`OnThisDay.tsx` and its `otd-*` styles) do not change.
- Tiers: artist 1,000 / 5,000 / 10,000 and song 250 / 500 / 1,000 are bronze / silver / gold. Archive-wide milestones (`kind` `listens` and `hours`) are the **archive** tier in the accent colour. Read the thresholds from `MILESTONE_RULES`; don't repeat the numbers.
- Pill text: counted listens show `"1K"`, `"5K"`, `"10K"`, `"25K"`, `"150K"`. Songs show `"250"`, `"500"`, `"1K"`. Measured hours show `"8,000 h"`. Screen readers hear the full phrase (`"5,000 counted listens"`, `"8,000 measured hours"`). Colour is never the only signal.
- Headline ranking: gold > archive listens > silver > archive hours > bronze. Ties go to saved artwork, then an artist over a song, then the higher number, then the newer day.
- No text in the Milestones section is smaller than 13px. Badge names are 15px, headline names 17px and the year heading 22px.
- These stay as they are: the lead line, the "Counted within …" note, the `next: null` copy, the song cap note ("Showing the latest N of M song milestones."), the archive note, and details opening within the selection.
- UI tests drive interactions with `@testing-library/user-event`; `fireEvent` only for image errors and range inputs.
- Work in `/home/fran/Documentos/repos/spoty-stats/.worktrees/moments-page` on branch `feat/moments-page`. Every commit message ends with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Before each commit, `bun run lint`, `npx tsc -b` and `bun run format:check` must pass (run `bun run format` to fix formatting). `npx vitest run` must pass.

## Review Focus

1. **A year whose only milestones are 250-listen songs.** A song leads, the rest fold into "250 ×N", and there is never a "250 ×1" badge (a lone extra 250 song gets its own badge). Tests: Task 1 (`yearBadges`), Task 2 (fold test).
2. **No saved artwork.** The headline and small badges show initials inside the ring, and hours show a clock, never an empty box. Test: Task 2 (artwork test).
3. **Keyboard.** The "250 ×N" badge is a real button with `aria-expanded`, and Enter toggles the list. Test: Task 2 (fold test).
4. **Long names on a phone.** A long Japanese artist name or song title wraps to two lines at most inside its badge, and the page never scrolls sideways at 375px. jsdom can't measure this; the controller checks it in the running app (see Final check).
5. **Unknown artist.** A headline song or Nth listen whose track has an empty `artist` says "Unknown artist". Test: Task 2 (headline test).

---

### Task 1: Badge tiers, pill text and the year's headline

**Files:**

- Create: `src/components/moments/milestone-badges.ts`
- Test: `tests/ui/milestone-badges.test.ts`

**Interfaces:**

- Consumes: `MILESTONE_RULES`, `Milestone` from `src/shared/milestones.ts`; `StoryMedia` from `src/shared/listening-stories.ts`; `number` from `src/api.ts`.
- Produces (all exported from `milestone-badges.ts`):
  - `type Tier = 'bronze' | 'silver' | 'gold' | 'archive'`
  - `tierOf(item: Pick<Milestone, 'kind' | 'threshold'>): Tier`
  - `pillText(item: Pick<Milestone, 'kind' | 'threshold'>): string`
  - `spokenAmount(item: Pick<Milestone, 'kind' | 'threshold'>): string`
  - `mediaKey(item: Milestone): string | null`: `'artist:' + artist.key` for artist milestones, `'track:' + track.key` for song and listens milestones, and `null` for hours
  - `interface YearBadges { headline: Milestone; badges: Milestone[]; songs: Milestone[] }`
  - `yearBadges(items: Milestone[], media: Record<string, StoryMedia>): YearBadges`, for a non-empty `items`
  - `yearSummary(items: Milestone[]): string`
  - `monthDay(day: string): string`, moved unchanged from `Milestones.tsx` ("2026-10-02" → "Oct 2")

- [ ] **Step 1: Write the failing tests** in `tests/ui/milestone-badges.test.ts`. Use a small `m(kind, threshold, day, key?)` factory that builds a `Milestone` with `artist: { key, name: key }` for `artist` and `track: { key, name: key, artist: 'A' }` for `song` and `listens`, plus a unique `id`.

```ts
it('tiers artists and songs by their marks and the archive apart', () => {
  expect(
    [1000, 5000, 10000].map((t) => tierOf({ kind: 'artist', threshold: t })),
  ).toEqual(['bronze', 'silver', 'gold']);
  expect(
    [250, 500, 1000].map((t) => tierOf({ kind: 'song', threshold: t })),
  ).toEqual(['bronze', 'silver', 'gold']);
  expect(tierOf({ kind: 'listens', threshold: 25000 })).toBe('archive');
  expect(tierOf({ kind: 'hours', threshold: 8000 })).toBe('archive');
});

it('shortens counted listens to K and keeps hours whole', () => {
  expect(
    [1000, 5000, 10000, 25000, 150000].map((t) =>
      pillText({ kind: 'listens', threshold: t }),
    ),
  ).toEqual(['1K', '5K', '10K', '25K', '150K']);
  expect(pillText({ kind: 'artist', threshold: 10000 })).toBe('10K');
  expect(
    [250, 500, 1000].map((t) => pillText({ kind: 'song', threshold: t })),
  ).toEqual(['250', '500', '1K']);
  expect(pillText({ kind: 'hours', threshold: 8000 })).toBe('8,000 h');
  expect(pillText({ kind: 'hours', threshold: 100 })).toBe('100 h');
  expect(spokenAmount({ kind: 'artist', threshold: 5000 })).toBe(
    '5,000 counted listens',
  );
  expect(spokenAmount({ kind: 'listens', threshold: 150000 })).toBe(
    '150,000 counted listens',
  );
  expect(spokenAmount({ kind: 'hours', threshold: 8000 })).toBe(
    '8,000 measured hours',
  );
});

it('leads with gold, then the Nth listen, silver, hours and bronze', () => {
  const bronze = m('artist', 1000, '2025-01-01', 'b');
  const hours = m('hours', 6000, '2025-02-01');
  const silver = m('artist', 5000, '2025-03-01', 's');
  const listens = m('listens', 150000, '2025-04-01', 'n');
  const gold = m('song', 1000, '2025-05-01', 'g');
  const year = yearBadges([bronze, hours, silver, listens, gold], {});
  expect(year.headline).toBe(gold);
  expect(year.badges).toEqual([listens, silver, hours, bronze]);
  expect(year.songs).toEqual([]);
});

it('breaks ties by saved artwork, artist over song, higher number, then newer day', () => {
  const plain = m('artist', 5000, '2025-06-01', 'plain');
  const pictured = m('artist', 5000, '2025-01-01', 'pictured');
  const art = {
    'artist:pictured': {
      image: 'https://i.scdn.co/image/p',
      kind: 'artist',
      name: 'p',
      artwork_kind: 'artist',
    },
  } as Record<string, StoryMedia>;
  expect(yearBadges([plain, pictured], art).headline).toBe(pictured);
  const song = m('song', 1000, '2025-06-01', 'song');
  const artist = m('artist', 10000, '2025-01-01', 'artist');
  expect(yearBadges([song, artist], {}).headline).toBe(artist);
  const lower = m('listens', 100000, '2025-06-01', 'x');
  const higher = m('listens', 150000, '2025-01-01', 'y');
  expect(yearBadges([lower, higher], {}).headline).toBe(higher);
  const older = m('artist', 1000, '2025-01-01', 'old');
  const newer = m('artist', 1000, '2025-09-01', 'new');
  expect(yearBadges([older, newer], {}).headline).toBe(newer);
});

it('folds two or more extra 250-listen songs and never makes a group of one', () => {
  const artist = m('artist', 1000, '2025-01-01', 'a');
  const s1 = m('song', 250, '2025-09-01', 's1');
  const s2 = m('song', 250, '2025-08-01', 's2');
  const s3 = m('song', 250, '2025-07-01', 's3');
  // Songs keep the order they came in (newest first).
  expect(yearBadges([s1, s2, artist, s3], {})).toEqual({
    headline: artist,
    badges: [],
    songs: [s1, s2, s3],
  });
  expect(yearBadges([s1, artist], {})).toEqual({
    headline: artist,
    badges: [s1],
    songs: [],
  });
  // With only songs, the newest leads and the others fold.
  expect(yearBadges([s1, s2, s3], {})).toEqual({
    headline: s1,
    badges: [],
    songs: [s2, s3],
  });
});

it('counts a year as badges and songs, leaving out an empty part', () => {
  const song = m('song', 250, '2025-01-01', 's');
  expect(
    yearSummary([
      m('artist', 1000, '2025-01-01', 'a'),
      m('listens', 25000, '2025-01-01', 'n'),
      song,
      { ...song, id: 'other' },
    ]),
  ).toBe('2 badges · 2 songs');
  expect(yearSummary([m('artist', 1000, '2025-01-01', 'a')])).toBe('1 badge');
  expect(yearSummary([song, { ...song, id: 'b' }, { ...song, id: 'c' }])).toBe(
    '3 songs',
  );
  expect(yearSummary([song])).toBe('1 song');
});
```

`yearSummary` counts every `song` milestone (any mark) as a song, and every other kind as a badge.

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run tests/ui/milestone-badges.test.ts`
Expected: FAIL because `milestone-badges` cannot be resolved.

- [ ] **Step 3: Implement the helpers in `src/components/moments/milestone-badges.ts`**

- `tierOf`: `listens` and `hours` → `'archive'`. For `artist` and `song`, use that kind's `MILESTONE_RULES` list: at or above `[2]` is gold, at or above `[1]` silver, otherwise bronze.
- `pillText`: hours → `` `${number(threshold)} h` ``. Otherwise, a threshold of 1,000 or more that divides by 1,000 → `` `${threshold / 1000}K` ``; anything else → `number(threshold)`.
- `spokenAmount`: hours → `` `${number(t)} measured hours` ``, otherwise `` `${number(t)} counted listens` ``.
- Ranking: gold 5, archive `listens` 4, silver 3, archive `hours` 2, bronze 1. Sort a copy of `items` with one comparator in this order:
  1. rank, highest first
  2. `!!media[mediaKey(item)]?.image`, true first
  3. `kind === 'artist'` first
  4. `threshold`, highest first
  5. `day`, newest first

  `headline` is the first. Among the rest, the songs at `MILESTONE_RULES.song[0]` go to `songs` **only when there are two or more**, kept in the input order. Everything else goes to `badges` in ranked order.

- Delete `monthDay` from `Milestones.tsx` and import it from here.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run tests/ui/milestone-badges.test.ts tests/ui/milestones.test.tsx`
Expected: PASS. `milestones.test.tsx` is unchanged and still passes.

- [ ] **Step 5: Commit**

```bash
git add src/components/moments/milestone-badges.ts src/components/moments/Milestones.tsx tests/ui/milestone-badges.test.ts
git commit -m "feat(milestones): tiers, pill text and a headline per year"
```

---

### Task 2: Years as full-width cards of badges

**Files:**

- Create: `src/components/moments/Badge.tsx`, `src/components/moments/MilestoneYear.tsx`
- Modify: `src/components/moments/Milestones.tsx`:
  - Delete `Year`, `Reached`, `weight` and `SHORT_GROUP`.
  - Move `Open` to `Badge.tsx`, and move `name` there as `NameButton`.
  - Render `MilestoneYear` for each year.
  - `byYear`, `Row`, `Upcoming` and `artwork` stay until Task 3. `Upcoming` switches to `NameButton`.
- Modify: `src/components/moments/moments.css`
- Test: `tests/ui/milestones.test.tsx`

**Interfaces:**

- Consumes: everything Task 1 produces.
- Produces:
  - In `Badge.tsx`:
    - `type Open = (kind: CatalogKind, entity: { key: string; name: string; artist?: string }) => void`, moved from `Milestones.tsx`
    - `NameButton({ open, kind, entity }: { open: Open; kind: CatalogKind; entity: { key: string; name: string; artist?: string } })`: the existing `name-button` markup
    - `Badge({ size, tier, picture, pill, spoken, name, line }: { size: 'large' | 'small'; tier: Tier | 'plain'; picture: ReactNode; pill: string; spoken: string; name: ReactNode; line: ReactNode })`
  - In `MilestoneYear.tsx`: `MilestoneYear({ year, items, media, open }: { year: string; items: Milestone[]; media: Record<string, StoryMedia>; open: Open })`

**Badge markup.** Every element is a `span`, so a badge can sit inside a button. The root is `<span className={`ms-badge ms-badge-${size} tier-${tier}`}>` and contains, in order:

- `<span className="ms-ring" aria-hidden="true">{picture}</span>`
- `<span className="ms-pill"><span aria-hidden="true">{pill}</span><span className="sr-only">{spoken}</span></span>`
- `<span className="ms-badge-name">{name}</span>`
- `<span className="ms-badge-line">{line}</span>`

**What each milestone shows.** `date` is `monthDay(day)`, `N` is `number(threshold)`, and `artist` is `track.artist || 'Unknown artist'`.

| Kind    | Picture                                          | Name                          | Line, small badge                | Line, headline                                 |
| ------- | ------------------------------------------------ | ----------------------------- | -------------------------------- | ---------------------------------------------- |
| artist  | artist `Frame`                                   | `NameButton` (artist)         | `date`                           | `date · N counted listens`                     |
| song    | track `Frame`                                    | `NameButton` (track)          | `date`                           | `date · N counted listens · artist`            |
| listens | track `Frame`                                    | `` `${N}th counted listen` `` | `date · ` + `NameButton` (track) | `date · ` + `NameButton` (track) + ` · artist` |
| hours   | `<Clock />` in `<span className="ms-ring-icon">` | `` `${N} measured hours` ``   | `date`                           | `date`                                         |

A `Frame` gets `media[mediaKey(item)]`, the entity's `name` and `identity` = its key, with `width="112px"` (headline) or `"56px"`. Without a saved image, Frame already shows initials.

**Year card markup.**

```
<article className="ms-year" aria-labelledby={id}>
  <header className="ms-year-head"><h4 id={id}>{year}</h4><p>{yearSummary(items)}</p></header>
  <div className="ms-year-body">
    <div className="ms-headline"><Badge size="large" … /></div>
    {badges or a folded group exist && <ol className="ms-badges" aria-label={`More milestones in ${year}`}> … </ol>}
  </div>
  {songs.length > 0 && <ol id={listId} className="ms-list ms-lines ms-song-list" hidden={!opened} aria-label={`Songs that reached 250 counted listens in ${year}`}> today's song rows </ol>}
</article>
```

- Each small badge is an `<li>` holding a `Badge`. The folded songs are the last `<li>`, holding `<button type="button" className="ms-fold" aria-expanded={opened} aria-controls={listId} aria-label={`${n} songs that reached ${number(MILESTONE_RULES.song[0])} counted listens`}>`. The button wraps a `Badge` with:
  - `size="small"`, `tier="bronze"` and a `<ListMusic />` icon in `ms-ring-icon`
  - `spoken={`${number(MILESTONE_RULES.song[0])} counted listens`}` (the button's `aria-label` carries the whole phrase)
  - `pill={`${number(MILESTONE_RULES.song[0])} ×${n}`}`
  - `name={`${n} songs`}`
  - `line={`${number(MILESTONE_RULES.song[0])} counted listens each`}`
- The list starts hidden and the button toggles it. The song rows are the current ones: a 28px track `Frame`, the `NameButton`, the artist in a `small`, and a `<time>` with `monthDay`.
- In `Milestones.tsx`, `<Year …>` becomes `<MilestoneYear …>`.

**CSS (moments.css).** Delete the rules that only the old year used:

- `.ms-year > .ms-songs`, `.ms-songs`, `.ms-song-group*` and `.ms-headline*`
- `.ms-badge`
- the `.ms-year` selector in the `max-width: 520px` rule
- `.ms-years` in the 1100px two-column rule, and the `li + li` separators. `.otd-*` must keep exactly what it has.

Then add:

- Tier colours on `.milestones`:
  - light: `--tier-bronze: #9a5a2a; --tier-silver: #66707c; --tier-gold: #8a6a00; --tier-archive: var(--accent); --tier-ink: #fffdf9`
  - under `:root[data-theme='dark'] .milestones`: `--tier-bronze: #d9925a; --tier-silver: #b8c0ca; --tier-gold: #e8c44f; --tier-ink: #0c0b0d`
  - `.tier-bronze { --tier: var(--tier-bronze) }` and likewise for silver, gold and archive. `.tier-plain` uses `--tier: var(--line)`, and its pill is `var(--surface-soft)` with `var(--text)`.
- `.ms-years`: one column, 16px gap. `.ms-year`: `1px solid var(--line)` border, 20px padding (16px at 520px and below). `.ms-year-head h4`: 22px, weight 800, tabular numbers. Its `p` is 13px in `var(--muted)`.
- `.ms-year-body`: `grid-template-columns: 200px minmax(0, 1fr)` with a 24px gap from 720px up. Narrower, the headline sits above the badges.
- `.ms-badges`: `repeat(auto-fill, minmax(128px, 1fr))` with a 20px × 16px gap, and `repeat(2, minmax(0, 1fr))` at 520px and below.
- A badge is a centred column: ring, then the pill overlapping the ring's bottom edge, then the name and the line.
  - `.ms-ring` is round (`border-radius: 50%`, a deliberate exception to the square frames) with a `var(--tier)` ring: 56px with a 3px ring, or 112px with a 4px ring when large. Its `.frame` fills it.
  - `.ms-pill` uses `var(--tier)` with `var(--tier-ink)`, bold and tabular: 13px small, 15px large.
  - `.ms-badge-name`: 15px small, 17px large, weight 650, clamped to two lines (`-webkit-line-clamp: 2`), with `overflow-wrap: anywhere`. A button doesn't pass the clamp to its text, so `.ms-badge-name .name-button` gets the same clamp.
  - `.ms-badge-line`: 13px, `var(--muted)`.
- `.ms-fold` resets button chrome and stays a 44px-minimum target. `.ms-song-list` is `display: block; columns: 260px 3; column-gap: 24px`, its `li` use `break-inside: avoid; margin-bottom: 8px`, and it has a 16px top margin. Add `.ms-song-list[hidden] { display: none; }`, because the `display` rules beat the browser's own `[hidden]` style.

- [ ] **Step 1: Rewrite the year tests in `tests/ui/milestones.test.tsx`.** Delete:
  - `pictures a year with the milestone that has artwork…`
  - `folds a long song group…`
  - `leaves a short song group open`

  Replace the Reached half of `lists every reached milestone newest first…` (from the `// Reached milestones by year` comment to the `no-art` loop) with the assertions below. Keep its lead, Next and archive-note assertions.

```ts
// Years newest first, each counted as badges and songs.
const [y2026, y2025, y2024] = within(region).getAllByRole('article');
expect(
  [y2026, y2025, y2024].map((y) => within(y).getByRole('heading').textContent),
).toEqual(['2026', '2025', '2024']);
expect(within(y2026).getByText('2 badges')).toBeInTheDocument();
expect(within(y2025).getByText('1 badge')).toBeInTheDocument();
expect(within(y2024).getByText('1 song')).toBeInTheDocument();
// The 25,000th listen outranks a bronze artist mark, so it leads 2026.
const lead = y2026.querySelector('.ms-headline .ms-badge')!;
expect(lead).toHaveClass('ms-badge-large', 'tier-archive');
expect(lead).toHaveTextContent(
  '25K25,000 counted listens25,000th counted listenAug 14 · Nth song · Beta',
);
expect(lead.querySelector('.ms-ring img')).toHaveAttribute(
  'alt',
  'Nth song · cover artwork',
);
const more = within(y2026).getByRole('list', {
  name: 'More milestones in 2026',
});
const [alpha] = within(more).getAllByRole('listitem');
expect(alpha.querySelector('.ms-badge')).toHaveClass(
  'ms-badge-small',
  'tier-bronze',
);
expect(alpha).toHaveTextContent('1K1,000 counted listensAlphaOct 2');
// Hours lead 2025 with a clock; a lone 250 song leads 2024, with its artist.
expect(y2025.querySelector('.ms-headline')).toHaveTextContent(
  '1,000 h1,000 measured hours1,000 measured hoursMay 1',
);
expect(y2025.querySelector('.ms-headline .ms-ring-icon svg')).not.toBeNull();
expect(within(y2025).queryByRole('list')).not.toBeInTheDocument();
expect(y2024.querySelector('.ms-headline')).toHaveTextContent(
  '250250 counted listensAnthemDec 31 · 250 counted listens · Alpha',
);
for (const [year, name] of [
  [y2026, 'Alpha'],
  [y2026, 'Nth song'],
  [y2024, 'Anthem'],
] as const)
  expect(within(year).getByRole('button', { name })).toBeVisible();
```

Add these tests:

```ts
it('folds a year’s extra 250-listen songs into one badge that opens their list', async () => {
  const user = userEvent.setup();
  mount(only(panel({ reached: many(14), total: 14, upcoming: [] })));
  const year = await within(await milestones()).findByRole('article', {
    name: '2024',
  });
  expect(within(year).getByText('14 songs')).toBeInTheDocument();
  const fold = within(year).getByRole('button', {
    name: '13 songs that reached 250 counted listens',
  });
  expect(fold).toHaveTextContent('250 ×13');
  expect(fold).toHaveAttribute('aria-expanded', 'false');
  expect(
    within(year).queryByRole('button', { name: 'Song 1' }),
  ).not.toBeInTheDocument();
  await user.click(fold);
  expect(fold).toHaveAttribute('aria-expanded', 'true');
  const list = within(year).getByRole('list', {
    name: 'Songs that reached 250 counted listens in 2024',
  });
  expect(within(list).getAllByRole('listitem')).toHaveLength(13);
  expect(within(list).getByRole('button', { name: 'Song 1' })).toBeVisible();
  // Song 0 leads the year, so it is not repeated in the list.
  expect(
    within(list).queryByRole('button', { name: 'Song 0' }),
  ).not.toBeInTheDocument();
  fold.focus();
  await user.keyboard('{Enter}');
  expect(fold).toHaveAttribute('aria-expanded', 'false');
  expect(list).not.toBeVisible();
});

it('gives songs at 500 and 1,000 their own badges, and a lone 250 song too', async () => {
  const song = (threshold: number, day: string, key: string): Milestone => ({
    id: `song:${threshold}:${key}`,
    kind: 'song',
    threshold,
    day,
    track: { key, name: key, artist: 'Alpha' },
  });
  mount(
    only(
      panel({
        upcoming: [],
        total: 3,
        reached: [
          song(1000, '2024-06-01', 'Gold song'),
          song(500, '2024-05-01', 'Silver song'),
          song(250, '2024-04-01', 'Bronze song'),
          {
            id: 'artist:5000:alpha',
            kind: 'artist',
            threshold: 5000,
            day: '2024-03-01',
            artist: { key: 'alpha', name: 'Alpha' },
          },
        ],
      }),
    ),
  );
  const year = await within(await milestones()).findByRole('article', {
    name: '2024',
  });
  expect(year.querySelector('.ms-headline .ms-badge')).toHaveClass('tier-gold');
  const badges = within(
    within(year).getByRole('list', { name: 'More milestones in 2024' }),
  ).getAllByRole('listitem');
  expect(
    badges.map((b) => [
      b.querySelector('.ms-badge')!.className.match(/tier-\w+/)![0],
      b.querySelector('.ms-pill [aria-hidden]')!.textContent,
    ]),
  ).toEqual([
    ['tier-silver', '5K'],
    ['tier-silver', '500'],
    ['tier-bronze', '250'],
  ]);
  expect(
    within(year).queryByRole('button', { name: /songs that reached/ }),
  ).not.toBeInTheDocument();
});

it('shows initials in the ring when no artwork is saved, and an unknown artist by name', async () => {
  mount(
    only(
      panel({
        upcoming: [],
        total: 1,
        reached: [
          {
            id: 'artist:1000:alpha',
            kind: 'artist',
            threshold: 1000,
            day: '2024-02-01',
            artist: { key: 'alpha', name: 'Alpha' },
          },
          {
            id: 'song:250:x',
            kind: 'song',
            threshold: 250,
            day: '2024-01-01',
            track: { key: 'x', name: 'Untitled', artist: '' },
          },
          {
            id: 'listens:1000',
            kind: 'listens',
            threshold: 1000,
            day: '2023-01-01',
            track: { key: 'y', name: 'First', artist: '' },
          },
        ],
      }),
    ),
  );
  const region = await milestones();
  const y2024 = await within(region).findByRole('article', { name: '2024' });
  // The artist outranks the song at the same tier and has no picture.
  expect(
    y2024.querySelector('.ms-headline .ms-ring .frame-empty'),
  ).toHaveTextContent('AL');
  const y2023 = within(region).getByRole('article', { name: '2023' });
  expect(y2023.querySelector('.ms-headline')).toHaveTextContent(
    'Jan 1 · First · Unknown artist',
  );
});
```

In `lists every milestone and says when older song milestones are not kept`, replace the 14-listitem and heading assertions with `expect(within(year).getByText('14 songs')).toBeInTheDocument()` and `expect(within(year).getByRole('button', { name: '13 songs that reached 250 counted listens' })).toBeInTheDocument()`.

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run tests/ui/milestones.test.tsx`
Expected: FAIL on the rewritten and new tests (no `.ms-headline`, no fold button). The tests for Coming up, Next, empty states, details and errors still pass.

- [ ] **Step 3: Build `Badge.tsx`, `MilestoneYear.tsx`, the `Milestones.tsx` changes and the CSS** as described above.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run tests/ui/milestones.test.tsx tests/ui/milestone-badges.test.ts tests/ui/on-this-day.test.tsx`
Expected: PASS. On this day is untouched.

- [ ] **Step 5: Check the type floor in the new rules.** Run `grep -nE "font-size: (9|10|11|12)px" src/components/moments/moments.css`. No match may be in a rule that applies inside `.milestones` except the two that Task 3 replaces (`.moments-panel-sub`, `.ms-group h3`).

- [ ] **Step 6: Commit**

```bash
git add src/components/moments tests/ui/milestones.test.tsx
git commit -m "feat(milestones): years as cards led by a headline badge"
```

---

### Task 3: Next as tiles, Coming up as badges, nothing under 13px

**Files:**

- Modify: `src/components/moments/Milestones.tsx` (`Meter`, `Upcoming`, and delete `Row`)
- Modify: `src/components/moments/moments.css`
- Test: `tests/ui/milestones.test.tsx`

**Interfaces:**

- Consumes: `Badge`, `NameButton`, `Open` from `Badge.tsx` (Task 2).
- Produces: nothing new.

**Next.** Keep `<ul className="ms-meters" aria-label="Next">` and one `<li>` per target, in the same order: label, amount to go, bar. The amount to go becomes `<strong className="ms-togo">` instead of `<small>`, so each tile's text stays `"50,000 counted listens23,750 to go"`.

- CSS: `.ms-meters` is `repeat(2, minmax(0, 1fr))` with a 12px gap at every width.
- Each tile has a `var(--surface-soft)` background and 14px × 16px padding.
- The label is 15px, `.ms-togo` is 20px bold and tabular, and the bar is unchanged.

**Coming up.** `<ul className="ms-badges ms-upcoming" aria-label="Coming up">` with one `<li>` per anniversary. Each holds a `Badge` with:

- `size="small"`, `tier="plain"`
- `picture`: the artist `Frame` at `width="56px"`
- `pill`: `"7 years"` or `"1 year"`
- `spoken`: `` `${years} since your first recorded listen on ${dayName(item.first_day)}` ``
- `name`: `NameButton` (artist)
- `line`: `until(item.days_until)`

The note under the list stays as it is.

**Type floor.** Add `.milestones .moments-panel-sub { font-size: 13px; }`. Split `.ms-group h3` out of the shared `.otd-lists h4, .ms-group h3` rule so it becomes 13px, and leave `.otd-lists h4` at 11px.

- [ ] **Step 1: Update the tests.** In `words anniversaries as a first recorded listen and states who is considered`, replace the `rows(list)` assertion with:

```ts
const items = within(list).getAllByRole('listitem');
expect(
  items.map((item) => within(item).getByRole('button').textContent),
).toEqual(['Gamma', 'Delta']);
expect(items[0].querySelector('.ms-badge')).toHaveClass('tier-plain');
expect(items[0]).toHaveTextContent(
  '7 years7 years since your first recorded listen on Nov 18, 2019GammaToday',
);
expect(items[1]).toHaveTextContent(
  '1 year1 year since your first recorded listen on Dec 1, 2025DeltaIn 13 days',
);
```

Keep the note and `first heard` assertions. Delete the `rows` helper if nothing else uses it.

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run tests/ui/milestones.test.tsx`
Expected: FAIL in the anniversary test only.

- [ ] **Step 3: Implement the Next, Coming up and type changes above.**

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run`
Expected: every UI test passes, including `fills each Next bar from the previous mark` and the `Next` text assertions.

- [ ] **Step 5: Check the type floor.** Run `grep -nE "font-size: (9|10|11|12)px" src/components/moments/moments.css`. Every remaining match must be in an On this day or shared rule that `.milestones` overrides.

- [ ] **Step 6: Commit**

```bash
git add src/components/moments tests/ui/milestones.test.tsx
git commit -m "feat(milestones): Next as tiles, Coming up as badges, 13px floor"
```

---

## Final check (controller, after the whole-branch review)

In the running app against the local archive copy, on Moments → Milestones, All history:

1. At 1440px and 375px wide, in light and dark themes, check these:
   - Each year leads with a large badge.
   - The pills are readable in both themes.
   - Long names (for example 植田真梨恵 and long song titles) stay within two lines.
   - `document.documentElement.scrollWidth <= innerWidth` at 375px.
2. In the page, every text element inside the Milestones region has a computed `font-size` of 13px or more. The decorative `.frame-empty` initials are left out, since they size with their frame.
3. The folded song list is not displayed before its badge is clicked, and is displayed after.
4. A picked period (for example 2023) still shows the window note, and Next and Coming up are replaced by their note.
