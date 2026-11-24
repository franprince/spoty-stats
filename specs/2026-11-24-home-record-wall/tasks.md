# Tasks

Each task ends in one commit and is described in `implementation_plan.md`. A
task needs the tasks named in brackets.

- [ ] 0. `bun install`, the suite green before any change, and Home's
      "before" chunk sizes written to `verification.md`.
- [ ] 1. `Vinyl` takes a pressing colour, with a paper label when it has no
      picture; shown in the kit gallery. [0]
- [ ] 2. `Sleeve` stands its record above the case by a share and stays out
      of the page moment; shown in the kit gallery. [1]
- [ ] 3. `wall-query.ts` (the wall's query, on its own so Home can import
      it) and `wall-data.ts`: year rows, month states, the year's leader,
      bands and "covers the whole month". [0]
- [ ] 4. `RecordWall` and `record-wall.css`: years, sleeves, captions, bands,
      the period's lane, the key, six years then a button, keyboard travel,
      loading and error states; the sheet goes through the style gate.
      [2, 3]
- [ ] 5. Home mounts the wall from its own chunk and opens months from it;
      `App` lets Home switch to All history; the old Home test files stub
      the wall and a new file tests Home with it. [4]
- [ ] 6. Size check against the "before" numbers, all gates, the look in the running app
      in both themes at 1280px and 375px, screenshots to the owner,
      `verification.md`, and the spec and index set to Implemented. [5]

Tasks 1 and 3 do not depend on each other.

## Checks before the owner sees it

- [ ] Home's first chunk grew by at most 1 kB gzipped, scripts and styles
      together (D8).
- [ ] No request beyond the deck's over All history; one more, once, under a
      picked period.
- [ ] Choosing a month the period does not cover whole lands on the deck
      with the tile's leader and share, with no loading state.
- [ ] Nothing on the wall moves on arrival, under the moment or under Replay.
- [ ] 360px wide: nothing scrolls sideways and no text is under 13px.
