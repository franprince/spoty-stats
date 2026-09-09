import { useState } from 'react';
import type { Report, Ranking, CatalogKind } from '../shared/types';
import { hours, number } from '../api';
import { Artwork, SpotifyLink } from './Artwork';
import { EntityDetails } from './EntityDetails';

export function Rankings({ report, query }: { report: Report; query: string }) {
  const [kind, setKind] = useState<'tracks' | 'artists' | 'albums'>('tracks');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<{
    kind: CatalogKind;
    item: Ranking;
  } | null>(null);
  const items = report[kind];
  return (
    <section className="panel">
      <div className="section-heading">
        <div>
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
              onClick={() => setKind(k)}
              key={k}
            >
              {k}
            </button>
          ))}
        </div>
      </div>
      <label className="search">
        Filter these rankings
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Artist, track or album"
        />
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
              <th>{kind === 'artists' ? 'Credited artist' : 'Name'}</th>
              <th>Events</th>
              <th>Measured time</th>
            </tr>
          </thead>
          <tbody>
            {items
              .map((item, index) => ({ item, index }))
              .filter(({ item }) =>
                `${item.name} ${item.artist}`
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              )
              .map(({ item, index }) => (
                <tr key={item.key}>
                  <td className="rank">{String(index + 1).padStart(2, '0')}</td>
                  <td>
                    <div className="catalog-cell">
                      <Artwork
                        item={item.catalog}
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
      <p className="muted">
        Open a name for listening details. Artwork and catalog data come from
        your saved Spotify cache; missing images do not affect statistics.
      </p>
      {selected && (
        <EntityDetails
          kind={selected.kind}
          item={selected.item}
          query={query}
          timezone={report.filters.timezone}
          close={() => setSelected(null)}
        />
      )}
    </section>
  );
}
