import { useId, useRef, useState } from 'react';
import { ArrowUpRight, Download, LoaderCircle, Sparkles } from 'lucide-react';
import type { WeeklyFavorite } from '../shared/types';
import {
  favoritePng,
  favoriteWeekLabel,
  posterLines,
} from './weekly-favorites';
import './weekly-favorites.css';

const accents = ['#d4bdff', '#d8f577', '#ffbd97', '#a9dce9'];
const weekdays = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export function WeeklyFavorites({
  weeks,
  timezone,
}: {
  weeks: WeeklyFavorite[];
  timezone: string;
}) {
  if (!weeks.length) return null;
  return (
    <section
      className="weekly-favorites"
      aria-labelledby="weekly-favorites-heading"
    >
      <div className="weekly-favorites-heading">
        <div>
          <span className="eyebrow">GOOD MUSIC DESERVES THE SPOTLIGHT</span>
          <h3 id="weekly-favorites-heading">Your week. Their soundtrack.</h3>
          <p>
            The tracks you kept coming back to. Save a card and give your
            favorite a little love.
          </p>
        </div>
        <span className="weekly-share-note">
          <Sparkles size={15} /> Made to share
        </span>
      </div>
      <div className="weekly-poster-grid">
        {weeks.map((week, index) => (
          <FavoriteCard
            key={`${week.week}:${week.key}`}
            week={week}
            timezone={timezone}
            accent={accents[index % accents.length]}
          />
        ))}
      </div>
      <p className="weekly-favorites-note">
        Ranked by recorded events in each Monday–Sunday week, using your current
        filters. Dashed days fall outside the selected period; zero means no
        recorded events. Your archive may have gaps.
      </p>
    </section>
  );
}

function FavoriteCard({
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
      anchor.download = `spoty-stats-week-${week.week}.png`;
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
          SPOTY STATS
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
