import { useState, type CSSProperties } from 'react';
import type { StoryMedia } from '../../shared/listening-stories';
import { identityColor } from '../motion/identityColor';
import { responsiveImage } from '../spotify-image';
import './frame.css';

/**
 * One picture slot. Its box is sized by the layout, never by the file, so
 * nothing moves when the image arrives; without a saved image the same box
 * shows the name's initials on its identity colour.
 */
export function Frame({
  media,
  image,
  name,
  identity,
  className = '',
  width = '120px',
  eager,
}: {
  media?: StoryMedia;
  image?: string | null;
  name: string;
  identity?: string;
  className?: string;
  /** The slot's rendered width, for browsers that cannot measure it. */
  width?: string;
  /** The page's main image: loaded at once, with this `sizes` list. */
  eager?: { sizes: string };
}) {
  const source = image === undefined ? media?.image : image;
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span
      className={`frame ${className}`}
      style={
        { '--frame-color': identityColor(identity || name) } as CSSProperties
      }
    >
      {source && failed !== source ? (
        <img
          src={source}
          {...responsiveImage(source, eager ?? { fallback: width })}
          alt={`${name} · ${media?.artwork_kind === 'artist' ? 'artist portrait' : 'cover artwork'}`}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={eager ? 'high' : undefined}
          referrerPolicy="no-referrer"
          onError={() => setFailed(source)}
        />
      ) : (
        <span
          className="frame-empty"
          role="img"
          aria-label={`No saved artwork for ${name}`}
        >
          <span aria-hidden="true">{name.slice(0, 2).toUpperCase()}</span>
        </span>
      )}
    </span>
  );
}
