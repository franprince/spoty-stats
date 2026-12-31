import { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { Filters } from '../../shared/types';
import type { MetadataRankingKind, RankingSort } from '../../shared/rankings';
import {
  metadataLeaderLimit,
  metadataRankingRules,
  type DecadeRankedItem,
  type GenreRankedItem,
  type MetadataLeader,
  type MetadataRankingPage,
} from '../../shared/metadata-rankings';
import { decimal, hours, number } from '../../api';
import {
  isPlainLeftClick,
  locationSearch,
  type FilterCapabilities,
} from '../../navigation';
import { QueryFeedback } from '../QueryFeedback';
import {
  Empty,
  EmptySearchState,
  EmptySelectionState,
  diagnoseEmptySelection,
  hasNarrowedFilters,
  type FilteredViewProps,
} from '../ui';
import { recoveringFromGateway } from '../../lib/gateway-retry';
import { TimeListened } from './TimeListened';
import {
  rankingsRecoveryLabel,
  useRankingQuery,
  useRankingSort,
} from './ranking-query';
import {
  RankingPagination,
  RankingSearchField,
  RankingSortControl,
} from './RankingControls';
import {
  EntityDetailsDialog,
  type EntityDetailTarget,
} from '../EntityDetailsDialog';
import './rankings.css';
import './metadata-rankings.css';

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

const percentFormat = new Intl.NumberFormat(undefined, {
  style: 'percent',
  maximumFractionDigits: 1,
});

/** Listens can be fractions here; one decimal keeps them readable. */
const listens = (value: number) =>
  value > 0 && value < 0.05 ? '<0.1' : decimal(value);
const plural = (value: number, one: string, many: string) =>
  `${listens(value)} ${value === 1 ? one : many}`;
const percent = (value: number) => percentFormat.format(value);

const metadataFilterCapabilities: FilterCapabilities = {
  period: true,
  content: false,
  count: true,
  timezone: true,
};

type Item = GenreRankedItem | DecadeRankedItem;

export function MetadataRankings({
  kind,
  query,
  filters,
  archive,
  recovery,
  sort: controlledSort,
  onSortChange: controlledOnSortChange,
  onOpenConnections,
}: FilteredViewProps & {
  kind: MetadataRankingKind;
  filters: Filters;
  sort?: RankingSort;
  onSortChange?: (next: RankingSort) => void;
  onOpenConnections?: () => void;
}) {
  const words = wording[kind];
  const [uncontrolledSort, setUncontrolledSort] = useRankingSort();
  const sort = controlledSort ?? uncontrolledSort;
  const onSortChange = controlledOnSortChange ?? setUncontrolledSort;
  const { search, term, offset, onSearchChange, rankings, tableRef, go } =
    useRankingQuery<MetadataRankingPage>(kind, query, undefined, sort);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selected, setSelected] = useState<EntityDetailTarget | null>(null);
  const shown = rankings.data;
  const stale = rankings.isPlaceholderData;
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
      },
    });
  const coverage = shown?.coverage;
  const isEmpty = Boolean(shown && shown.total === 0 && !stale);
  const hasNarrowedSelection =
    isEmpty &&
    hasNarrowedFilters(
      diagnoseEmptySelection({
        filters,
        capabilities: metadataFilterCapabilities,
        archive,
      }),
    );
  const columns = 6;
  return (
    <>
      {filters.content !== 'music' && (
        <p className="ui-notice">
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
        recoveryLabel={
          recoveringFromGateway(rankings) ? rankingsRecoveryLabel : undefined
        }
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
        coverage.music_events === 0 && hasNarrowedSelection ? (
          <EmptySelectionState
            variant="inset"
            filters={filters}
            capabilities={metadataFilterCapabilities}
            archive={archive}
            title={`No ${words.many} for this selection`}
            recovery={recovery}
          />
        ) : (
          <div className="ui-empty-note metadata-empty">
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
                    href={locationSearch({
                      tab: 'data',
                      section: 'connections',
                      filters,
                    })}
                    onClick={(event) => {
                      if (
                        !onOpenConnections ||
                        !isPlainLeftClick(event.nativeEvent)
                      ) {
                        return;
                      }
                      event.preventDefault();
                      onOpenConnections();
                    }}
                  >
                    Your data → Connections &amp; artwork
                  </a>
                  . Your other rankings and statistics do not need it.
                </p>
              </>
            )}
          </div>
        )
      ) : (
        shown && (
          <>
            <div className="ranking-search-bar">
              <RankingSearchField
                label={words.searchLabel}
                placeholder={words.placeholder}
                value={search}
                onChange={onSearchChange}
              />
              <RankingSortControl value={sort} onChange={onSortChange} />
              <p className="ranking-count" aria-live="polite">
                {`${number(shown.total)} ${shown.total === 1 ? words.one : words.many}` +
                  (term && !stale ? ` for “${term}”` : '')}
              </p>
            </div>
            {(shown.total > 0 || stale) && (
              <div
                className="ui-table-scroll ranking-table is-stacked"
                ref={tableRef}
                aria-busy={stale}
              >
                <table className="ui-table-stacked metadata-table is-stacked">
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>{words.column}</th>
                      <th
                        className={
                          sort === 'events' ? 'ranking-col-active' : undefined
                        }
                        aria-sort={sort === 'events' ? 'descending' : undefined}
                      >
                        Listens
                      </th>
                      <th>Share of music listens</th>
                      <th>{words.members}</th>
                      <th
                        className={
                          sort === 'measured_time'
                            ? 'ranking-col-active'
                            : undefined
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
                    {(shown.items as Item[]).map((item) => {
                      const isOpen = expanded === item.key;
                      const panel = 'metadata-detail-' + item.rank;
                      return (
                        <Fragment key={item.key}>
                          <tr>
                            <td className="ui-table-rank">
                              {String(item.rank).padStart(2, '0')}
                            </td>
                            <td className="metadata-name">
                              <button
                                className="ui-button is-text metadata-toggle"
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
                            <td
                              className="metadata-metric"
                              data-label="Listens"
                            >
                              {listens(item.count)}
                            </td>
                            <td className="metadata-metric" data-label="Share">
                              {percent(item.share)}
                            </td>
                            <td
                              className="metadata-metric"
                              data-label={words.members}
                            >
                              {number(
                                'artists' in item
                                  ? item.artist_count
                                  : item.album_count,
                              )}
                            </td>
                            <td className="metadata-time">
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
                                    note={`${number(item.artists.length)} of ${number(item.artist_count)} ${item.artist_count === 1 ? 'artist' : 'artists'}, ${sort === 'measured_time' ? 'by measured time credited to this genre' : 'by the listens credited to this genre'}`}
                                    leaders={item.artists}
                                    sort={sort}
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
                                        `${number(item.albums.length)} of ${number(item.album_count)} ${item.album_count === 1 ? 'album' : 'albums'}, ${sort === 'measured_time' ? 'by measured time in this decade' : 'by listens in this decade'}` +
                                        (item.album_events < item.count
                                          ? ` · ${number(item.album_events)} of ${number(item.count)} listens identify an album`
                                          : '')
                                      }
                                      leaders={item.albums}
                                      sort={sort}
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
            )}
            {isEmpty &&
              (term ? (
                <EmptySearchState
                  variant="inset"
                  filters={filters}
                  capabilities={metadataFilterCapabilities}
                  archive={archive}
                  title={`No ${words.many} match “${term}”`}
                  narrowedDescription={`No ${words.many} match your search in the current filter selection. Clear the search or broaden your filters.`}
                  defaultDescription={`No ${words.many} match your search. Try a different ${words.one} or clear the search.`}
                  onClearSearch={() => onSearchChange('')}
                  recovery={recovery}
                />
              ) : hasNarrowedSelection ? (
                <EmptySelectionState
                  variant="inset"
                  filters={filters}
                  capabilities={metadataFilterCapabilities}
                  archive={archive}
                  title={`No ${words.many} for this selection`}
                  recovery={recovery}
                />
              ) : (
                <Empty
                  className="is-inset"
                  title={`No ${words.many} for this selection.`}
                />
              ))}
            <RankingPagination
              offset={offset}
              total={shown.total}
              onPageChange={go}
            />
            <p className="ui-muted">
              Open a {words.one} for its leading {words.members.toLowerCase()}.{' '}
              {words.column} data comes from your saved catalog; listens it does
              not describe stay Unknown and your other statistics are
              unaffected.
            </p>
          </>
        )
      )}
      <EntityDetailsDialog
        detail={selected}
        query={detailQuery}
        timezone={filters.timezone}
        onClose={() => setSelected(null)}
      />
    </>
  );
}

function Leaders({
  title,
  note,
  leaders,
  sort,
  open,
}: {
  title: string;
  note: string;
  leaders: MetadataLeader[];
  sort: RankingSort;
  open: (leader: MetadataLeader) => void;
}) {
  return (
    <>
      <h3>{title}</h3>
      <p className="ui-table-subtext">
        Up to {metadataLeaderLimit} shown: {note}.
      </p>
      {leaders.length === 0 && (
        <p className="ui-table-subtext">
          No album is identified for these listens.
        </p>
      )}
      <ol className="metadata-leaders">
        {leaders.map((leader) => (
          <li key={leader.key}>
            <span>
              {leader.detail ? (
                <button
                  className="ui-button is-text"
                  onClick={() => open(leader)}
                >
                  {leader.name}
                </button>
              ) : (
                <>
                  {leader.name}
                  <span className="ui-table-subtext">
                    Album name from your saved catalog; no record names it, so
                    there are no listening details to open.
                  </span>
                </>
              )}
              {leader.artist !== leader.name && (
                <span className="ui-table-subtext">{leader.artist}</span>
              )}
            </span>
            <span className="metadata-leader-count">
              {sort === 'measured_time' ? (
                <>
                  {hours(leader.measured_ms)} hrs measured
                  <span className="ui-table-subtext">
                    {plural(leader.count, 'listen', 'listens')}
                  </span>
                </>
              ) : (
                <>
                  {plural(leader.count, 'listen', 'listens')}
                  <span className="ui-table-subtext">
                    {hours(leader.measured_ms)} hrs measured
                  </span>
                </>
              )}
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}
