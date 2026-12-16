import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { DashboardReport, Ranking, CatalogKind } from '../shared/types';
import {
  isMetadataRankingKind,
  rankingKinds,
  rankingSearchLimit,
  reportRankingLimit,
  type EntityRankingKind,
  type RankedItem,
  type RankingKind,
  type RankingPage,
} from '../shared/rankings';
import { api, number } from '../api';
import { Artwork, SpotifyLink } from './Artwork';
import { AnalyticsSkeleton, QueryFeedback } from './QueryFeedback';
import { ErrorBoundary } from './ui';
import { lazyWithRetry } from '../lib/lazy-recovery';
import { TimeListened } from './favorites/TimeListened';
const EntityDetails = lazyWithRetry(
  () =>
    import('./EntityDetails').then((module) => ({
      default: module.EntityDetails,
    })),
  { key: 'rankings-entity-details' },
);
// Genres and decades are their own view, loaded only when one is opened.
const MetadataRankings = lazyWithRetry(
  () =>
    import('./favorites/MetadataRankings').then((module) => ({
      default: module.MetadataRankings,
    })),
  { key: 'rankings-metadata' },
);
import { ArrowUpRight, Search, Trophy } from 'lucide-react';
import './favorites/rankings.css';

const pageSize = 50;
const searchDelayMs = 250;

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

/** The first page as the loaded report already knows it; the total may not be. */
function reportPage(
  report: DashboardReport,
  kind: EntityRankingKind,
): Shown | undefined {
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
            : null,
    items: leaders
      .slice(0, pageSize)
      .map((item, index) => ({ ...item, rank: index + 1 })),
  };
}

export function Rankings({
  report,
  query,
  initialKind = 'tracks',
  onKindChange,
}: {
  report: DashboardReport;
  query: string;
  initialKind?: RankingKind;
  onKindChange?: (kind: RankingKind) => void;
}) {
  const [kind, setKind] = useState<RankingKind>(initialKind);
  const heading = (
    <div className="section-heading">
      <div>
        <span className="eyebrow">THE ONES THAT STAY WITH YOU</span>
        <h2>Your most recorded {kind}</h2>
        <p>
          {isMetadataRankingKind(kind)
            ? 'Counted music listens described by your saved catalog · ranked by listens, then measured listening time'
            : `Every ranked entry in this selection, ${pageSize} per page · ranked by events, then measured listening time`}
        </p>
      </div>
      <div className="segmented">
        {rankingKinds.map((k) => (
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
  );
  if (isMetadataRankingKind(kind))
    return (
      <section className="panel rankings-panel">
        {heading}
        <ErrorBoundary
          tier="section"
          name={`Your most recorded ${kind}`}
          subject="these rankings"
          resetKey={`${kind}:${query}`}
        >
          <Suspense fallback={<AnalyticsSkeleton label="Loading rankings…" />}>
            <MetadataRankings
              key={kind}
              kind={kind}
              query={query}
              filters={report.filters}
            />
          </Suspense>
        </ErrorBoundary>
      </section>
    );
  return (
    <EntityRankings
      kind={kind}
      heading={heading}
      report={report}
      query={query}
    />
  );
}

function EntityRankings({
  kind,
  heading,
  report,
  query,
}: {
  kind: EntityRankingKind;
  heading: ReactNode;
  report: DashboardReport;
  query: string;
}) {
  const [search, setSearch] = useState('');
  // The search the server was last asked for; typing settles before it changes.
  const [term, setTerm] = useState('');
  // A page belongs to the ranking it was opened in; another kind starts over.
  const [page, setPage] = useState({ kind, offset: 0 });
  const offset = page.kind === kind ? page.offset : 0;
  const setOffset = (next: number) => setPage({ kind, offset: next });
  const [selected, setSelected] = useState<{
    kind: CatalogKind;
    item: Ranking;
  } | null>(null);
  const table = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const next = search.trim();
    if (next === term) return;
    const timer = setTimeout(() => {
      setTerm(next);
      setPage((current) => ({ ...current, offset: 0 }));
    }, searchDelayMs);
    return () => clearTimeout(timer);
  }, [search, term]);
  const rankings = useQuery({
    queryKey: ['rankings', query, kind, offset, term],
    queryFn: ({ signal }) =>
      api<RankingPage>(
        `/api/rankings?${query}&` +
          new URLSearchParams({
            kind,
            offset: String(offset),
            limit: String(pageSize),
            search: term,
          }),
        { signal },
      ),
    // Keep the previous page of the same ranking visible while the next loads.
    placeholderData: (previous) =>
      previous?.kind === kind ? previous : undefined,
  });
  const loaded = rankings.isPlaceholderData ? undefined : rankings.data;
  // The list can shrink under a later page; step back to its last page.
  if (
    loaded &&
    loaded.offset === offset &&
    offset > 0 &&
    offset >= loaded.total
  )
    setOffset(Math.floor(Math.max(0, loaded.total - 1) / pageSize) * pageSize);
  const details = kindDetails[kind];
  const leaders =
    (report as Partial<Record<EntityRankingKind, Ranking[]>>)[kind] ?? [];
  const seed = offset === 0 && !term ? reportPage(report, kind) : undefined;
  // Loaded results first, then what the report already holds, then the last page.
  const shown: Shown | undefined = loaded ?? seed ?? rankings.data;
  const seeded = !!shown && shown === seed;
  // An earlier page standing in while this one loads describes another request.
  const stale = !!shown && !seeded && shown !== loaded;
  const total = shown?.total ?? null;
  const open = (item: Ranking) => setSelected({ kind: details.entity, item });
  const go = (next: number) => {
    setOffset(next);
    table.current?.scrollIntoView?.({ block: 'start' });
  };
  return (
    <section className="panel rankings-panel">
      {heading}
      {!term && leaders.length > 0 && (
        <div className="ranking-highlights">
          {leaders.slice(0, 3).map((item, index) => (
            <article className="ranking-highlight" key={item.key}>
              <span className="podium-rank">
                {index === 0 ? <Trophy size={16} aria-hidden="true" /> : null}{' '}
                No. {index + 1}
              </span>
              <Artwork
                item={item.catalog}
                fallbackImage={item.album_artwork?.image}
                name={item.name}
                artistKey={kind === 'artists' ? item.key : undefined}
                large
              />
              <button className="name-button" onClick={() => open(item)}>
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
        Search these rankings
        <span className="search-field">
          <Search size={17} aria-hidden="true" />
          <input
            value={search}
            maxLength={rankingSearchLimit}
            onChange={(e) => {
              setSearch(e.target.value);
              // Clearing the search restores the full list without a pause.
              if (!e.target.value.trim()) {
                setTerm('');
                setOffset(0);
              }
            }}
            placeholder="Artist, track or album"
          />
        </span>
      </label>
      <p className="ranking-count" aria-live="polite">
        {total === null
          ? 'Counting results…'
          : `${number(total)} ${total === 1 ? 'result' : 'results'}` +
            (term && !stale ? ` for “${term}”` : '')}
      </p>
      {details.notice && <p className="notice">{details.notice}</p>}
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
      {shown && (
        <div
          className="table-scroll ranking-table"
          ref={table}
          aria-busy={stale}
        >
          <table>
            <thead>
              <tr>
                <th>Rank</th>
                <th>{details.column}</th>
                <th>Events</th>
                <th>Time listened</th>
              </tr>
            </thead>
            <tbody>
              {shown.items.map((item) => (
                <tr key={item.key}>
                  <td className="rank">{String(item.rank).padStart(2, '0')}</td>
                  <td>
                    <div className="catalog-cell">
                      <Artwork
                        item={item.catalog}
                        fallbackImage={item.album_artwork?.image}
                        name={item.name}
                        artistKey={kind === 'artists' ? item.key : undefined}
                      />
                      <div>
                        <button
                          className="name-button"
                          onClick={() => open(item)}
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
                    <TimeListened item={item} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total === 0 &&
        !stale &&
        (term ? (
          <p className="empty">
            No rankings match “{term}”. Try another artist or title.
          </p>
        ) : (
          <p className="empty">No rankings for this selection.</p>
        ))}
      {shown && (total === null || total > pageSize) && (
        <nav className="pagination" aria-label="Ranking pages">
          <button
            disabled={offset === 0}
            onClick={() => go(Math.max(0, offset - pageSize))}
          >
            Previous
          </button>
          <span>
            {`${number(offset + 1)}–${number(
              total === null
                ? offset + pageSize
                : Math.min(offset + pageSize, total),
            )}` + (total === null ? '' : ` of ${number(total)}`)}
          </span>
          <button
            disabled={total !== null && offset + pageSize >= total}
            onClick={() => go(offset + pageSize)}
          >
            Next
          </button>
        </nav>
      )}
      <p className="muted">
        Open a name for listening details. Artwork and catalog data come from
        your saved catalog; missing images do not affect statistics.
      </p>
      {selected && (
        <ErrorBoundary
          tier="widget"
          name="Listening details"
          resetKey={selected.item.key}
          onDismiss={() => setSelected(null)}
        >
          <Suspense fallback={<p role="status">Loading listening details…</p>}>
            <EntityDetails
              kind={selected.kind}
              item={selected.item}
              query={query}
              timezone={report.filters.timezone}
              close={() => setSelected(null)}
            />
          </Suspense>
        </ErrorBoundary>
      )}
    </section>
  );
}
