import type { CSSProperties } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Download, RotateCcw } from 'lucide-react';
import { api, number } from '../../api';
import { Artwork } from '../Artwork';
import type { RediscoveryItem } from '../../shared/explore';
import { ArtworkLookup } from './ArtworkLookup';

function downloadUris(items: RediscoveryItem[]) {
  const uris = [
    ...new Set(
      items
        .map((item) => item.uri)
        .filter(
          (uri): uri is string =>
            !!uri && /^spotify:track:[a-zA-Z0-9]{22}$/.test(uri),
        ),
    ),
  ];
  const blob = new Blob([uris.join('\n') + '\n'], {
    type: 'text/plain;charset=utf-8',
  });
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = 'rediscovery-spotify-uris.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export function RediscoveryQueue({
  active,
  query,
  onArtistJourney,
}: {
  active: boolean;
  query: string;
  onArtistJourney: (key: string) => void;
}) {
  const rediscovery = useQuery({
    queryKey: ['explore-rediscovery', query],
    queryFn: () =>
      api<{ anchor: string | null; items: RediscoveryItem[] }>(
        '/api/explore/rediscovery?' + new URLSearchParams(query),
      ),
    enabled: active,
  });
  if (!active) return null;
  return (
    <>
      {rediscovery.error && (
        <p className="error" role="alert">
          {rediscovery.error.message}
        </p>
      )}
      {rediscovery.isPending && <p role="status">Reading your archive…</p>}
      <section className="panel explore-panel explore-rediscovery">
        <header className="explore-panel-heading explore-heading-action">
          <div>
            <span className="explore-kicker">03 / THE ONES YOU MISS</span>
            <h2>Rediscovery queue</h2>
            <p>
              Former favorites with at least three counted plays, waiting 90
              days or more since your latest recorded music day. This uses your
              full music archive.
            </p>
          </div>
          {!!rediscovery.data?.items.length && (
            <button
              className="explore-download"
              onClick={() => downloadUris(rediscovery.data!.items)}
            >
              <Download size={16} aria-hidden="true" /> Download Spotify URI
              list
            </button>
          )}
        </header>
        {rediscovery.data && (
          <>
            <div className="explore-reference">
              <RotateCcw size={16} aria-hidden="true" /> Reference day{' '}
              <strong>{rediscovery.data.anchor ?? 'No recorded music'}</strong>
            </div>
            {rediscovery.data.items.length ? (
              <div className="explore-rediscovery-grid">
                {rediscovery.data.items.map((item, index) => {
                  const trackId =
                    item.uri?.match(/^spotify:track:([a-zA-Z0-9]{22})$/)?.[1] ??
                    null;
                  return (
                    <article
                      className="explore-track-card"
                      key={item.key}
                      style={{ '--card-index': index } as CSSProperties}
                    >
                      <div className="explore-track-art">
                        <Artwork item={item.catalog} name={item.title} />
                        {!item.catalog?.image && (
                          <ArtworkLookup kind="track" id={trackId} />
                        )}
                      </div>
                      <div className="explore-track-body">
                        <span className="explore-card-label">
                          FORMER FAVORITE · {String(index + 1).padStart(2, '0')}
                        </span>
                        <h3>
                          {trackId ? (
                            <a
                              href={`https://open.spotify.com/track/${trackId}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {item.title}{' '}
                              <ArrowUpRight size={15} aria-hidden="true" />
                            </a>
                          ) : (
                            item.title
                          )}
                        </h3>
                        <button
                          className="name-button"
                          onClick={() => onArtistJourney(item.artist_key)}
                        >
                          {item.artist}
                        </button>
                        <div className="explore-track-stats">
                          <span>
                            <strong>{number(item.plays)}</strong> recorded plays
                          </span>
                          <span>
                            <strong>{number(item.days_away)}</strong> days away
                          </span>
                        </div>
                        <small>Last heard {item.last_day}</small>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="explore-empty">
                <RotateCcw size={30} aria-hidden="true" />
                <h3>No former favorites meet this rule yet.</h3>
                <p>
                  Keep listening and your archive will reveal what is ready for
                  another spin.
                </p>
              </div>
            )}
            <p className="explore-footnote">
              The download includes only tracks with valid Spotify URIs. Local
              or unresolved tracks remain visible. Select an artist to see their
              full journey. This is a suggestion from your archive, not a
              Spotify recommendation.
            </p>
          </>
        )}
      </section>
    </>
  );
}
