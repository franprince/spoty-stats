# Video language and genre exclusion

Status: Implemented

Authorization: On 2026-12-15 the owner asked for "a control to change to spanish" and "a filter to remove certain genres, precomplete on typing" in the video generator, then approved the design below with "Yes, build it". Implement locally on `feat/video-language-genres`; do not deploy.

## Problem

The soundtrack video is English-only, and its race counts every artist. The owner wants to share videos in Spanish and to leave out genres that do not belong in the race.

## Goals

1. A **Video language** control (English, Español) in the video studio. It translates every string inside the video (preview and MP4), month names and number formatting. English stays the default.
2. An **Exclude genres** control. Typing shows matching genres from the archive; chosen genres appear as removable chips. Listens that carry an excluded genre are left out of the race.
3. Both settings are frozen into the preview, so the export matches it.
4. (Added mid-build, owner: "the video studio deserves its own place, it's under a section that collapses".) The studio is its own Favorites section, **Soundtrack video** (`?tab=favorites&section=video`), always open, and no longer inside On repeat.
5. (Added mid-build, owner: "remove old thems like forest and paper, and all the related code".) Only Mixtape, Phase Shift and Night Drive remain; the original chart, its frame logic and its milestone captions are deleted.

## Non-goals

- Translating the studio form or the rest of the app.
- Fractional removal (keeping an artist with fewer hours).
- New genre sources or provider requests; only the saved catalog is read.

## Rules and edge cases

- A listen's genres come from the same allocation as the Genres ranking (`genreAllocator`). A listen is dropped when any of its genres is excluded. Listens with no known genre stay.
- The suggestions are the genres present in the archive's counted music, in alphabetical order; only those can be added.
- The server accepts at most 50 excluded genres of at most 80 characters, lowercases, trims, removes duplicates and sorts them. A missing language means English and a missing list means none.
- The available dates do not change with the excluded genres. When nothing is left in the period, the existing "No music records in this period" message is shown.
- The default title follows the language until the owner edits it.
- Spanish captions are longer. They must fit the existing layout without smaller type; anything that does not fit goes back to the owner.

## Approaches

1. **A language option in the frozen video options and one string table for the video (chosen).** Preview and export read the same data, so they cannot disagree.
2. Translate the whole app: far more than asked.
3. Fractional genre removal: an artist would stay in the race with fewer hours, which reads as a wrong number.

## Acceptance criteria

1. Choosing Español and updating the preview shows Spanish month names, captions, units and decimal commas in the three themes; the MP4 export uses the same data.
2. Typing in Exclude genres lists matching archive genres; choosing one adds a chip; removing the chip brings it back to the suggestions.
3. A preview built with an excluded genre contains no listens of that genre, and Export MP4 is enabled when the settings equal the preview.
4. Existing English output is unchanged.
5. Favorites lists Soundtrack video as its own section and On repeat no longer holds the studio.
6. `dark` and `light` are rejected as video themes.
7. Server, UI and lint checks pass.

## Spec refinement

declined: the owner approved the design and asked to build it.

## Delivered and verified

All goals implemented on `feat/video-language-genres`; not merged, not deployed. Server (394), UI (1001) and script tests, lint, format, type checks and the full build pass. Checked in a real browser on an invented archive: the new tab at desktop and phone width, suggestions while typing, an excluded genre, and Spanish captions in Mixtape, Phase Shift and Night Drive with no type made smaller. Copy choices made to fit the layout: "escuchas" for events, "NUEVO" for the NEW #1 badge and "Mi banda sonora" as the default Spanish title. The Spanish wording waits for the owner's read. An MP4 export was not rendered; it reads the same frozen data as the preview. The genre list is kept per archive and catalog revision because the studio polls it.

## Follow-up (2026-12-15, `feat/video-artist-exclusions`)

After the first pull request merged, the owner asked for three more things and reported two problems.

- "Year should be bigger and month smaller": the year is the race headline; the month moves to the info line beside "Top N".
- "Maybe add an artist exclusion list": **Exclude artists** offers the 500 most played artists by name and stores their keys in the frozen options (`exclude_artists`, at most 50).
- "I tried to exclude an artist [by genre] and it didn't work": in the owner's archive only about 130 of 3,900 artists have a saved genre, so most artists cannot be reached by genre. The artist list answers that. In addition, an artist with more than half of their counted listens in an excluded genre now leaves the race whole.
- "Export button is disabled" with the "Update the preview" note: the studio compared the preview with a period read up to a minute earlier, so a listen that arrived in between kept the export off until the next poll. The studio now adopts the period the preview was built from. This is the likely cause; it was reproduced in a test, not on the owner's server.
