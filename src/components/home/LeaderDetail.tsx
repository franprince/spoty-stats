import {
  lazy,
  Suspense,
  useId,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react';
import type { HomeSummary } from '../../shared/home-timeline';
import type { StoryMedia } from '../../shared/listening-stories';
import type { CatalogKind, Ranking } from '../../shared/types';
import { hours, number } from '../../api';
import { isAllHistory, selectionPhrase } from '../filters/selection-label';
import { albumCertification, pillText } from '../motion/certification';
import { Equalizer } from '../motion/Equalizer';
import { identityColor } from '../motion/identityColor';
import { Odometer } from '../motion/Odometer';
import { TierPill } from '../motion/TierPill';
import { Vinyl } from '../motion/Vinyl';
import { Frame } from './Frame';

const EntityDetails = lazy(() =>
  import('../EntityDetails').then((module) => ({
    default: module.EntityDetails,
  })),
);

/** What the view counts: one month and the whole selection both have it. */
type LeaderCounts = Pick<
  HomeSummary,
  | 'events'
  | 'measured_ms'
  | 'measured_events'
  | 'active_days'
  | 'leaders'
  | 'songs'
  | 'albums'
>;

type Entity = {
  key: string;
  name: string;
  artist?: string;
  events: number;
  measured_ms: number;
};

const share = (value: number) => (value * 100).toFixed(1) + '%';
const listens = (n: number) => `${number(n)} ${n === 1 ? 'listen' : 'listens'}`;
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
 * The hero is the page's main image: a square of five grid columns beside the
 * text, the full width on a phone. Spotify serves at most 640px, so the box is
 * capped near that size and the picture is never stretched past its file.
 */
const heroSizes = '(max-width: 750px) 100vw, (max-width: 1000px) 50vw, 560px';

/**
 * Home's main view as a Now Playing deck: the leading artist's portrait on a
 * tile with the share as its figure, the next leaders queued Up next with
 * each one's gap to the one above, then the albums as records beside the
 * songs (certified for the selection). It shows the whole selection, or one
 * month with that month's own figure, actions and names added.
 */
export function LeaderDetail({
  counts,
  name,
  noun,
  media,
  query,
  timezone,
  figure,
  aside,
  children,
  headingRef,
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
  /** One more figure on the plate, after the leader's listens. */
  figure?: ReactNode;
  /** Between the portrait and the next leaders. */
  aside?: ReactNode;
  /** Under the totals: the view's own notes and actions. */
  children?: ReactNode;
  /** Lets the heading take focus, for a view that focus is sent to. */
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const headingId = useId();
  const [detail, setDetail] = useState<{
    kind: CatalogKind;
    item: Ranking;
  } | null>(null);
  const open = (kind: CatalogKind, row: Entity) =>
    setDetail({
      kind,
      item: {
        key: row.key,
        name: row.name,
        artist: row.artist ?? '',
        uri: null,
        count: row.events,
        measured_ms: row.measured_ms,
        measured_events: 0,
        first_observed: '',
      },
    });
  const oneMonth = noun === 'month';
  // Mid-sentence, the selection reads "your whole history"; a month keeps its name.
  const inName = oneMonth ? name : selectionPhrase(query);
  const [lead, ...others] = counts.leaders;
  const joint = !!lead && others[0]?.events === lead.events;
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
    <section className="home-month" aria-labelledby={headingId}>
      <div className="home-hero">
        <div className="home-hero-art">
          {lead ? (
            <Frame
              key={lead.key}
              media={media['artist:' + lead.key]}
              name={lead.name}
              identity={lead.key}
              eager={{ sizes: heroSizes }}
            />
          ) : (
            <span className="frame home-hero-blank" />
          )}
        </div>
        <div className="home-hero-text">
          {/* Bars dance beside the heading while the deck has a leader. */}
          <div className="home-kicker">
            {lead && <Equalizer share={1} bars={4} />}
            <h2
              className="home-eyebrow"
              ref={headingRef}
              tabIndex={headingRef ? -1 : undefined}
            >
              <span id={headingId}>{name}</span>
              {lead &&
                (joint ? ' · Joint leading artist' : ' · Your leading artist')}
            </h2>
          </div>
          {lead ? (
            <p className="home-hero-name">
              <button
                type="button"
                className="name-button"
                onClick={() => open('artist', lead)}
              >
                {lead.name}
              </button>
            </p>
          ) : (
            <p className="home-hero-name home-hero-unknown">
              No artist names recorded in this {noun}.
            </p>
          )}
          {lead && (
            <dl className="home-figures">
              <div className="home-figure-lead">
                <dt>of the {noun}’s counted listens</dt>
                <dd className="home-figure-share">
                  <Odometer value={share(lead.share)} />
                </dd>
              </div>
              <div>
                <dt>counted listens</dt>
                <dd>
                  {number(lead.events)} of {number(counts.events)}
                </dd>
              </div>
              {figure}
            </dl>
          )}
          <p className="home-totals">
            {number(counts.events)} counted listens ·{' '}
            {counts.measured_events === 0
              ? 'measured time unknown'
              : `${hours(counts.measured_ms)} measured hours`}{' '}
            · {number(counts.active_days)} active days
          </p>
          {children}
        </div>
      </div>
      {aside}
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
                <button type="button" onClick={() => open('artist', item)}>
                  <Frame
                    className="home-card-art"
                    media={media['artist:' + item.key]}
                    name={item.name}
                    identity={item.key}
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
                      <span>{share(item.share)}</span>
                      <span>{listens(item.events)}</span>
                    </span>
                  </span>
                </button>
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
                  <button
                    type="button"
                    className="name-button home-card-title"
                    title={item.name}
                    onClick={() => open('album', item)}
                  >
                    {item.name}
                  </button>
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
          <p className="muted">Album names aren’t available for this {noun}.</p>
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
                    <button
                      type="button"
                      className="name-button"
                      onClick={() => open('track', item)}
                    >
                      {item.name}
                    </button>
                    <small>{item.artist || 'Unknown artist'}</small>
                  </div>
                  <small className="home-count">{listens(item.events)}</small>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">No song names recorded in this {noun}.</p>
          )}
        </div>
      </div>
      {detail && (
        <Suspense fallback={<p role="status">Loading listening details…</p>}>
          <EntityDetails
            kind={detail.kind}
            item={detail.item}
            query={query}
            timezone={timezone}
            close={() => setDetail(null)}
          />
        </Suspense>
      )}
    </section>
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
