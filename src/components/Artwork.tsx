import { useState } from 'react';
import { Disc3, UserRound } from 'lucide-react';
import type { CatalogItem } from '../shared/types';

export function Artwork({
  item,
  name,
  artist = false,
  large = false,
  linked = true,
}: {
  item?: CatalogItem | null;
  name: string;
  artist?: boolean;
  large?: boolean;
  linked?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const image = item?.image;
  const attempt = `${image}:${item?.fetched_at || item?.recovered_at || ''}`;
  const className = `artwork${artist ? ' artwork-artist' : ''}${large ? ' artwork-large' : ''}`;
  if (!image || failed === attempt)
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
  if (!linked)
    return (
      <span className={className}>
        <img
          src={image}
          alt={artist ? `${name} artist image` : `${name} cover artwork`}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(attempt)}
        />
      </span>
    );
  return (
    <a
      className={className}
      href={`https://open.spotify.com/${item.kind}/${item.id}`}
      target="_blank"
      rel="noreferrer"
      aria-label={`Open ${name} on Spotify`}
    >
      <img
        src={image}
        alt={artist ? `${name} artist image` : `${name} cover artwork`}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(attempt)}
      />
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
