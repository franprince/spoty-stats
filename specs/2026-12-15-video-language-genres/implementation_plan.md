# Implementation plan

Workplace: `.worktrees/video-language-genres`, branch `feat/video-language-genres` from `origin/main`.

- `src/shared/soundtrack.ts`: `soundtrackLanguages`, `language` and `exclude_genres` on `SoundtrackOptions`, `SoundtrackSetup` (bounds plus `genres`), default titles.
- `src/video/text.ts` (new): one string table per language; `videoText(language)` falls back to English.
- `src/video/ArtistRace.tsx`, `RaceArt.tsx`, `SoundtrackVideo.tsx`, `frames.ts`: read strings and number locale from the table.
- `src/server/soundtrack.ts`: validate the two options; `soundtrackGenres(db)`; drop listens with an excluded genre before accumulation.
- `src/server/http.ts`: `GET /api/soundtrack` returns bounds plus `genres`.
- `src/components/SoundtrackStudio.tsx`, `favorites/soundtrack.css`: language select, genre combobox with chips, value comparison for the list.
- `src/navigation.ts`, `favorites/Favorites.tsx`, `OnRepeat.tsx`: the studio as the `video` section.
- Remove `src/video/frames.ts`, the classic chart in `SoundtrackVideo.tsx` and the `dark`/`light` themes.
- Tests: `tests/server/soundtrack.test.ts`, `tests/ui/soundtrack.test.tsx`, `tests/ui/artist-race.test.tsx`.
- `README.md`: one paragraph.

Verification: `bun test tests/server`, `vitest run`, `bun run lint`, `tsc -b`, then a real preview on an invented archive with Español and an excluded genre, checked in the three themes.
