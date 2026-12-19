import { useState, type CSSProperties, type ReactNode } from 'react';
import type { HomeSummary } from '../../shared/home-timeline';
import type { StoryMedia } from '../../shared/listening-stories';
import type { CatalogKind } from '../../shared/types';
import { useReadOnly } from '../../read-only';
import { isAllHistory, selectionPhrase } from '../filters/selection-label';
import { albumCertification, pillText } from '../motion/certification';
import { Equalizer } from '../motion/Equalizer';
import { identityColor } from '../motion/identityColor';
import { TierPill } from '../motion/TierPill';
import { Vinyl } from '../motion/Vinyl';
import {
  EntityDetailsDialog,
  type EntityDetailTarget,
} from '../EntityDetailsDialog';
import { ArtistThumbnail } from '../artwork/ArtistArt';
import { Frame } from './Frame';
import { number, listens, shareText } from './format';

/** What the view counts: one month and the whole selection both have it. */
export type LeaderCounts = Pick<
  HomeSummary,
  | 'events'
  | 'measured_ms'
  | 'measured_events'
  | 'active_days'
  | 'leaders'
  | 'songs'
  | 'albums'
>;

const rank = (rows: { events: number }[], events: number) =>
  String(1 + rows.filter((row) => row.events > events).length).padStart(2, '0');
/**
 * A card row fills the page's width: one column per card up to six, and
 * beyond that two balanced rows rather than a ragged last one.
 */
const cardColumns = (count: number) =>
  ({
    '--cards': count <= 6 ? Math.max(count, 1) : Math.ceil(count / 2),
  }) as CSSProperties;
/**
 * An album of the selection as a record: ringed in its certification tier
 * once it passes 1,000 counted listens. Over the whole history it also shows
 * the way to the next mark, as a band and a line; a period keeps only what
 * it certified, since the next mark stays hidden outside All history. A
 * month's albums are plain records: months are not certified.
 */
const certified = (events: number, selection: boolean, ahead: boolean) => {
  if (!selection) return { cert: null, next: null, props: {} };
  const cert = albumCertification(events);
  const next = ahead ? cert.next : null;
  return {
    cert,
    next,
    props: {
      ...(cert.tier && { tier: cert.tier }),
      ...(next !== null && { progress: cert.progress }),
    },
  };
};

/**
 * What sits under the Now playing deck: the next leaders queued Up next with
 * each one's gap to the one above, then the albums as records beside the
 * songs (certified for the selection). It covers the whole selection, or one
 * month.
 */
export function LeaderDetail({
  counts,
  name,
  noun,
  media,
  query,
  timezone,
}: {
  counts: LeaderCounts;
  /** What the view covers, as its heading names it. */
  name: string;
  /** How its sentences refer to it: "this month" or "this selection". */
  noun: 'month' | 'selection';
  media: Record<string, StoryMedia>;
  /** The filters an opened artist, album or song is counted with. */
  query: string;
  timezone: string;
}) {
  const readOnly = !!useReadOnly();
  const [detail, setDetail] = useState<EntityDetailTarget | null>(null);
  const open = (
    kind: CatalogKind,
    row: { key: string; name: string; artist?: string },
  ) =>
    setDetail({
      kind,
      item: { key: row.key, name: row.name, artist: row.artist },
    });
  const oneMonth = noun === 'month';
  // Mid-sentence, the selection reads "your whole history" (or "the whole shared history"); a month keeps its name.
  const inName = oneMonth ? name : selectionPhrase(query, { readOnly });
  const others = counts.leaders.slice(1);
  const cover = (item: (typeof counts.albums)[number]) =>
    item.image ?? media['album:' + item.key]?.image;
  const albums = counts.albums.map((item) => ({
    item,
    ...certified(item.events, !oneMonth, isAllHistory(query)),
  }));
  // Once any record in the row has a band, every disc leaves room for one,
  // so the discs line up.
  const band = albums.some(({ props }) => 'progress' in props);
  return (
    <div className="home-month">
      {others.length > 0 && (
        <div className="home-block">
          <h3 className="home-subhead">
            {oneMonth ? `Up next in ${name}` : 'Up next'}
          </h3>
          {/* Read down each column, so the one above is the one before. */}
          <ol
            className="home-cards home-queue"
            aria-label={`Next leaders in ${inName}`}
            style={
              {
                '--queue-rows': Math.ceil(others.length / 2),
              } as CSSProperties
            }
          >
            {others.map((item, index) => (
              <li
                key={item.key}
                className="home-card"
                style={
                  {
                    '--queue-color': identityColor(item.key),
                  } as CSSProperties
                }
              >
                <Opener
                  readOnly={readOnly}
                  className="home-card-open"
                  onOpen={() => open('artist', item)}
                >
                  <ArtistThumbnail
                    className="home-card-art"
                    media={media['artist:' + item.key]}
                    name={item.name}
                    artistKey={item.key}
                    width="64px"
                  />
                  <span className="home-card-text">
                    <span className="home-rank">
                      {rank(counts.leaders, item.events)}
                    </span>
                    <span className="home-card-title" title={item.name}>
                      {item.name}
                    </span>
                    <span className="home-card-figures">
                      <span>{shareText(item.share)}</span>
                      <span>{listens(item.events)}</span>
                    </span>
                  </span>
                </Opener>
                <QueueGap item={item} above={counts.leaders[index]} />
              </li>
            ))}
          </ol>
        </div>
      )}
      <div className="home-block home-records">
        <div className="home-section-head">
          <h3>
            {oneMonth
              ? 'The records behind the month'
              : `The records behind ${inName}`}
          </h3>
          <div className="home-section-notes">
            <p>Albums and songs by counted listens in {inName}.</p>
            {!oneMonth && counts.albums.length > 0 && (
              <p className="home-records-note">
                An album is certified at 1,000, 5,000 and 10,000 counted
                listens, the marks an artist passes.
              </p>
            )}
          </div>
        </div>
        {counts.albums.length ? (
          <ol
            className="home-cards"
            aria-label="Top albums"
            style={cardColumns(counts.albums.length)}
          >
            {albums.map(({ item, cert, next, props }, index) => (
              <li key={item.key} className="home-card home-cover">
                <Vinyl
                  className="home-card-art"
                  label={
                    <Frame
                      media={media['album:' + item.key]}
                      image={cover(item)}
                      name={item.name}
                      identity={item.key}
                      width="120px"
                    />
                  }
                  spin={index === 0}
                  band={band}
                  {...props}
                />
                <span className="home-card-text">
                  <span className="home-rank">
                    {rank(counts.albums, item.events)} · {listens(item.events)}
                  </span>
                  <Name
                    readOnly={readOnly}
                    className="home-card-title"
                    title={item.name}
                    onOpen={() => open('album', item)}
                  >
                    {item.name}
                  </Name>
                  <small className="home-card-sub">{item.artist}</small>
                  {cert && (cert.mark !== null || next !== null) && (
                    <span className="home-cert-line">
                      {cert.tier && cert.mark !== null && (
                        <TierPill
                          className="home-cert"
                          tier={cert.tier}
                          text={pillText({
                            kind: 'artist',
                            threshold: cert.mark,
                          })}
                          spoken={`Certified at ${number(cert.mark)} counted listens`}
                        />
                      )}
                      {next !== null && (
                        <small className="home-cert-next">
                          <span aria-hidden="true">
                            {number(next - item.events)} more to{' '}
                            {pillText({ kind: 'artist', threshold: next })}
                          </span>
                          <span className="sr-only">
                            {number(next - item.events)} more to {number(next)}{' '}
                            counted listens
                          </span>
                        </small>
                      )}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="ui-muted">
            Album names aren’t available for this {noun}.
          </p>
        )}
        <div className="home-songs">
          <h4>Top songs</h4>
          {counts.songs.length ? (
            <ol
              style={
                {
                  '--song-rows': Math.ceil(counts.songs.length / 2),
                } as CSSProperties
              }
            >
              {counts.songs.map((item) => (
                <li key={item.key}>
                  <span className="home-rank">
                    {rank(counts.songs, item.events)}
                  </span>
                  <Frame
                    className="home-song-art"
                    media={media['track:' + item.key]}
                    name={item.name}
                    identity={item.key}
                    width="56px"
                  />
                  <div>
                    <Name
                      readOnly={readOnly}
                      onOpen={() => open('track', item)}
                    >
                      {item.name}
                    </Name>
                    <small>{item.artist || 'Unknown artist'}</small>
                  </div>
                  <small className="home-count">{listens(item.events)}</small>
                </li>
              ))}
            </ol>
          ) : (
            <p className="ui-muted">No song names recorded in this {noun}.</p>
          )}
        </div>
      </div>
      {!readOnly && (
        <EntityDetailsDialog
          detail={detail}
          query={query}
          timezone={timezone}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}

/** A name that opens its details, or, on the public page, plain text. */
function Name({
  readOnly,
  className,
  title,
  onOpen,
  children,
}: {
  readOnly: boolean;
  className?: string;
  title?: string;
  onOpen: () => void;
  children: string;
}) {
  return readOnly ? (
    <span
      className={['ui-button is-text name-text', className]
        .filter(Boolean)
        .join(' ')}
      title={title}
    >
      {children}
    </span>
  ) : (
    <button
      type="button"
      className={['ui-button is-text', className].filter(Boolean).join(' ')}
      title={title}
      onClick={onOpen}
    >
      {children}
    </button>
  );
}

function Opener({
  readOnly,
  className,
  onOpen,
  children,
}: {
  readOnly: boolean;
  className: string;
  onOpen: () => void;
  children: ReactNode;
}) {
  return readOnly ? (
    <div className={className}>{children}</div>
  ) : (
    <button type="button" className={className} onClick={onOpen}>
      {children}
    </button>
  );
}

/**
 * How far a next leader trails the one above it: bars lit to its share of
 * that one's listens, and the gap in words.
 */
function QueueGap({
  item,
  above,
}: {
  item: { events: number };
  above: { name: string; events: number };
}) {
  const gap = above.events - item.events;
  return (
    <p className="home-queue-gap">
      <Equalizer
        share={above.events ? item.events / above.events : 1}
        bars={12}
      />
      <span>
        {gap
          ? `${listens(gap)} behind ${above.name}`
          : `Level with ${above.name}`}
      </span>
    </p>
  );
}
