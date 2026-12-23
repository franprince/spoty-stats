import '@fontsource-variable/bricolage-grotesque/standard.css';
import { identityIndex } from '../components/motion/identityColor';
import { createFormatterCache } from '../shared/intl-cache';
import type { SoundtrackTheme, SoundtrackData } from '../shared/soundtrack';
import { RaceBar, RaceEmblem } from './RaceArt';
import { raceFrame } from './race';
import { videoText } from './text';

const raceValueFormat = createFormatterCache((key: string) => {
  const sep = key.lastIndexOf(':');
  const locale = key.slice(0, sep);
  const digits = Number(key.slice(sep + 1));
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
});

// Embedded colors keep the standalone renderer independent of the page theme.
const palettes = {
  mixtape: [
    '#f6c82e',
    '#b79bff',
    '#ff6a4d',
    '#6aa9ff',
    '#ff9838',
    '#ff8fc2',
    '#5fd6a2',
    '#d9e04a',
  ],
  'phase-shift': [
    '#efb900',
    '#7144f3',
    '#ff4827',
    '#2661ea',
    '#ff8d14',
    '#f94594',
    '#00966f',
    '#a3b500',
  ],
  'night-drive': [
    '#ffe053',
    '#bc8aff',
    '#ff507e',
    '#46dfff',
    '#ffa337',
    '#ff77de',
    '#46ffc0',
    '#e4ff52',
  ],
};

function Label({
  x,
  y,
  width,
  size,
  text,
  color,
}: {
  x: number;
  y: number;
  width: number;
  size: number;
  text: string;
  color: string;
}) {
  const fontSize = Math.max(
    Math.min(size, 36),
    Math.min(size, width / (Array.from(text).length * 0.53 || 1)),
  );
  return (
    <foreignObject x={x} y={y - size * 0.68} width={width} height={size * 1.36}>
      <div
        style={{
          fontSize,
          color,
          lineHeight: `${size * 1.36}px`,
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
          overflow: 'hidden',
        }}
      >
        {text}
      </div>
    </foreignObject>
  );
}

export function ArtistRace({
  data,
  frame,
  theme,
}: {
  data: SoundtrackData;
  frame: number;
  theme: SoundtrackTheme;
}) {
  const { options } = data;
  const { lanes, artists, leader, step, progress, finished, takeover } =
    raceFrame(data, frame);
  const paper = theme === 'phase-shift',
    night = theme === 'night-drive';
  const bg = paper ? '#f4f0e7' : night ? '#0c0b24' : '#121116';
  const ink = paper ? '#14141e' : night ? '#f2f5ff' : '#fff7e6';
  const muted = paper ? '#585461' : '#bcb8c7';
  const colorFor = (key: string) => palettes[theme][identityIndex(key)];
  const accent = leader ? colorFor(leader.key) : ink;
  const year = step.date.slice(0, 4);
  const text = videoText(options.language);
  const month = text.months[Number(step.date.slice(5, 7)) - 1];
  const hours = options.metric === 'hours';
  const digits = hours ? 1 : 0;
  const format = raceValueFormat.get(`${text.locale}:${digits}`);
  const unit = hours ? text.hours : text.events;
  const windowLabel =
    options.mode === 'rolling'
      ? text.last12
      : options.mode === 'year'
        ? text.yearToDate
        : text.since(options.from);
  // Keep the bottom clear of playback controls at the studio's 230px minimum.
  const chartHeight = 1030;
  const lane = chartHeight / options.top;
  const font = { 5: 83, 7: 65, 10: 50 }[options.top];
  const maximum = artists[0]?.value ?? 0;
  const shared = artists.length > 0 && !leader;
  const gap = artists[1] && maximum - artists[1].value;
  const status = finished
    ? text.final
    : !artists.length
      ? text.gap
      : shared
        ? text.tie
        : takeover
          ? text.newLeader
          : text.lead;
  const message = shared
    ? text.sharedLead
    : !leader
      ? text.noRanking
      : finished
        ? text.finishesFirst(leader.name)
        : takeover
          ? text.takesLead(leader.name)
          : gap && gap >= (hours ? 0.1 : 1)
            ? text.leadsBy(
                leader.name,
                `${format.format(gap)} ${hours ? text.hoursShort : unit}`,
              )
            : text.leads(leader.name);
  const notes = [
    step.partial && text.partial,
    !step.new_events && text.noNew,
    hours &&
      data.unknown_events > 0 &&
      text.excluded(String(data.unknown_events)),
  ].filter(Boolean);
  return (
    <svg
      width="1080"
      height="1920"
      viewBox="0 0 1080 1920"
      style={{
        background: paper
          ? bg
          : `radial-gradient(ellipse 860px 470px at 80% 0%, ${night ? '#571854' : accent + '54'}, ${bg})`,
        fontFamily:
          "'Bricolage Grotesque Variable', 'Noto Sans', 'Noto Sans JP', sans-serif",
        fontWeight: 800,
        fontVariantNumeric: 'tabular-nums',
      }}
      fill={ink}
    >
      <RaceEmblem
        theme={theme}
        frame={frame}
        color={accent}
        name={leader?.name}
        idle={text.onRepeat}
      />
      <Label
        x={66}
        y={102}
        width={550}
        size={42}
        color={ink}
        text={options.title}
      />
      <text
        x="62"
        y="264"
        fontSize={148}
        fill={paper || night ? ink : accent}
        style={
          night
            ? {
                fontFamily: 'monospace',
                fontStyle: 'italic',
                textShadow: '0px 6px #bf277d',
              }
            : {}
        }
      >
        {year}
      </text>
      {Array.from({ length: 12 }, (_, j) => (
        <rect
          key={j}
          x={69 + j * 76}
          y={330}
          width={65}
          height={11}
          fill={j <= progress * 11 ? accent : muted}
          opacity={j <= progress * 11 ? 1 : 0.38}
        />
      ))}
      <g fontSize="34" fill={muted}>
        <text x="69" y="395">
          <tspan fontSize="46" fill={ink}>
            {month}
          </tspan>{' '}
          · Top {options.top}
        </text>
        <text x="972" y="395" textAnchor="end">
          {windowLabel} · {unit}
        </text>
      </g>
      <svg y="427" width="1080" height={chartHeight} overflow="hidden">
        {Array.from(
          { length: options.top },
          (_, i) =>
            i < artists.length && (
              <text
                key={i}
                x="64"
                y={(i + 0.35) * lane}
                fontSize={font * 0.67}
                fill={i === 0 && !paper ? accent : muted}
              >
                {String(i + 1).padStart(2, '0')}
              </text>
            ),
        )}
        {!artists.length && (
          <text x="70" y="175" fontSize="48">
            {hours ? text.emptyHours : text.emptyEvents}
          </text>
        )}
        {lanes.map((artist) => {
          const color = colorFor(artist.key);
          const value = format.format(artist.value);
          const counterSize = Math.min(font * 0.8, 320 / value.length);
          const counterWidth = Math.max(
            175,
            counterSize * 0.7 * value.length + 20,
          );
          return (
            <g
              key={artist.key}
              transform={`translate(159 ${artist.rank * lane})`}
              opacity={artist.opacity}
            >
              <rect x="-10" width="852" height={lane * 0.96} fill={bg} />
              <Label
                x={0}
                y={lane * 0.24}
                size={font}
                width={813 - counterWidth}
                text={artist.name}
                color={ink}
              />
              <text
                x="813"
                y={lane * 0.35}
                textAnchor="end"
                fontSize={counterSize}
                fill={paper ? ink : color}
              >
                {value}
              </text>
              <g transform={`translate(0 ${lane * 0.67})`}>
                <RaceBar
                  theme={theme}
                  frame={frame}
                  color={color}
                  height={lane * 0.31}
                  width={
                    (artist.value / maximum) *
                    (night ? 675 + 122 * progress : 760)
                  }
                />
              </g>
            </g>
          );
        })}
      </svg>
      <path d="M69 1480H972" stroke={muted} strokeWidth="2" />
      <rect
        x="69"
        y="1500"
        width="156"
        height="64"
        rx="5"
        fill={paper ? ink : accent}
      />
      <text x="147" y="1544" textAnchor="middle" fontSize={34} fill={bg}>
        {status}
      </text>
      <Label
        x={249}
        y={1530}
        size={56}
        width={728}
        text={message}
        color={ink}
      />
      <Label
        x={69}
        y={1600}
        size={32}
        width={923}
        text={notes.join(' · ') || options.from + ' — ' + options.to}
        color={muted}
      />
      <g opacity={0.45}>
        {Array.from({ length: 72 }, (_, i) => {
          const height =
            18 +
            58 *
              (0.5 + 0.5 * Math.sin(i * 0.38 + frame / 12)) *
              (0.6 + 0.4 * Math.sin(i * 3));
          return (
            <rect
              key={i}
              x={69 + i * 12.6}
              y={1760 - height / 2}
              width={7}
              height={height}
              rx={3}
              fill={accent}
            />
          );
        })}
      </g>
    </svg>
  );
}
