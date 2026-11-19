import { lazy, Suspense, useId, useState, type CSSProperties } from 'react';
import { Download, Play } from 'lucide-react';
import type { HomeMonth } from '../../shared/home-timeline';
import type { StoryMedia } from '../../shared/listening-stories';
import type { CatalogKind, Ranking } from '../../shared/types';
import { hours, number } from '../../api';
import { Frame } from './Frame';
import { monthName } from './format';
import { leadRun } from './lead-run';
import { monthQuery } from './month-query';
import type { TimelineNames } from './names-types';

const EntityDetails = lazy(() =>
  import('../EntityDetails').then((module) => ({
    default: module.EntityDetails,
  })),
);

// The share card and its PNG exporter load only when the card is asked for.
const MonthCard = lazy(() =>
  import('./MonthCard').then((module) => ({ default: module.MonthCard })),
);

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
 * The selected month, artwork first: the leading artist's portrait with the
 * month's figures on a plate, the next leaders as portrait tiles, then the
 * albums as a cover mosaic beside the songs.
 */
export function MonthDetail({
  month,
  months,
  bounded,
  media,
  query,
  period,
  timezone,
  onPlayStory,
  names,
  onOpenChapters,
}: {
  month: HomeMonth;
  /** Every month of the timeline, to count a run at the top. */
  months: HomeMonth[];
  /** The timeline starts later than the archive, so a run may be longer. */
  bounded: boolean;
  media: Record<string, StoryMedia>;
  query: string;
  period: { from: string | null; to: string | null };
  timezone: string;
  onPlayStory: (month: string) => void;
  /** Life chapters and era names, once they have loaded. */
  names?: TimelineNames | null;
  onOpenChapters?: () => void;
}) {
  const headingId = useId();
  const cardId = useId();
  const [card, setCard] = useState(false);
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
  const name = monthName(month.month);
  const note = month.partial
    ? 'Partial month: the selection or archive starts or ends inside it.'
    : !month.supported
      ? 'Fewer than 40 listens on 7 days: shares can swing on a few plays.'
      : null;
  const [lead, ...others] = month.leaders;
  const joint = !!lead && others[0]?.events === lead.events;
  const run = leadRun(months, month.month);
  const atLeast = !!run && run.open && bounded;
  const cover = (item: (typeof month.albums)[number]) =>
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
          <h2 className="home-eyebrow">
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
              No artist names recorded in this month.
            </p>
          )}
          {lead && (
            <dl className="home-figures">
              <div>
                <dt>of the month’s counted listens</dt>
                <dd>{share(lead.share)}</dd>
              </div>
              <div>
                <dt>counted listens</dt>
                <dd>
                  {number(lead.events)} of {number(month.events)}
                </dd>
              </div>
              {run && (
                <div>
                  <dt>
                    {run.months === 1 && !atLeast
                      ? 'month at the top'
                      : 'months running at the top'}
                    {atLeast && ', counted within this selection'}
                  </dt>
                  <dd>
                    {number(run.months)}
                    {atLeast && '+'}
                  </dd>
                </div>
              )}
            </dl>
          )}
          <p className="home-totals">
            {number(month.events)} counted listens ·{' '}
            {month.measured_events === 0
              ? 'measured time unknown'
              : `${hours(month.measured_ms)} measured hours`}{' '}
            · {number(month.active_days)} active days
          </p>
          {note && <p className="home-note">{note}</p>}
          <div className="home-actions">
            <button
              type="button"
              className="primary home-play"
              onClick={() => onPlayStory(month.month)}
            >
              <Play size={14} aria-hidden="true" />
              Play as story
            </button>
            <button
              type="button"
              className="home-play"
              aria-expanded={card}
              aria-controls={cardId}
              onClick={() => setCard((open) => !open)}
            >
              <Download size={14} aria-hidden="true" />
              Save card
            </button>
          </div>
        </div>
      </div>
      {/* One line is held for the month's names, which arrive after the timeline. */}
      <div className="home-month-names">
        {names && (
          <names.Detail
            month={month.month}
            names={names}
            onOpenChapters={onOpenChapters}
          />
        )}
      </div>
      <div id={cardId} className="home-card-slot">
        {card && (
          <Suspense fallback={<p role="status">Preparing the card…</p>}>
            <MonthCard month={month} media={media} timezone={timezone} />
          </Suspense>
        )}
      </div>
      {others.length > 0 && (
        <div className="home-block">
          <h3 className="home-subhead">Also leading {name}</h3>
          <ol
            className="home-cards"
            aria-label={`Next leaders in ${name}`}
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
                      {rank(month.leaders, item.events)}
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
          <h3>The records behind the month</h3>
          <p>Albums and songs by counted listens in {name}.</p>
        </div>
        {month.albums.length ? (
          <ol
            className="home-cards"
            aria-label="Top albums"
            style={cardColumns(month.albums.length)}
          >
            {month.albums.map((item) => (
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
                    {rank(month.albums, item.events)} · {listens(item.events)}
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
          <p className="muted">Album names aren’t available for this month.</p>
        )}
        <div className="home-songs">
          <h4>Top songs</h4>
          {month.songs.length ? (
            <ol
              style={
                {
                  '--song-rows': Math.ceil(month.songs.length / 2),
                } as CSSProperties
              }
            >
              {month.songs.map((item) => (
                <li key={item.key}>
                  <span className="home-rank">
                    {rank(month.songs, item.events)}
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
            <p className="muted">No song names recorded in this month.</p>
          )}
        </div>
      </div>
      {detail && (
        <Suspense fallback={<p role="status">Loading listening details…</p>}>
          <EntityDetails
            kind={detail.kind}
            item={detail.item}
            query={monthQuery(query, month.month, period)}
            timezone={timezone}
            close={() => setDetail(null)}
          />
        </Suspense>
      )}
    </section>
  );
}
