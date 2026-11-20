import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { ArrowUpRight, Download, LoaderCircle } from 'lucide-react';
import type { WeeklyFavorite } from '../shared/types';
import { Flaps } from './motion/Flaps';
import { MomentReplay } from './motion/MomentReplay';
import { identityColor } from './motion/identityColor';
import { useMoment } from './motion/useMoment';
import {
  artistRun,
  consecutive,
  runMayContinue,
  WEEKLY_LIMIT,
} from './weekly-runs';
import {
  favoriteAccents,
  favoritePng,
  favoriteWeekLabel,
  posterLines,
} from './weekly-favorites';
import './weekly-favorites.css';

const weekdays = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** The board shows at most this many characters of a title, then "…". */
const FLAP_LIMIT = 40;
const WEEK_MS = 7 * 86_400_000;

const shortDate = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const dateList = new Intl.ListFormat('en', { type: 'conjunction' });
const ordinalRules = new Intl.PluralRules('en', { type: 'ordinal' });
const suffixes: Partial<Record<Intl.LDMLPluralRule, string>> = {
  one: 'st',
  two: 'nd',
  few: 'rd',
};
const ordinal = (n: number) =>
  `${n}${suffixes[ordinalRules.select(n)] ?? 'th'}`;
const weekDate = (week: string) =>
  shortDate.format(new Date(`${week}T12:00:00Z`));
const artistName = (week: WeeklyFavorite) => week.artist || 'Unknown artist';
const weeksWord = (n: number) => (n === 1 ? 'week' : 'weeks');

/**
 * The title as flap words: spaces collapsed and at most `FLAP_LIMIT`
 * characters, counted with `Array.from` so a CJK character or an emoji is one.
 */
function flapWords(title: string): string[] {
  const characters = Array.from(title.replace(/\s+/gu, ' ').trim());
  const text =
    characters.length > FLAP_LIMIT
      ? `${characters.slice(0, FLAP_LIMIT).join('').trimEnd()}…`
      : characters.join('') || 'Untitled';
  return text.split(' ').filter(Boolean);
}

/** One line about the week at `index` of `weeks` (newest first), in words. */
function weekFact(weeks: readonly WeeklyFavorite[], index: number): string {
  const week = weeks[index];
  const older = weeks[index + 1];
  const songWeeks = weeks
    .slice(index)
    .filter((other) => other.key === week.key).length;
  const run = artistRun(weeks, index);
  const facts: string[] = [];
  if (songWeeks > 1)
    facts.push(
      `This song’s ${ordinal(songWeeks)} week at number one in these ${weeks.length} weeks.`,
    );
  if (run > 1)
    facts.push(
      // The list holds the latest weeks only: a run back to the oldest of a
      // full list may be longer still.
      runMayContinue(weeks, index, run)
        ? `At least ${artistName(week)}’s ${ordinal(run)} week in a row.`
        : `${artistName(week)}’s ${ordinal(run)} week in a row.`,
    );
  if (!facts.length)
    facts.push(
      !older
        ? 'The oldest week shown here.'
        : consecutive(older.week, week.week)
          ? `Took the top spot from ${artistName(older)}.`
          : // A week without records is missing from the list.
            'No recorded events the week before.',
    );
  if (week.tied_tracks > 1) {
    const others = week.tied_tracks - 1;
    facts.push(`Tied with ${others} other ${others === 1 ? 'song' : 'songs'}.`);
  }
  if (week.daily.some((day) => !day.in_period)) facts.push('Partial week.');
  return facts.join(' ');
}

/** Runs of two or more consecutive weeks by one artist, oldest first. */
function artistRuns(oldest: readonly WeeklyFavorite[]) {
  const runs: { from: number; to: number; key: string; text: string }[] = [];
  for (let from = 0; from < oldest.length;) {
    let to = from;
    while (
      to + 1 < oldest.length &&
      oldest[to + 1].artist_key === oldest[from].artist_key &&
      consecutive(oldest[to].week, oldest[to + 1].week)
    )
      to++;
    if (to > from)
      runs.push({
        from,
        to,
        key: oldest[from].artist_key,
        text: `${artistName(oldest[to])}, ${from === 0 && oldest.length >= WEEKLY_LIMIT ? 'at least ' : ''}${to - from + 1} weeks in a row`,
      });
    from = to + 1;
  }
  return runs;
}

/** Weeks at the top per artist, most first; ties keep the newest first. */
function artistTallies(weeks: readonly WeeklyFavorite[]) {
  const tallies = new Map<string, { name: string; count: number }>();
  for (const week of weeks) {
    const tally = tallies.get(week.artist_key);
    if (tally) tally.count++;
    else tallies.set(week.artist_key, { name: artistName(week), count: 1 });
  }
  return [...tallies]
    .map(([key, tally]) => ({ key, ...tally }))
    .sort((a, b) => b.count - a.count);
}

/** The song with the most weeks at the top, oldest week first, if it had two. */
function topSong(weeks: readonly WeeklyFavorite[]) {
  const songs = new Map<string, WeeklyFavorite[]>();
  for (const week of weeks)
    songs.set(week.key, [week, ...(songs.get(week.key) ?? [])]);
  const [best] = [...songs.values()].sort((a, b) => b.length - a.length);
  return best && best.length > 1 ? best : null;
}

export function WeeklyFavorites({
  weeks,
  timezone,
  focusHeading = false,
}: {
  weeks: WeeklyFavorite[];
  timezone: string;
  /** Focus the heading on arrival, as when opened from Top lists. */
  focusHeading?: boolean;
}) {
  if (!weeks.length) return null;
  return (
    <WeeksAtNumberOne
      weeks={weeks}
      timezone={timezone}
      focusHeading={focusHeading}
    />
  );
}

function WeeksAtNumberOne({
  weeks,
  timezone,
  focusHeading,
}: {
  weeks: WeeklyFavorite[];
  timezone: string;
  focusHeading: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusHeading) heading.current?.focus();
  }, [focusHeading]);
  const id = useId();
  const flap = useRef<HTMLDivElement>(null);
  // The page's one moment is the board alone: the poster card sits beside it.
  const moment = useMoment('favorites-weekly', flap);
  const [picked, setPicked] = useState(0);
  // Once a week is picked, the board flips each new title in (Flaps enter);
  // the moment plays only on the first arrival.
  const [stepped, setStepped] = useState(false);
  const total = weeks.length;
  // `weeks` is newest first, so index 0 is the latest week.
  const index = Math.min(picked, total - 1);
  const week = weeks[index];
  const label = favoriteWeekLabel(week.week);
  const artist = artistName(week);
  const fact = weekFact(weeks, index);
  const behind = Math.round(
    (Date.parse(`${weeks[0].week}T12:00:00Z`) -
      Date.parse(`${week.week}T12:00:00Z`)) /
      WEEK_MS,
  );
  const oldest = [...weeks].reverse();
  const runs = artistRuns(oldest);
  const tallies = artistTallies(weeks);
  const song = topSong(weeks);
  const pick = (next: number) => {
    if (next === index || next < 0 || next >= total) return;
    setPicked(next);
    setStepped(true);
  };
  return (
    <section className="weeks" aria-labelledby={`${id}-heading`}>
      <div className="weeks-head">
        <h2 ref={heading} id={`${id}-heading`} tabIndex={-1}>
          Weeks at number one
        </h2>
        <p>
          {total === 1
            ? 'Your most-played song in each Monday to Sunday week, for the latest week in this selection.'
            : `Your most-played song in each Monday to Sunday week, for the latest ${total} weeks in this selection.`}
        </p>
      </div>
      <div className="weeks-stage">
        <div ref={flap} className="weeks-flap" data-moment={moment.state}>
          <div className="weeks-flap-meta">
            <span>
              Week of <b>{label}</b>
            </span>
            <span>
              {index === 0
                ? 'Latest week'
                : `${behind} ${weeksWord(behind)} before the latest`}
            </span>
          </div>
          <div className="weeks-board" aria-hidden="true">
            {flapWords(week.title).map((word, i) => (
              <Flaps key={`${week.week}:${i}`} text={word} enter={stepped} />
            ))}
          </div>
          <p className="weeks-flap-artist" aria-hidden="true">
            {artist}
          </p>
          <p className="weeks-flap-fact" aria-hidden="true">
            {fact}
          </p>
          <p className="sr-only" aria-live="polite">
            {`Week of ${label}: ${week.title} by ${artist}. ${fact}`}
          </p>
          <div className="weeks-flap-controls">
            <button
              type="button"
              onClick={() => pick(index + 1)}
              disabled={index === total - 1}
            >
              Earlier week
            </button>
            <button
              type="button"
              onClick={() => pick(index - 1)}
              disabled={index === 0}
            >
              Later week
            </button>
            <MomentReplay moment={moment} className="weeks-flap-replay" />
          </div>
        </div>
        <div className="weeks-card">
          <FavoriteCard
            key={week.week}
            week={week}
            timezone={timezone}
            accent={favoriteAccents[index % favoriteAccents.length]}
          />
        </div>
      </div>
      <div className="weeks-run">
        <h3 id={`${id}-run`}>The run</h3>
        <div
          className="weeks-run-grid"
          role="group"
          aria-labelledby={`${id}-run`}
          data-runs={runs.length ? 'yes' : undefined}
        >
          {runs.map((run) => (
            <div
              key={run.from}
              className="weeks-bracket"
              style={
                {
                  '--c': identityColor(run.key),
                  '--span': `${run.from + 1} / ${run.to + 2}`,
                } as CSSProperties
              }
            >
              {/* Clipped to its weeks' columns, so the full text is a tooltip. */}
              <span title={run.text}>{run.text}</span>
            </div>
          ))}
          {oldest.map((tile, position) => {
            const at = total - 1 - position;
            return (
              <button
                key={tile.week}
                type="button"
                className="weeks-tile"
                aria-pressed={at === index}
                style={
                  {
                    '--c': identityColor(tile.artist_key),
                    '--col': position + 1,
                  } as CSSProperties
                }
                onClick={() => pick(at)}
              >
                <span className="weeks-tile-date">{weekDate(tile.week)}</span>{' '}
                <span className="weeks-tile-title">{tile.title}</span>{' '}
                <span className="weeks-tile-artist">{artistName(tile)}</span>
                {at === 0 && (
                  <>
                    {' '}
                    <span className="weeks-tile-now">Latest</span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      </div>
      <div className="weeks-tallies">
        <div>
          <h3 id={`${id}-tallies`}>Weeks at the top, by artist</h3>
          <ul className="weeks-tally-list" aria-labelledby={`${id}-tallies`}>
            {tallies.map((tally) => (
              <li
                key={tally.key}
                className="weeks-tally"
                style={
                  {
                    '--c': identityColor(tally.key),
                    '--w': `${(tally.count / total) * 100}%`,
                  } as CSSProperties
                }
              >
                <span className="weeks-tally-name">{tally.name}</span>
                <span className="weeks-tally-count">
                  <b>{tally.count}</b> of {total} {weeksWord(total)}
                </span>
                <span className="weeks-tally-bar" aria-hidden="true">
                  <i />
                </span>
              </li>
            ))}
          </ul>
        </div>
        {total > 1 && (
          <div className="weeks-song">
            {song ? (
              <>
                <p className="weeks-song-small">
                  Most weeks at the top for one song
                </p>
                <p className="weeks-song-big">{`${song[0].title}, ${song.length} weeks`}</p>
                <p className="weeks-song-small">
                  {`${artistName(song[0])}, weeks of ${dateList.format(song.map((w) => weekDate(w.week)))}${song.some((w, i) => i > 0 && consecutive(song[i - 1].week, w.week)) ? '' : ', never two in a row'}.`}
                </p>
              </>
            ) : (
              <p className="weeks-song-small">
                {`No song held the top spot twice in these ${total} weeks.`}
              </p>
            )}
          </div>
        )}
      </div>
      <p className="weeks-note">
        {`Ranked by recorded events in each Monday to Sunday week in ${timezone} time, using your current filters. Weeks without records are left out. On the card, dashed days fall outside the selected period and zero means no recorded events. Your archive may have gaps.`}
      </p>
    </section>
  );
}

export function FavoriteCard({
  week,
  timezone,
  accent,
}: {
  week: WeeklyFavorite;
  timezone: string;
  accent: string;
}) {
  const id = useId();
  const svg = useRef<SVGSVGElement>(null);
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const image = week.image && week.image !== failedImage ? week.image : null;
  const titleSize =
    [48, 42, 36, 32].find(
      (size) =>
        !posterLines(week.title, 600 / size)
          .at(-1)
          ?.endsWith('…'),
    ) ?? 32;
  const title = posterLines(week.title, 600 / titleSize);
  const countLabel = week.count.toLocaleString('en');
  const countSize = Math.min(66, 200 / (countLabel.length * 0.6));
  const artist = posterLines(week.artist || 'Unknown artist', 22, 1);
  const peak = Math.max(1, ...week.daily.map((day) => day.count));
  const partial = week.daily.some((day) => !day.in_period);
  const tied = week.tied_tracks > 1;
  const weekLabel = favoriteWeekLabel(week.week);
  async function save() {
    if (!svg.current || saving) return;
    setSaving(true);
    setMessage('');
    try {
      const blob = await favoritePng(svg.current);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `music-stats-week-${week.week}.png`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('Card saved. Ready for your next post.');
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'The card could not be saved. Please try again.',
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <article
      className="weekly-poster-card"
      aria-label={`${week.title} · week of ${week.week}`}
    >
      <svg
        ref={svg}
        className="weekly-poster"
        viewBox="0 0 720 900"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-description`}
        fontFamily="Arial, Helvetica, sans-serif"
      >
        <title id={`${id}-title`}>
          {week.title} by {week.artist} — weekly favorite, {weekLabel}
        </title>
        <desc id={`${id}-description`}>
          {`${week.count} recorded events. ${tied ? `Tied for first with ${week.tied_tracks - 1} other tracks. ` : ''}${partial ? 'Partial week. ' : ''}Daily events in ${timezone}: ${week.daily.map((day) => `${day.date}: ${day.in_period ? day.count : 'outside selected period'}`).join('; ')}.`}
        </desc>
        <defs>
          <linearGradient id={`${id}-background`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#292635" />
            <stop offset="1" stopColor="#13151c" />
          </linearGradient>
          <linearGradient id={`${id}-sleeve`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={accent} />
            <stop offset="1" stopColor="#696080" />
          </linearGradient>
        </defs>
        <rect width="720" height="900" fill={`url(#${id}-background)`} />
        <path d="M0 110H720 M480 110V538" stroke="#ffffff" strokeOpacity=".1" />
        <text
          x="44"
          y="52"
          fill={accent}
          fontSize="22"
          fontWeight="800"
          letterSpacing="3"
        >
          ON REPEAT
        </text>
        <text x="44" y="83" fill="#c2becb" fontSize="17">
          {weekLabel}
        </text>
        <text
          x="676"
          y="53"
          fill="#f7f4fc"
          fontSize="15"
          textAnchor="end"
          letterSpacing="2"
        >
          MY WEEKLY FAVORITE
        </text>
        <g opacity=".24" fill="none" stroke={accent}>
          {[150, 130, 110, 90, 70, 50].map((r) => (
            <circle key={r} cx="444" cy="330" r={r} />
          ))}
        </g>
        <rect
          x="54"
          y="140"
          width="416"
          height="416"
          fill="#000"
          opacity=".24"
        />
        <rect
          x="44"
          y="130"
          width="416"
          height="416"
          fill={`url(#${id}-sleeve)`}
        />
        <g fill="none" stroke="#24212f">
          <circle cx="252" cy="338" r="152" strokeWidth="2" />
          <circle cx="252" cy="338" r="137" strokeWidth="1" />
          <circle cx="252" cy="338" r="117" strokeWidth="1" />
          <circle cx="252" cy="338" r="53" strokeWidth="32" />
          <circle cx="252" cy="338" r="6" fill="#24212f" />
        </g>
        {!image && (
          <text
            x="252"
            y="515"
            textAnchor="middle"
            fill="#24212f"
            fontSize="14"
            letterSpacing="3"
          >
            A RECORD WORTH REPEATING
          </text>
        )}
        {image && (
          <image
            href={image}
            x="44"
            y="130"
            width="416"
            height="416"
            preserveAspectRatio="xMidYMid meet"
            onError={() => setFailedImage(image)}
          />
        )}
        <text
          x="501"
          y="187"
          fill="#f7f4fc"
          fontSize="22"
          fontWeight="700"
          letterSpacing="2"
        >
          MY TOP
        </text>
        <text
          x="501"
          y="219"
          fill="#f7f4fc"
          fontSize="22"
          fontWeight="700"
          letterSpacing="2"
        >
          {week.music ? 'TRACK' : 'PICK'}
        </text>
        <text
          x="493"
          y="350"
          fill={accent}
          fontSize="112"
          fontWeight="900"
          letterSpacing="-8"
        >
          #1
        </text>
        <text x="501" y="384" fill={accent} fontSize="15" letterSpacing="1.5">
          {tied ? 'JOINT FAVORITE' : 'IN MY ROTATION'}
        </text>
        <path
          d="M511 451L521 475L547 477L527 494L533 519L511 505L489 519L495 494L475 477L501 475Z"
          fill={accent}
          transform="translate(21 -4)"
        />
        <text
          x="44"
          y="598"
          fill="#fffaf5"
          fontSize={titleSize}
          fontWeight="800"
          letterSpacing="-1.5"
        >
          {title.map((line, i) => (
            <tspan key={i} x="44" dy={i ? 53 : 0}>
              {line}
            </tspan>
          ))}
        </text>
        <text x="46" y="690" fill={accent} fontSize="28" fontWeight="600">
          {artist[0]}
        </text>
        <rect x="0" y="724" width="720" height="176" fill={accent} />
        <text
          x="42"
          y="806"
          fill="#201d2b"
          fontSize={countSize}
          fontWeight="900"
          letterSpacing="-3"
        >
          {countLabel}
        </text>
        <text x="46" y="833" fill="#393242" fontSize="17">
          recorded events
        </text>
        <path d="M261 750V842" stroke="#201d2b" strokeOpacity=".18" />
        <text
          x="292"
          y="751"
          fill="#393242"
          fontSize="13"
          fontWeight="700"
          letterSpacing="1.5"
        >
          THIS TRACK, ALL WEEK
        </text>
        {week.daily.map((day, i) => {
          const height = (day.count / peak) * 51;
          const x = 298 + i * 55;
          return (
            <g key={day.date}>
              <title>{`${day.date}: ${day.in_period ? `${day.count} recorded events` : 'outside selected period'}`}</title>
              {!day.in_period ? (
                <path
                  d={`M${x} 811H${x + 31}`}
                  stroke="#201d2b"
                  strokeOpacity=".4"
                  strokeWidth="2"
                  strokeDasharray="4 4"
                />
              ) : (
                <rect
                  x={x}
                  y={812 - Math.max(3, height)}
                  width="31"
                  height={Math.max(3, height)}
                  rx="4"
                  fill="#201d2b"
                  fillOpacity={
                    day.count ? (day.count === peak ? 1 : 0.55) : 0.17
                  }
                />
              )}
              <text
                x={x + 15.5}
                y="835"
                textAnchor="middle"
                fill="#393242"
                fontSize="14"
              >
                {weekdays[i]}
              </text>
            </g>
          );
        })}
        <path d="M44 856H676" stroke="#201d2b" strokeOpacity=".18" />
        <text
          x="44"
          y="880"
          fill="#393242"
          fontSize="13"
          fontWeight="700"
          letterSpacing="1"
        >
          MUSIC STATS
        </text>
        <text x="676" y="880" fill="#393242" fontSize="12" textAnchor="end">
          {[
            partial ? 'PARTIAL WEEK' : 'FROM MY LISTENING ARCHIVE',
            tied ? `${week.tied_tracks} TRACKS TIED` : '',
            timezone,
          ]
            .filter(Boolean)
            .join(' · ')}
        </text>
      </svg>
      <div className="weekly-poster-actions">
        <div>
          <span>{weekLabel}</span>
          <small>Portrait PNG · 1080 × 1350</small>
        </div>
        <button
          onClick={save}
          disabled={saving}
          aria-label={`Save card for ${week.title}, week of ${week.week}`}
        >
          {saving ? (
            <LoaderCircle size={16} className="weekly-saving" />
          ) : (
            <Download size={16} />
          )}
          {saving ? 'Saving…' : 'Save card'}
        </button>
        {week.spotify_url && (
          <a
            href={week.spotify_url}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open ${week.title} on Spotify`}
            title="Open on Spotify"
          >
            <ArrowUpRight size={19} />
          </a>
        )}
      </div>
      <p className="weekly-export-status" role="status">
        {message}
      </p>
    </article>
  );
}
