import { AbsoluteFill, useCurrentFrame } from 'remotion';
import type { SoundtrackData } from '../shared/soundtrack';
import { soundtrackModeLabels } from '../shared/soundtrack';
import { ArtistRace } from './ArtistRace';
import { artistColor, soundtrackFrame } from './frames';
import '@fontsource/noto-sans/400.css';
import '@fontsource/noto-sans/700.css';
import '@fontsource/noto-sans-jp/400.css';
import '@fontsource/noto-sans-jp/700.css';

export function SoundtrackVideo({ data }: { data: SoundtrackData }) {
  const frame = useCurrentFrame();
  const { theme } = data.options;
  if (theme !== 'dark' && theme !== 'light') {
    return <ArtistRace data={data} frame={frame} theme={theme} />;
  }
  const current = soundtrackFrame(data, frame);
  const dark = data.options.theme === 'dark';
  const ink = dark ? '#f4f4ee' : '#243632';
  const muted = dark ? '#a5b9b2' : '#526a63';
  const accent = dark ? '#5d9c81' : '#326d54';
  const unit = data.options.metric === 'hours' ? 'hrs' : 'events';
  const format = (value: number) =>
    new Intl.NumberFormat('en', {
      maximumFractionDigits: data.options.metric === 'hours' ? 1 : 0,
    }).format(value);
  const height = 1030 / data.options.top;
  const range = `${data.options.from} — ${data.options.to}`;
  return (
    <AbsoluteFill
      style={{
        background: dark ? '#11231f' : '#f5f3e9',
        color: ink,
        fontFamily: "'Noto Sans', 'Noto Sans JP', sans-serif",
        padding: '160px 76px 200px',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          position: 'absolute',
          width: 750,
          height: 750,
          borderRadius: '50%',
          background: dark ? '#1b3c32' : '#e2eadb',
          top: -330,
          right: -330,
          opacity: 0.7,
        }}
      />
      <div style={{ position: 'relative' }}>
        <div
          style={{
            fontSize: 22,
            letterSpacing: 5,
            color: muted,
            textTransform: 'uppercase',
          }}
        >
          My listening archive
        </div>
        <h1
          style={{
            color: ink,
            fontWeight: 700,
            fontSize: data.options.title.length > 40 ? 43 : 58,
            lineHeight: 1.15,
            letterSpacing: -1.5,
            margin: '22px 0 12px',
            minHeight: 135,
            overflowWrap: 'anywhere',
          }}
        >
          {data.options.title}
        </h1>
        <div style={{ fontSize: 24, color: muted }}>{range}</div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'end',
            marginTop: 48,
            gap: 20,
          }}
        >
          <div
            style={{
              fontSize: 75,
              lineHeight: 1,
              fontWeight: 700,
              letterSpacing: -3,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {current.step.date.slice(0, 4)}
            <span style={{ fontSize: 35, letterSpacing: 0, color: muted }}>
              {' '}
              / {current.step.date.slice(5, 7)}
            </span>
          </div>
          <div
            style={{
              maxWidth: 340,
              fontSize: 23,
              textAlign: 'right',
              color: muted,
            }}
          >
            {soundtrackModeLabels[data.options.mode]}
            <br />
            {data.options.metric === 'hours'
              ? 'Recorded listening hours'
              : 'Recorded listening events'}
          </div>
        </div>
        <div
          style={{
            position: 'relative',
            height: 1030,
            marginTop: 46,
            overflow: 'hidden',
          }}
        >
          {current.artists.map((artist) => (
            <div
              key={artist.key}
              style={{
                position: 'absolute',
                top: artist.rank * height,
                left: 0,
                right: 0,
                height,
                opacity: Math.min(1, data.options.top - artist.rank),
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 15,
                  paddingBottom: data.options.top === 10 ? 10 : 16,
                }}
              >
                <span
                  style={{
                    width: 40,
                    flexShrink: 0,
                    color: muted,
                    fontSize: 21,
                  }}
                >
                  {String(Math.round(artist.rank) + 1).padStart(2, '0')}
                </span>
                <span
                  style={{
                    flex: 1,
                    minWidth: 0,
                    fontWeight: 700,
                    fontSize: artist.name.length > 28 ? 24 : 32,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {artist.name}
                </span>
                <span
                  style={{
                    fontSize: 25,
                    fontVariantNumeric: 'tabular-nums',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {format(artist.value)}{' '}
                  <span style={{ fontSize: 18, color: muted }}>{unit}</span>
                </span>
              </div>
              <div
                style={{
                  height: Math.min(45, height * 0.28),
                  marginLeft: 55,
                  width: Math.max(0.5, (artist.value / current.max) * 92) + '%',
                  background: artistColor(artist.key, theme),
                  borderRadius: 5,
                }}
              />
            </div>
          ))}
          {!current.artists.length && (
            <div style={{ color: muted, fontSize: 36, marginTop: 100 }}>
              No{' '}
              {data.options.metric === 'hours'
                ? 'measured listening'
                : 'music records'}{' '}
              in this window.
            </div>
          )}
        </div>
        <div
          style={{
            height: 5,
            borderRadius: 3,
            background: dark ? '#30443d' : '#d3dcd3',
            marginTop: 24,
          }}
        >
          <div
            style={{
              height: '100%',
              width: `${current.progress * 100}%`,
              background: accent,
            }}
          />
        </div>
        <div
          style={{
            fontSize: 22,
            color: muted,
            marginTop: 23,
            display: 'flex',
            justifyContent: 'space-between',
            gap: 24,
          }}
        >
          <span>
            {current.outro
              ? `${data.events.toLocaleString('en')} events in this period`
              : current.step.new_events === 0
                ? 'No new records at this checkpoint'
                : `Window starts ${current.step.from}`}
          </span>
          <span>
            {current.step.partial ? 'Partial window' : 'Monthly checkpoints'}
          </span>
        </div>
        {current.milestone && (
          <div
            style={{ fontSize: 22, color: ink, marginTop: 16, lineHeight: 1.4 }}
          >
            {current.milestone.date} · {current.milestone.text}
          </div>
        )}
        {data.options.metric === 'hours' && data.unknown_events > 0 && (
          <div style={{ fontSize: 18, marginTop: 12, color: muted }}>
            {data.unknown_events.toLocaleString('en')} events without measured
            duration excluded from hours.
          </div>
        )}
      </div>
      {current.intro && (
        <AbsoluteFill
          style={{
            background: dark ? '#11231f' : '#f5f3e9',
            padding: '420px 90px',
            boxSizing: 'border-box',
            opacity: Math.min(1, (60 - frame) / 18),
          }}
        >
          <div style={{ color: accent, fontSize: 24, letterSpacing: 5 }}>
            YOUR CHANGING SOUNDTRACK
          </div>
          <div
            style={{
              fontSize: 86,
              fontWeight: 700,
              lineHeight: 1.15,
              marginTop: 40,
              overflowWrap: 'anywhere',
            }}
          >
            {data.options.title}
          </div>
          <div style={{ fontSize: 36, color: muted, marginTop: 48 }}>
            {range}
          </div>
          <div style={{ fontSize: 26, color: muted, marginTop: 36 }}>
            Top {data.options.top} artists ·{' '}
            {soundtrackModeLabels[data.options.mode].toLowerCase()}
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
}
