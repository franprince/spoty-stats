import { useState } from 'react';
import { Disc3 } from 'lucide-react';
import type { StoryMedia } from '../../shared/listening-stories';
import { identityColor } from '../motion/identityColor';
import { responsiveImage } from '../spotify-image';

export function StoryArtwork({
  media,
  image,
  name,
  identity,
  className = '',
}: {
  media?: StoryMedia;
  image?: string | null;
  name: string;
  identity?: string;
  className?: string;
}) {
  const source = image === undefined ? media?.image : image;
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span
      className={`story-artwork ${className}`}
      style={{ backgroundColor: identityColor(identity || name) }}
    >
      {source && failed !== source ? (
        <img
          src={source}
          {...responsiveImage(source)}
          alt={`${name} · ${media?.artwork_kind === 'artist' ? 'artist portrait' : 'cover artwork'}`}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(source)}
        />
      ) : (
        <span
          className="story-artwork-empty"
          role="img"
          aria-label={`No saved artwork for ${name}`}
        >
          <Disc3 aria-hidden="true" />
          <span>{name.slice(0, 2).toUpperCase()}</span>
        </span>
      )}
    </span>
  );
}
