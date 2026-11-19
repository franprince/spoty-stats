import { Disc3, UserRound } from 'lucide-react';
import type { CatalogItem } from '../shared/types';
import { responsiveImage } from './spotify-image';
import { useImageFallback } from './image-fallback';

export function Artwork({
  item,
  fallbackImage,
  name,
  artist = false,
  large = false,
  linked = true,
}: {
  item?: CatalogItem | null;
  fallbackImage?: string | null;
  name: string;
  artist?: boolean;
  large?: boolean;
  linked?: boolean;
}) {
  const image =
    item?.overrides?.image === null ? null : item?.image || fallbackImage;
  const representative = !item?.image && !!fallbackImage;
  const attempt = `${image}:${item?.fetched_at || item?.recovered_at || ''}`;
  const art = useImageFallback(image ? attempt : null);
  const responsive = image && !art.bare ? responsiveImage(image) : {};
  const className = `artwork${artist ? ' artwork-artist' : ''}${large ? ' artwork-large' : ''}`;
  if (!image || art.failed)
    return (
      <span
        className={`${className} artwork-placeholder`}
        role="img"
        aria-label={`No saved artwork for ${name}`}
      >
        {artist ? (
          <UserRound aria-hidden="true" />
        ) : (
          <Disc3 aria-hidden="true" />
        )}
      </span>
    );
  const content = (
    <img
      src={image}
      key={art.bare ? 'saved' : 'sizes'}
      {...responsive}
      alt={
        artist
          ? `${name} artist image`
          : `${name}${representative ? ' representative' : ''} cover artwork`
      }
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => art.onError(!!responsive.srcSet)}
    />
  );
  if (!item || !linked) return <span className={className}>{content}</span>;
  return (
    <a
      className={className}
      href={`https://open.spotify.com/${item.kind}/${item.id}`}
      target="_blank"
      rel="noreferrer"
      aria-label={`Open ${name} on Spotify`}
    >
      {content}
    </a>
  );
}

export function SpotifyLink({
  item,
  uri,
}: {
  item?: CatalogItem | null;
  uri?: string | null;
}) {
  const match = uri?.match(/^spotify:(track|album|artist):([a-zA-Z0-9]{22})$/);
  const path = item
    ? `${item.kind}/${item.id}`
    : match
      ? `${match[1]}/${match[2]}`
      : null;
  if (!path) return null;
  return (
    <a
      className="spotify-link"
      href={`https://open.spotify.com/${path}`}
      target="_blank"
      rel="noreferrer"
      aria-label="Open Spotify"
    >
      Open on Spotify <span aria-hidden="true">↗</span>
    </a>
  );
}
