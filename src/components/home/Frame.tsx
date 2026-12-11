import { type CSSProperties } from 'react';
import type { StoryMedia } from '../../shared/listening-stories';
import { identityColor } from '../motion/identityColor';
import { responsiveImage } from '../spotify-image';
import { useImageFallback } from '../image-fallback';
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
  alt,
  initialsOnly,
  className = '',
  width = '120px',
  eager,
  sizes,
}: {
  media?: StoryMedia;
  image?: string | null;
  name: string;
  identity?: string;
  alt?: string;
  initialsOnly?: boolean;
  className?: string;
  /** The slot's rendered width, for browsers that cannot measure it. */
  width?: string;
  /** The page's main image: loaded at once, with this `sizes` list. */
  eager?: { sizes: string };
  /**
   * A lazy frame whose picture is cropped taller than it is wide: the browser
   * picks a file by width alone, so name the size the crop needs.
   */
  sizes?: string;
}) {
  const source = image === undefined ? media?.image : image;
  const art = useImageFallback(source);
  const responsive =
    source && !art.bare
      ? responsiveImage(
          source,
          eager ?? (sizes ? { sizes } : { fallback: width }),
        )
      : {};
  return (
    <span
      className={`frame ${className}`}
      style={
        { '--frame-color': identityColor(identity || name) } as CSSProperties
      }
    >
      {source && !art.failed ? (
        <img
          key={art.bare ? 'saved' : 'sizes'}
          src={source}
          {...responsive}
          alt={
            alt ??
            `${name} · ${media?.artwork_kind === 'artist' ? 'artist portrait' : 'cover artwork'}`
          }
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={eager ? 'high' : undefined}
          referrerPolicy="no-referrer"
          onError={() => art.onError(!!responsive.srcSet)}
        />
      ) : (
        <span
          className="frame-empty"
          role="img"
          aria-label={
            initialsOnly
              ? `Initials for ${name}`
              : `No saved artwork for ${name}`
          }
        >
          <span aria-hidden="true">{name.slice(0, 2).toUpperCase()}</span>
        </span>
      )}
    </span>
  );
}
