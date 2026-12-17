import { Fragment, useId, type CSSProperties, type ReactNode } from 'react';
import type { Tier } from './certification';
import { Equalizer } from './Equalizer';
import { Odometer } from './Odometer';
import './plaque.css';

function flattenChildren(children: ReactNode): ReactNode[] {
  const result: ReactNode[] = [];
  const visit = (node: ReactNode): void => {
    if (node == null || typeof node === 'boolean') {
      return;
    }
    if (Array.isArray(node)) {
      for (const child of node) {
        visit(child);
      }
      return;
    }
    result.push(node);
  };
  visit(children);
  return result;
}

/**
 * A certification plaque: a card framed in its tier's metal, holding the
 * caller's `art` (a turntable with its medal, say) beside the words, then a
 * row of lit bars and a foot signed "Music Stats" with `foot` beside it.
 * Without a `tier` it is a plain card on the surface.
 *
 * The heading is one sentence: `spoken` (for screen readers only, such as
 * "Gold milestone:"), the `figure` as an `Odometer` with its `suffix`, the
 * `unit`, then the `name`. Under it come `by` and the `children`, the
 * plaque's lines: a page's own paragraphs, or plain text that becomes one.
 * The heading's id is `headingId` when the page needs to point at it, and it
 * names the plaque.
 *
 * The plaque is a container: 560px and wider, the art sits left of the
 * words; narrower, they stack. Under a playing moment, the frame and the
 * lines arrive last, from 1300ms, and are in place by 2000ms; the figure
 * rolls and the bars rise with the moment. The heading always reads.
 */
export function Plaque({
  tier,
  art,
  figure,
  suffix,
  unit,
  name,
  by,
  spoken,
  headingId,
  headingLevel = 2,
  foot,
  children,
  className = '',
}: {
  tier?: Tier;
  art: ReactNode;
  figure: string;
  suffix?: string;
  unit: string;
  name?: ReactNode;
  by?: ReactNode;
  spoken?: string;
  headingId?: string;
  headingLevel?: 2 | 3;
  foot?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const ownId = useId();
  const id = headingId ?? ownId;
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  const lines = flattenChildren(children).map((line, i) =>
    typeof line === 'string' || typeof line === 'number' ? (
      <p key={i}>{line}</p>
    ) : (
      <Fragment key={i}>{line}</Fragment>
    ),
  );
  return (
    <article
      className={['kit-plaque', className].filter(Boolean).join(' ')}
      aria-labelledby={id}
      data-tier={tier}
      style={
        tier
          ? ({ '--plaque-tier': `var(--tier-${tier})` } as CSSProperties)
          : undefined
      }
    >
      <div className="kit-plaque-body">
        <div className="kit-plaque-art">{art}</div>
        <div className="kit-plaque-words">
          <Heading id={id} className="kit-plaque-title" tabIndex={-1}>
            {spoken && <span className="sr-only">{spoken}</span>}{' '}
            <span className="kit-plaque-figure">
              <Odometer value={figure} />
              {suffix && <span className="kit-plaque-suffix">{suffix}</span>}
            </span>{' '}
            <span className="kit-plaque-unit">{unit}</span>{' '}
            {name && <span className="kit-plaque-name">{name}</span>}
          </Heading>
          {by && <p className="kit-plaque-by">{by}</p>}
          {lines.length > 0 && <div className="kit-plaque-lines">{lines}</div>}
        </div>
        <span className="kit-plaque-eq">
          <Equalizer share={1} />
        </span>
        <div className="kit-plaque-foot">
          <span className="kit-plaque-brand">Music Stats</span>
          {foot && <span>{foot}</span>}
        </div>
      </div>
    </article>
  );
}
