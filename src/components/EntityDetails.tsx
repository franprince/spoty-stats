import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { QueryFeedback } from './QueryFeedback';
import { api, hours } from '../api';
import type {
  CatalogKind,
  EntityDetailItem,
  EntityDetails as Detail,
  Ranking,
} from '../shared/types';
import {
  formatCatalogFieldStatus,
  formatCatalogSource,
  formatEntityDetailsHeading,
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
import { Tabs } from './ui/Tabs';
import { listens } from './home/format';
import { identityColor } from './motion/identityColor';
import { isAllHistory } from './filters/selection-label';
import './details/details.css';

const DETAIL_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'catalog', label: 'Catalog & options' },
];

export function EntityDetails({
  kind,
  item,
  query,
  timezone,
  close,
}: {
  kind: CatalogKind;
  item: EntityDetailItem;
  query: string;
  timezone: string;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [targetKey, setTargetKey] = useState(item.key);
  const [tab, setTab] = useState<'overview' | 'catalog'>('overview');
  const dismiss = () => {
    // Close before React removes the dialog so the browser restores focus to its opener.
    dialog.current?.close();
    close();
  };
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  const detail = useQuery({
    queryKey: ['entity', kind, targetKey, query],
    queryFn: () =>
      api<Detail>(
        `/api/entity?${query}&kind=${kind}&key=${encodeURIComponent(targetKey)}`,
      ),
    // When Artist options moves the details to a new key, the deck keeps
    // showing the last details until the new ones arrive, rather than
    // emptying and playing its entrance again.
    placeholderData: keepPreviousData,
  });
  const { data } = detail;
  const uri = item.uri ?? null;
  const catalog = data ? data.catalog : item.catalog;
  const albumArtwork = data ? data.album_artwork : item.album_artwork;
  const spotifyId =
    catalog?.id ??
    (kind === 'track'
      ? uri?.match(/^spotify:track:([a-zA-Z0-9]{22})$/)?.[1]
      : undefined);
  const date = (s: string) =>
    new Intl.DateTimeFormat(undefined, {
      timeZone: timezone,
      dateStyle: 'medium',
    }).format(new Date(s));
  // Portalled out of the page (R18): a moment root or a paused page around
  // the opener never reaches the dialog's own entrance or loops.
  return createPortal(
    <dialog
      ref={dialog}
      className="ui-dialog entity-dialog details-dialog"
      aria-labelledby="entity-title"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <div className="details-close-row">
        <button
          className="dialog-close"
          onClick={dismiss}
          aria-label="Close details"
        >
          <X size={20} />
        </button>
      </div>
      <DetailsDeck
        kind={kind}
        item={item}
        data={data}
        catalog={catalog}
        albumArtwork={albumArtwork}
        query={query}
        timezone={timezone}
        allHistory={isAllHistory(query)}
      />
      <QueryFeedback
        query={detail}
        label="Loading listening details…"
        layout="cards"
      />
      <div className="details-tabs">
        <Tabs
          label="Entity details sections"
          items={DETAIL_TABS}
          current={tab}
          onSelect={(id) => setTab(id as 'overview' | 'catalog')}
        />
      </div>
      <div className="details-tiles">
        {tab === 'overview' && (
          <>
            {data && ((kind === 'track' && !uri) || data.grouping) && (
              <section
                className="details-notes"
                aria-label="About these figures"
              >
                {kind === 'track' && !uri && (
                  <p>
                    This entry is matched by name rather than a Spotify ID.
                    Linking a Spotify match adds artwork and release details,
                    while listens that already include a Spotify ID stay listed
                    separately.
                  </p>
                )}
                {data.grouping && (
                  <p className="notice">
                    These statistics combine {data.grouping.members.length}{' '}
                    Spotify IDs. Review the group in Catalog &amp; options to
                    see each release or undo the join.
                  </p>
                )}
              </section>
            )}
            {data && kind === 'artist' && (
              <DetailsEras
                artistKey={data.key}
                name={data.name}
                query={query}
                color={identityColor(data.key)}
              />
            )}
            {data && kind !== 'album' && (
              <DetailsOnThisDay
                kind={kind}
                entityKey={data.key}
                name={data.name}
                query={query}
              />
            )}
            {data && kind !== 'track' && (
              <div className="details-lists">
                <section>
                  <h3>Tracks in this selection</h3>
                  <p>Up to 50 tracks, ranked within this {kind}.</p>
                  <DetailList items={data.tracks} noun="tracks" />
                </section>
                {kind === 'artist' && (
                  <section>
                    <h3>Albums in your history</h3>
                    <p>
                      Up to 50 albums identified by your source records. This is
                      not a full discography.
                    </p>
                    <DetailList items={data.albums} noun="albums" />
                    {!data.albums.length && (
                      <p>No album names recorded for this selection.</p>
                    )}
                  </section>
                )}
              </div>
            )}
          </>
        )}
        {tab === 'catalog' && (
          <>
            <section className="catalog-note">
              <h3>{formatEntityDetailsHeading(kind)}</h3>
              {albumArtwork && !catalog?.image && (
                <p className="muted">
                  Representative cover from a saved track on this album.
                </p>
              )}
              {catalog ? (
                <>
                  {catalog.genres.length > 0 && (
                    <p className="genre-list">
                      {catalog.genres.map((genre) => (
                        <span className="badge" key={genre}>
                          {genre}
                        </span>
                      ))}
                    </p>
                  )}
                  {kind === 'artist' && !catalog.genres.length && (
                    <p>No genres saved.</p>
                  )}
                  {kind !== 'artist' && (
                    <p>Release date: {catalog.release_date || 'Not saved'}</p>
                  )}
                  {!catalog.image && !albumArtwork && <p>No artwork saved.</p>}
                  {catalog.source === 'owner-selection' ? (
                    <p className="muted">
                      Matched by you. Extra Spotify details have not been
                      fetched yet.
                    </p>
                  ) : catalog.source === 'legacy-cache' ? (
                    <p className="muted">
                      Restored from an earlier Spotify cache. The original
                      lookup date is unknown, so some details may be outdated.
                    </p>
                  ) : (
                    <p className="muted">
                      Last updated from Spotify:{' '}
                      {catalog.fetched_at
                        ? date(catalog.fetched_at)
                        : 'Unknown'}
                      .
                    </p>
                  )}
                  {catalog.fields && (
                    <details>
                      <summary>Technical metadata details</summary>
                      <ul className="results">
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
                  {catalog.overrides && <p>Artwork has a manual override.</p>}
                  {!!catalog.artists?.length && (
                    <p>
                      Credited artists:{' '}
                      {catalog.artists.map((a) => a.name).join(', ')}
                    </p>
                  )}
                </>
              ) : (
                <p>
                  No Spotify match is saved yet. Your listening history is still
                  shown in full.
                </p>
              )}
            </section>
            {data &&
              ((kind === 'track' && data.music_track) ||
                (kind === 'artist' && data.music_artist)) && (
                <ExcludeButton
                  kind={kind as 'track' | 'artist'}
                  identity={data.key}
                  name={data.name}
                  excluded={dismiss}
                />
              )}
            {kind === 'track' &&
              /^spotify:track:[a-zA-Z0-9]{22}$/.test(item.key) && (
                <TrackGrouping uri={item.key} />
              )}
            {data &&
              kind === 'track' &&
              item.key.startsWith('local:music:') && (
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
                  undone ? dismiss() : setTargetKey(key)
                }
              />
            )}
            {spotifyId ? (
              <MetadataControls
                key={`${kind}:${spotifyId}`}
                kind={kind}
                id={spotifyId}
                catalog={catalog}
              />
            ) : (
              <section className="details-unmatched">
                <p className="muted">
                  A Spotify ID is needed to fetch artwork and release details.
                  This entry is currently matched by name only.
                </p>
              </section>
            )}
          </>
        )}
      </div>
    </dialog>,
    document.body,
  );
}
/** How many of a list show before "Show all". */
const FIRST = 10;

function DetailList({ items, noun }: { items: Ranking[]; noun: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, FIRST);
  return (
    <>
      <ul className="entity-list">
        {shown.map((item) => (
          <li key={item.key}>
            <Artwork
              item={item.catalog}
              fallbackImage={item.album_artwork?.image}
              name={item.name}
            />
            <div className="entity-list-name">
              <strong>{item.name}</strong>
              <span className="subtext">{item.artist}</span>
              <SpotifyLink item={item.catalog} />
            </div>
            <div className="entity-list-count">
              {listens(item.count)}
              <span className="subtext">
                {item.measured_events
                  ? hours(item.measured_ms) + ' hrs'
                  : 'Unknown time'}
              </span>
            </div>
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
