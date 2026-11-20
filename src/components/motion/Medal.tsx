import type { CSSProperties, ReactNode } from 'react';
import type { Tier } from './certification';
import { noteVectors } from './medal-notes';
import { TierPill } from './TierPill';
import './medal.css';

// The note glyphs on a 24-unit square: a crotchet, a quaver, a beamed pair
// and a dot.
const GLYPHS: readonly ReactNode[] = [
  <>
    <ellipse cx="10" cy="18" rx="4.2" ry="3.1" transform="rotate(-20 10 18)" />
    <rect x="12.6" y="3" width="2" height="15" />
  </>,
  <>
    <ellipse cx="10" cy="18" rx="4.2" ry="3.1" transform="rotate(-20 10 18)" />
    <rect x="12.6" y="3" width="2" height="15" />
    <path d="M14.6 3c0 3 4.5 4.2 4.5 8.2 0 1.3-.4 2.4-1 3.3.3-3.4-2.2-4.8-3.5-5.2z" />
  </>,
  <>
    <ellipse
      cx="5.6"
      cy="19"
      rx="3.4"
      ry="2.6"
      transform="rotate(-20 5.6 19)"
    />
    <ellipse
      cx="17.4"
      cy="16.4"
      rx="3.4"
      ry="2.6"
      transform="rotate(-20 17.4 16.4)"
    />
    <rect x="7.6" y="5" width="1.8" height="14" />
    <rect x="19.4" y="2.4" width="1.8" height="14" />
    <path d="M7.6 4.6 21.2 1.8v3.4L7.6 8z" />
  </>,
  <circle cx="12" cy="12" r="5" />,
];

// One burst's notes, the same on every medal. A note is a fifth to a third
// of the coin's width, uneven along the burst; a dot is half that.
const NOTES = noteVectors(14).map((note, i) => ({
  ...note,
  size: (0.16 + ((i * 3) % 5) * 0.04) * (note.shape === 3 ? 0.5 : 1),
}));

const glyph = (shape: number) => (
  <svg viewBox="0 0 24 24" fill="currentColor">
    {GLYPHS[shape]}
  </svg>
);

/**
 * A certification medal: a round coin in the tier's foil with `text` ("10K",
 * "8,000 h") struck in display type, and `label` ("Gold") on a large
 * `TierPill` across its lower rim. Without a `tier` it is struck in plain
 * metal. `size` is the coin's width, any CSS length, a share of a box
 * included (it is always round).
 *
 * Under a playing moment, the coin flips in, the pill pops onto it and light
 * glints across it; `enter` plays that now, outside the page's moment, and
 * the page keys the medal to play it again. With `burst`, notes in the
 * tier's shades fly out from behind the coin as it lands, and rest unseen.
 * They fly up to about 2.6 coin widths out, so a page whose medal sits near
 * the screen's edge clips them sideways (`overflow-x: clip`) where it holds
 * the medal, or a burst would scroll a phone's page sideways.
 *
 * The show starts at `--medal-delay` (0ms unless an ancestor sets it), so a
 * page can sequence it after something else; it lasts 1200ms, its notes
 * 1360ms, so a delay up to 640ms plays it whole. Every delay is capped, so
 * nothing in it ends after `MOMENT_MS`, however late it starts. Reduced
 * motion shows the coin still, and no notes.
 *
 * Decorative (`aria-hidden`): the page says the tier and the mark in words.
 * Every element is a span or an svg, so a medal can sit inside a button.
 */
export function Medal({
  tier,
  text,
  label,
  burst = false,
  enter = false,
  size = '120px',
  className = '',
}: {
  tier?: Tier;
  text: string;
  label: string;
  burst?: boolean;
  enter?: boolean;
  size?: string;
  className?: string;
}) {
  return (
    <span
      className={['kit-medal', className].filter(Boolean).join(' ')}
      aria-hidden="true"
      data-tier={tier}
      data-enter={enter ? '' : undefined}
      style={
        {
          '--medal-size': size,
          '--medal-chars': Math.max(text.length, 1),
          ...(tier && { '--medal-tier': `var(--tier-${tier})` }),
        } as CSSProperties
      }
    >
      {burst && (
        <span className="kit-medal-burst">
          {NOTES.map((note, i) => (
            <span
              key={i}
              className="kit-medal-note"
              style={
                {
                  '--note-dx': note.dx,
                  '--note-dy': note.dy,
                  '--note-r': `${note.r}deg`,
                  '--note-delay': `${note.delay}ms`,
                  '--note-size': note.size,
                } as CSSProperties
              }
            >
              {glyph(note.shape)}
            </span>
          ))}
        </span>
      )}
      <span className="kit-medal-coin">
        <span className="kit-medal-face">
          <span className="kit-medal-text">{text}</span>
        </span>
        <span className="kit-medal-back">{glyph(1)}</span>
      </span>
      <TierPill
        tier={tier}
        text={label}
        size="large"
        className="kit-medal-pill"
      />
    </span>
  );
}
