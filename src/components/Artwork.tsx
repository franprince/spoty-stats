import { ArtistThumbnail } from './artwork/ArtistArt';
import { Disc3, UserRound } from 'lucide-react';
import type { CatalogListItem } from '../shared/types';
import { responsiveImage } from './spotify-image';
import { useImageFallback } from './image-fallback';

export function Artwork({
  item,
  fallbackImage,
  name,
  artistKey,
  artist = !!artistKey,
  large = false,
  linked = true,
}: {
  item?: CatalogListItem | null;
  fallbackImage?: string | null;
  name: string;
  artistKey?: string;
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
  if (!artistKey && (!image || art.failed))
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
  const content = artistKey ? (
    <ArtistThumbnail
      artistKey={artistKey}
      alt={name + ' artist image'}
      name={name}
      image={image}
      width={large ? '145px' : '48px'}
    />
  ) : (
    <img
      src={image ?? undefined}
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
  name,
}: {
  item?: CatalogListItem | null;
  uri?: string | null;
  name?: string | null;
}) {
  const match = uri?.match(/^spotify:(track|album|artist):([a-zA-Z0-9]{22})$/);
  const path = item
    ? `${item.kind}/${item.id}`
    : match
      ? `${match[1]}/${match[2]}`
      : null;
  if (!path) return null;
  const label = name?.trim() || item?.name?.trim();
  return (
    <a
      className="spotify-link"
      href={`https://open.spotify.com/${path}`}
      target="_blank"
      rel="noreferrer"
      // Starts with the visible text, so speech input can say what it sees.
      aria-label={label ? `Open on Spotify: ${label}` : undefined}
    >
      Open on Spotify <span aria-hidden="true">↗</span>
    </a>
  );
}
