import '@fontsource-variable/bricolage-grotesque/standard.css';
import '@fontsource/noto-sans/700.css';
import '@fontsource/noto-sans-jp/700.css';
import { useEffect, useState, type CSSProperties } from 'react';
import { AbsoluteFill, Img, continueRender, delayRender } from 'remotion';
import {
  shareCardHeadline,
  shareCardImageFallbackMarker,
  type ShareCardData,
  type ShareCardLeader,
} from '../shared/share-card';

const ink = '#0c0b0d';
const paper = '#f5f3ee';
const coral = '#ff7a46';
const lime = '#d9e04a';
const muted = '#a9a3ad';
const inks = ['#b79bff', lime, '#6aa9ff', '#ff9838', coral];
const family =
  "'Bricolage Grotesque Variable', 'Noto Sans', 'Noto Sans JP', sans-serif";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0]!.toUpperCase())
    .join('');

const oneLine: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

function Picture({
  leader,
  index,
  size,
}: {
  leader: ShareCardLeader;
  index: number;
  size: number;
}) {
  const [failed, setFailed] = useState(false);
  const box: CSSProperties = { width: size, height: size, display: 'block' };
  if (!leader.image || failed)
    return (
      <div
        style={{
          ...box,
          background: inks[index % inks.length],
          color: ink,
          display: 'grid',
          placeItems: 'center',
          fontSize: size * 0.4,
          fontWeight: 800,
        }}
      >
        {initials(leader.name)}
      </div>
    );
  return (
    <Img
      src={leader.image}
      maxRetries={1}
      onError={() => {
        console.warn(shareCardImageFallbackMarker);
        setFailed(true);
      }}
      style={{ ...box, objectFit: 'cover' }}
    />
  );
}

const countFormat = new Intl.NumberFormat('en');

export function ShareCard({ data }: { data: ShareCardData }) {
  const [fonts] = useState(() => delayRender('Card fonts'));
  useEffect(() => {
    void Promise.allSettled([
      document.fonts.load(`800 80px 'Bricolage Grotesque Variable'`),
      document.fonts.load(`500 30px 'Bricolage Grotesque Variable'`),
    ]).then(() => continueRender(fonts));
  }, [fonts]);
  const { value, unit } = shareCardHeadline(data);
  const [first, ...rest] = data.leaders;
  const facts = [
    data.since && `since ${data.since}`,
    `${countFormat.format(data.months)} months`,
    data.hours !== null &&
      data.hours > 0 &&
      `${countFormat.format(data.events)} listens`,
  ].filter(Boolean);
  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(ellipse 760px 520px at 86% 8%, ${coral}47, ${ink} 72%)`,
        color: paper,
        fontFamily: family,
        fontWeight: 800,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: 64,
          top: 52,
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          fontSize: 32,
        }}
      >
        <svg width="45" height="40" viewBox="0 0 36 32">
          <path
            d="M4 14l-1 5m9-11L9 24M20.5 4 15.5 28M27 9l-3 14m9-10-1.5 6"
            fill="none"
            stroke={coral}
            strokeWidth="5"
            strokeLinecap="round"
          />
        </svg>
        Music Stats
      </div>

      <div style={{ position: 'absolute', left: 64, top: 122, width: 600 }}>
        <div
          style={{
            fontSize: value.length > 6 ? 140 : 164,
            lineHeight: 0.92,
            letterSpacing: '-0.04em',
            color: coral,
          }}
        >
          {value}
        </div>
        <div style={{ fontSize: 50, lineHeight: 1.05, marginTop: 10 }}>
          {unit}
        </div>
        <div
          style={{ fontSize: 27, fontWeight: 500, color: muted, marginTop: 12 }}
        >
          {facts.join(' · ')}
        </div>
      </div>

      {data.leaders.length > 0 && (
        <div style={{ position: 'absolute', left: 64, bottom: 46, width: 560 }}>
          <div
            style={{
              fontSize: 20,
              letterSpacing: '0.16em',
              textTransform: 'uppercase',
              color: lime,
              marginBottom: 8,
            }}
          >
            Most played
          </div>
          {data.leaders.slice(0, 3).map((leader, index) => (
            <div
              key={index}
              style={{ ...oneLine, fontSize: 34, lineHeight: 1.24 }}
            >
              <span style={{ color: muted, marginRight: 16 }}>{index + 1}</span>
              {leader.name}
            </div>
          ))}
        </div>
      )}

      {first && (
        <div
          style={{
            position: 'absolute',
            right: 78,
            top: 46,
            transform: 'rotate(3deg)',
            border: `10px solid ${paper}`,
            boxShadow: `18px 18px 0 ${coral}`,
          }}
        >
          <Picture leader={first} index={0} size={rest.length ? 380 : 500} />
        </div>
      )}
      {rest.length > 0 && (
        <div
          style={{
            position: 'absolute',
            right: 56,
            bottom: 44,
            display: 'flex',
            gap: 14,
          }}
        >
          {rest.map((leader, index) => (
            <div
              key={index}
              style={{
                border: `5px solid ${paper}`,
                transform: `rotate(${index % 2 ? 2 : -2}deg)`,
              }}
            >
              <Picture leader={leader} index={index + 1} size={104} />
            </div>
          ))}
        </div>
      )}
    </AbsoluteFill>
  );
}
