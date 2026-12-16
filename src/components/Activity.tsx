import { useState } from 'react';
import { QueryFeedback } from './QueryFeedback';
import { EmptyArchiveState } from './ui';
import { useQuery } from '@tanstack/react-query';
import type { ActivityHistoryItem, Ranking } from '../shared/types';
import {
  formatContentType,
  formatPrecision,
  formatSource,
  formatTimestampKind,
} from '../shared/labels';
import { api, number } from '../api';
import { Artwork, SpotifyLink } from './Artwork';
import { EntityDetails } from './EntityDetails';
import { Search } from 'lucide-react';

export function Activity({
  query,
  timezone,
  archiveEmpty,
  onOpenImport,
}: {
  query: string;
  timezone: string;
  archiveEmpty?: boolean;
  onOpenImport?: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState(
    new URLSearchParams(window.location.search).get('search') || '',
  );
  const [selected, setSelected] = useState<Ranking | null>(null);
  const history = useQuery({
    queryKey: ['activity', query, offset, search],
    queryFn: () =>
      api<{
        total: number;
        items: ActivityHistoryItem[];
      }>(
        `/api/history?${query}&offset=${offset}&limit=50&search=${encodeURIComponent(search)}`,
      ),
  });
  const { data } = history;
  const format = new Intl.DateTimeFormat(undefined, {
    timeZone: timezone,
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return (
    <section className="panel ui-section-body activity-panel">
      <div className="section-heading">
        <div>
          <h2 className="sr-only">Listening history</h2>
          <p>
            Times shown in {timezone}. Exported files record when a play
            finished; recent plays from Spotify may be updated if a fuller
            export is imported later.
          </p>
        </div>
        <span className="badge">
          {data ? number(data.total) : '…'}{' '}
          {data?.total === 1 ? 'listen' : 'listens'}
        </span>
      </div>
      {archiveEmpty && !data?.total ? (
        <EmptyArchiveState
          variant="compact"
          title="Your archive is empty"
          description="Import your Spotify listening history to browse and search every recorded listen with original timestamps."
          onImport={onOpenImport}
        />
      ) : (
        <>
          <label className="search">
            Search history
            <span className="search-field">
              <Search size={17} aria-hidden="true" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setOffset(0);
                }}
                placeholder="Search artists, tracks and albums"
              />
            </span>
          </label>
          <QueryFeedback
            query={history}
            label="Loading history…"
            layout="table"
          />
          {data && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>When</th>
                    <th>What you listened to</th>
                    <th>Time listened</th>
                    <th>Source</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.items.map((row) => {
                    const trackDurationMs =
                      row.track_duration_ms ?? row.catalog?.duration_ms ?? null;
                    const timeSource =
                      row.activity_time_source ??
                      (row.ms_played !== null
                        ? 'measured'
                        : row.source === 'recent' &&
                            row.content_type === 'music' &&
                            trackDurationMs !== null
                          ? 'track-duration'
                          : 'unknown');
                    const displayedMs =
                      row.activity_listen_ms ??
                      (timeSource === 'track-duration'
                        ? trackDurationMs
                        : row.ms_played);
                    return (
                      <tr key={row.id}>
                        <td>
                          {format.format(row.occurred_at)}
                          <span className="subtext">
                            {formatTimestampKind(row.timestamp_kind)} ·{' '}
                            {formatPrecision(row.precision)}
                          </span>
                        </td>
                        <td>
                          <div className="catalog-cell">
                            <Artwork item={row.catalog} name={row.title} />
                            <div>
                              <button
                                className="name-button"
                                onClick={() =>
                                  setSelected({
                                    key:
                                      row.uri ||
                                      `local:${row.content_type}:${row.artist.normalize('NFC').trim().toLowerCase()}:${row.title.normalize('NFC').trim().toLowerCase()}`,
                                    name: row.title,
                                    artist: row.artist,
                                    uri: row.uri,
                                    count: 1,
                                    measured_ms: row.ms_played ?? 0,
                                    measured_events: Number(
                                      row.ms_played !== null,
                                    ),
                                    first_observed: new Date(
                                      row.occurred_at,
                                    ).toISOString(),
                                    catalog: row.catalog,
                                  })
                                }
                              >
                                {row.title}
                              </button>
                              <span className="subtext">
                                {row.artist}
                                {row.album ? ' · ' + row.album : ''}
                              </span>
                              {row.content_type === 'music' &&
                                trackDurationMs !== null &&
                                timeSource !== 'track-duration' && (
                                  <span className="subtext">
                                    Track length:{' '}
                                    {(trackDurationMs / 60000).toFixed(2)} min
                                  </span>
                                )}
                              <SpotifyLink item={row.catalog} uri={row.uri} />
                            </div>
                          </div>
                        </td>
                        <td>
                          {displayedMs === null
                            ? 'Unknown'
                            : (displayedMs / 60000).toFixed(2) + ' min'}
                          {timeSource === 'track-duration' && (
                            <span className="subtext">Track duration</span>
                          )}
                          {timeSource === 'estimated' && (
                            <span className="subtext">
                              Estimated from activity times
                            </span>
                          )}
                        </td>
                        <td>
                          <span className="badge">
                            {formatSource(row.source)}
                          </span>
                          <span className="subtext">
                            {formatContentType(row.content_type)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {data && !data.total && (
            <p className="empty">No listens match these filters.</p>
          )}
          <div className="pagination">
            <button
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - 50))}
            >
              Previous
            </button>
            <span>
              {data?.total
                ? `${offset + 1}–${Math.min(offset + 50, data.total)} of ${number(data.total)}`
                : '0 results'}
            </span>
            <button
              disabled={!data || offset + 50 >= data.total}
              onClick={() => setOffset(offset + 50)}
            >
              Next
            </button>
          </div>
        </>
      )}
      {selected && (
        <EntityDetails
          kind="track"
          item={selected}
          query={query}
          timezone={timezone}
          close={() => setSelected(null)}
        />
      )}
    </section>
  );
}
