import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { api, listens } from '../api';
import { filterQuery } from '../home-bootstrap';
import type { GlobalSearchResponse, SearchScope } from '../shared/search';
import type { CatalogKind, Filters, Ranking } from '../shared/types';
import { Artwork } from './Artwork';
import { useEntityDetails } from './entity-details-context';
import { selectionLabel } from './filters/selection-label';
import { Button, Chip, Chips, Dialog, InlineError, Input } from './ui';
import { cx } from './ui/classes';
import './global-search.css';

type SearchResultEntry = {
  id: string;
  kind: CatalogKind;
  item: Ranking;
};

const SEARCH_DEBOUNCE_MS = 200;

export function GlobalSearchDialog({
  filters,
  query,
  customValid,
  onClose,
  returnFocusTo,
}: {
  filters: Filters;
  query: string;
  customValid: boolean;
  onClose: () => void;
  returnFocusTo?: RefObject<HTMLElement | null>;
}) {
  const controller = useEntityDetails();
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const listboxId = useId();
  const [rawQuery, setRawQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('all');
  const [activeIndex, setActiveIndex] = useState(0);

  const narrowed = filters.range !== 'all' || filters.minimum_ms > 0;
  const periodLabel = selectionLabel(query);

  const allHistoryQuery = useMemo(
    () =>
      filterQuery({
        ...filters,
        range: 'all',
        anchor: 'latest',
        from: '',
        to: '',
        minimum_ms: 0,
      }),
    [filters],
  );

  const effectiveScope: SearchScope =
    scope === 'period' && customValid ? 'period' : 'all';
  const requestFilterQuery = effectiveScope === 'all' ? allHistoryQuery : query;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      setDebouncedQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [rawQuery]);

  const searchQuery = useQuery({
    queryKey: ['search', effectiveScope, requestFilterQuery, debouncedQuery],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams(requestFilterQuery);
      params.set('q', debouncedQuery);
      params.set('scope', effectiveScope);
      return api<GlobalSearchResponse>(`/api/search?${params.toString()}`, {
        signal,
      });
    },
    enabled: debouncedQuery.length > 0,
    placeholderData: keepPreviousData,
  });

  const data = debouncedQuery ? searchQuery.data : undefined;

  const sections = useMemo(() => {
    if (!data) return [];
    const groups: {
      key: 'artists' | 'tracks' | 'albums';
      label: string;
      kind: CatalogKind;
      items: Ranking[];
    }[] = [];
    if (data.artists.length > 0)
      groups.push({
        key: 'artists',
        label: 'Artists',
        kind: 'artist',
        items: data.artists,
      });
    if (data.tracks.length > 0)
      groups.push({
        key: 'tracks',
        label: 'Songs',
        kind: 'track',
        items: data.tracks,
      });
    if (data.albums.length > 0)
      groups.push({
        key: 'albums',
        label: 'Albums',
        kind: 'album',
        items: data.albums,
      });
    return groups;
  }, [data]);

  const flatEntries = useMemo<SearchResultEntry[]>(() => {
    const entries: SearchResultEntry[] = [];
    for (const section of sections) {
      for (const item of section.items) {
        entries.push({
          id: `${listboxId}-${section.kind}-${entries.length}`,
          kind: section.kind,
          item,
        });
      }
    }
    return entries;
  }, [sections, listboxId]);

  const clampedActiveIndex =
    flatEntries.length > 0 ? Math.min(activeIndex, flatEntries.length - 1) : -1;

  useEffect(() => {
    setActiveIndex(0);
  }, [debouncedQuery, effectiveScope, data?.query]);

  useEffect(() => {
    if (clampedActiveIndex < 0) return;
    optionRefs.current[clampedActiveIndex]?.scrollIntoView?.({
      block: 'nearest',
    });
  }, [clampedActiveIndex]);

  const selectEntry = (entry: SearchResultEntry) => {
    const opener = returnFocusTo?.current;
    if (opener?.isConnected) opener.focus();
    onClose();
    controller?.openEntityDetails({
      kind: entry.kind,
      item: {
        key: entry.item.key,
        name: entry.item.name,
        artist: entry.item.artist,
        uri: entry.item.uri,
        catalog: entry.item.catalog,
        album_artwork: entry.item.album_artwork,
      },
      query: effectiveScope === 'all' ? allHistoryQuery : undefined,
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key === 'ArrowDown') {
      if (!flatEntries.length) return;
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatEntries.length);
      return;
    }
    if (event.key === 'ArrowUp') {
      if (!flatEntries.length) return;
      event.preventDefault();
      setActiveIndex(
        (prev) => (prev - 1 + flatEntries.length) % flatEntries.length,
      );
      return;
    }
    if (event.key === 'Enter' && clampedActiveIndex >= 0) {
      const target = event.target as HTMLElement | null;
      if (target === inputRef.current) {
        event.preventDefault();
        selectEntry(flatEntries[clampedActiveIndex]);
      }
    }
  };

  const clearSearch = () => {
    setRawQuery('');
    setDebouncedQuery('');
    setActiveIndex(0);
    inputRef.current?.focus();
  };

  const hasQuery = rawQuery.trim().length > 0;
  const isWaitingForFirst =
    debouncedQuery.length > 0 && searchQuery.isFetching && !data;
  const isEmptyResult =
    debouncedQuery.length > 0 &&
    !searchQuery.isFetching &&
    !searchQuery.error &&
    flatEntries.length === 0;

  let optionCursor = 0;

  return (
    <Dialog
      label="Search your archive"
      className="global-search-dialog"
      hideClose
      closeOnBackdrop
      returnFocusTo={returnFocusTo}
      onClose={onClose}
      onKeyDown={handleKeyDown}
    >
      <div className="global-search-shell">
        <div className="global-search-bar">
          <Search size={18} className="global-search-icon" aria-hidden="true" />
          <Input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label="Search artists, songs, or albums"
            aria-expanded={flatEntries.length > 0}
            aria-controls={listboxId}
            aria-activedescendant={
              clampedActiveIndex >= 0
                ? flatEntries[clampedActiveIndex]?.id
                : undefined
            }
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            placeholder="Search artists, songs, or albums…"
            className="global-search-input"
            value={rawQuery}
            onChange={(event) => setRawQuery(event.target.value)}
          />
          {rawQuery && (
            <button
              type="button"
              className="global-search-clear"
              aria-label="Clear search query"
              onClick={clearSearch}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="global-search-esc"
            aria-label="Close search"
            onClick={onClose}
          >
            Esc
          </button>
        </div>

        <div className="global-search-scope">
          <Chips label="Search scope" className="global-search-chips">
            <Chip
              selected={scope === 'all'}
              className="global-search-chip"
              onClick={() => {
                setScope('all');
                inputRef.current?.focus();
              }}
            >
              All history
            </Chip>
            <Chip
              selected={scope === 'period'}
              disabled={!customValid}
              className="global-search-chip"
              onClick={() => {
                setScope('period');
                inputRef.current?.focus();
              }}
            >
              Current period
            </Chip>
          </Chips>
          {narrowed && (
            <span className="global-search-period-note">{periodLabel}</span>
          )}
        </div>

        <div
          id={listboxId}
          role="listbox"
          aria-label="Search results"
          className="global-search-body"
          aria-busy={searchQuery.isFetching}
        >
          {!hasQuery && (
            <div className="global-search-empty">
              <p className="global-search-empty-title">
                Jump to any artist, song, or album
              </p>
              <p className="global-search-empty-copy">
                Start typing to search across your listening history, including
                merged artist names.
              </p>
            </div>
          )}

          {hasQuery && searchQuery.error && (
            <InlineError
              title="Search unavailable"
              message={searchQuery.error.message}
              onRetry={() => void searchQuery.refetch()}
            />
          )}

          {hasQuery && isWaitingForFirst && (
            <p role="status" className="global-search-status">
              Searching…
            </p>
          )}

          {hasQuery && isEmptyResult && (
            <div className="global-search-empty">
              <p className="global-search-empty-title">
                No matches for “{debouncedQuery}”
              </p>
              <p className="global-search-empty-copy">
                {effectiveScope === 'period' && narrowed
                  ? `Nothing matched in ${periodLabel}. Try searching all history or another spelling.`
                  : 'Try a shorter artist, song, or album name.'}
              </p>
              <div className="global-search-empty-actions">
                {effectiveScope === 'period' && narrowed && (
                  <Button
                    variant="primary"
                    onClick={() => {
                      setScope('all');
                      inputRef.current?.focus();
                    }}
                  >
                    Search all history
                  </Button>
                )}
                <Button variant="secondary" onClick={clearSearch}>
                  Clear search
                </Button>
              </div>
            </div>
          )}

          {hasQuery && sections.length > 0 && (
            <div className="global-search-groups">
              {sections.map((section) => (
                <div
                  key={section.key}
                  className="global-search-group"
                  role="group"
                  aria-label={section.label}
                >
                  <p className="global-search-group-heading">{section.label}</p>
                  {section.items.map((item) => {
                    const entryIndex = optionCursor++;
                    const entry = flatEntries[entryIndex];
                    const isActive = entryIndex === clampedActiveIndex;
                    const showSubtitle =
                      section.kind !== 'artist' && item.artist;
                    return (
                      <button
                        key={`${section.kind}:${item.key}`}
                        id={entry.id}
                        ref={(node) => {
                          optionRefs.current[entryIndex] = node;
                        }}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        className={cx(
                          'global-search-item',
                          isActive && 'is-active',
                        )}
                        onMouseEnter={() => setActiveIndex(entryIndex)}
                        onClick={() => selectEntry(entry)}
                      >
                        <span className="global-search-item-main">
                          <Artwork
                            item={item.catalog}
                            fallbackImage={
                              section.kind === 'album'
                                ? item.album_artwork?.image
                                : undefined
                            }
                            name={item.name}
                            artistKey={
                              section.kind === 'artist' ? item.key : undefined
                            }
                            artist={section.kind === 'artist'}
                            linked={false}
                          />
                          <span className="global-search-item-text">
                            <span className="global-search-item-name">
                              {item.name}
                            </span>
                            {showSubtitle && (
                              <>
                                <span
                                  className="global-search-item-sep"
                                  aria-hidden="true"
                                >
                                  —
                                </span>
                                <span className="global-search-item-sub">
                                  {item.artist}
                                </span>
                              </>
                            )}
                          </span>
                        </span>
                        <span className="global-search-item-meta">
                          <span className="global-search-item-count">
                            {listens(item.count)}
                          </span>
                          {isActive && (
                            <span
                              className="global-search-item-arrow"
                              aria-hidden="true"
                            >
                              →
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="global-search-footer">
          Use arrow keys to navigate · Enter to open details · Esc to close
        </div>
      </div>
    </Dialog>
  );
}
