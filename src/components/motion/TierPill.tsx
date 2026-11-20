import type { CSSProperties } from 'react';
import type { Tier } from './certification';
import './tier-pill.css';

/**
 * A tier's pill: a short number ("10K") on the tier's colour, so colour is
 * never the only signal. The short text is visual only; screen readers hear
 * `spoken` instead, so omit `spoken` only when the words around the pill
 * already say the number. A `'plain'` pill has no tier and wears the surface
 * colours. As on a `Vinyl`, the tier is the pill's own (`data-tier`), never
 * one inherited from around it. `className` is for the page's layout (where
 * the pill sits), not its look.
 */
export function TierPill({
  tier,
  text,
  spoken,
  className = '',
}: {
  tier: Tier | 'plain';
  text: string;
  spoken?: string;
  className?: string;
}) {
  return (
    <span
      className={['kit-pill', className].filter(Boolean).join(' ')}
      data-tier={tier}
      style={
        tier === 'plain'
          ? undefined
          : ({ '--pill-tier': `var(--tier-${tier})` } as CSSProperties)
      }
    >
      <span aria-hidden="true">{text}</span>
      {spoken && <span className="sr-only">{spoken}</span>}
    </span>
  );
}
