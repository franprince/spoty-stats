import { lazy, Suspense, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { CatalogKind, Ranking, DashboardReport } from '../../shared/types';
import { number } from '../../api';
import { Artwork } from '../Artwork';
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
  return (
    <div className="top-lists">
      <section className="portrait-section">
        <div className="section-heading">
          <div>
            <span className="eyebrow">THE FAMILIAR FACES</span>
            <h2>Top artists</h2>
          </div>
        </div>
        <div className="portrait-grid">
          {report.artists.slice(0, 6).map((artist) => (
            <article className="portrait-card" key={artist.key}>
              <button
                className="portrait-image"
                aria-label={`View ${artist.name}`}
                onClick={() => open('artist', artist)}
              >
                <Artwork
                  item={artist.catalog}
                  name={artist.name}
                  artist
                  linked={false}
                />
                <span className="portrait-number">
                  {String(
                    1 +
                      report.artists.filter((item) => item.count > artist.count)
                        .length,
                  ).padStart(2, '0')}
                </span>
              </button>
              <button
                className="portrait-name"
                onClick={() => open('artist', artist)}
              >
                {artist.name}
                <ArrowUpRight size={14} aria-hidden="true" />
              </button>
              <span>{number(artist.count)} events</span>
            </article>
          ))}
        </div>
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
