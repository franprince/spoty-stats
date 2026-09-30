import { lazy, Suspense, useState } from 'react';
import type { DashboardReport, Ranking, CatalogKind } from '../shared/types';
import { hours, number } from '../api';
import { Artwork, SpotifyLink } from './Artwork';
const EntityDetails = lazy(() =>
  import('./EntityDetails').then((module) => ({
    default: module.EntityDetails,
  })),
);
import { ArrowUpRight, Search, Trophy } from 'lucide-react';

export function Rankings({
  report,
  query,
  initialKind = 'tracks',
  onKindChange,
}: {
  report: DashboardReport;
  query: string;
  initialKind?: 'tracks' | 'artists' | 'albums';
  onKindChange?: (kind: 'tracks' | 'artists' | 'albums') => void;
}) {
  const [kind, setKind] = useState<'tracks' | 'artists' | 'albums'>(
    initialKind,
  );
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<{
    kind: CatalogKind;
    item: Ranking;
  } | null>(null);
  const items = report[kind];
  const filtered = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) =>
      `${item.name} ${item.artist} ${(item.artist_names ?? []).join(' ')}`
        .toLowerCase()
        .includes(search.toLowerCase()),
    );
  return (
    <section className="panel rankings-panel">
      <div className="section-heading">
        <div>
          <span className="eyebrow">THE ONES THAT STAY WITH YOU</span>
          <h2>Your most recorded {kind}</h2>
          <p>
            Up to 100 results · ranked by events, then measured listening time
          </p>
        </div>
        <div className="segmented">
          {(['tracks', 'artists', 'albums'] as const).map((k) => (
            <button
              aria-pressed={kind === k}
              className={kind === k ? 'selected' : ''}
              onClick={() => {
                setKind(k);
                onKindChange?.(k);
              }}
              key={k}
            >
              {k}
            </button>
          ))}
        </div>
      </div>
      {!search && items.length > 0 && (
        <div className="ranking-highlights">
          {items.slice(0, 3).map((item, index) => (
            <article className="ranking-highlight" key={item.key}>
              <span className="podium-rank">
                {index === 0 ? <Trophy size={16} aria-hidden="true" /> : null}{' '}
                No. {index + 1}
              </span>
              <Artwork
                item={item.catalog}
                fallbackImage={item.album_artwork?.image}
                name={item.name}
                artist={kind === 'artists'}
                large
              />
              <button
                className="name-button"
                onClick={() =>
                  setSelected({ kind: kind.slice(0, -1) as CatalogKind, item })
                }
              >
                {item.name} <ArrowUpRight size={14} aria-hidden="true" />
              </button>
              <p>
                {kind === 'artists'
                  ? `${number(item.count)} recorded events`
                  : item.artist}
              </p>
              {kind !== 'artists' && (
                <span className="subtext">
                  {number(item.count)} recorded events
                </span>
              )}
            </article>
          ))}
        </div>
      )}
      <label className="search">
        Filter these rankings
        <span className="search-field">
          <Search size={17} aria-hidden="true" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Artist, track or album"
          />
        </span>
      </label>
      {kind === 'albums' && (
        <p className="notice">
          Standard exports do not include album names. These rankings cover only
          records that identify an album.
        </p>
      )}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Rank</th>
              <th>{kind === 'artists' ? 'Artist' : 'Name'}</th>
              <th>Events</th>
              <th>Measured time</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(({ item, index }) => (
              <tr key={item.key}>
                <td className="rank">{String(index + 1).padStart(2, '0')}</td>
                <td>
                  <div className="catalog-cell">
                    <Artwork
                      item={item.catalog}
                      fallbackImage={item.album_artwork?.image}
                      name={item.name}
                      artist={kind === 'artists'}
                    />
                    <div>
                      <button
                        className="name-button"
                        onClick={() =>
                          setSelected({
                            kind: kind.slice(0, -1) as CatalogKind,
                            item,
                          })
                        }
                      >
                        {item.name}
                      </button>
                      {kind === 'artists' &&
                        item.artist_names &&
                        item.artist_names.length > 1 && (
                          <span
                            className="subtext"
                            title={item.artist_names.join(' · ')}
                          >
                            Merged {item.artist_names.length} artist names
                          </span>
                        )}
                      {kind !== 'artists' && (
                        <span className="subtext">{item.artist}</span>
                      )}
                      {kind === 'tracks' && !item.uri && (
                        <span className="subtext">
                          Identity based on source names
                        </span>
                      )}
                      <SpotifyLink
                        item={item.catalog}
                        uri={kind === 'tracks' ? item.uri : null}
                      />
                    </div>
                  </div>
                </td>
                <td>{number(item.count)}</td>
                <td>
                  {item.measured_events
                    ? hours(item.measured_ms) + ' hrs'
                    : 'Unknown'}
                  {item.measured_events < item.count && (
                    <span className="subtext">
                      {number(item.measured_events)} measured events
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!items.length && (
        <p className="empty">No rankings for this selection.</p>
      )}
      {!!items.length && !filtered.length && (
        <p className="empty">
          No rankings match “{search}”. Try another artist or title.
        </p>
      )}
      <p className="muted">
        Open a name for listening details. Artwork and catalog data come from
        your saved catalog; missing images do not affect statistics.
      </p>
      {selected && (
        <Suspense fallback={<p role="status">Loading listening details…</p>}>
          <EntityDetails
            kind={selected.kind}
            item={selected.item}
            query={query}
            timezone={report.filters.timezone}
            close={() => setSelected(null)}
          />
        </Suspense>
      )}
    </section>
  );
}
