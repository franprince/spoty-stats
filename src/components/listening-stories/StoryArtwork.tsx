import { Disc3 } from 'lucide-react';
import type { StoryMedia } from '../../shared/listening-stories';
import { identityColor } from '../motion/identityColor';
import { responsiveImage } from '../spotify-image';
import { useImageFallback } from '../image-fallback';

export function StoryArtwork({
  media,
  image,
  name,
  identity,
  className = '',
  compact = false,
}: {
  media?: StoryMedia;
  image?: string | null;
  name: string;
  identity?: string;
  className?: string;
  compact?: boolean;
}) {
  const source = image === undefined ? media?.image : image;
  const art = useImageFallback(source);
  const responsive = source && !art.bare ? responsiveImage(source) : {};
  const rootClassName = [
    'story-artwork',
    compact && 'story-artwork-compact',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <span
      className={rootClassName}
      style={{ backgroundColor: identityColor(identity || name) }}
    >
      {source && !art.failed ? (
        <img
          src={source}
          key={art.bare ? 'saved' : 'sizes'}
          {...responsive}
          alt={`${name} · ${media?.artwork_kind === 'artist' ? 'artist portrait' : 'cover artwork'}`}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => art.onError(!!responsive.srcSet)}
        />
      ) : (
        <span
          className="story-artwork-empty"
          role="img"
          aria-label={`No saved artwork for ${name}`}
        >
          {!compact && <Disc3 aria-hidden="true" />}
          <span className="story-artwork-initials">
            {name.slice(0, 2).toUpperCase()}
          </span>
        </span>
      )}
    </span>
  );
}
