# Milestone badges

Status: Implemented

A follow-up to the Moments page spec. The owner looked at the reworked
Milestones page and said there is still a lot of room for improvement: the
type is too small, there is too much data, and it feels crowded. They asked
for badges. Shown two mockups, they chose **B: a headline badge per year**.

## Approaches

| | Approach | Trade-off | Outcome |
| --- | --- | --- | --- |
| A | Badge wall: every headline milestone is an equal badge | Tidiest, but every year looks alike | Not chosen |
| B | Headline badge: the year's biggest milestone leads large, the rest follow as smaller badges | One clear highlight per year, a little taller | **Chosen** |

## Design

Scope: Moments → Milestones only. Counting, the server and On this day do not
change.

**Tiers.** Each milestone gets a tier, shown as a ring colour and a pill.
Colour is never the only signal, because the pill always carries the number.

| Kind | Bronze | Silver | Gold |
| --- | --- | --- | --- |
| Artist (counted listens) | 1,000 | 5,000 | 10,000 |
| Song (counted listens) | 250 | 500 | 1,000 |

Archive-wide milestones (the Nth counted listen, measured hours) form their
own **archive** tier in the app's accent colour.

**Pill text.** "1K", "5K", "10K", "25K", "150K" for counted listens, with
songs showing "250" and "500". Measured hours show "8,000 h". Screen readers
get the full phrase ("5,000 counted listens").

**The year's headline.** Each year leads with its biggest milestone, ranked
gold > archive listens > silver > archive hours > bronze. Ties prefer
one with saved artwork, then an artist over a song, then the higher number,
then the newest. The headline is a large badge: a 112px picture in its tier
ring (a clock for hours), a larger pill, the name at 17px, and one line
giving the date and the full number. This replaces the year picture, so the
same top-artist photo no longer repeats across years.

**The other badges.** These sit in a wrapping grid beside the headline: a
56px picture in its tier ring, the pill, the name at 15px (two lines at
most, opening details as today) and the date at 13px. A badge without
saved artwork shows initials inside its ring. The "1,000 counted listens"
line under each name goes away, because the pill says it.

**Songs.** Songs that reached 250 collapse into one badge per year,
"250 ×18". It opens the year's song list, which uses the same rows as
today. Songs that reached 500 or 1,000 are rare, so each gets its own badge.

**Years.** Each year is one full-width card (no two-column grid), so there
are no holes beside short years. The heading reads "2025" plus "9 badges ·
19 songs".

**Widgets.** After two rounds the owner asked for more excitement, pointing
at paisanos.io, and picked the equalizer from three moving mockups, asking for
the others to be used elsewhere. Milestones is now a set of rounded widget
tiles:

- **Totals:** an odometer counter of counted listens, a tear-off calendar page
  for the day counting starts, and a clock of measured hours with "about N days
  of nonstop music". They are drawn for the eye; a hidden sentence reads the
  same totals.
- **Next:** an equalizer per goal. What is left rolls in like an odometer, 32
  bars light up to the share of the way from the previous mark and keep
  dancing (faster from 75%), and a mood line ("Under way" … "So close")
  becomes a pill when close.
- **Coming up:** an arrivals board. Each row is the artist, "N years since
  <date>", and the days left on split-flap tiles ("Today" as a glowing pill).
- **Year headline:** a record on the turntable. Grooves surround the picture,
  which turns slowly as the label, inside the tier ring.

Motion stops under reduced motion.

**Type.** Nothing in the section goes below 13px. The year heading is 22px.

## Acceptance criteria

1. Every artist and song milestone shows its tier's pill text and ring;
   archive milestones use the archive tier.
2. Each year leads with the milestone the ranking picks, as a large badge.
3. Songs that reached 250 are one "250 ×N" badge that opens the list;
   500 and 1,000 songs are individual badges.
4. Years are full-width cards, Next is two tiles, and Coming up is a row of
   badges.
5. No text in the section is smaller than 13px. Counts, dates and details
   behave as before.
6. Existing behaviour stays: the period copy, `next: null`, the song cap
   note, and details scoped to the selection. Tests use user-event.

## Left to the builder

Exact spacing, ring widths, how badges wrap on phones (a two-column badge
grid at 375px is expected), and the small icons.
