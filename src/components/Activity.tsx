import { useEffect, useState } from 'react';
import { QueryFeedback } from './QueryFeedback';
import {
  Button,
  Empty,
  EmptyArchiveState,
  EmptySelectionState,
  diagnoseEmptySelection,
  filtersFromQuery,
  type FilterRecoveryActions,
} from './ui';
import type {
  ActivityHistoryItem,
  EntityDetailItem,
  Filters,
} from '../shared/types';
import { allFilters } from '../navigation';
import type { RecordedSpan } from './filters/period-years';
import { number } from '../api';
import { createFormatterCache } from '../shared/intl-cache';
import { useDebouncedValue, useRetainedQuery } from '../retained-query';
import {
  counted,
  formatContentType,
  formatPrecision,
  formatSource,
  formatTimestampKind,
} from '../shared/labels';
import { Artwork, SpotifyLink } from './Artwork';
import { EntityDetailsDialog } from './EntityDetailsDialog';
import { Search } from 'lucide-react';

const PAGE_SIZE = 50;
const activityDateTimeFormat = createFormatterCache(
  (timeZone: string) =>
    new Intl.DateTimeFormat(undefined, {
      timeZone,
      dateStyle: 'medium',
      timeStyle: 'short',
    }),
);

export function Activity({
  query,
  filters,
  archive,
  timezone,
  archiveEmpty,
  recovery,
  onOpenImport,
}: {
  query: string;
  filters?: Filters;
  archive?: RecordedSpan;
  timezone: string;
  archiveEmpty?: boolean;
  recovery?: FilterRecoveryActions;
  onOpenImport?: () => void;
}) {
  const [search, setSearch] = useState(
    () => new URLSearchParams(window.location.search).get('search') || '',
  );
  const debouncedSearch = useDebouncedValue(search.trim());
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const current = (params.get('search') ?? '').trim();
    if (debouncedSearch === current) return;
    if (debouncedSearch) params.set('search', debouncedSearch);
    else params.delete('search');
    const nextSearch = params.toString();
    const nextUrl = nextSearch ? '?' + nextSearch : window.location.pathname;
    window.history.replaceState(null, '', nextUrl);
  }, [debouncedSearch]);
  useEffect(() => {
    const syncFromUrl = () => {
      setSearch(
        new URLSearchParams(window.location.search).get('search') || '',
      );
    };
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, []);
  const [offset, setOffset] = useState(0);
  // Every new search term or global filter starts again on the first page.
  const [pagedSearch, setPagedSearch] = useState(debouncedSearch);
  const [pagedQuery, setPagedQuery] = useState(query);
  if (pagedSearch !== debouncedSearch || pagedQuery !== query) {
    setPagedSearch(debouncedSearch);
    setPagedQuery(query);
    setOffset(0);
  }
  const [selected, setSelected] = useState<EntityDetailItem | null>(null);
  const history = useRetainedQuery<{
    total: number;
    items: ActivityHistoryItem[];
    offset?: number;
  }>({
    queryKey: ['activity', query, offset, debouncedSearch],
    path: `/api/history?${query}&offset=${offset}&limit=${PAGE_SIZE}&search=${encodeURIComponent(debouncedSearch)}`,
  });
  const { data, isPlaceholderData } = history;
  const loaded = isPlaceholderData ? undefined : data;
  const [settledOffset, setSettledOffset] = useState(0);
  // The list can shrink under a later page; step back to its last page.
  if (
    loaded &&
    (loaded.offset === undefined || loaded.offset === offset) &&
    offset > 0 &&
    offset >= loaded.total
  ) {
    setOffset(
      Math.floor(Math.max(0, loaded.total - 1) / PAGE_SIZE) * PAGE_SIZE,
    );
  } else if (loaded && settledOffset !== offset) {
    setSettledOffset(offset);
  }
  const displayOffset = isPlaceholderData ? settledOffset : offset;
  const activeFilters = filters ?? filtersFromQuery(query);
  const isEmpty = Boolean(data && !isPlaceholderData && data.total === 0);
  const searchDiagnostics =
    isEmpty && debouncedSearch
      ? diagnoseEmptySelection({
          filters: activeFilters,
          capabilities: allFilters,
          archive,
        })
      : null;
  const hasNarrowedFilters = Boolean(
    searchDiagnostics &&
    (searchDiagnostics.periodNarrowed ||
      searchDiagnostics.anchorToday ||
      searchDiagnostics.contentNarrowed ||
      searchDiagnostics.countNarrowed),
  );
  const format = activityDateTimeFormat.get(timezone);
  return (
    <section className="ui-panel ui-section-body">
      <div className="ui-panel-heading is-section">
        <div>
          <h2 className="sr-only">Listening history</h2>
          <p>
            Original source timestamps in {timezone}. Exports report end time;
            API timestamps are provisional.
          </p>
        </div>
        <span className="ui-badge">
          {data ? counted(data.total, 'event') : '… events'}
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
          <label className="ui-search">
            Search history
            <span className="ui-search-field">
              <Search size={17} aria-hidden="true" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search artists, tracks and albums"
              />
            </span>
          </label>
          <QueryFeedback
            query={history}
            label="Loading history…"
            layout="table"
          />
          {data && data.total > 0 && (
            <div
              className="ui-table-scroll query-results is-stacked"
              aria-busy={isPlaceholderData}
            >
              <table className="ui-table-stacked ui-table-stacked-activity is-stacked">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>What you listened to</th>
                    <th>Time listened</th>
                    <th>Evidence</th>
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
                        <td className="ui-table-stacked-when">
                          {format.format(row.occurred_at)}
                          <span className="ui-table-subtext">
                            {formatTimestampKind(row.timestamp_kind)} ·{' '}
                            {formatPrecision(row.precision)}
                          </span>
                        </td>
                        <td className="ui-table-stacked-item">
                          <div className="ui-table-catalog">
                            <Artwork item={row.catalog} name={row.title} />
                            <div>
                              <button
                                className="ui-button is-text"
                                onClick={() =>
                                  setSelected({
                                    key:
                                      row.uri ||
                                      `local:${row.content_type}:${row.artist.normalize('NFC').trim().toLowerCase()}:${row.title.normalize('NFC').trim().toLowerCase()}`,
                                    name: row.title,
                                    artist: row.artist,
                                    uri: row.uri,
                                    catalog: row.catalog,
                                  })
                                }
                              >
                                {row.title}
                              </button>
                              <span className="ui-table-subtext">
                                {row.artist}
                                {row.album ? ' · ' + row.album : ''}
                              </span>
                              {row.content_type === 'music' &&
                                trackDurationMs !== null &&
                                timeSource !== 'track-duration' && (
                                  <span className="ui-table-subtext">
                                    Track length:{' '}
                                    {(trackDurationMs / 60000).toFixed(2)} min
                                  </span>
                                )}
                              <SpotifyLink
                                item={row.catalog}
                                uri={row.uri}
                                name={row.title}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="ui-table-stacked-duration">
                          {displayedMs === null
                            ? 'Unknown'
                            : (displayedMs / 60000).toFixed(2) + ' min'}
                          {timeSource === 'track-duration' && (
                            <span className="ui-table-subtext">
                              Track duration
                            </span>
                          )}
                          {timeSource === 'estimated' && (
                            <span className="ui-table-subtext">
                              Estimated from activity times
                            </span>
                          )}
                        </td>
                        <td className="ui-table-stacked-evidence">
                          <span className="ui-badge ui-table-stacked-badge">
                            {formatSource(row.source)}
                          </span>
                          <span className="ui-table-subtext">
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
          {isEmpty &&
            (debouncedSearch ? (
              <Empty
                title={`No events match “${debouncedSearch}”`}
                action={
                  <div className="ui-empty-selection-actions">
                    <Button variant="primary" onClick={() => setSearch('')}>
                      Clear search
                    </Button>
                    {searchDiagnostics?.periodNarrowed &&
                      recovery?.onAllHistory && (
                        <Button
                          variant="secondary"
                          onClick={recovery.onAllHistory}
                        >
                          Switch to All history
                        </Button>
                      )}
                    {hasNarrowedFilters && recovery?.onResetFilters && (
                      <Button
                        variant="secondary"
                        onClick={recovery.onResetFilters}
                      >
                        Reset filters
                      </Button>
                    )}
                  </div>
                }
              >
                {hasNarrowedFilters
                  ? 'No listening events match your search in the current filter selection. Clear the search or broaden your filters.'
                  : 'No listening events match your search. Try a different artist, track, or album, or clear the search.'}
              </Empty>
            ) : (
              <EmptySelectionState
                filters={activeFilters}
                capabilities={allFilters}
                archive={archive}
                recovery={recovery}
              />
            ))}
          {(!data || data.total > 0) && (
            <div className="ui-table-pagination">
              <button
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              >
                Previous
              </button>
              <span>
                {data === undefined
                  ? history.isFetching
                    ? 'Loading results…'
                    : '—'
                  : data.total
                    ? `${Math.min(displayOffset + 1, data.total)}–${Math.min(displayOffset + PAGE_SIZE, data.total)} of ${number(data.total)}`
                    : '0 results'}
              </span>
              <button
                disabled={!data || offset + PAGE_SIZE >= data.total}
                onClick={() => setOffset(offset + PAGE_SIZE)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
      <EntityDetailsDialog
        detail={selected ? { kind: 'track', item: selected } : null}
        query={query}
        timezone={timezone}
        onClose={() => setSelected(null)}
      />
    </section>
  );
}
