import { lazy, Suspense, useState, type CSSProperties } from 'react';
import type { CatalogKind, Ranking, DashboardReport } from '../../shared/types';
import { hours, number } from '../../api';
import { Artwork } from '../Artwork';
import { Frame } from '../home/Frame';
import { identityColor } from '../motion/identityColor';
import type { StoryMedia } from '../../shared/listening-stories';
import './favorites.css';

const EntityDetails = lazy(() =>
  import('../EntityDetails').then((module) => ({
    default: module.EntityDetails,
  })),
);

export function TopLists({ report }: { report: DashboardReport }) {
  const [detail, setDetail] = useState<{
    kind: CatalogKind;
    item: Ranking;
  } | null>(null);
  const query = new URLSearchParams(
    Object.entries(report.filters).map(([k, v]) => [k, String(v)]),
  ).toString();
  const songLabel = report.filters.content === 'music' ? 'songs' : 'tracks';
  const open = (kind: CatalogKind, item: Ranking) => setDetail({ kind, item });
  // The leader takes a double frame; eight more fill the mosaic around it.
  const artists = report.artists.slice(0, 9);
  const leader = artists[0]?.count || 1;
  const share = (count: number) =>
    report.summary.events
      ? `${((count / report.summary.events) * 100).toFixed(1)}%`
      : '–';
  return (
    <div className="top-lists">
      <section className="portrait-section" aria-labelledby="top-artists">
        <div className="section-heading">
          <div>
            <span className="eyebrow">THE FACES OF YOUR ARCHIVE</span>
            <h2 id="top-artists">Top artists</h2>
          </div>
        </div>
        <ol className="artist-mosaic" aria-labelledby="top-artists">
          {artists.map((artist, index) => {
            const lead = index === 0;
            return (
              <li
                key={artist.key}
                className={`artist-tile${lead ? ' artist-tile-lead' : ''}`}
              >
                <Frame
                  className="artist-tile-art"
                  media={portrait(artist)}
                  name={artist.name}
                  identity={artist.key}
                  width={lead ? '640px' : '320px'}
                  sizes={lead ? '(max-width: 600px) 100vw, 50vw' : undefined}
                />
                <div className="artist-plate">
                  <span className="artist-rank">
                    {lead
                      ? 'No. 01 · Most recorded artist'
                      : String(rankOf(report.artists, artist)).padStart(2, '0')}
                  </span>
                  <button
                    className="name-button artist-name"
                    onClick={() => open('artist', artist)}
                  >
                    {artist.name}
                  </button>
                  <span className="artist-figures">
                    {number(artist.count)} events · {share(artist.count)}
                    {artist.measured_events > 0 &&
                      ` · ${hours(artist.measured_ms)} h measured`}
                  </span>
                  <span className="artist-bar" aria-hidden="true">
                    <span
                      style={
                        {
                          width: `${(artist.count / leader) * 100}%`,
                          '--frame-color': identityColor(artist.key),
                        } as CSSProperties
                      }
                    />
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
        {artists.length > 0 && (
          <p className="muted artist-mosaic-note">
            Share is each artist’s events out of all{' '}
            {number(report.summary.events)} counted events in this selection;
            the bar compares them with the leader.
          </p>
        )}
        {!artists.length && (
          <p className="muted">No artist names recorded in this selection.</p>
        )}
      </section>
      <div className="overview-library-grid">
        <section className="panel overview-songs">
          <div className="section-heading">
            <div>
              <span className="eyebrow">THE REPEAT FAVORITES</span>
              <h2>Top {songLabel}</h2>
            </div>
          </div>
          <ol className="overview-track-list">
            {report.tracks.slice(0, 5).map((item) => (
              <li key={item.key}>
                <span className="track-position">
                  {String(
                    1 +
                      report.tracks.filter((row) => row.count > item.count)
                        .length,
                  ).padStart(2, '0')}
                </span>
                <Artwork
                  item={item.catalog}
                  fallbackImage={item.album_artwork?.image}
                  name={item.name}
                  linked={false}
                />
                <div>
                  <button
                    className="name-button"
                    onClick={() => open('track', item)}
                  >
                    {item.name}
                  </button>
                  <small>{item.artist || 'Unknown artist'}</small>
                </div>
                <span className="track-count">
                  {number(item.count)}
                  <small>events</small>
                </span>
              </li>
            ))}
          </ol>
          {!report.tracks.length && (
            <p className="muted">No track names recorded in this selection.</p>
          )}
        </section>
        <section className="panel overview-albums">
          <div className="section-heading">
            <div>
              <span className="eyebrow">THE RECORD COLLECTION</span>
              <h2>Top albums</h2>
            </div>
          </div>
          <div className="sleeve-grid">
            {report.albums.slice(0, 3).map((item) => (
              <article className="sleeve-card" key={item.key}>
                <button
                  className="sleeve-cover"
                  aria-label={`View ${item.name}`}
                  onClick={() => open('album', item)}
                >
                  <Artwork
                    item={item.catalog}
                    fallbackImage={item.album_artwork?.image}
                    name={item.name}
                    linked={false}
                  />
                </button>
                <button
                  className="name-button"
                  onClick={() => open('album', item)}
                >
                  {item.name}
                </button>
                <p>{item.artist}</p>
                <small>{number(item.count)} events</small>
              </article>
            ))}
          </div>
          {!report.albums.length && (
            <p className="album-empty">
              Album names aren’t available in this selection. Your song and
              artist rankings still include every eligible event.
            </p>
          )}
          <p className="muted">Ranked from records that identify an album.</p>
        </section>
      </div>
      {detail && (
        <Suspense fallback={<p role="status">Loading listening details…</p>}>
          <EntityDetails
            kind={detail.kind}
            item={detail.item}
            query={query}
            timezone={report.filters.timezone}
            close={() => setDetail(null)}
          />
        </Suspense>
      )}
    </div>
  );
}

/** Competition rank: ties share the better position. */
function rankOf(rows: Ranking[], item: Ranking) {
  return 1 + rows.filter((row) => row.count > item.count).length;
}

/** The saved portrait, honouring an owner's override that hides artwork. */
function portrait(artist: Ranking): StoryMedia {
  const hidden = artist.catalog?.overrides?.image === null;
  return {
    image: hidden ? null : (artist.catalog?.image ?? null),
    kind: 'artist',
    name: artist.name,
    artwork_kind: 'artist',
  };
}
