import { useId, useState } from 'react';
import type { HomeMonth } from '../../shared/home-timeline';
import type { StoryMedia } from '../../shared/listening-stories';
import { number } from '../../api';
import { CARD_PALETTES, type CardPalette } from '../card-export';
import {
  PosterChromeDefs,
  PosterFooterBackdrop,
  PosterFooterBar,
  PosterRecordSleeve,
  SaveSpinner,
  fitPosterLines,
} from '../share-poster-chrome';
import { useCardDownload } from '../useCardDownload';
import { posterLines } from '../weekly-favorites';
import { monthName } from './format';
import { cardEvidence, cardMeasured } from './month-card';
import '../on-repeat.css';
import '../weekly-favorites.css';
import './month-card.css';

const names = Object.keys(CARD_PALETTES) as CardPalette[];
const ink = '#201d2b';
const soft = '#393242';
const pale = '#f7f4fc';
const quiet = '#c2becb';

const share = (value: number) => (value * 100).toFixed(1) + '%';
const listens = (n: number) => `${number(n)} ${n === 1 ? 'listen' : 'listens'}`;
const rank = (rows: { events: number }[], events: number) =>
  1 + rows.filter((row) => row.events > events).length;
const one = (text: string, units: number) => posterLines(text, units, 1)[0];

const failure = (error: unknown) =>
  error instanceof Error && error.name === 'Error'
    ? error.message
    : 'This browser could not export the card. Try another browser.';

export function MonthCard({
  month,
  media,
  timezone,
}: {
  month: HomeMonth;
  media: Record<string, StoryMedia>;
  timezone: string;
}) {
  const id = useId();
  const [color, setColor] = useState<CardPalette>(
    names[(Number(month.month.slice(5)) - 1) % names.length],
  );
  const { svg, saving, message, error, save } = useCardDownload(
    `music-stats-month-${month.month}.png`,
    'Card saved. Ready to share.',
    { width: 1080, height: 1350 },
    {
      fallbackOnImageError: true,
      fallbackMessage:
        'Card saved with the record sleeve: the artwork could not be downloaded.',
      formatError: failure,
    },
  );
  const accent = CARD_PALETTES[color];
  const name = monthName(month.month);
  const lead = month.leaders[0];
  const tied = !!lead && month.leaders[1]?.events === lead.events;
  const source = lead ? media['artist:' + lead.key]?.image : null;
  const next = month.leaders.slice(1, 5);
  const songs = month.songs.slice(0, 4);
  const evidence = cardEvidence(month);
  const measured = cardMeasured(month);
  const leadName = lead?.name || 'Unknown artist';
  const { size: nameSize, lines: leadLines } = fitPosterLines(
    leadName,
    300,
    [40, 34, 28],
  );
  const total = number(month.events);
  const totalSize = Math.min(60, 190 / (total.length * 0.6));
  const measuredSize = Math.min(44, 215 / (measured.value.length * 0.6));
  const description = [
    lead
      ? `${tied ? 'Joint leading artist' : 'Leading artist'}: ${lead.name}, ${share(lead.share)} — ${number(lead.events)} of ${total} counted listens.`
      : 'No artist names recorded in this month.',
    next.length
      ? `Next: ${next.map((item) => `${item.name} ${share(item.share)}`).join(', ')}.`
      : '',
    songs.length
      ? `Top songs: ${songs.map((item) => `${item.name} by ${item.artist || 'Unknown artist'}, ${listens(item.events)}`).join('; ')}.`
      : 'No song names recorded in this month.',
    `${total} counted listens on ${number(month.active_days)} active days.`,
    `Measured time: ${measured.value} (${measured.note}).`,
    evidence?.note ?? '',
    `Months are calendar months in ${timezone}.`,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <section className="month-card" aria-label={`Share card for ${name}`}>
      <svg
        ref={svg}
        className="repeat-poster month-card-poster"
        viewBox="0 0 720 900"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-description`}
        fontFamily="Arial, Helvetica, sans-serif"
      >
        <title id={`${id}-title`}>{name} — my month in music</title>
        <desc id={`${id}-description`}>{description}</desc>
        <PosterChromeDefs id={id} accent={accent} />
        <path d="M0 122H720" stroke="#ffffff" strokeOpacity=".1" />
        <text
          x="44"
          y="52"
          fill={accent}
          fontSize="22"
          fontWeight="800"
          letterSpacing="3"
        >
          MY MONTH IN MUSIC
        </text>
        <text
          x="44"
          y="98"
          fill={pale}
          fontSize="40"
          fontWeight="800"
          letterSpacing="-1"
        >
          {name}
        </text>
        {evidence && (
          <g>
            <rect
              x="486"
              y="30"
              width="190"
              height="34"
              rx="17"
              fill="none"
              stroke={accent}
              strokeWidth="1.5"
              strokeDasharray={month.partial ? '6 5' : undefined}
              strokeOpacity={month.partial ? 1 : 0.55}
            />
            <text
              x="581"
              y="53"
              fill={pale}
              fontSize="15"
              textAnchor="middle"
              letterSpacing="2"
            >
              {evidence.flag}
            </text>
          </g>
        )}
        <g opacity=".2" fill="none" stroke={accent}>
          {[130, 112, 94, 76, 58].map((r) => (
            <circle key={r} cx="344" cy="294" r={r} />
          ))}
        </g>
        <PosterRecordSleeve id={id} x={44} y={144} size={300} src={source} />
        <text x="376" y="176" fill={accent} fontSize="15" letterSpacing="2">
          {tied ? 'JOINT LEADING ARTIST' : 'LEADING ARTIST'}
        </text>
        <text
          x="376"
          y="222"
          fill="#fffaf5"
          fontSize={nameSize}
          fontWeight="800"
          letterSpacing="-1"
        >
          {leadLines.map((line, index) => (
            <tspan key={index} x="376" dy={index ? nameSize * 1.15 : 0}>
              {line}
            </tspan>
          ))}
        </text>
        {lead ? (
          <>
            <text
              x="372"
              y="382"
              fill={accent}
              fontSize="76"
              fontWeight="900"
              letterSpacing="-4"
            >
              {share(lead.share)}
            </text>
            <text x="376" y="414" fill={quiet} fontSize="17">
              {number(lead.events)} of {total} counted listens
            </text>
          </>
        ) : (
          <text x="376" y="382" fill={quiet} fontSize="17">
            No artist names recorded
          </text>
        )}
        {evidence && (
          <text x="44" y="482" fill={quiet} fontSize="15">
            {evidence.note}
          </text>
        )}
        <text
          x="44"
          y="522"
          fill={accent}
          fontSize="13"
          fontWeight="700"
          letterSpacing="1.5"
        >
          NEXT LEADERS
        </text>
        <text x="340" y="522" fill={quiet} fontSize="11" textAnchor="end">
          % OF LISTENS
        </text>
        {next.length ? (
          next.map((item, index) => (
            <g key={item.key}>
              <text
                x="44"
                y={558 + index * 42}
                fill={accent}
                fontSize="15"
                fontWeight="700"
              >
                {String(rank(month.leaders, item.events)).padStart(2, '0')}
              </text>
              <text x="80" y={558 + index * 42} fill={pale} fontSize="18">
                {one(item.name, 10.5)}
              </text>
              <text
                x="340"
                y={558 + index * 42}
                fill={quiet}
                fontSize="15"
                textAnchor="end"
              >
                {share(item.share)}
              </text>
            </g>
          ))
        ) : (
          <text x="44" y="558" fill={quiet} fontSize="15">
            No other artists recorded
          </text>
        )}
        <text
          x="376"
          y="522"
          fill={accent}
          fontSize="13"
          fontWeight="700"
          letterSpacing="1.5"
        >
          TOP SONGS
        </text>
        <text x="676" y="522" fill={quiet} fontSize="11" textAnchor="end">
          LISTENS
        </text>
        {songs.length ? (
          songs.map((item, index) => (
            <g key={item.key}>
              <text x="376" y={556 + index * 42} fill={pale} fontSize="18">
                {one(item.name, 13.5)}
              </text>
              <text x="376" y={573 + index * 42} fill={quiet} fontSize="13">
                {one(item.artist || 'Unknown artist', 19)}
              </text>
              <text
                x="676"
                y={558 + index * 42}
                fill={quiet}
                fontSize="15"
                textAnchor="end"
              >
                {number(item.events)}
              </text>
            </g>
          ))
        ) : (
          <text x="376" y="558" fill={quiet} fontSize="15">
            No song names recorded
          </text>
        )}
        <PosterFooterBackdrop accent={accent} />
        <text
          x="42"
          y="802"
          fill={ink}
          fontSize={totalSize}
          fontWeight="900"
          letterSpacing="-2"
        >
          {total}
        </text>
        <text x="46" y="830" fill={soft} fontSize="17">
          counted {month.events === 1 ? 'listen' : 'listens'}
        </text>
        <path d="M246 750V838 M520 750V838" stroke={ink} strokeOpacity=".18" />
        <text
          x="272"
          y="757"
          fill={soft}
          fontSize="13"
          fontWeight="700"
          letterSpacing="1.5"
        >
          MEASURED TIME
        </text>
        <text
          x="272"
          y="802"
          fill={ink}
          fontSize={measuredSize}
          fontWeight="900"
          letterSpacing="-1"
        >
          {measured.value}
        </text>
        <text x="272" y="830" fill={soft} fontSize="14">
          {measured.note}
        </text>
        <text
          x="546"
          y="757"
          fill={soft}
          fontSize="13"
          fontWeight="700"
          letterSpacing="1.5"
        >
          ACTIVE DAYS
        </text>
        <text
          x="546"
          y="802"
          fill={ink}
          fontSize="44"
          fontWeight="900"
          letterSpacing="-1"
        >
          {number(month.active_days)}
        </text>
        <PosterFooterBar
          attribution={`FROM MY LISTENING ARCHIVE · ${one(timezone, 22)}`}
        />
      </svg>
      <div className="repeat-actions month-card-actions">
        <label>
          Palette
          <select
            aria-label={`${name} card palette`}
            value={color}
            onChange={(event) => setColor(event.target.value as CardPalette)}
          >
            {names.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </label>
        <small>Portrait PNG · 1080 × 1350</small>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          aria-label={`Download the ${name} card as a PNG`}
        >
          <SaveSpinner saving={saving} label="Download PNG" />
        </button>
      </div>
      <p className="weekly-export-status" role="status">
        {message}
      </p>
      {error && (
        <p className="month-card-error error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
