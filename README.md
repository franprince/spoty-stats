# Music Stats

A personal, self-hosted music library and listening archive. Keep every source record and calculate statistics locally with React, Bun and SQLite. Spotify exports are supported as a data source; authentication and catalog enrichment are optional.

The app has five destinations. **Home** opens on a summary of the selection (your whole history by default; picking a period limits it): the leading artist's portrait as a square at the size Spotify serves, and beside it their share of the selection's counted listens and how many listens that is out of all of them. The next leaders follow as rows of equal cards with the figures under each picture, then the selection's top albums and songs, all counted over every listen in the selection. **Your weeks on repeat** shows the favorite track of each of your three latest full weeks as the shareable weekly cards, each with **Save card**, and links to every week. Below the deck and its detail, the record wall shows every month of the whole archive as a record sleeve under its year, with the leading artist's picture, and the record stands out of the sleeve by that artist's share of the month. The wall always shows your whole history, shades the months of a picked period, and choosing a month opens it on the deck. Select a month to open it with its months-in-a-row count, **Play as story** and **Save card**, and use **Back to** the selection (for example "Back to All history") to return to the summary. **Moments** holds On this day and Milestones. **Favorites** holds Top lists (leaders and searchable rankings, including Genres and Decades), On repeat (recap cards), Soundtrack video, Weekly favorites and Podcasts & audiobooks. **Explore** holds Habits (daily rhythm, listening over time and insights), Compare eras, Life chapters, Rediscovery, Discovery journeys, Listening context, Sessions and Stories playback. **Your data** holds Activity, Import & backup, Library, Connections & artwork, Access & security and the Coverage calendar. Desktop shows the five destinations (Home, Moments, Favorites, Explore, Your data) in a slim top bar with each destination's sections as underlined tabs beneath it, and phones show them in a five-tab bottom bar. Old links such as `?tab=rankings` or `?tab=insights` open their new location.

Pages and exploration tools load on demand. Home loads only its monthly timeline and selection summary, Habits loads its trend chart only when expanded, and entity details load when opened. One button in the top bar names the current selection (for example "All history · Music" or "2023 · Podcasts") and opens the period (All history, Last 12 months, 6 months, 28 days, Custom dates, or a calendar year) together with **More filters**: window end, content, minimum duration and timezone. The **Gallery** look makes saved artist portraits and album covers the main visual element: square, sharp-edged and never drawn larger than the 640px Spotify serves, with every caption beside or under its picture, never on it. Sections share one grid, so their edges line up. Where no portrait or cover is saved, the frame shows the name's initials on that artist's colour. Existing URLs and saved preferences remain compatible. See the [redesign specification](specs/2026-09-29-music-stats-redesign/spec.md).

**Moments: On this day and Milestones.** Moments is the second destination and shows both sections in full, with no collapsed card. They follow the selection like every other page: Period, Content, minimum duration and timezone all apply, and opening an artist or song shows its details for that selection. **On this day** (the default section) shows every earlier year that has records on the chosen local date, with counted listens, measured time ("unknown" when nothing was measured), and the top artists and songs of each year; with a period picked, only years inside it appear and an empty date says so by naming the selection. Step to the previous or next day to browse; 29 February only matches leap years, and a date without records is reported as "no records", not as silence. **Milestones** lists round numbers reached in your recorded archive, grouped by year: the 1,000th, 5,000th, 10,000th, 25,000th, 50,000th and every further 50,000th counted listen with the song it was; 100, 500, 1,000 and every further 1,000 measured hours; artists reaching 1,000/5,000/10,000 counted listens; and songs reaching 250/500/1,000, grouped by the count they reached (a group of more than three songs starts folded to its heading and opens on a click). Songs show their latest 100 marks and say so; every other milestone is always listed. Bars show progress toward the next listens and hours marks from the previous mark. With a period picked, counting starts at the selection's first listen (a note states the window), and **Coming up** (anniversaries in the next 30 days of an artist's first recorded listen) and the **Next** bars appear only on All history. Milestones respect skip rules, exclusions, artist groups and track groups, and can move if you later import older history.

**Month card and your own names on Home.** In the month detail, _Save card_ opens a poster of that month: the leading artist with artwork and their share of the month's counted listens, the next leaders, the top songs, counted listens, measured time ("Unknown" when nothing was measured) and active days. Pick one of four palettes and download a 1080 × 1350 PNG. Partial and low-evidence months say so on the card, and if artwork cannot be downloaded the card is saved with a record sleeve instead. Home also shows the names you have given your history: months inside a life chapter carry a small numbered marker (two at most, then "+N"), each year lists the chapters behind its markers, and the month detail lists the chapters covering that month with their dates, a link to Explore → Life chapters, and the month's era name from Stories. A chapter covers every month that contains at least one of its days. Chapter notes are never shown on Home, and neither chapters nor era names appear on the share card. These names load after the timeline, and Home works without them.

**A year at a time.** Next to the period buttons, the Year menu lists every calendar year between your first and last recorded day in the selected timezone. Pick one and every view that follows the filters shows that year, which turns On repeat into a yearly recap. A year is simply the custom range 1 January through 31 December, so the numbers are counted exactly as for any custom dates; choose Custom dates to narrow it. The first and last years of your archive are marked partial and the current year "so far", with a line saying how far its records reach. The period is not remembered after a reload.

**On your phone's home screen.** Open Music Stats in Chrome on Android (menu → Add to Home screen / Install app) or Safari on iOS (Share → Add to Home Screen) to get a standalone app with its own icon. The install files (`/manifest.webmanifest`, `/icons/*`, `/apple-touch-icon.png`) are public static assets so they load on the sign-in screen; every `/api` route still requires your session. There is deliberately no service worker and no offline mode: the archive is private, authenticated data that the app keeps fresh by revision, and an offline cache could show stale or leaked data. The installed app needs your server to be reachable.

### Share your changing soundtrack

In **Favorites → Soundtrack video**, select full music history or your own start and end dates. The available period follows the first and latest recorded songs in the selected timezone, independently of dashboard filters.

Choose a moving 12-month window, calendar years or cumulative totals; listening hours or events; 5, 7 or 10 artists; 15–90 seconds; a theme, a title and the video's language (English or Spanish). Under **Exclude genres**, type to pick genres from your archive: a listen that carries any of them is left out of the race, an artist mostly heard in an excluded genre leaves it whole, and listens with no known genre stay. Many artists have no saved genre, so **Exclude artists** removes any of your 500 most played artists by name. Update the playable preview, then export a silent vertical H.264 MP4 (1080 × 1920, 30 fps). Add music in Instagram when sharing. Merged artists use their chosen group name and combined listening; unknown durations do not become listening hours.

The artist race keeps the rankings on screen through the finish. Choose **Mixtape** for cassette reels, **Phase Shift** for geometric waves, or **Night Drive** for pixel cars. The year is the headline and the month sits beside the ranking size. Bar lengths compare artists with the current leader. The numbers show listening totals for the selected window. The race opens on the first monthly snapshot and animates between snapshots.

![Mixtape, Phase Shift and Night Drive with sample listening data](docs/previews/artist-race.webp)

Rendering runs separately from the HTTP server. Progress, cancellation and finished downloads remain available when you reopen the controls. Each video freezes its preview data, lasts one hour, and is removed on server restart. The server permits one render at a time, keeps at most two video jobs and three previews, limits each video to 256 MiB and rendering to ten minutes. Files live in a private `soundtrack-videos` folder beside the database and are excluded from JSON backups.

The Docker image includes the composition, local Latin/Japanese fonts and Chrome Headless Shell; rendering needs no network access. Local development requires `bun run build:video` and a supported Chrome installation. Set `VIDEO_BROWSER_EXECUTABLE` to its absolute path, or install Remotion's matching browser once with `bun --no-env-file -e 'import {ensureBrowser} from "@remotion/renderer"; await ensureBrowser(); process.exit(0)'`. The full `bun run build` also builds the video composition. All Remotion packages are pinned to the same version; update them together.

## Run locally

Requires Bun (tested with 1.4.5).

```sh
bun install
bun run build
bun run server
```

Open http://127.0.0.1:3005. The default database is `data/listening.db`; old databases are never used as the active archive or modified. Explicit catalog recovery opens the selected legacy database read-only.

For development, run `bun run server:dev` and `bun run dev` in separate terminals, then open http://127.0.0.1:5173. Production serves the built frontend and API from one Bun process. Fonts and statistics work offline. Saved artwork URLs load directly from Spotify's image CDN when online and fall back to placeholders when unavailable.

To run the full CI checks before each push, enable the repository pre-push hook with `bun run hooks:install`. It runs `bun run ci` and cancels the push if any check fails. Hook setup is local to each clone.

### Home startup and rendering

The production build includes a server renderer for Home. Bun prepares the all-time music timeline at startup and checks for archive, catalog and saved timezone changes every five seconds. Refreshes use the analytics worker when background work and foreground queries are idle. This also covers imports and syncs run in a separate process. Redis is optional.

On an authenticated Home visit, Bun includes the deck, timeline and initial query data in private, non-cacheable HTML. React hydrates that page and checks the archive revision. If the timeline takes longer than 150 ms to arrive, the browser opens the usual shell and shares the calculation in progress. Signed-out visitors, other destinations and the Vite development server use client rendering.

Home uses the archive's saved timezone first, then `ANALYTICS_WARM_TIMEZONE`, with `America/Argentina/Buenos_Aires` as the fallback. If you use a different browser timezone, save it under **Period and filters → More filters** so the initial render matches. Without a saved choice, a different browser timezone takes effect after hydration. Setting the environment variable also enables the [additional startup calculations](deploy/REDIS.md#warm-the-cache-after-deployment).

### Public page

Switch on **Public page** in Your data to get a link such as `https://your-host/share/<22 characters>` that shows a read-only copy of Home (All history, music, your timezone) to anyone, without signing in. It is off by default. The server rebuilds the copy once a day after midnight in your timezone and every time you switch it on (so switching off and on forces a fresh copy), but a change that does not alter the browser build, such as a server-only change, keeps the day's copy until the next daily build, and serves the stored page to visitors without opening the database or calculating anything; no `/api/` route becomes public. The setting, link and copy are stored in a `public-page/` folder beside the database file (they are not in the archive, its exports or backups). The copy needs the production build; with plain `vite` the panel says it is unavailable. Replace link stops the old address at once. To let Cloudflare answer repeat visits, add the one Cache Rule in [deploy/CDN.md](deploy/CDN.md); a CDN may show the old page for up to an hour after you switch off or replace the link.

**Link previews.** A pasted link shows a card: a title with your measured hours (or listens) and first year, a description naming your three most played artists, and a 1200 × 630 picture with those figures and your five leading artists' pictures. The picture is rendered with the daily copy by the Chromium that renders Soundtrack videos and served as stored bytes at `/share/card/<32 hex>.jpg`; the name is derived from the card's content and packaged design and does not contain the link's token, so an unchanged build reuses the stored picture without re-rendering, a replaced picture stays reachable for one more build so a cached page never points at a missing picture (and is retired on the build after), and an artist you show as initials on Home has no picture on the card. If the render fails, the previous picture is kept, or the page is built with a text-only card. The page stays `noindex, nofollow`: the tags are for previews on X, WhatsApp, Slack and similar, not for search engines. X keeps its own copy of a card for days, so a post already made keeps the picture it had. After the first deploy with this feature, purge `/share/` in the CDN before posting the link, or X may store a card with no picture. Set `PUBLIC_URL` to the address visitors use, because the picture's address is built from it.

## Import your history

Use **Your data → Import JSON files**, selecting the streaming-history files from your Spotify export. Multiple files and version 2 through 9 archive backups are supported. The browser uploads each file directly; a separate server process parses and imports it while the app and health endpoint stay responsive. Progress and results remain available after refreshing the page. Files are processed sequentially; a failure stops the remaining files and displays an error. Earlier successful file imports remain committed and can be safely retried.

You can also import local files or folders from the command line:

```sh
bun run import:history /path/to/extended-history data/all-data
```

Folder imports read only files named `Streaming_History_*.json` or `StreamingHistory_*.json`; account, payment, library and playlist files are unnecessary. Single JSON files can also be passed. Original source files are never modified.

- **Extended history:** retains timestamps, actual milliseconds played, Spotify URIs, credited names, album names, skip flags, end reasons, and every original field.
- **Standard history:** retains names, actual milliseconds played and minute-precision end timestamps. Missing URIs, album names and skip information remain unknown.
- **Repeated imports:** normalized file fingerprints and observation identities prevent double counting. Identical repeated records within an export retain their multiplicity. With no source event IDs, identical observations repeated across different files are treated as overlap; the source rows remain archived.
- **Source preservation:** every row is retained in `source_records`, including raw variants and rejected records. Malformed observations are excluded from reports with an explanation. Original raw fields can include sensitive information supplied by Spotify; they stay in your local database and downloaded backups.

Standard and extended records reconcile one-to-one on content type, normalized credited names, UTC end minute and measured duration. Exact matches use the extended record. Same-name/minute observations with conflicting duration or multiplicity remain stored for review but are excluded from reports. Unmatched standard records remain available, including records filling holes in an older extended export. Import order does not change this policy.

The interface lists ambiguous and rejected records. It does not guess replacements or modify raw records. Import a fresh extended export to improve coverage and resolve source ambiguity.

### Keep local export files imported

The Python 3 script `scripts/update_history.py` runs the existing Bun importer against `data/all-data`. Run it once after adding exports, or keep it running to check for changes every 15 minutes:

```sh
bun run update:history
bun run update:history --watch
```

You can also invoke the script with Python from any working directory. Its default folder and application entry point are relative to the repository. `--history-dir /path/to/exports` selects another folder; `--database /path/to/archive.db` overrides the app's database; `--bun /path/to/bun` selects Bun explicitly. Otherwise the importer retains its normal `DB_PATH` and `.env` configuration, and the wrapper checks PATH and `~/.bun/bin/bun` for Bun.

Watch mode detects added files or changes to their size/modification time, skips importing while the history files are unchanged, and retries a failed import on the next check. It checks immediately on startup, so restarting safely rechecks the folder. Set `--interval-minutes 5` for a different interval (minimum one minute). Press Ctrl+C to stop. The process and computer must stay running; closing the terminal stops it.

You can also run it on a periodic Linux service (systemd) instead of a terminal loop. The one-shot service installs under your user systemd units and runs every 15 minutes by default:

```sh
bun run history:update:install-service
```

Service templates are in `scripts/systemd/`:

- `spoty-stats-history-update.service`
- `spoty-stats-history-update.timer`

The Python installer renders the current checkout and resolved Bun executable into
the installed units, including paths containing spaces. It installs under
`$XDG_CONFIG_HOME/systemd/user` (normally `~/.config/systemd/user`). Reinstall after
moving the checkout; existing units are saved with a `.bak` suffix before replacement.
The importer keeps the app's `DB_PATH`/`.env`/`.env.local` configuration unless you
explicitly set `SPOTY_STATS_DB_PATH` in the service. That override has highest
priority. `SPOTY_STATS_HISTORY_DIR` selects the export folder.

Optional customization:

- Edit `~/.config/systemd/user/spoty-stats-history-update.service` and `~/.config/systemd/user/spoty-stats-history-update.timer` after installation to change database path, history folder, Bun path, or interval.
- Reload, then restart: `systemctl --user daemon-reload && systemctl --user restart spoty-stats-history-update.timer`.
- Check status: `systemctl --user status spoty-stats-history-update.timer` and logs: `journalctl --user -u spoty-stats-history-update.service`.

Uninstall with:

```sh
bun run history:update:uninstall-service
```

The script remains a non-interactive wrapper around the app importer, so repeated runs stay idempotent and safe while waiting for new files.

This script imports export files you place in the folder; it does not download new history from Spotify. For automatic collection of recent plays, use the optional Spotify connection and server polling described below. New complete exports remain useful for reconciling that provisional data.

## What the statistics mean

The interface opens in a dark theme, with a paper-coloured light theme on the sun/moon switch in the top bar (also available on sign-in). A choice saved before this redesign is still honoured. Your choice is saved in this browser and applied before the page renders; the switch still works if browser storage is unavailable. On phones, the five destinations live in a bottom navigation bar. Top lists highlights come from the active report, and ranking highlights open the same filtered entity details as table rows.

- **Listening events** count every retained record, including partial and zero-duration events. A reversible filter limits reports to known listens of at least 30 seconds.
- **Measured listening** sums actual `ms_played`/`msPlayed`, preserving measured zero and partial plays. In Activity's time column, recent songs with unknown listening time fall back to their recorded track duration, or saved catalog duration when needed, labeled **Track duration**. If neither duration is known, the cell shows **Unknown**. This is a display-only fallback: stored listening measurements, detail statistics and measured totals remain unchanged. Other sources and nonmusic content do not use this fallback.
- **Skips** stay in the archive but are left out of statistics and Activity. An explicit skip flag from the source wins; otherwise a music listen is treated as a skip when it covers less than 65% of its known track length. Without a known length nothing is inferred.
- **Artist rankings** use the credited artist name provided by each source. They do not infer all collaborators. Track identities use Spotify URIs when present and source names otherwise; unresolved names may represent multiple editions.
- **Album rankings** cover records with album names; standard exports do not supply them.
- **First observed artists** means first in the available archive, not necessarily first ever heard.
- **Observed streaks and active days** reflect available records. No-data days may be collection gaps.
- **Time charts** bucket events and their measured durations by the source timestamp, rather than reconstructing exact wall-clock sessions. Exports report end timestamps; API timestamps are labeled as reported.
- **Date filters** use IANA timezones, including daylight-saving changes. Relative windows can end at the latest recorded day, making old exports useful, or at today. Custom dates are inclusive.

The app includes an overview, measured-time charts, hourly event distribution, weekly favorites, top tracks/artists/albums, searchable paginated activity, coverage and import diagnostics. Popularity, obscurity, audio-feature metrics, playlist harvesting, and mandatory metadata maintenance are retired.

**Favorites → Top lists** opens on your artists: the most recorded as a square portrait beside its figures, then the next eight as cards with, under each picture, events, their share of all counted events, measured hours (left out when none were measured) and a bar against the leader. Below it, Top lists ranks every artist, track and album in the current selection by recorded events, then measured listening time. The table shows 50 entries per page with Previous and Next, and the search box looks through the whole ranking, including grouped artists by any of their original names, while keeping each result's true rank. When a listen has no measured time but its track length is known (for example, listens collected through the Spotify connection), the table shows that length as a labelled estimate. The estimate is never added to measured time and never used for ranking, and it overstates listening for songs that were not played to the end. With neither a measurement nor a track length, the time stays Unknown.

Top lists also ranks **Genres** and **Decades**. These two lists are built from your saved catalog rather than from the records alone, so each starts with its coverage: how many counted music listens have a known genre or release date, and how many remain Unknown. Unknown listens are never spread over a genre or decade, and every share is of all counted music listens in the selection. A listen is split equally among its artists' saved genres (the rule Stories uses), so genre listens can be fractions. A decade is the release year saved for the track that was played, so a remaster or compilation counts under its own date. Open a genre for its leading artists or a decade for its release years and leading albums. Both lists are music-only whatever the Content filter says, and with no catalog data they explain where it comes from (Your data → Connections & artwork) while every other ranking stays as it was.

**Favorites → On repeat** collects your top artists, songs and albums as separate recap cards or a combined trio. Rankings follow the current filters and use recorded events, then measured listening time. Choose lavender, lime, peach or sky blue and save a PNG. Missing album metadata is shown explicitly.

**Favorites → Weekly favorites** includes saved album or artist artwork, a daily chart for the featured track, and **Save card** to download a 1080 × 1350 PNG for social posts. Cards preserve tied ranks and partial-week labels; missing artwork gets a record-sleeve fallback. Export includes the artwork when the image host permits downloading it.

**Favorites → Podcasts & audiobooks** presents spoken content by time instead of play counts. Switch between Podcasts and Audiobooks to see shows or books ranked by measured listening time, with recorded events, distinct episodes or chapters, recorded days and first/last recorded day; expand one to page through its episodes. "Listening over time" shows measured time per local month and the show that led it, and "Recently recorded" lists the latest ten events. The section ignores the Content filter but follows Period, Timezone and the Count filter. The skip rule and exclusions apply to music only, so every recorded spoken event counts. Exports carry no episode lengths, so the app never says an episode was finished, and an episode heard in several sittings appears as several recorded events. Extended exports carry podcasts and audiobooks, standard exports carry podcasts only, and recent plays from Spotify carry music only. Shows are matched by name, so a renamed show appears twice, and no artwork or catalog lookups are used.

## Explore your listening patterns

### Explore your archive

Open **Explore** to compare two inclusive date ranges, name private life
chapters, find former favorites, inspect recorded days, follow an artist's
recorded journey, and examine listening context from extended exports. Era
comparison counts every eligible artist in each range, including artists
outside the dashboard's top 100. It keeps event counts and measured listening
separate. Chapters have a title, dates and an optional private note; choosing a
chapter shows its filtered events and leading artists.
Explore uses saved cover art and artist portraits throughout its cards. Era
comparison shows how many artists appear in both ranges, and artist names in
the comparison and rediscovery queue open their recorded journeys. Missing
images remain placeholders until the owner chooses **Find cover** or **Find
portrait** for a saved Spotify ID; opening Explore does not fetch metadata.

The rediscovery queue finds tracks with at least three counted plays and no
counted play for 90 days before the latest recorded music day. It can download
valid Spotify track URIs as a text file; it does not modify playlists or call
Spotify. The coverage calendar distinguishes extended, standard and recent
records by local day. Empty days mean **no record**, not proof of no listening.
Journeys use first and last counted appearances and show returns after 30
days without a counted event. Context shows platform, shuffle, offline mode,
start/end reasons and country only where an extended export supplies them; it
does not display IP addresses or raw source JSON. Comparison and context use
the dashboard's filters. Rediscovery and journeys use full counted history so
a filtered-out recent play cannot create a false absence. Coverage shows all
retained effective records for its selected year and timezone.

Full backups (version 7 and later) include life chapters. Selective exports are
subsets of listening history and do not carry chapter notes. See the
[Explore specification](specs/2026-09-27-explore-archive/spec.md).

**Listening context** reads a small allowlist of fields that only extended streaming-history exports carry, and says how many events supplied each one. _Recorded details_ lists the most common values. _How plays started_ uses the export's start reason to separate plays you chose (clicked a song or pressed play) from plays that continued from the previous track, were skipped to, or started some other way. It ranks the songs and artists you choose most and the ones that mostly find you, for anything with at least 5 (songs) or 20 (artists) events with a start reason. It describes how plays started according to the export, not what you prefer; unexpected values are counted as Other and shown in an evidence table. _Places and devices_ groups the export's platform text into device families (unrecognized text is Other) and shows events per family and per connection country for each local month, with first and last recorded days. The country is the connection country the export reports, so a VPN or roaming can differ from where you were; `ZZ` or missing values stay in the totals as Unknown. All three views follow the dashboard filters, exclusions and groups, and none exposes IP addresses or raw rows.

**Sessions** groups your counted events into _estimated sessions_. Sessions are formed from counted events only, by time alone: when an event has an end timestamp and measured listening time, its start is the end minus that time, and it joins the previous counted event's session when it starts at most 30 minutes after that event ended. Recent plays without measured time are compared by timestamp and add no measured time. An event left out by skip rules, your exclusions or the filters is not seen: it neither ends a session nor adds to it, and a left-out stretch splits a session only when it leaves more than 30 minutes between counted events. A session also ends when the content type or the timestamp convention changes. Events that share a timestamp, routine in minute-precision standard exports, stay in the same session. Session time is the sum of measured listening time, never the span on the clock, and stays Unknown when nothing was measured. A session belongs to the local day and hour it started. These are estimates: archive gaps and missing records mean a boundary is not proof that you stopped listening.

**Session openers** lists the artists and songs that most often come first in sessions of at least three events (shown after opening at least two); a session whose earliest timestamp is shared by several events has no determinable first event, is left out, and is counted separately. **Album runs** counts the times you played five or more different songs from one album in a row inside a session. A repeated song neither adds to the count nor ends the run. It compares recorded album names only, never catalog track counts, so it is not a "complete listen" and shuffled play counts. Events without an album name (standard exports) cannot form runs, and the panel shows how many counted music events have one.

**Stories loads in two steps.** Opening it fetches the monthly stage, genres, turning points and origins. The "New favorites & changing loyalties" chart fetches its own timeline when you scroll to it, and again when you switch between artists and tracks or between recorded events and measured hours; each is cached and refreshed with the rest of your statistics, and the timeline Stories opens with is prepared at startup. The numbers, moments and playback are the same as before.

### Habits and insights

Open **Explore → Habits** for relationships and habits calculated locally from the same date, content, duration and timezone filters:

- **On repeat, inner circle and one-time encounters:** events beyond the first per track identity in the selection, the top five artists’ share of events with identified credits, and track identities appearing exactly once.
- **First appearances, daily pace and night listening:** first archive events for track identities, events per active recorded day, the share timestamped between midnight and 06:00, and the busiest recorded day. The average event duration includes measured zeros and excludes unknown durations.
- **Weekly pulse and daypart favorites:** select a weekday/hour cell to see its top three artists; compare the artists leading each six-hour slice of the day.
- **Artists that travel together:** up to twelve artist pairings from consecutive events at most 30 minutes apart. Counts combine both directions; shares use all eligible different-artist transitions. Recorded days use the later event's local date. These relationships describe listening order, not musical similarity.
- **Repeat runs and rediscoveries:** up to eight longest consecutive runs and eight longest returns after at least 30 elapsed days without another recorded event for the same identity. Returns look back through earlier history even outside the selected dates and duration filter; runs require all their events inside the selection.
- **Your changing soundtrack:** switch years to explore monthly artist leaders, first-observed artists, and first track appearances versus subsequent events. A filtered-out first event is not counted as a new discovery later. Boundary months may be partial, and months without records are omitted.
- **How deep you go:** up to twelve artists ranked by distinct track identities, with at least five events each, their active recorded months, and the share belonging to their signature track.
- **Artist body clocks:** choose among up to twelve artists with at least ten events. A circular chart compares each hour's share with all identified events of the same content type; inspect the peak-hour ratio or expand the 24-hour evidence table.
- **Shared-day attraction:** explore artists appearing on the same local days more often than their day counts suggest. The baseline is left active days × right active days ÷ all selected active days of that content type. Up to twelve above-baseline pairs are ranked from the forty most recorded artists per type with five active days each and at least three shared days. Shared eras or routines can explain the association; the ratio is not a significance test.
- **Taste tectonics:** select a year, content type and month to inspect changes in artist proportions. The fixed 0–100% chart uses half the sum of absolute artist-share changes; largest rises and falls are shown in percentage points. Both consecutive calendar months need twenty identified events. Missing months break comparisons, and filtered boundary months may be partial.
- **Boomerangs:** explore up to eight artist A → B → A patterns in three consecutive retained events, with at most thirty minutes per hop. The graphic shows round trips and distinct local return days. Overlapping triples count separately; excluded events, tied timestamps, content changes and timestamp conventions break the chain.

Click an artist or track name to open its details under the current filters. For mixed content, that drilldown narrows to the item's content type. Unidentified artist credits are excluded from artist insights. Podcasts and audiobooks use their source show/book credits and episode/chapter identities. Source IDs and credited names retain the archive's existing identity rules; metadata availability never affects these calculations.

Filtered-out events break adjacency instead of creating new pairings or runs. Connections also exclude tied timestamp groups, mixed content types and differing timestamp conventions. Gaps in the archive are not proof of silence or continuous listening sessions. Every percentage and measurement states its denominator in the interface.

## Display preferences

Once signed in, changes to appearance, timezone, reduced motion, and frame styles are saved to this instance's SQLite database. Reload another signed-in device to see them. Existing browser settings remain the fallback until you save a choice. The system's reduced-motion setting still takes priority.

**Frame art** can use a custom picture on this device. The image and its crop remain in browser storage after sign-out. Use **Remove local photo** and **Done** to delete it. Other devices use catalog artwork or initials. The portable listening-history export excludes display preferences and local images.

## Artist and album artwork and details

Open a track name in **Activity**, or a track, artist or album name in **Favorites → Top lists** or a Home month to see its listening statistics for the current filters, recorded tracks and albums, and saved catalog data. Detail lists rank up to 50 items within the selected entity, independently of the global top 100. Artist albums describe your recorded history, not a complete discography. Rankings and activity display saved artwork where available.

Recover the catalog from an earlier Spoty Stats database with:

```sh
bun src/server/index.ts --import-catalog data/spoty.db.bak
```

This command reads only selected fields from `tracks` and `artists`. It imports names, album IDs, artwork URLs, artist genres and release dates when saved. It does not read account/session tables, copy old listening events, alter source files, or call Spotify. Repeated recovery fills missing legacy fields and trustworthy single-artist ID relationships without replacing richer provider values. Unchanged records are skipped. Original fetch dates were not retained by the old cache, so the UI labels this information as potentially outdated. Popularity and follower counts are not presented as current metrics.

Catalog matches use a track's exact Spotify URI; observations without a URI may use unique normalized names. Artists require a unique cached name; albums require a unique cached album ID associated with the credited artist and album name. Ambiguous names and editions stay unmatched. Catalog data never fills or rewrites observation fields, merges track identities, or changes album ranking coverage. Completion is optional and described below; unavailable or ambiguous fields remain explicit.

Artwork is displayed without cropping, attributed to Spotify and linked to the corresponding Spotify entity, following the [Spotify design guidance](https://developer.spotify.com/documentation/design). Backups preserve catalog fields and URLs, not image bytes. The previous cache is incomplete, so restoring it cannot supply images for every artist or album.

## Complete metadata

Open an entity detail view and choose **Load artwork / Spotify player**. A known Spotify ID is required. The server requests Spotify’s documented public oEmbed endpoint and stores its thumbnail with field provenance; the player loads only after your action and does not autoplay. Existing artwork can open the player without another lookup. An Open Spotify link is available from a known track URI even when catalog data is missing. Spotify controls playback availability.

Choose **Fetch missing details** to request that exact track, artist or album through your configured Spotify connection. Track responses also populate embedded album information and artist references. Missing artist records are queued once; enable completion in Your data to process those dependencies. Recent-history sync passively saves catalog fields it already receives. Catalog values never replace measured listening duration, reassign plays or merge history identities. A response returning a different ID is held for review.

Under **Refresh or correct artwork**, refresh a lookup or save a supported Spotify image URL as a manual override. An empty override hides artwork. Remove the override to return to the provider value. Field provenance distinguishes supplied, absent and stale values. An absent field does not erase a previously supplied value. Supported image hosts are `i.scdn.co`, `image-cdn-fa.spotifycdn.com` and `image-cdn-ak.spotifycdn.com`; unsupported URLs produce an error rather than silently appearing complete.

In **Your data → Complete missing metadata**, connect Spotify and choose **Queue next 100 tracks**. Selection prioritizes missing artwork, then play count, and skips already queued or recently completed entries. Queue another set to advance through the remaining backlog. One Bun worker processes jobs sequentially. The default daily catalog budget is 50 requests (UTC), configurable from 1 to 500; retries and dependent artist/album requests count. This application limit is not a Spotify quota guarantee. Public oEmbed lookups have a separate 100-request daily cap and are never traversed automatically as a catalog backlog.

The worker preserves jobs and budgets across server restarts and recovers expired leases. Ordinary 429 responses pause for Retry-After; `QUOTA_EXCEEDED` pauses until you explicitly resume after the cooldown. Authorization/access failures also require a reconnect or explicit resume. Missing entities are negatively cached for 30 days. Successful lookups are reused for 90 days; an explicit refresh can check again, still respecting budgets and provider cooldowns. Transient failures have bounded retries and delayed eligibility. No archive-wide periodic refresh is scheduled. Pause stops background processing after the current request; explicit detail actions remain available.

**Pause history polling** and metadata completion are independent controls. Both share one serialized Spotify transport, coalesced token refresh and provider cooldown. Metadata jobs yield while history sync is running. Your archive remains usable when either integration is paused or disconnected.

## Optional Spotify collection

Importing an export is the primary history source. The public Spotify API cannot supply guaranteed lifetime backfill or actual time listened. Optional polling provides provisional recent observations only.

Set `SPOTIFY_CLIENT_ID` and `PUBLIC_URL`, then register the exact callback URL `${PUBLIC_URL}/api/spotify/callback` in your Spotify app. In **Your data**, choose **Connect Spotify**. OAuth uses PKCE and only the `user-read-recently-played` scope. No client secret or playlist permissions are needed.

The server retains refresh credentials in its private SQLite file, outside browser state and application JSON backups. Disconnect removes the credentials and stops collection; it retains collected observations. A restored archive needs a new Spotify connection. Use filesystem encryption if you need encryption at rest.

Polling defaults to 15 minutes (minimum configurable interval: 5 minutes). A single job uses overlap windows and bounded pagination. All requests share bounded transient retries and a persistent cooldown for 429 responses, including `QUOTA_EXCEEDED`. No fixed polling interval guarantees complete capture or a particular quota allowance. Restarts, expired authorization, server downtime and API limits can leave gaps.

You can also ask the running server to sync from a one-shot command or a systemd
timer. The web server must remain running; Dokploy's built-in polling already
collects history without a separate timer.

```sh
bun run spotify:sync
bun run spotify:update:install-service
```

Connect Spotify once in **Your data → Connect Spotify**. The command signs in
with `APP_PASSWORD`, calls the existing `/api/spotify/sync` route, and closes its
temporary session. It never opens the archive or loads Spotify credentials.
Scheduled calls share the server's refresh, single-flight, pause, cooldown and
disconnect behavior. An unavailable server or rejected request exits unsuccessfully.

The default server address is `http://127.0.0.1:${PORT}` (`3005` by default).
The command reads the checkout's `.env`/`.env.local` just like the server. Use
the same `APP_PASSWORD` and `PUBLIC_URL`; the latter supplies the expected Host
and Origin headers behind an HTTPS proxy. `SPOTY_STATS_SERVER_URL` can select
another loopback HTTP origin or a remote HTTPS origin. Redirects are rejected.
Server-side `SPOTIFY_CLIENT_ID` remains configured on the running web app.

Service files are in `scripts/systemd/`:

- `spoty-stats-spotify-sync.service`
- `spoty-stats-spotify-sync.timer`

Optional customization:

- The installer renders paths for the current checkout and Bun executable. Set `SPOTY_STATS_BUN_PATH` before installation if Bun is not on PATH.
- Use the checkout's `.env`/`.env.local` for `APP_PASSWORD`, `PUBLIC_URL`, `PORT`, and optional `SPOTY_STATS_SERVER_URL`. The sync client no longer uses `SPOTY_STATS_DB_PATH` or `SPOTY_STATS_CLIENT_ID`.
- Reload and restart: `systemctl --user daemon-reload && systemctl --user restart spoty-stats-spotify-sync.timer`.
- Check status: `systemctl --user status spoty-stats-spotify-sync.timer` and logs: `journalctl --user -u spoty-stats-spotify-sync.service`.

Uninstall with:

```sh
bun run spotify:update:uninstall-service
```

When upgrading from the old direct-database sync command, stop the existing
Spotify timer and any in-flight one-shot service before updating the checkout:

```sh
systemctl --user stop spoty-stats-spotify-sync.timer spoty-stats-spotify-sync.service
# Update this checkout, configure the running server, then reinstall:
bun run spotify:update:install-service
```

These are user services. Unattended operation also requires the user service
manager to stay active after logout; configure lingering on the host if needed.

When an export is imported, provisional API observations within that file's observed interval for the same content type are superseded in reports. Raw observations remain stored. This is an explicit source-precedence policy, not proof the export contains every event. Potential collection gaps are reported, not repaired through catalog metadata.

Spotify's [Developer Policy](https://developer.spotify.com/policy) contains a broad restriction on derived listenership and usage statistics. Evaluate that restriction before enabling API-based collection; personal deployment alone does not establish permission. The offline archive is independent of the Spotify API.

## Hosting and privacy

For a VPS, follow the [Dokploy deployment guide](deploy/DOKPLOY.md). Optional
[private Redis caching](deploy/REDIS.md) reuses analytical results; a bounded
memory fallback keeps the app working when Redis is unavailable. An existing
Dokploy Application must explicitly select the **Dockerfile** build type;
the default Nixpacks builder does not use this repository's Dockerfile.

Copy `.env.example` to `.env` and configure it for your deployment. Defaults bind to loopback. Binding to a network interface or configuring a public hostname requires `APP_PASSWORD`.

```env
HOST=0.0.0.0
PORT=3005
PUBLIC_URL=https://your-private-host.example
APP_PASSWORD=your-long-private-password
DB_PATH=/persistent/spotystats/listening.db
```

Place the server behind HTTPS and mount its data directory on persistent storage. `PUBLIC_URL` must match the browser origin. Sessions use HttpOnly, SameSite cookies and Secure cookies for HTTPS. No CORS wildcard or Spotify-token authentication fallback exists. All archive API routes require the local session when a password is configured. Sessions expire after seven days and are cleared by a server restart. There is no destructive reset endpoint.

When running behind a reverse proxy (such as Dokploy's Traefik, Nginx, or Caddy), set `TRUSTED_PROXIES` to a comma-separated list of your proxy's IP addresses, CIDRs, or `loopback` (for example `TRUSTED_PROXIES=172.16.0.0/12` in Docker/Dokploy). The server then reads the right-most untrusted hop from `X-Forwarded-For` so per-client login rate limits isolate individual visitors instead of treating the reverse proxy as one client. Leave `TRUSTED_PROXIES` unset when the server is reached directly so clients cannot spoof `X-Forwarded-For`.

## Sign in with a passkey

1. Sign in with your archive password, then open **Your data → Passkeys**.
2. Give the passkey a name, confirm your archive password, and choose **Add passkey**. Complete the fingerprint, face or device-PIN prompt on your device or password manager.
3. Next time, choose **Sign in with a passkey** on the login screen. The archive password remains available for recovery.

You can save up to 20 passkeys. Adding and removing them requires your archive password again. Remove a lost device's passkey from Your data; this also signs out sessions opened with that passkey. Removal from the archive does not delete the saved entry in your device or password manager. You may remove the last passkey because password sign-in remains available. Changing `APP_PASSWORD` does not revoke passkeys; remove unwanted ones explicitly.

Public deployments need a valid HTTPS certificate and `PUBLIC_URL` equal to the browser origin, such as `https://stats.example.com`. No additional environment variables or Spotify connection are needed. Passkeys are bound to the hostname; after moving domains, use the password to sign in and enroll on the new hostname. The password remains required for network exposure. Passkeys are disabled on unprotected archives and public HTTP/IP addresses.

For local development, set `APP_PASSWORD` and open **http://localhost:3005**, or **http://localhost:5173** when using the Vite proxy. The default loopback `PUBLIC_URL` also accepts this explicit localhost alias; IP addresses themselves cannot be used as WebAuthn relying-party IDs. Vite's origin is accepted only outside production and only for a local HTTP configuration. Production verification uses the configured origin, without trusting forwarded headers. These origin requirements follow [WebAuthn's relying-party rules](https://www.w3.org/TR/webauthn-3/#relying-party-identifier).

The server uses [SimpleWebAuthn](https://simplewebauthn.dev/docs/packages/server) to verify credentials. It stores public keys, names, counters and usage dates in the private SQLite database; private keys and biometrics stay with your authenticator. Passkey sessions expire after seven days or a server restart. Passkeys survive a restart with the same database, but portable JSON backups exclude them. After restoring JSON into a new archive, sign in with the configured password and enroll again. Preserve the private SQLite volume to retain existing credentials.

## Backup and recovery

### Smaller exports

Use the selective export controls in **Your data** to choose activity API records
(`recent`), standard history, extended history, or all observations. Optional
date bounds are inclusive UTC calendar dates. Prepare an export to see its exact
JSON size and observation count, then download the frozen selection.

**New observations since confirmed export** uses arrival order, not play time:
old listens imported later are still new data. Each source/date-filter combination
has its own checkpoint. Previewing or downloading never advances it. Click
**I saved this export** only after saving the file; the browser cannot verify
that a download reached your filesystem. Checkpoints survive restarts, and
confirmation cannot move them backward. Newly changed metadata for previously
exported observations is not an incremental history export.

Selective files preserve original selected observations and their available
provenance/related metadata, but are **not complete archive backups**. Chapter
notes are omitted. Rejected
rows are omitted because their play dates may be invalid; original import
manifests may describe larger files. Groups crossing the selection boundary are
omitted rather than truncated. Reconciliation is recomputed when importing a
subset, so effective report counts may differ. Use the full backup below when
you need every source row, rejected record, metadata item and grouping decision.

Prepared files expire after one hour (and are unavailable after a server
restart); at most two are retained with a 1 GiB combined limit. They contain
private listening history and stay beside the database in a private spool.
Use **Discard prepared export** to free a slot sooner; this removes only the
temporary download, not archive data or a confirmed checkpoint.

### Background import jobs

Uploads are limited to 512 MiB each and a 1 GiB combined private upload spool.
Only one import writes at a time, with at most four uploading/queued/running jobs.
Spotify polling, metadata work and conflicting archive changes wait for the
import writer; no external collection happens in the import process. The UI
shows parsing, validation, import and reconciliation stages without inventing
percentage progress where the total is unknown.

Successful uploads are removed after import. Failed/interrupted uploads can be
retried for 24 hours; expired files are cleaned on startup or the next upload.
Job history is bounded to 20 entries. A restart never turns an unconfirmed import
into a success: retry an interrupted job, or select its file again if the upload
itself was incomplete. Import identities and transactions prevent duplicate
listens on retry. Import processing has a 30-minute limit.
JSON parsing still needs memory in the import process: the upload limit is not a
RAM guarantee. A VPS must have enough memory and disk for the selected file;
smaller source files or selective exports reduce those requirements.

Authenticated clients can POST raw JSON bytes to
`/api/import-jobs?name=history.json` and poll `/api/import-jobs/<id>`; listing jobs
uses `GET /api/import-jobs`, and retry uses `POST /api/import-jobs/<id>/retry`.
The older `/api/import` envelope endpoint still waits asynchronously for its
final result. CLI imports remain supported for offline maintenance; do not run
a second direct database writer alongside the server.

### Complete archive backup

**Download archive backup** exports observations, import manifests, source-row provenance, rejected records, saved catalog metadata and life chapters. It excludes Spotify credentials, passkeys and login sessions. A raw source identical to its observation can be represented by a reference in the backup to avoid duplication. Restoration re-parses observations and verifies their identities transactionally, then recomputes reconciliation. New backups use format version 9, which preserves listening exclusions and chapters alongside artist profile selections, artist groups and owner-approved track groups, catalog field provenance, artist relationships, reversible artwork overrides and manual display-edition associations. Earlier v2 through v8 backups remain supported. Restoring into an existing archive retains its existing catalog IDs and display associations. Identical artist selections, groups and chapters are idempotent; conflicting choices or chapters reject the entire restore. Use a fresh archive for an exact backup restoration. Jobs, request budgets and credentials are operational state and are not exported; restored archives do not automatically resume external work.

### Scheduled backups (optional)

Set `BACKUP_DIR` to an absolute folder on the server to have Music Stats save a complete archive backup there automatically. Each file is the same complete backup as **Download archive backup**, gzip-compressed, named like `music-stats-backup-20261118T031500Z-rev1234.json.gz` (UTC time and archive revision) so files sort chronologically. A backup runs every `BACKUP_INTERVAL_HOURS` (default 24, minimum 1), only when something in the archive has changed, never while an import is running, and the newest `BACKUP_KEEP` files (default 7, 1–365) are kept. Only files with this naming pattern are ever removed. Files are private to the server user and, like the download, exclude Spotify credentials, passkeys and sessions.

The folder must be dedicated to backups: the server refuses the published web folder, the application folder and the database folder itself (a subfolder such as `data/backups` is fine). **Your data → Import & backup → Scheduled backups** shows the last backup, the files in the folder, when the next one is due and the last problem, and has **Back up now**, which always writes a file. To restore, decompress a file (`gunzip`) and import the JSON into a fresh archive.

The backups stay on the same machine as the database. Copy the folder elsewhere (rclone, rsync, a mounted volume) to survive losing the machine, and exclude `.*.tmp` files from that copy.

### Correct artist profiles and combine artist entries

Open an artist in **Favorites → Top lists → artists → Artist options**. Under **Choose metadata profile**, select a saved candidate or paste an exact Spotify artist link, URI or ID. Candidates include artist identities found in saved track and album credits, even when multiple profiles share the same name. The choice controls artwork and catalog details; it does not change listening counts. **Use automatic matching** removes the preference.

Once a profile is selected, use **Load artwork / Spotify player**, **Fetch missing details**, or **Refresh or correct artwork**. You can save a supported Spotify artwork URL before a provider lookup succeeds. The selection is labeled as owner supplied until metadata is fetched, and manual artwork overrides survive refreshes. No lookup runs just because you opened the artist.

Under **Combine artist entries**, search the recorded music artist names, add the entries you want to combine and choose a display name. Review the names and all-time event counts, then save. Choose the combined artist's metadata profile separately. Artist rankings, distinct and first-observed counts, artist details and Insights use the group under the current filters. Track and album identities, podcast/audiobook credits and original listening records retain their original meaning. **Manage combined artist entries → Undo artist group** restores separate artist entries and their earlier profile preferences.

These options affect your personal archive only. They do not merge profiles on Spotify. Complete backups preserve all decisions; selective backups include relevant profile preferences and complete relevant artist-group definitions while exporting only the chosen observations. New artist spellings require an explicit addition to the group.

### Join duplicate songs

In **Your data → Library → Duplicate songs → Review duplicate songs**, inspect suggestions with matching artist, track title and recorded album names. Comparisons ignore case, surrounding spaces and Unicode composition differences, but retain punctuation and qualifiers such as “Remastered” or “Deluxe”. Missing album names, conflicting identities for the same ID, name-only records and nonmusic content are excluded. Suggestions use your observations, not optional catalog metadata.

Search by song, artist, album or Spotify ID. Select individual groups or the current page, then choose **Join selected groups**. Nothing joins automatically. Counts in this review cover the whole archive; rankings, album details and Insights still respect your report filters. Joining combines track identities while preserving every listening event, original ID and measurement. Album totals continue to follow each event's recorded album. New IDs require another explicit review; metadata changes never join tracks.

Open **Joined groups** to undo a group or separate a member of a larger group. A track detail also provides access to its matching suggestions and joined group. Each original Spotify link stays available. If history changes while you are reviewing, refresh and select the suggestions again. Version 5 and later backups include these decisions. See the [track grouping specification](specs/2026-09-09-track-grouping/spec.md).

The JSON request limit is 512 MiB. For larger backups, use the local CLI. For filesystem backups of a running SQLite database, use SQLite's backup operation rather than copying only the `.db` file while WAL writes are active.

The original pre-refactor implementation from before the September 2026 refactor is preserved in git history and is no longer present in the working tree. Those retired scripts and tests are obsolete and some are destructive—do not run them. A preserved history backup is at `data/backups/2026-09-08-legacy-history.db`; the original databases and exports remain untouched. The new archive was populated from the available raw exports, not from the old filtered database.

## Verification

The [analytics performance baseline](docs/analytics-profile.md) covers cold and cached requests on synthetic archives of 25,000 to 250,000 events.

```sh
bun run test       # Bun server tests + Vitest component tests
bun run lint
bun run build
```

Run `bun run ci` for both parts of the deployment workflow. The application
checks (`bun run ci:app`) test the Python harness, build and lint concurrently,
then run the full suite against the built assets. The container checks
(`bun run test:containers`) test Redis and production image persistence in order.
Public Actions runs these parts on separate machines and waits for both. Local
and private runs use a single machine and run the two parts sequentially.

Server tests use in-memory databases or unique temporary directories and mock Spotify requests. `bunfig.toml` keeps default Bun test discovery inside the active server tests. Vitest discovers only the active UI tests. Persistent databases under the repository are rejected in test mode.

The full test command also requires Python 3 and runs the updater's temporary-archive and watch-loop checks. Run those separately with `bun run test:scripts`.

See [the refactor specification](specs/2026-09-08-lossless-history/spec.md) and [verification record](specs/2026-09-08-lossless-history/tasks.md).

For a name-only track with several saved editions, open its details and use **Choose a display edition → Use this edition**. Candidates show album, artwork and Spotify ID. This choice supplies display metadata and enables the player/catalog controls; it does not prove which edition was played or merge plays with Spotify-ID entries. Change the edition or use **Remove display association** at any time. The chooser uses your local catalog and requires no Spotify connection. Full catalog requests still require connection.
