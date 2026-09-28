import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { QueryFeedback } from './QueryFeedback';
import { api, hours, number } from '../api';
import type {
  CatalogKind,
  EntityDetails as Detail,
  Ranking,
} from '../shared/types';
import { Artwork, SpotifyLink } from './Artwork';
import { EditionChooser } from './EditionChooser';
import { MetadataControls } from './MetadataControls';
import { TrackGrouping } from './TrackGrouping';
import { ExcludeButton } from './ExcludeButton';
import { ArtistOptions } from './ArtistOptions';

export function EntityDetails({
  kind,
  item,
  query,
  timezone,
  close,
}: {
  kind: CatalogKind;
  item: Ranking;
  query: string;
  timezone: string;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [targetKey, setTargetKey] = useState(item.key);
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
  });
  const { data } = detail;
  const catalog = data ? data.catalog : item.catalog;
  const albumArtwork = data ? data.album_artwork : item.album_artwork;
  const spotifyId =
    catalog?.id ??
    (kind === 'track'
      ? item.uri?.match(/^spotify:track:([a-zA-Z0-9]{22})$/)?.[1]
      : undefined);
  const date = (s: string) =>
    new Intl.DateTimeFormat(undefined, {
      timeZone: timezone,
      dateStyle: 'medium',
    }).format(new Date(s));
  return (
    <dialog
      ref={dialog}
      className="entity-dialog"
      aria-labelledby="entity-title"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <button
        className="dialog-close"
        onClick={dismiss}
        aria-label="Close details"
      >
        <X size={20} />
      </button>
      <div className="entity-hero">
        <Artwork
          item={catalog}
          fallbackImage={albumArtwork?.image}
          name={data?.name ?? item.name}
          artist={kind === 'artist'}
          large
        />
        <div>
          <span className="eyebrow">{kind} · YOUR HISTORY</span>
          <h2 id="entity-title">{data?.name ?? item.name}</h2>
          {kind !== 'artist' && <p>{item.artist}</p>}
          {catalog?.album && kind === 'track' && <p>{catalog.album}</p>}
          <SpotifyLink
            item={catalog}
            uri={kind === 'track' ? item.uri : null}
          />
        </div>
      </div>
      <QueryFeedback
        query={detail}
        label="Loading listening details…"
        layout="cards"
      />
      {data && (
        <>
          <p>Listening statistics for your current filters.</p>
          {kind === 'track' && !item.uri && (
            <p className="muted">
              This history identity uses source names. A catalog match supplies
              display information; records with a Spotify URI remain a separate
              history identity.
            </p>
          )}
          <div className="coverage-grid entity-metrics">
            <div>
              <strong>{number(data.events)}</strong>
              <span>Recorded events</span>
            </div>
            <div>
              <strong>
                {data.measured_events
                  ? hours(data.measured_ms) + ' hrs'
                  : 'Unknown'}
              </strong>
              <span>
                Measured listening · {number(data.measured_events)} events
              </span>
            </div>
          </div>
          <p>
            First recorded {date(data.first)} · Last recorded {date(data.last)}
          </p>
          {data.grouping && (
            <p className="notice">
              These statistics combine {data.grouping.members.length} Spotify
              IDs. Review the group below to see each release or undo the join.
            </p>
          )}
        </>
      )}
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
      <section className="catalog-note">
        <h3>Saved catalog data</h3>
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
            {!catalog.image && !albumArtwork && <p>No artwork URL saved.</p>}
            {catalog.source === 'owner-selection' ? (
              <p className="muted">
                Profile selected by you. Spotify metadata has not been fetched
                for this identity.
              </p>
            ) : catalog.source === 'legacy-cache' ? (
              <p className="muted">
                Recovered from your previous Spotify cache. Original fetch date
                is unknown; this information may be outdated.
              </p>
            ) : (
              <p className="muted">
                Last metadata lookup:{' '}
                {catalog.fetched_at ? date(catalog.fetched_at) : 'Unknown'}.
                Sources are recorded per field.
              </p>
            )}
            {catalog.fields && (
              <details>
                <summary>Metadata sources and missing fields</summary>
                <ul className="results">
                  {Object.entries(catalog.fields).map(([field, evidence]) => (
                    <li key={field}>
                      {field.replaceAll('_', ' ')} · {evidence.status} ·{' '}
                      {evidence.source}
                      {evidence.fetched_at
                        ? ' · ' + date(evidence.fetched_at)
                        : evidence.source === 'owner-selection'
                          ? ' · selected by you'
                          : ' · original date unknown'}
                    </li>
                  ))}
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
            No unambiguous catalog match is saved. Your listening history is
            still available.
          </p>
        )}
      </section>
      {kind === 'track' && /^spotify:track:[a-zA-Z0-9]{22}$/.test(item.key) && (
        <TrackGrouping uri={item.key} />
      )}
      {data && kind === 'track' && item.key.startsWith('local:music:') && (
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
          changed={(key, undone) => (undone ? dismiss() : setTargetKey(key))}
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
        <p className="muted">
          An exact Spotify ID is needed before fetching metadata. This name-only
          entry remains unmatched.
        </p>
      )}
      {data && kind !== 'track' && (
        <section>
          <h3>Tracks in this selection</h3>
          <p>Up to 50 tracks, ranked within this {kind}.</p>
          <DetailList items={data.tracks} />
        </section>
      )}
      {data && kind === 'artist' && (
        <section>
          <h3>Albums in your history</h3>
          <p>
            Up to 50 albums identified by your source records. This is not a
            full discography.
          </p>
          <DetailList items={data.albums} />
          {!data.albums.length && (
            <p>No album names recorded for this selection.</p>
          )}
        </section>
      )}
    </dialog>
  );
}
function DetailList({ items }: { items: Ranking[] }) {
  return (
    <ul className="entity-list">
      {items.map((item) => (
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
            {number(item.count)} events
            <span className="subtext">
              {item.measured_events
                ? hours(item.measured_ms) + ' hrs'
                : 'Unknown time'}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
