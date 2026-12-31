import {
  Fragment,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { QueryFeedback } from './QueryFeedback';
import { api, hours } from '../api';
import { createFormatterCache } from '../shared/intl-cache';
import type { ListeningExclusion } from '../shared/exclusions';
import type {
  CatalogItem,
  CatalogKind,
  CatalogListItem,
  EntityDetailItem,
  EntityDetails as Detail,
  Ranking,
} from '../shared/types';
import {
  formatCatalogFieldStatus,
  formatCatalogSource,
} from '../shared/labels';
import { Artwork, SpotifyLink } from './Artwork';
import { EditionChooser } from './EditionChooser';
import { MetadataControls } from './MetadataControls';
import { TrackGrouping } from './TrackGrouping';
import { ExcludeButton } from './ExcludeButton';
import { ArtistOptions } from './ArtistOptions';
import { DetailsDeck } from './details/DetailsDeck';
import { DetailsEras } from './details/DetailsEras';
import { DetailsOnThisDay } from './details/DetailsOnThisDay';
import { resolveDetailsOnThisDay } from './details/on-this-day-model';
import { Dialog } from './ui';
import { Tabs } from './ui/Tabs';
import { listens } from './home/format';
import { identityColor } from './motion/identityColor';
import { isAllHistory } from './filters/selection-label';
import type { EntityDetailTarget } from './EntityDetailsDialog';
import './details/details.css';

const mediumDateFormat = createFormatterCache(
  (timeZone: string) =>
    new Intl.DateTimeFormat(undefined, {
      timeZone,
      dateStyle: 'medium',
    }),
);

/**
 * One level of the in-modal history. `formerKeys` lists the keys this same
 * entity was shown under before Artist options moved it, so its last figures
 * can stay on screen while the new key loads.
 */
type DetailsEntry = EntityDetailTarget & { formerKeys?: string[] };

const DETAIL_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'catalog', label: 'Catalog & options' },
];

function isFullCatalogItem(
  item: CatalogListItem | null | undefined,
): item is CatalogItem {
  return !!item && 'genres' in item && Array.isArray(item.genres);
}

export function EntityDetails({
  kind,
  item,
  query,
  timezone,
  close,
  returnFocusTo,
  onOpenJourney,
  onOpenActivityDay,
  onOpenLifeChapter,
  onExcluded,
}: {
  kind: CatalogKind;
  item: EntityDetailItem;
  query: string;
  timezone: string;
  close: () => void;
  returnFocusTo?: RefObject<HTMLElement | null>;
  onOpenJourney?: (artistKey: string) => void;
  onOpenActivityDay?: (day: string) => void;
  onOpenLifeChapter?: (chapterId: string) => void;
  onExcluded?: (exclusion: ListeningExclusion) => void;
}) {
  const rootKey = `${kind}:${item.key}`;
  const [nav, setNav] = useState<{
    rootKey: string;
    stack: DetailsEntry[];
  }>(() => ({
    rootKey,
    stack: [{ kind, item }],
  }));
  const stack: DetailsEntry[] =
    nav.rootKey === rootKey ? nav.stack : [{ kind, item }];
  const current = stack[stack.length - 1];
  const [tabState, setTabState] = useState<{
    rootKey: string;
    tab: 'overview' | 'catalog';
  }>({ rootKey, tab: 'overview' });
  const tab = tabState.rootKey === rootKey ? tabState.tab : 'overview';
  const setTab = (next: 'overview' | 'catalog') =>
    setTabState({ rootKey, tab: next });
  const bodyRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const tabsAnchorRef = useRef<HTMLDivElement>(null);
  const [tabScroll, setTabScroll] = useState(0);
  // Bumped on every move through the history: the control that held focus
  // (a list row drilled into, Back at the top level, the breadcrumb link that
  // becomes the current crumb) may be gone, so focus goes to Back or, at the
  // top, to the title, never to the page behind.
  const [refocus, setRefocus] = useState(0);
  useLayoutEffect(() => {
    if (!refocus) return;
    const dialog = bodyRef.current?.closest('dialog');
    const active = document.activeElement;
    if (dialog && active instanceof Node && dialog.contains(active)) return;
    const target =
      backRef.current ??
      dialog?.querySelector<HTMLElement>('#entity-title') ??
      null;
    target?.focus();
  }, [refocus]);

  useLayoutEffect(() => {
    if (!tabScroll) return;
    const reduced =
      document.documentElement.hasAttribute('data-reduce-motion') ||
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    tabsAnchorRef.current?.scrollIntoView?.({
      block: 'start',
      behavior: reduced ? 'auto' : 'smooth',
    });
  }, [tabScroll]);

  const scrollDialogTop = () => {
    const dialog = bodyRef.current?.closest('dialog');
    dialog?.scrollTo?.({ top: 0 });
  };

  const pushEntity = (nextKind: CatalogKind, nextItem: EntityDetailItem) => {
    const existingIndex = stack.findIndex(
      (entry) =>
        entry.kind === nextKind &&
        (entry.item.key === nextItem.key ||
          entry.formerKeys?.includes(nextItem.key)),
    );
    if (existingIndex !== -1) {
      popTo(existingIndex);
      return;
    }
    setNav({
      rootKey,
      stack: [...stack, { kind: nextKind, item: nextItem }],
    });
    setTab('overview');
    setRefocus((n) => n + 1);
    scrollDialogTop();
  };

  const popTo = (index: number) => {
    if (index < 0 || index >= stack.length - 1) return;
    setNav({
      rootKey,
      stack: stack.slice(0, index + 1),
    });
    setTab('overview');
    setRefocus((n) => n + 1);
    scrollDialogTop();
  };

  const replaceCurrentKey = (nextKey: string) => {
    setNav({
      rootKey,
      stack: [
        ...stack.slice(0, -1),
        {
          kind: current.kind,
          item: { ...current.item, key: nextKey },
          formerKeys: [...(current.formerKeys ?? []), current.item.key],
        },
      ],
    });
  };

  const detail = useQuery({
    queryKey: ['entity', current.kind, current.item.key, query],
    queryFn: ({ signal }) =>
      api<Detail>(
        `/api/entity?${query}&kind=${current.kind}&key=${encodeURIComponent(current.item.key)}`,
        { signal },
      ),
    // When Artist options moves the details to a new key (or the filters
    // change), the deck keeps showing the last details until the new ones
    // arrive, rather than emptying and playing its entrance again. A
    // different entity (drilling in or going back) never borrows them: it
    // shows its own loading state instead of the last entity's figures.
    placeholderData: (previous, previousQuery) => {
      if (!previous || !previousQuery) return undefined;
      const [, previousKind, previousKey] = previousQuery.queryKey;
      if (previousKind !== current.kind) return undefined;
      return previousKey === current.item.key ||
        current.formerKeys?.includes(previousKey as string)
        ? previous
        : undefined;
    },
  });
  const queryClient = useQueryClient();
  const { data } = detail;
  const activeKind = current.kind;
  const activeItem = current.item;
  const uri = activeItem.uri ?? null;
  const hasOverview =
    activeKind !== 'track' ||
    !uri ||
    Boolean(data?.grouping) ||
    Boolean(
      data &&
      resolveDetailsOnThisDay({
        kind: 'track',
        entityKey: data.key ?? activeItem.key,
        query,
        onThisDay: data.on_this_day,
        client: queryClient,
      }),
    );
  // Once a loaded song shows only its catalog sections, stay on them if an
  // Overview appears later: joining tracks here must not unmount the group
  // controls along with their confirmation and undo.
  if (data && !hasOverview && tab !== 'catalog') setTab('catalog');
  const effectiveTab = hasOverview ? tab : 'catalog';
  const previewCatalog = data ? data.catalog : activeItem.catalog;
  const catalog = data
    ? data.catalog
    : isFullCatalogItem(activeItem.catalog)
      ? activeItem.catalog
      : null;
  const albumArtwork = data ? data.album_artwork : activeItem.album_artwork;
  const spotifyId =
    previewCatalog?.id ??
    (activeKind === 'track'
      ? uri?.match(/^spotify:track:([a-zA-Z0-9]{22})$/)?.[1]
      : undefined);
  const date = (s: string) =>
    mediumDateFormat.get(timezone).format(new Date(s));

  const activeName = data?.name ?? activeItem.name;
  const header = (
    <div className="details-nav">
      {stack.length > 1 ? (
        <>
          <button
            ref={backRef}
            type="button"
            className="details-back"
            onClick={() => popTo(stack.length - 2)}
          >
            <ChevronLeft size={14} aria-hidden="true" />
            <span>Back</span>
          </button>
          <nav aria-label="Breadcrumb" className="details-breadcrumb">
            {stack.map((entry, idx) => {
              const isLast = idx === stack.length - 1;
              const entryName =
                isLast && data?.name ? data.name : entry.item.name;
              return (
                <Fragment key={`${entry.kind}:${entry.item.key}:${idx}`}>
                  {idx > 0 && (
                    <span className="details-breadcrumb-sep" aria-hidden="true">
                      /
                    </span>
                  )}
                  {isLast ? (
                    <span
                      aria-current="page"
                      className="details-breadcrumb-current"
                    >
                      {entryName}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="details-breadcrumb-link"
                      onClick={() => popTo(idx)}
                    >
                      {entryName}
                    </button>
                  )}
                </Fragment>
              );
            })}
          </nav>
        </>
      ) : (
        <span className="details-header-title">{activeName}</span>
      )}
    </div>
  );

  const tabsId = useId();
  const tabId = (id: string) => `${tabsId}-tab-${id}`;
  const panelId = (id: string) => `${tabsId}-panel-${id}`;

  return (
    <Dialog
      labelledBy="entity-title"
      className="entity-dialog details-dialog"
      closeLabel="Close details"
      floatingClose
      closeOnBackdrop
      header={header}
      returnFocusTo={returnFocusTo}
      onClose={close}
    >
      <div ref={bodyRef}>
        <DetailsDeck
          kind={activeKind}
          item={activeItem}
          data={data}
          catalog={previewCatalog}
          albumArtwork={albumArtwork}
          query={query}
          timezone={timezone}
          allHistory={isAllHistory(query)}
          onOpenJourney={
            onOpenJourney
              ? activeKind === 'artist'
                ? () => onOpenJourney(data?.key ?? activeItem.key)
                : data?.artist_key
                  ? () => onOpenJourney(data.artist_key!)
                  : undefined
              : undefined
          }
          onSelectEntity={pushEntity}
        />
        <QueryFeedback
          query={detail}
          label="Loading listening details…"
          layout="cards"
        />
        {hasOverview && (
          <>
            <div
              ref={tabsAnchorRef}
              className="details-tabs-anchor"
              aria-hidden="true"
            />
            <div className="details-tabs">
              <Tabs
                label="Entity details sections"
                items={DETAIL_TABS}
                current={effectiveTab}
                tabId={tabId}
                panelId={panelId}
                onSelect={(id) => {
                  setTab(id as 'overview' | 'catalog');
                  setTabScroll((n) => n + 1);
                }}
              />
            </div>
          </>
        )}
        <div
          className="details-tiles"
          role={hasOverview ? 'tabpanel' : undefined}
          id={hasOverview ? panelId(effectiveTab) : undefined}
          aria-labelledby={hasOverview ? tabId(effectiveTab) : undefined}
        >
          {effectiveTab === 'overview' && (
            <>
              {data && ((activeKind === 'track' && !uri) || data.grouping) && (
                <section aria-label="About these figures">
                  {activeKind === 'track' && !uri && (
                    <p>
                      This history identity uses source names. A catalog match
                      supplies display information; records with a Spotify URI
                      remain a separate history identity.
                    </p>
                  )}
                  {data.grouping && (
                    <p className="ui-notice">
                      These statistics combine {data.grouping.members.length}{' '}
                      Spotify IDs. Review the group in Catalog &amp; options to
                      see each release or undo the join.
                    </p>
                  )}
                </section>
              )}
              {data && activeKind === 'artist' && (
                <DetailsEras
                  artistKey={data.key ?? activeItem.key}
                  name={data.name ?? activeItem.name}
                  query={query}
                  color={identityColor(data.key ?? activeItem.key)}
                  onOpenLifeChapter={onOpenLifeChapter}
                />
              )}
              {data && activeKind !== 'album' && (
                <DetailsOnThisDay
                  kind={activeKind}
                  entityKey={data.key ?? activeItem.key}
                  name={data.name ?? activeItem.name}
                  query={query}
                  onThisDay={data.on_this_day}
                  onOpenActivityDay={onOpenActivityDay}
                />
              )}
              {data && activeKind !== 'track' && (
                <div className="details-lists">
                  <section>
                    <h3>Tracks in this selection</h3>
                    <p>Up to 50 tracks, ranked within this {activeKind}.</p>
                    <DetailList
                      key={`${activeKind}:${activeItem.key}:tracks`}
                      items={data.tracks}
                      noun="tracks"
                      onSelect={(next) => pushEntity('track', next)}
                    />
                  </section>
                  {activeKind === 'artist' && (
                    <section>
                      <h3>Albums in your history</h3>
                      <p>
                        Up to 50 albums identified by your source records. This
                        is not a full discography.
                      </p>
                      <DetailList
                        key={`${activeKind}:${activeItem.key}:albums`}
                        items={data.albums}
                        noun="albums"
                        onSelect={(next) => pushEntity('album', next)}
                      />
                      {!data.albums.length && (
                        <p>No album names recorded for this selection.</p>
                      )}
                    </section>
                  )}
                </div>
              )}
            </>
          )}
          {effectiveTab === 'catalog' && (
            <>
              <section className="catalog-note">
                <h3>Saved catalog data</h3>
                {albumArtwork && !previewCatalog?.image && (
                  <p className="ui-muted">
                    Representative cover from a saved track on this album.
                  </p>
                )}
                {catalog ? (
                  <>
                    {catalog.genres.length > 0 && (
                      <p className="genre-list">
                        {catalog.genres.map((genre) => (
                          <span className="ui-badge" key={genre}>
                            {genre}
                          </span>
                        ))}
                      </p>
                    )}
                    {activeKind === 'artist' && !catalog.genres.length && (
                      <p>No genres saved.</p>
                    )}
                    {activeKind !== 'artist' && (
                      <p>Release date: {catalog.release_date || 'Not saved'}</p>
                    )}
                    {!catalog.image && !albumArtwork && (
                      <p>No artwork URL saved.</p>
                    )}
                    {catalog.source === 'owner-selection' ? (
                      <p className="ui-muted">
                        Profile selected by you. Spotify metadata has not been
                        fetched for this identity.
                      </p>
                    ) : catalog.source === 'legacy-cache' ? (
                      <p className="ui-muted">
                        Recovered from your previous Spotify cache. Original
                        fetch date is unknown; this information may be outdated.
                      </p>
                    ) : (
                      <p className="ui-muted">
                        Last metadata lookup:{' '}
                        {catalog.fetched_at
                          ? date(catalog.fetched_at)
                          : 'Unknown'}
                        . Sources are recorded per field.
                      </p>
                    )}
                    {catalog.fields && (
                      <details>
                        <summary>Metadata sources and missing fields</summary>
                        <ul className="ui-results">
                          {Object.entries(catalog.fields).map(
                            ([field, evidence]) => (
                              <li key={field}>
                                {field.replaceAll('_', ' ')} ·{' '}
                                {formatCatalogFieldStatus(evidence.status)} ·{' '}
                                {formatCatalogSource(evidence.source)}
                                {evidence.fetched_at
                                  ? ' · ' + date(evidence.fetched_at)
                                  : evidence.source === 'owner-selection'
                                    ? ' · selected by you'
                                    : ' · original date unknown'}
                              </li>
                            ),
                          )}
                        </ul>
                      </details>
                    )}
                    {catalog.overrides?.image === null ? (
                      <p>Artwork is hidden by a manual override.</p>
                    ) : typeof catalog.overrides?.image === 'string' ? (
                      <p>Using a custom artwork URL override.</p>
                    ) : null}
                    {!!catalog.artists?.length && (
                      <p>
                        Credited artists:{' '}
                        {catalog.artists.map((a) => a.name).join(', ')}
                      </p>
                    )}
                  </>
                ) : !data && detail.isLoading ? (
                  <p className="ui-muted">Loading saved catalog data…</p>
                ) : !data && previewCatalog ? (
                  <p className="ui-muted">
                    Saved catalog data couldn't be loaded.
                  </p>
                ) : (
                  <p>
                    No unambiguous catalog match is saved. Your listening
                    history is still available.
                  </p>
                )}
              </section>
              {data &&
                ((activeKind === 'track' && data.music_track) ||
                  (activeKind === 'artist' && data.music_artist)) && (
                  <ExcludeButton
                    kind={activeKind as 'track' | 'artist'}
                    identity={data.key}
                    name={data.name}
                    excluded={onExcluded ?? close}
                  />
                )}
              {activeKind === 'track' &&
                /^spotify:track:[a-zA-Z0-9]{22}$/.test(activeItem.key) && (
                  <TrackGrouping uri={activeItem.key} />
                )}
              {data &&
                activeKind === 'track' &&
                activeItem.key.startsWith('local:music:') && (
                  <EditionChooser
                    name={data.name}
                    artist={data.artist}
                    candidates={data.candidates || []}
                    selected={data.association?.track_id}
                  />
                )}
              {data?.artist_config && (
                <ArtistOptions
                  key={`${data.artist_config.key}:${data.artist_config.revision}`}
                  config={data.artist_config}
                  changed={(key, undone) =>
                    undone ? close() : replaceCurrentKey(key)
                  }
                />
              )}
              {spotifyId ? (
                <MetadataControls
                  key={`${activeKind}:${spotifyId}`}
                  kind={activeKind}
                  id={spotifyId}
                  catalog={previewCatalog}
                />
              ) : (
                <section>
                  <p className="ui-muted">
                    An exact Spotify ID is needed before fetching metadata. This
                    name-only entry remains unmatched.
                  </p>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
/** How many of a list show before "Show all". */
const FIRST = 10;

function DetailList({
  items,
  noun,
  onSelect,
}: {
  items: Ranking[];
  noun: string;
  onSelect: (item: Ranking) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, FIRST);
  return (
    <>
      <ul className="entity-list">
        {shown.map((item) => (
          <li key={item.key}>
            <button
              type="button"
              className="entity-list-button"
              onClick={() => onSelect(item)}
            >
              <Artwork
                item={item.catalog}
                fallbackImage={item.album_artwork?.image}
                name={item.name}
                linked={false}
              />
              <span className="entity-list-name">
                <strong>{item.name}</strong>
                <span className="ui-table-subtext">{item.artist}</span>
              </span>
              <span className="entity-list-count">
                {listens(item.count)}
                <span className="ui-table-subtext">
                  {item.measured_events
                    ? hours(item.measured_ms) + ' hrs'
                    : 'Unknown time'}
                </span>
              </span>
              <ChevronRight
                size={16}
                className="entity-list-chevron"
                aria-hidden="true"
              />
            </button>
            <SpotifyLink item={item.catalog} />
          </li>
        ))}
      </ul>
      {items.length > FIRST && (
        <button
          type="button"
          className="details-more"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? `Show the first ${FIRST}` : `Show all ${items.length} ${noun}`}
        </button>
      )}
    </>
  );
}
