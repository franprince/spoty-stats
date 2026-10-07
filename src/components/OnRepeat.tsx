import { useId, useRef, useState, type ReactNode } from 'react';
import { Download, LoaderCircle } from 'lucide-react';
import type { DashboardReport, Ranking } from '../shared/types';
import { number } from '../api';
import { Artwork } from './Artwork';
import { SoundtrackStudio } from './SoundtrackStudio';
import { favoritePng, posterLines } from './weekly-favorites';
import './on-repeat.css';

const palettes = {
  Lavender: '#d4bdff',
  Lime: '#d8f577',
  Peach: '#ffbd97',
  'Sky blue': '#a9dce9',
};
type Palette = keyof typeof palettes;
type Collection = {
  label: string;
  singular: string;
  items: Ranking[];
  palette: Palette;
};

export function OnRepeat({ report }: { report: DashboardReport }) {
  const [layout, setLayout] = useState<'cards' | 'trio'>('cards');
  const collections: Collection[] = [
    {
      label: 'Artists',
      singular: 'artist',
      items: report.artists,
      palette: 'Lime',
    },
    {
      label: report.filters.content === 'music' ? 'Songs' : 'Tracks',
      singular: report.filters.content === 'music' ? 'song' : 'track',
      items: report.tracks,
      palette: 'Lavender',
    },
    {
      label: 'Albums',
      singular: 'album',
      items: report.albums,
      palette: 'Peach',
    },
  ];
  // Report periods are local calendar dates. Never convert them through the
  // browser timezone or label all-history totals as a single week.
  const period =
    report.period.from && report.period.to
      ? `${report.period.from} — ${report.period.to}`
      : report.period.from
        ? `Since ${report.period.from}`
        : report.period.to
          ? `Through ${report.period.to}`
          : 'All recorded history';
  return (
    <div className="on-repeat-page">
      <section aria-labelledby="repeat-heading">
        <div className="section-heading">
          <div>
            <span className="eyebrow">YOUR MUSIC, COLLECTED</span>
            <h2 id="repeat-heading">On repeat.</h2>
            <p>
              {period} · {report.filters.timezone}
            </p>
          </div>
          <div className="segmented" aria-label="Recap layout">
            <button
              aria-pressed={layout === 'cards'}
              className={layout === 'cards' ? 'selected' : ''}
              onClick={() => setLayout('cards')}
            >
              Separate cards
            </button>
            <button
              aria-pressed={layout === 'trio'}
              className={layout === 'trio' ? 'selected' : ''}
              onClick={() => setLayout('trio')}
            >
              Trio
            </button>
          </div>
        </div>
        {layout === 'cards' ? (
          <div className="repeat-card-grid">
            {collections.map((collection) => (
              <RankingCard
                key={collection.label}
                collection={collection}
                period={period}
              />
            ))}
          </div>
        ) : (
          <TrioCard collections={collections} period={period} />
        )}
        <p className="repeat-note">
          Ranked by recorded events, then measured listening time, using your
          current filters. Album rankings cover only events that identify an
          album. Your archive may have gaps.
        </p>
      </section>
      <SoundtrackStudio
        timezone={report.filters.timezone}
        revision={report.coverage.revision}
      />
    </div>
  );
}

function ExportCard({
  label,
  period,
  palette,
  dimensions,
  description,
  mobileContent,
  children,
}: {
  label: string;
  period: string;
  palette: Palette;
  dimensions: { width: number; height: number };
  description: string;
  mobileContent?: ReactNode;
  children: (accent: string, id: string) => ReactNode;
}) {
  const id = useId();
  const svg = useRef<SVGSVGElement>(null);
  const [color, setColor] = useState(palette);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  async function save() {
    if (!svg.current || saving) return;
    setSaving(true);
    setMessage('');
    try {
      const blob = await favoritePng(svg.current, {
        width: 1080,
        height: Math.round((1080 * dimensions.height) / dimensions.width),
      });
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = `music-stats-${label.toLowerCase().replaceAll(' ', '-')}.png`;
        link.click();
        setMessage('Saved. Ready to share.');
      } finally {
        URL.revokeObjectURL(url);
      }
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
    <article className="repeat-card" aria-label={`${label} recap`}>
      <svg
        ref={svg}
        className="repeat-poster"
        viewBox={`0 0 ${dimensions.width} ${dimensions.height}`}
        role="img"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-description`}
        fontFamily="Arial, Helvetica, sans-serif"
      >
        <title id={`${id}-title`}>
          {label} · {period}
        </title>
        <desc id={`${id}-description`}>{description}</desc>
        <rect
          width={dimensions.width}
          height={dimensions.height}
          fill="#1e1d26"
        />
        {children(palettes[color], id)}
      </svg>
      {mobileContent}
      <div className="repeat-actions">
        <label>
          Palette
          <select
            aria-label={`${label} palette`}
            value={color}
            onChange={(event) => setColor(event.target.value as Palette)}
          >
            {Object.keys(palettes).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <button onClick={() => void save()} disabled={saving}>
          {saving ? (
            <LoaderCircle size={15} className="weekly-saving" />
          ) : (
            <Download size={15} />
          )}
          {saving ? 'Saving…' : `Save ${label.toLowerCase()}`}
        </button>
      </div>
      <p className="weekly-export-status" role="status">
        {message}
      </p>
    </article>
  );
}

function Sleeve({
  item,
  accent,
  x,
  y,
  size,
}: {
  item?: Ranking;
  accent: string;
  x: number;
  y: number;
  size: number;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const image =
    item?.catalog?.overrides?.image === null
      ? null
      : item?.catalog?.image || item?.album_artwork?.image;
  return (
    <g>
      <rect x={x} y={y} width={size} height={size} fill={accent} />
      <g fill="none" stroke="#24212f" opacity=".6">
        {[0.38, 0.32, 0.26, 0.12].map((radius) => (
          <circle
            key={radius}
            cx={x + size / 2}
            cy={y + size / 2}
            r={size * radius}
          />
        ))}
      </g>
      {image && image !== failed && (
        <image
          href={image}
          x={x}
          y={y}
          width={size}
          height={size}
          preserveAspectRatio="xMidYMid meet"
          onError={() => setFailed(image)}
        />
      )}
    </g>
  );
}

function Lines({
  text,
  x,
  y,
  size,
  width,
  fill = '#f6f2ff',
  maximum = 2,
}: {
  text: string;
  x: number;
  y: number;
  size: number;
  width: number;
  fill?: string;
  maximum?: number;
}) {
  return (
    <text x={x} y={y} fill={fill} fontSize={size}>
      {posterLines(text, width / size, maximum).map((line, index) => (
        <tspan key={index} x={x} dy={index ? size * 1.2 : 0}>
          {line}
        </tspan>
      ))}
    </text>
  );
}

function RankingCard({
  collection,
  period,
}: {
  collection: Collection;
  period: string;
}) {
  const winner = collection.items[0];
  return (
    <ExportCard
      label={collection.label}
      period={period}
      palette={collection.palette}
      dimensions={{ width: 720, height: 900 }}
      description={rankingDescription(collection)}
    >
      {(accent) => (
        <>
          <text
            x="44"
            y="50"
            fill={accent}
            fontSize="22"
            letterSpacing="3"
            fontWeight="700"
          >
            ON REPEAT
          </text>
          <text
            x="676"
            y="50"
            textAnchor="end"
            fill={accent}
            fontSize="18"
            letterSpacing="2"
          >
            TOP {collection.label.toUpperCase()}
          </text>
          <Lines
            text={period}
            x={44}
            y={83}
            size={17}
            width={632}
            maximum={1}
            fill="#c2becb"
          />
          <path d="M0 104H720" stroke="#393640" />
          <Sleeve item={winner} accent={accent} x={44} y={130} size={340} />
          <text x="427" y="186" fill="#f6f2ff" fontSize="20" letterSpacing="2">
            MY TOP
          </text>
          <text x="427" y="218" fill="#f6f2ff" fontSize="20" letterSpacing="2">
            {collection.singular.toUpperCase()}
          </text>
          <text x="417" y="352" fill={accent} fontSize="110" fontWeight="700">
            {winner ? '#1' : '—'}
          </text>
          <text x="427" y="396" fill={accent} fontSize="17">
            IN MY ROTATION
          </text>
          <Lines
            text={
              winner?.name || `No ${collection.label.toLowerCase()} recorded`
            }
            x={44}
            y={524}
            size={38}
            width={632}
          />
          <Lines
            text={
              winner
                ? collection.singular === 'artist'
                  ? `${number(winner.count)} recorded events`
                  : winner.artist
                : collection.singular === 'album'
                  ? 'Album metadata is missing in this selection.'
                  : 'No entries in this selection.'
            }
            x={44}
            y={615}
            size={24}
            width={632}
            fill={accent}
            maximum={1}
          />
          <path d="M44 643H676" stroke="#51495f" />
          {collection.items.slice(0, 3).map((item, index) => (
            <g key={item.key}>
              <title>{`${index + 1}. ${item.name}${collection.singular !== 'artist' ? ` by ${item.artist}` : ''} · ${item.count} recorded events`}</title>
              <text x="44" y={684 + index * 53} fill={accent} fontSize="19">
                {String(index + 1).padStart(2, '0')}
              </text>
              <Lines
                text={item.name}
                x={96}
                y={684 + index * 53}
                size={23}
                width={420}
                maximum={1}
              />
              <text
                x="676"
                y={684 + index * 53}
                textAnchor="end"
                fill="#c2becb"
                fontSize="22"
              >
                {number(item.count)}
              </text>
            </g>
          ))}
          <rect x="0" y="823" width="720" height="77" fill={accent} />
          <text
            x="44"
            y="869"
            fill="#25212d"
            fontSize="16"
            fontWeight="700"
            letterSpacing="2"
          >
            MUSIC STATS
          </text>
          <text x="676" y="869" textAnchor="end" fill="#25212d" fontSize="15">
            RANKED BY RECORDED EVENTS
          </text>
        </>
      )}
    </ExportCard>
  );
}

function TrioCard({
  collections,
  period,
}: {
  collections: Collection[];
  period: string;
}) {
  return (
    <ExportCard
      label="Trio"
      period={period}
      palette="Sky blue"
      dimensions={{ width: 1080, height: 840 }}
      description={collections.map(rankingDescription).join(' ')}
      mobileContent={
        <div className="repeat-trio-details">
          {collections.map((collection) => (
            <section
              key={collection.label}
              aria-label={`Top ${collection.label.toLowerCase()}`}
            >
              <h3>{collection.label}</h3>
              {collection.items.length ? (
                <ol>
                  {collection.items.slice(0, 3).map((item) => (
                    <li key={item.key}>
                      <Artwork
                        item={item.catalog}
                        fallbackImage={item.album_artwork?.image}
                        name={item.name}
                        artist={collection.singular === 'artist'}
                        linked={false}
                      />
                      <div>
                        <strong>{item.name}</strong>
                        {collection.singular !== 'artist' && (
                          <span>{item.artist}</span>
                        )}
                        <small>{number(item.count)} recorded events</small>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p>
                  No {collection.label.toLowerCase()} recorded in this
                  selection.
                </p>
              )}
            </section>
          ))}
        </div>
      }
    >
      {(accent) => (
        <>
          <text x="44" y="50" fill={accent} fontSize="20" letterSpacing="3">
            MUSIC STATS / ON REPEAT
          </text>
          <path d="M0 76H1080" stroke="#393640" />
          <text x="44" y="140" fill="#f6f2ff" fontSize="56" letterSpacing="-2">
            Your listening trio.
          </text>
          <Lines
            text={period}
            x={44}
            y={177}
            size={20}
            width={990}
            fill="#c2becb"
            maximum={1}
          />
          {collections.map((collection, index) => {
            const x = 44 + index * 340;
            const color = palettes[collection.palette];
            const winner = collection.items[0];
            return (
              <g key={collection.label}>
                <text
                  x={x}
                  y="223"
                  fill={color}
                  fontSize="17"
                  letterSpacing="2"
                >
                  TOP {collection.label.toUpperCase()}
                </text>
                <Sleeve item={winner} accent={color} x={x} y={245} size={312} />
                <Lines
                  text={
                    winner?.name ||
                    `No ${collection.label.toLowerCase()} recorded`
                  }
                  x={x}
                  y={598}
                  size={26}
                  width={312}
                />
                <Lines
                  text={
                    winner
                      ? collection.singular === 'artist'
                        ? `${number(winner.count)} recorded events`
                        : winner.artist
                      : 'No entries in this selection'
                  }
                  x={x}
                  y={668}
                  size={18}
                  width={312}
                  fill={color}
                  maximum={1}
                />
                {collection.items.slice(1, 3).map((item, row) => (
                  <g key={item.key}>
                    <title>{`${row + 2}. ${item.name} · ${item.count} recorded events`}</title>
                    <text x={x} y={707 + row * 32} fill={color} fontSize="17">
                      0{row + 2}
                    </text>
                    <Lines
                      text={item.name}
                      x={x + 37}
                      y={707 + row * 32}
                      size={18}
                      width={275}
                      maximum={1}
                    />
                  </g>
                ))}
              </g>
            );
          })}
          <rect x="0" y="780" width="1080" height="60" fill={accent} />
          <text x="44" y="817" fill="#25212d" fontSize="16" letterSpacing="2">
            YOUR MUSIC, IN GOOD COMPANY.
          </text>
          <text x="1036" y="817" textAnchor="end" fill="#25212d" fontSize="15">
            RANKED BY RECORDED EVENTS
          </text>
        </>
      )}
    </ExportCard>
  );
}

function rankingDescription(collection: Collection) {
  return `${collection.label}: ${
    collection.items.length
      ? collection.items
          .slice(0, 3)
          .map(
            (item, index) =>
              `${index + 1}. ${item.name}${collection.singular !== 'artist' ? ` by ${item.artist}` : ''}, ${item.count} recorded events`,
          )
          .join('; ')
      : 'No entries in this selection'
  }.`;
}
