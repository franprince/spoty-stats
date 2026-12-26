import { Suspense, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type {
  DashboardReport,
  Filters,
  Ranking,
  CatalogKind,
} from '../shared/types';
import {
  isMetadataRankingKind,
  rankingKinds,
  reportRankingLimit,
  type EntityRankingKind,
  type RankedItem,
  type RankingKind,
  type RankingPage,
  type RankingSort,
} from '../shared/rankings';
import { allFilters } from '../navigation';
import { hours, number } from '../api';
import { Artwork, SpotifyLink } from './Artwork';
import { QueryFeedback } from './QueryFeedback';
import { SectionShell } from './SectionShell';
import {
  Empty,
  EmptySearchState,
  EmptySelectionState,
  ErrorBoundary,
  diagnoseEmptySelection,
  filtersFromQuery,
  hasNarrowedFilters,
  useHorizontalOverflow,
  type FilteredViewProps,
} from './ui';
import { lazyWithRetry } from '../lib/lazy-recovery';
import { TimeListened } from './favorites/TimeListened';
import {
  fetchRankingPage,
  pageSize,
  rankingPageQueryKey,
  useRankingQuery,
  useRankingSort,
} from './favorites/ranking-query';
import {
  RankingPagination,
  RankingSearchField,
  RankingSortControl,
} from './favorites/RankingControls';
import { listens } from './favorites/countdown-copy';
import { EntityDetailsDialog } from './EntityDetailsDialog';
const CountdownModal = lazyWithRetry(
  () =>
    import('./favorites/TopLists').then((module) => ({
      default: module.CountdownModal,
    })),
  { key: 'rankings-countdown' },
);
// Genres and decades are their own view, loaded only when one is opened.
const MetadataRankings = lazyWithRetry(
  () =>
    import('./favorites/MetadataRankings').then((module) => ({
      default: module.MetadataRankings,
    })),
  { key: 'rankings-metadata' },
);
import './favorites/rankings.css';

/**
 * What each record-based ranking kind opens and how it is labelled. New kinds
 * add an entry; kinds counted from the saved catalog live in MetadataRankings.
 */
const kindDetails: Record<
  EntityRankingKind,
  { entity: CatalogKind; column: string; notice?: string }
> = {
  tracks: { entity: 'track', column: 'Name' },
  artists: { entity: 'artist', column: 'Artist' },
  albums: {
    entity: 'album',
    column: 'Name',
    notice:
      'Standard exports do not include album names. These rankings cover only records that identify an album.',
  },
};

type Shown = { total: number | null; items: RankedItem[] };

/** A page the loaded report already holds; the total may still be unknown. */
function reportPage(
  report: DashboardReport,
  kind: EntityRankingKind,
  offset: number,
): Shown | undefined {
  if (offset < 0 || offset + pageSize > reportRankingLimit) return undefined;
  const leaders = (report as Partial<Record<EntityRankingKind, Ranking[]>>)[
    kind
  ];
  if (!leaders) return undefined;
  return {
    total:
      leaders.length < reportRankingLimit
        ? leaders.length
        : kind === 'tracks'
          ? report.summary.unique_tracks
          : kind === 'artists'
            ? report.summary.unique_artists
            : (report.summary.unique_albums ?? null),
    items: leaders
      .slice(offset, offset + pageSize)
      .map((item, index) => ({ ...item, rank: offset + index + 1 })),
  };
}

export function Rankings({
  report,
  query,
  filters,
  archive,
  recovery,
  initialKind = 'tracks',
  onKindChange,
  onOpenWeekly,
}: FilteredViewProps & {
  report: DashboardReport;
  initialKind?: RankingKind;
  onKindChange?: (kind: RankingKind) => void;
  onOpenWeekly?: () => void;
}) {
  const activeFilters: Filters = filters ?? {
    ...filtersFromQuery(query),
    ...report.filters,
  };
  const [kind, setKind] = useState<RankingKind>(initialKind);
  const [sort, setSort] = useRankingSort();
  const [prevInitialKind, setPrevInitialKind] =
    useState<RankingKind>(initialKind);
  if (prevInitialKind !== initialKind) {
    setPrevInitialKind(initialKind);
    setKind(initialKind);
  }
  const { ref: categoryRef, more: categoryMore } =
    useHorizontalOverflow<HTMLDivElement>(kind);
  const title =
    sort === 'measured_time'
      ? `Your most listened ${kind}`
      : `Your most recorded ${kind}`;
  const heading = (
    <div className="ui-panel-heading is-section">
      <div>
        <span className="ui-kicker is-row">Favorites / Top lists</span>
        <h2>{title}</h2>
      </div>
      <div
        className="ranking-category-frame"
        data-more-start={categoryMore.start ? '' : undefined}
        data-more-end={categoryMore.end ? '' : undefined}
      >
        <div
          ref={categoryRef}
          className="ui-chips is-segmented"
          role="group"
          aria-label="Ranking category"
        >
          {rankingKinds.map((k) => (
            <button
              type="button"
              aria-pressed={kind === k}
              className="ui-chip"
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
    </div>
  );
  if (isMetadataRankingKind(kind))
    return (
      <section className="ui-panel rankings-panel">
        {heading}
        <SectionShell
          name={title}
          subject="these rankings"
          resetKey={`${kind}:${query}`}
          loadingLabel="Loading rankings…"
        >
          <MetadataRankings
            key={kind}
            kind={kind}
            query={query}
            filters={activeFilters}
            archive={archive}
            recovery={recovery}
            sort={sort}
            onSortChange={setSort}
          />
        </SectionShell>
      </section>
    );
  return (
    <EntityRankings
      kind={kind}
      sort={sort}
      onSortChange={setSort}
      heading={heading}
      report={report}
      query={query}
      filters={activeFilters}
      archive={archive}
      recovery={recovery}
      onOpenWeekly={onOpenWeekly}
    />
  );
}

function EntityRankings({
  kind,
  sort,
  onSortChange,
  heading,
  report,
  query,
  filters,
  archive,
  recovery,
  onOpenWeekly,
}: FilteredViewProps & {
  kind: EntityRankingKind;
  sort: RankingSort;
  onSortChange: (next: RankingSort) => void;
  heading: ReactNode;
  report: DashboardReport;
  filters: Filters;
  onOpenWeekly?: () => void;
}) {
  const {
    search,
    term,
    offset,
    onSearchChange,
    rankings,
    loaded,
    tableRef,
    go,
  } = useRankingQuery<RankingPage>(
    kind,
    query,
    ({ offset, term, sort: activeSort }) => {
      if (activeSort === 'measured_time' || term) return true;
      const page = reportPage(report, kind, offset);
      return !page || page.total === null;
    },
    sort,
  );
  // Shares the page-1 queryKey with useRankingQuery so React Query deduplicates
  // it on page 1 while keeping the No. 1 spotlight and countdown aligned on later pages.
  const measuredLeadersQuery = useQuery({
    queryKey: rankingPageQueryKey(query, kind, 'measured_time', 0, ''),
    queryFn: ({ signal }) =>
      fetchRankingPage<RankingPage>(
        query,
        kind,
        'measured_time',
        0,
        '',
        signal,
      ),
    enabled: sort === 'measured_time',
  });
  const [selected, setSelected] = useState<{
    kind: CatalogKind;
    item: Ranking;
  } | null>(null);
  const [countdownOpen, setCountdownOpen] = useState(false);
  const details = kindDetails[kind];
  const leaders =
    sort === 'measured_time'
      ? (measuredLeadersQuery.data?.items ?? [])
      : ((report as Partial<Record<EntityRankingKind, Ranking[]>>)[kind] ?? []);
  const seed =
    sort === 'events' && !term ? reportPage(report, kind, offset) : undefined;
  // Loaded results first, then what the report already holds, then the last page.
  const shown: Shown | undefined = loaded ?? seed ?? rankings.data;
  const seeded = !!shown && shown === seed;
  // An earlier page standing in while this one loads describes another request.
  const stale = !!shown && !seeded && shown !== loaded;
  const total = shown?.total ?? null;
  const isEmpty = total === 0 && !stale;
  const hasNarrowedSelection =
    isEmpty &&
    !term &&
    hasNarrowedFilters(
      diagnoseEmptySelection({
        filters,
        capabilities: allFilters,
        archive,
        resolvedPeriod: report.period,
      }),
    );
  const open = (item: Ranking) => setSelected({ kind: details.entity, item });
  const leader = leaders[0];
  const tiedAtOne =
    !!leader &&
    leaders.length > 1 &&
    (sort === 'measured_time'
      ? leaders[1].measured_ms === leader.measured_ms
      : leaders[1].count === leader.count);
  const allTime = !report.period?.from && !report.period?.to;
  const hasWeekly = report.summary.events > 0;

  return (
    <section className="ui-panel rankings-panel">
      {heading}
      {!term && leader && (
        <section
          className="ranking-spotlight"
          aria-label="Number one spotlight"
        >
          <div className="ranking-spotlight-main">
            <Artwork
              item={leader.catalog}
              fallbackImage={leader.album_artwork?.image}
              name={leader.name}
              artistKey={kind === 'artists' ? leader.key : undefined}
            />
            <div className="ranking-spotlight-copy">
              <p className="ranking-spotlight-kicker">
                <span className="ranking-spotlight-rank">No. 1</span>
                {tiedAtOne ? ' · Tied' : ''}
                {allTime ? ' · All time' : ''}
                {sort === 'measured_time' ? ' · Measured time' : ''}
              </p>
              <div className="ranking-spotlight-title">
                <button
                  type="button"
                  className="ui-button is-text"
                  onClick={() => open(leader)}
                >
                  {leader.name}
                </button>
                <span className="ranking-spotlight-meta">
                  {kind !== 'artists' && leader.artist
                    ? `${leader.artist} · `
                    : ''}
                  {sort === 'measured_time' ? (
                    <>
                      {leader.measured_events > 0
                        ? `${hours(leader.measured_ms)} h measured`
                        : '0 measured'}
                      {' · '}
                      {listens(leader.count)}
                    </>
                  ) : (
                    <>
                      {listens(leader.count)}
                      {leader.measured_events > 0
                        ? ` · ${hours(leader.measured_ms)} h measured`
                        : ''}
                    </>
                  )}
                </span>
              </div>
            </div>
          </div>
          <div className="ranking-spotlight-actions">
            {hasWeekly && onOpenWeekly && (
              <span className="ranking-spotlight-weekly">
                Latest week:{' '}
                <button
                  type="button"
                  className="ranking-spotlight-link"
                  onClick={onOpenWeekly}
                >
                  See weekly favorites
                </button>
              </span>
            )}
            <button
              type="button"
              className="ranking-spotlight-play"
              onClick={() => setCountdownOpen(true)}
            >
              Play countdown
            </button>
          </div>
        </section>
      )}
      <div className="ranking-search-bar">
        <div className="ranking-search-controls">
          <RankingSearchField
            label="Search these rankings"
            placeholder="Artist, track or album"
            value={search}
            onChange={onSearchChange}
          />
          <RankingSortControl value={sort} onChange={onSortChange} />
        </div>
        <p className="ranking-count" aria-live="polite">
          {total === null
            ? 'Counting results…'
            : `${number(total)} ${total === 1 ? 'result' : 'results'}` +
              (term && !stale ? ` for “${term}”` : '')}
        </p>
      </div>
      {details.notice && <p className="ui-notice">{details.notice}</p>}
      <QueryFeedback
        query={{
          data: shown,
          error: rankings.error,
          isFetching: rankings.isFetching,
          isPaused: rankings.isPaused,
          refetch: rankings.refetch,
        }}
        label="Loading rankings…"
        layout="table"
        // The report's own first page needs no notice while its total arrives.
        enabled={!(seeded && rankings.isFetching)}
      />
      {shown && (total === null || total > 0 || stale) && (
        <div
          className="ui-table-scroll ranking-table is-stacked"
          ref={tableRef}
          aria-busy={stale}
        >
          <table className="ui-table-stacked ui-table-stacked-ranking is-stacked">
            <thead>
              <tr>
                <th>Rank</th>
                <th>{details.column}</th>
                <th
                  className={
                    sort === 'events' ? 'ranking-col-active' : undefined
                  }
                  aria-sort={sort === 'events' ? 'descending' : undefined}
                >
                  Events
                </th>
                <th
                  className={
                    sort === 'measured_time' ? 'ranking-col-active' : undefined
                  }
                  aria-sort={
                    sort === 'measured_time' ? 'descending' : undefined
                  }
                >
                  Time listened
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.items.map((item) => (
                <tr key={item.key}>
                  <td className="ui-table-rank">
                    {String(item.rank).padStart(2, '0')}
                  </td>
                  <td className="ui-table-stacked-item">
                    <div className="ui-table-catalog">
                      <Artwork
                        item={item.catalog}
                        fallbackImage={item.album_artwork?.image}
                        name={item.name}
                        artistKey={kind === 'artists' ? item.key : undefined}
                      />
                      <div>
                        <button
                          type="button"
                          className="ui-button is-text"
                          onClick={() => open(item)}
                        >
                          {item.name}
                        </button>
                        {kind === 'artists' &&
                          item.artist_names &&
                          item.artist_names.length > 1 && (
                            <span
                              className="ui-table-subtext"
                              title={item.artist_names.join(' · ')}
                            >
                              Merged {item.artist_names.length} artist names
                            </span>
                          )}
                        {kind !== 'artists' && (
                          <span className="ui-table-subtext">
                            {item.artist}
                          </span>
                        )}
                        {kind === 'tracks' && !item.uri && (
                          <span className="ui-table-subtext">
                            Identity based on source names
                          </span>
                        )}
                        <SpotifyLink
                          item={item.catalog}
                          uri={kind === 'tracks' ? item.uri : null}
                          name={item.name}
                        />
                      </div>
                    </div>
                  </td>
                  <td
                    className={
                      item.rank === 1 && sort === 'events'
                        ? 'ui-table-stacked-events ranking-cell-leader'
                        : 'ui-table-stacked-events'
                    }
                    data-label="Events"
                  >
                    {number(item.count)}
                  </td>
                  <td
                    className={
                      item.rank === 1 && sort === 'measured_time'
                        ? 'ui-table-stacked-time ranking-cell-leader'
                        : 'ui-table-stacked-time'
                    }
                  >
                    <TimeListened item={item} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {isEmpty &&
        (term ? (
          <EmptySearchState
            variant="inset"
            filters={filters}
            capabilities={allFilters}
            archive={archive}
            resolvedPeriod={report.period}
            title={`No rankings match “${term}”`}
            narrowedDescription="No rankings match your search in the current filter selection. Clear the search or broaden your filters."
            defaultDescription="No rankings match your search. Try another artist, track, or album, or clear the search."
            onClearSearch={() => onSearchChange('')}
            recovery={recovery}
          />
        ) : hasNarrowedSelection ? (
          <EmptySelectionState
            variant="inset"
            filters={filters}
            capabilities={allFilters}
            archive={archive}
            resolvedPeriod={report.period}
            title="No rankings for this selection"
            recovery={recovery}
          />
        ) : (
          <Empty className="is-inset" title="No rankings for this selection." />
        ))}
      {shown && (
        <RankingPagination offset={offset} total={total} onPageChange={go} />
      )}
      <p className="ui-muted">
        Open a name for listening details. Artwork and catalog data come from
        your saved catalog; missing images do not affect statistics.
      </p>
      <EntityDetailsDialog
        detail={selected}
        query={query}
        timezone={report.filters.timezone}
        onClose={() => setSelected(null)}
      />
      {countdownOpen && (
        <ErrorBoundary
          tier="widget"
          name="Countdown"
          onDismiss={() => setCountdownOpen(false)}
        >
          <Suspense fallback={<p role="status">Opening countdown…</p>}>
            <CountdownModal
              report={report}
              kind={kind}
              sort={sort}
              leaders={sort === 'measured_time' ? leaders : undefined}
              onClose={() => setCountdownOpen(false)}
            />
          </Suspense>
        </ErrorBoundary>
      )}
    </section>
  );
}
