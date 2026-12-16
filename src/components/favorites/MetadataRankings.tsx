import { Fragment, Suspense, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import type { Filters, Ranking } from '../../shared/types';
import {
  rankingSearchLimit,
  type MetadataRankingKind,
} from '../../shared/rankings';
import {
  metadataLeaderLimit,
  metadataRankingRules,
  type DecadeRankedItem,
  type GenreRankedItem,
  type MetadataLeader,
  type MetadataRankingPage,
} from '../../shared/metadata-rankings';
import { api, hours, number } from '../../api';
import { locationSearch } from '../../navigation';
import { QueryFeedback } from '../QueryFeedback';
import { ErrorBoundary } from '../ui';
import { lazyWithRetry } from '../../lib/lazy-recovery';
import { TimeListened } from './TimeListened';
import './rankings.css';
import './metadata-rankings.css';

const EntityDetails = lazyWithRetry(
  () =>
    import('../EntityDetails').then((module) => ({
      default: module.EntityDetails,
    })),
  { key: 'metadata-entity-details' },
);

const pageSize = 50;
const searchDelayMs = 250;

/** How each catalog-based ranking is worded. */
const wording = {
  genres: {
    one: 'genre',
    many: 'genres',
    column: 'Genre',
    known: 'a known genre',
    bucket: 'a genre',
    source: 'the artist genres',
    members: 'Artists',
    searchLabel: 'Search genres',
    placeholder: 'Genre name',
    summary:
      'Each listen is split equally among its artists’ saved genres — the same rule as Explore → Stories — so listens can be fractions.',
    rules: 'How genres are counted',
  },
  decades: {
    one: 'decade',
    many: 'decades',
    column: 'Decade',
    known: 'a known release date',
    bucket: 'a decade',
    source: 'the release dates',
    members: 'Albums',
    searchLabel: 'Search decades',
    placeholder: 'Decade or release year',
    summary:
      'Each listen is dated by the release date saved for the track that was played. Remasters and compilations count under their own saved date; original release years are not guessed.',
    rules: 'How decades are counted',
  },
} as const;

const contentNames: Record<Filters['content'], string> = {
  music: 'Music',
  all: 'All content',
  podcast: 'Podcasts',
  audiobook: 'Audiobooks',
  unknown: 'Unidentified',
};

/** Listens can be fractions here; one decimal keeps them readable. */
const listens = (value: number) =>
  value > 0 && value < 0.05
    ? '<0.1'
    : new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(
        value,
      );
const plural = (value: number, one: string, many: string) =>
  `${listens(value)} ${value === 1 ? one : many}`;
const percent = (value: number) =>
  new Intl.NumberFormat(undefined, {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(value);

type Item = GenreRankedItem | DecadeRankedItem;

export function MetadataRankings({
  kind,
  query,
  filters,
}: {
  kind: MetadataRankingKind;
  query: string;
  filters: Filters;
}) {
  const words = wording[kind];
  const [search, setSearch] = useState('');
  // The search the server was last asked for; typing settles before it changes.
  const [term, setTerm] = useState('');
  const [offset, setOffset] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selected, setSelected] = useState<{
    kind: 'artist' | 'album';
    item: Ranking;
  } | null>(null);
  const table = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const next = search.trim();
    if (next === term) return;
    const timer = setTimeout(() => {
      setTerm(next);
      setOffset(0);
    }, searchDelayMs);
    return () => clearTimeout(timer);
  }, [search, term]);
  const rankings = useQuery({
    queryKey: ['rankings', query, kind, offset, term],
    queryFn: ({ signal }) =>
      api<MetadataRankingPage>(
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
  const shown = rankings.data;
  const stale = rankings.isPlaceholderData;
  // The list can shrink under a later page; step back to its last page.
  if (
    shown &&
    !stale &&
    shown.offset === offset &&
    offset > 0 &&
    offset >= shown.total
  )
    setOffset(Math.floor(Math.max(0, shown.total - 1) / pageSize) * pageSize);
  // These lists are music only: entity details must read the same selection.
  const musicOnly = filters.content === 'music' || filters.content === 'all';
  const detailQuery = (() => {
    if (musicOnly) return query;
    const params = new URLSearchParams(query);
    params.set('content', 'music');
    return params.toString();
  })();
  const open = (entity: 'artist' | 'album', leader: MetadataLeader) =>
    setSelected({
      kind: entity,
      item: {
        key: leader.key,
        name: leader.name,
        artist: leader.artist,
        uri: null,
        count: leader.count,
        measured_ms: leader.measured_ms,
        measured_events: 0,
        first_observed: '',
      },
    });
  const go = (next: number) => {
    setOffset(next);
    table.current?.scrollIntoView?.({ block: 'start' });
  };
  const coverage = shown?.coverage;
  const columns = 6;
  return (
    <>
      {filters.content !== 'music' && (
        <p className="notice">
          {words.many[0].toUpperCase() + words.many.slice(1)} are counted from
          music only.{' '}
          {filters.content === 'all'
            ? 'Other content in this selection is left out.'
            : `The Content filter is set to ${contentNames[filters.content]}, so this list shows the music listens of the same period settings instead.`}
        </p>
      )}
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
      />
      {coverage && (
        <div
          className="metadata-coverage"
          role="group"
          aria-label={`${words.column} coverage`}
        >
          <p className="metadata-coverage-figure">
            <strong>
              {listens(coverage.known_events)} of{' '}
              {number(coverage.music_events)}
            </strong>{' '}
            counted music listens have {words.known}
            {coverage.music_events > 0 &&
              ` (${percent(coverage.known_events / coverage.music_events)})`}
            .
          </p>
          {coverage.music_events > 0 && (
            <div className="metadata-coverage-bar" aria-hidden="true">
              <span
                style={{
                  width:
                    (coverage.known_events / coverage.music_events) * 100 + '%',
                }}
              />
            </div>
          )}
          {coverage.unknown_events > 0 && (
            <p>
              Unknown: {plural(coverage.unknown_events, 'listen', 'listens')} (
              {percent(coverage.unknown_events / coverage.music_events)}),{' '}
              {hours(coverage.unknown_measured_ms)} hrs measured. They are not
              shown as {words.bucket} and are never spread over the known ones.
            </p>
          )}
          <p>
            {words.summary} Share is of all {number(coverage.music_events)}{' '}
            counted music listens in this selection, Unknown included.
          </p>
          <details>
            <summary>{words.rules}</summary>
            <ul>
              {metadataRankingRules[kind].map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </details>
        </div>
      )}
      {coverage && coverage.known_events === 0 ? (
        <div className="empty metadata-empty">
          {coverage.music_events === 0 ? (
            <p>No counted music listens in this selection.</p>
          ) : (
            <>
              <p>
                No {words.one} to show yet: none of the{' '}
                {number(coverage.music_events)} counted music listens in this
                selection has {words.known}.
              </p>
              <p>
                {words.many[0].toUpperCase() + words.many.slice(1)} come from{' '}
                {words.source} in your saved catalog, never from guesses. Fill
                it in under{' '}
                <a
                  href={locationSearch({ tab: 'data', section: 'connections' })}
                >
                  Your data → Connections &amp; artwork
                </a>
                . Your other rankings and statistics do not need it.
              </p>
            </>
          )}
        </div>
      ) : (
        shown && (
          <>
            <label className="search">
              {words.searchLabel}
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
                  placeholder={words.placeholder}
                />
              </span>
            </label>
            <p className="ranking-count" aria-live="polite">
              {`${number(shown.total)} ${shown.total === 1 ? words.one : words.many}` +
                (term && !stale ? ` for “${term}”` : '')}
            </p>
            <div
              className="table-scroll ranking-table"
              ref={table}
              aria-busy={stale}
            >
              <table className="metadata-table">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>{words.column}</th>
                    <th>Listens</th>
                    <th>Share of music listens</th>
                    <th>{words.members}</th>
                    <th>Time listened</th>
                  </tr>
                </thead>
                <tbody>
                  {(shown.items as Item[]).map((item) => {
                    const isOpen = expanded === item.key;
                    const panel = 'metadata-detail-' + item.rank;
                    return (
                      <Fragment key={item.key}>
                        <tr>
                          <td className="rank">
                            {String(item.rank).padStart(2, '0')}
                          </td>
                          <td>
                            <button
                              className="name-button metadata-toggle"
                              aria-expanded={isOpen}
                              aria-controls={panel}
                              onClick={() =>
                                setExpanded(isOpen ? null : item.key)
                              }
                            >
                              {isOpen ? (
                                <ChevronDown size={14} aria-hidden="true" />
                              ) : (
                                <ChevronRight size={14} aria-hidden="true" />
                              )}
                              {item.name}
                            </button>
                          </td>
                          <td>{listens(item.count)}</td>
                          <td>{percent(item.share)}</td>
                          <td>
                            {number(
                              'artists' in item
                                ? item.artist_count
                                : item.album_count,
                            )}
                          </td>
                          <td>
                            <TimeListened
                              item={item}
                              unit="listens"
                              format={listens}
                            />
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="metadata-detail" id={panel}>
                            <td colSpan={columns}>
                              {'artists' in item ? (
                                <Leaders
                                  title={`Leading artists in ${item.name}`}
                                  note={`${number(item.artists.length)} of ${number(item.artist_count)} ${item.artist_count === 1 ? 'artist' : 'artists'}, by the listens credited to this genre`}
                                  leaders={item.artists}
                                  open={(leader) => open('artist', leader)}
                                />
                              ) : (
                                <>
                                  <h3>Release years in the {item.name}</h3>
                                  <ul className="metadata-years">
                                    {item.years.map((entry) => (
                                      <li key={entry.year}>
                                        <strong>{entry.year}</strong>{' '}
                                        {plural(
                                          entry.count,
                                          'listen',
                                          'listens',
                                        )}
                                      </li>
                                    ))}
                                  </ul>
                                  <Leaders
                                    title={`Leading albums of the ${item.name}`}
                                    note={
                                      `${number(item.albums.length)} of ${number(item.album_count)} ${item.album_count === 1 ? 'album' : 'albums'}, by listens in this decade` +
                                      (item.album_events < item.count
                                        ? ` · ${number(item.album_events)} of ${number(item.count)} listens identify an album`
                                        : '')
                                    }
                                    leaders={item.albums}
                                    open={(leader) => open('album', leader)}
                                  />
                                </>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {shown.total === 0 && !stale && (
              <p className="empty">
                {term
                  ? `No ${words.many} match “${term}”.`
                  : `No ${words.many} for this selection.`}
              </p>
            )}
            {shown.total > pageSize && (
              <nav className="pagination" aria-label="Ranking pages">
                <button
                  disabled={offset === 0}
                  onClick={() => go(Math.max(0, offset - pageSize))}
                >
                  Previous
                </button>
                <span>
                  {`${number(offset + 1)}–${number(Math.min(offset + pageSize, shown.total))} of ${number(shown.total)}`}
                </span>
                <button
                  disabled={offset + pageSize >= shown.total}
                  onClick={() => go(offset + pageSize)}
                >
                  Next
                </button>
              </nav>
            )}
            <p className="muted">
              Open a {words.one} for its leading {words.members.toLowerCase()}.{' '}
              {words.column} data comes from your saved catalog; listens it does
              not describe stay Unknown and your other statistics are
              unaffected.
            </p>
          </>
        )
      )}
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
              query={detailQuery}
              timezone={filters.timezone}
              close={() => setSelected(null)}
            />
          </Suspense>
        </ErrorBoundary>
      )}
    </>
  );
}

function Leaders({
  title,
  note,
  leaders,
  open,
}: {
  title: string;
  note: string;
  leaders: MetadataLeader[];
  open: (leader: MetadataLeader) => void;
}) {
  return (
    <>
      <h3>{title}</h3>
      <p className="subtext">
        Up to {metadataLeaderLimit} shown: {note}.
      </p>
      {leaders.length === 0 && (
        <p className="subtext">No album is identified for these listens.</p>
      )}
      <ol className="metadata-leaders">
        {leaders.map((leader) => (
          <li key={leader.key}>
            <span>
              {leader.detail ? (
                <button className="name-button" onClick={() => open(leader)}>
                  {leader.name}
                </button>
              ) : (
                <>
                  {leader.name}
                  <span className="subtext">
                    Album name from your saved catalog; no record names it, so
                    there are no listening details to open.
                  </span>
                </>
              )}
              {leader.artist !== leader.name && (
                <span className="subtext">{leader.artist}</span>
              )}
            </span>
            <span className="metadata-leader-count">
              {plural(leader.count, 'listen', 'listens')}
              <span className="subtext">
                {hours(leader.measured_ms)} hrs measured
              </span>
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}
