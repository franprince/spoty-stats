import { useState } from 'react';
import { Download, LoaderCircle } from 'lucide-react';
import { posterLines } from './weekly-favorites';

// eslint-disable-next-line react-refresh/only-export-components -- shared poster typography helper
export function fitPosterLines(
  text: string,
  width: number,
  sizes: readonly number[],
): { size: number; lines: string[] } {
  const fallback = sizes[sizes.length - 1] ?? 28;
  for (const size of sizes) {
    const lines = posterLines(text, width / size);
    if (!lines.at(-1)?.endsWith('…')) {
      return { size, lines };
    }
  }
  return { size: fallback, lines: posterLines(text, width / fallback) };
}

export function PosterChromeDefs({
  id,
  accent,
}: {
  id: string;
  accent: string;
}) {
  return (
    <>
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
    </>
  );
}

export function PosterRecordSleeve({
  id,
  x,
  y,
  size,
  src,
  fallbackCaption,
}: {
  id: string;
  x: number;
  y: number;
  size: number;
  src?: string | null;
  fallbackCaption?: string;
}) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const image = src && src !== failedImage ? src : null;
  const cx = x + size / 2;
  const cy = y + size / 2;
  const scale = size / 416;
  return (
    <>
      <rect
        x={x + 10}
        y={y + 10}
        width={size}
        height={size}
        fill="#000"
        opacity=".24"
      />
      <rect
        x={x}
        y={y}
        width={size}
        height={size}
        fill={`url(#${id}-sleeve)`}
      />
      <g fill="none" stroke="#24212f">
        <circle cx={cx} cy={cy} r={Math.round(152 * scale)} strokeWidth="2" />
        <circle cx={cx} cy={cy} r={Math.round(137 * scale)} strokeWidth="1" />
        <circle cx={cx} cy={cy} r={Math.round(117 * scale)} strokeWidth="1" />
        <circle
          cx={cx}
          cy={cy}
          r={Math.round(53 * scale)}
          strokeWidth={Math.round(32 * scale)}
        />
        <circle cx={cx} cy={cy} r={Math.round(6 * scale)} fill="#24212f" />
      </g>
      {!image && fallbackCaption && (
        <text
          x={cx}
          y={y + size - 31}
          textAnchor="middle"
          fill="#24212f"
          fontSize="14"
          letterSpacing="3"
        >
          {fallbackCaption}
        </text>
      )}
      {image && (
        <image
          href={image}
          x={x}
          y={y}
          width={size}
          height={size}
          preserveAspectRatio="xMidYMid meet"
          onError={() => setFailedImage(image)}
        />
      )}
    </>
  );
}

export function PosterFooterBackdrop({ accent }: { accent: string }) {
  return <rect x="0" y="724" width="720" height="176" fill={accent} />;
}

export function PosterFooterBar({ attribution }: { attribution: string }) {
  return (
    <>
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
        {attribution}
      </text>
    </>
  );
}

export function SaveSpinner({
  saving,
  label,
  size = 15,
}: {
  saving: boolean;
  label: string;
  size?: number;
}) {
  return (
    <>
      {saving ? (
        <LoaderCircle size={size} className="weekly-saving" />
      ) : (
        <Download size={size} />
      )}
      {saving ? 'Saving…' : label}
    </>
  );
}
