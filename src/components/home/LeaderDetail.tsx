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
import { selectionPhrase } from '../filters/selection-label';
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
 * The hero is the page's main image: a square of five grid columns beside the
 * text, the full width on a phone. Spotify serves at most 640px, so the box is
 * capped near that size and the picture is never stretched past its file.
 */
const heroSizes = '(max-width: 750px) 100vw, (max-width: 1000px) 50vw, 560px';

/**
 * Home's main view, artwork first: the leading artist's portrait with the
 * figures on a plate, the next leaders as portrait tiles, then the albums as a
 * cover mosaic beside the songs. It shows the whole selection, or one month
 * with that month's own figure, actions and names added.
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
          <h2
            className="home-eyebrow"
            ref={headingRef}
            tabIndex={headingRef ? -1 : undefined}
          >
            <span id={headingId}>{name}</span>
            {lead &&
              (joint ? ' · Joint leading artist' : ' · Your leading artist')}
          </h2>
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
              <div>
                <dt>of the {noun}’s counted listens</dt>
                <dd>{share(lead.share)}</dd>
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
            {oneMonth ? `Also leading ${name}` : 'Also leading'}
          </h3>
          <ol
            className="home-cards"
            aria-label={`Next leaders in ${inName}`}
            style={cardColumns(others.length)}
          >
            {others.map((item) => (
              <li key={item.key} className="home-card">
                <button type="button" onClick={() => open('artist', item)}>
                  <Frame
                    className="home-card-art"
                    media={media['artist:' + item.key]}
                    name={item.name}
                    identity={item.key}
                    width="200px"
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
          <p>Albums and songs by counted listens in {inName}.</p>
        </div>
        {counts.albums.length ? (
          <ol
            className="home-cards"
            aria-label="Top albums"
            style={cardColumns(counts.albums.length)}
          >
            {counts.albums.map((item) => (
              <li key={item.key} className="home-card home-cover">
                <Frame
                  className="home-card-art"
                  media={media['album:' + item.key]}
                  image={cover(item)}
                  name={item.name}
                  identity={item.key}
                  width="200px"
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
