import { isValidElement, type ReactNode } from 'react';
import type { CatalogKind } from '../../shared/types';
import { Frame } from '../home/Frame';
import { Record, type Tier } from '../motion/Record';

export type Open = (
  kind: CatalogKind,
  entity: { key: string; name: string; artist?: string },
) => void;

/** A name that opens its details within the selection. */
export function NameButton({
  open,
  kind,
  entity,
}: {
  open: Open;
  kind: CatalogKind;
  entity: { key: string; name: string; artist?: string };
}) {
  return (
    <button
      type="button"
      className="name-button"
      onClick={() => open(kind, entity)}
    >
      {entity.name}
    </button>
  );
}

/**
 * A milestone as a badge: a picture in its tier's ring, the pill that carries
 * the number, then the name and one line. A large badge puts the picture on a
 * record as its label, which turns only when it is artwork (a Frame), so an
 * icon stays still. Every element is a span, so a badge can sit inside a
 * button.
 */
export function Badge({
  size,
  tier,
  picture,
  pill,
  spoken,
  name,
  line,
}: {
  size: 'large' | 'small';
  tier: Tier | 'plain';
  picture: ReactNode;
  /** Short and visual ("25K"); screen readers hear `spoken` instead.
   * Omit it when the name or line already says the number. */
  pill: string;
  spoken?: string;
  name: ReactNode;
  line: ReactNode;
}) {
  return (
    <span className={`ms-badge ms-badge-${size} tier-${tier}`}>
      <span className="ms-ring" aria-hidden="true">
        {size === 'large' ? (
          <Record
            label={picture}
            tier={tier === 'plain' ? undefined : tier}
            size="132px"
            spin={isValidElement(picture) && picture.type === Frame}
          />
        ) : (
          picture
        )}
      </span>
      <span className="ms-pill">
        <span aria-hidden="true">{pill}</span>
        {spoken && <span className="sr-only">{spoken}</span>}
      </span>
      <span className="ms-badge-name">{name}</span>
      <span className="ms-badge-line">{line}</span>
    </span>
  );
}
