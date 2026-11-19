import { lazy, Suspense, useId, useState } from 'react';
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
/** The hero is the page's main image: its width at each breakpoint. */
const heroSizes =
  '(max-width: 750px) 100vw, (max-width: 1376px) calc(100vw - 330px), 1040px';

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
  const runners = others.slice(0, 3);
  const rest = others.slice(3);
  const joint = !!lead && others[0]?.events === lead.events;
  const run = leadRun(months, month.month);
  const atLeast = !!run && run.open && bounded;
  const [first, ...covers] = month.albums;
  const cover = (item: (typeof month.albums)[number]) =>
    item.image ?? media['album:' + item.key]?.image;
  return (
    <section className="home-month" aria-labelledby={headingId}>
      <div className="home-lead">
        <div className="home-hero">
          {lead ? (
            <Frame
              key={lead.key}
              className="home-hero-art"
              media={media['artist:' + lead.key]}
              name={lead.name}
              identity={lead.key}
              eager={{ sizes: heroSizes }}
            />
          ) : (
            <span className="home-hero-art home-hero-blank" />
          )}
          <div className="home-plate home-hero-plate">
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
        {runners.length > 0 && (
          <ol className="home-runners" aria-label={`Next leaders in ${name}`}>
            {runners.map((item) => (
              <li key={item.key}>
                <button type="button" onClick={() => open('artist', item)}>
                  <Frame
                    className="home-runner-art"
                    media={media['artist:' + item.key]}
                    name={item.name}
                    identity={item.key}
                    width="300px"
                  />
                  <span className="home-plate home-runner-plate">
                    <span className="home-rank">
                      {rank(month.leaders, item.events)}
                    </span>
                    <span className="home-runner-name">{item.name}</span>
                    <span className="home-runner-figures">
                      <span>{share(item.share)}</span>
                      <span>{listens(item.events)}</span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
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
      <div className="home-records">
        <div className="home-section-head">
          <h3>The records behind the month</h3>
          <p>
            Albums by counted listens in {name}. The most played one takes the
            big frame.
          </p>
        </div>
        <div className="home-records-grid">
          <div className="home-albums">
            {first ? (
              <ol className="home-mosaic" aria-label="Top albums">
                <li className="home-cover home-cover-lead">
                  <Frame
                    media={media['album:' + first.key]}
                    image={cover(first)}
                    name={first.name}
                    identity={first.key}
                    width="360px"
                  />
                  <div className="home-plate home-cover-plate">
                    <span className="home-eyebrow">
                      No. {rank(month.albums, first.events)} ·{' '}
                      {number(first.events)} counted{' '}
                      {first.events === 1 ? 'listen' : 'listens'}
                    </span>
                    <button
                      type="button"
                      className="name-button"
                      onClick={() => open('album', first)}
                    >
                      {first.name}
                    </button>
                    <small>{first.artist}</small>
                  </div>
                </li>
                {covers.map((item) => (
                  <li className="home-cover" key={item.key}>
                    <span className="home-cover-art">
                      <Frame
                        media={media['album:' + item.key]}
                        image={cover(item)}
                        name={item.name}
                        identity={item.key}
                        width="180px"
                      />
                      <span className="home-plate home-cover-tag">
                        {rank(month.albums, item.events)} ·{' '}
                        {listens(item.events)}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="name-button"
                      onClick={() => open('album', item)}
                    >
                      {item.name}
                    </button>
                    <small>{item.artist}</small>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">
                Album names aren’t available for this month.
              </p>
            )}
          </div>
          <div className="home-lists">
            <div className="home-songs">
              <h4>Top songs</h4>
              {month.songs.length ? (
                <ol>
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
                        width="48px"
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
                      <small className="home-count">
                        {listens(item.events)}
                      </small>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="muted">No song names recorded in this month.</p>
              )}
            </div>
            {rest.length > 0 && (
              <div className="home-also">
                <h4>Also leading</h4>
                <ol>
                  {rest.map((item) => (
                    <li key={item.key}>
                      <span className="home-rank">
                        {rank(month.leaders, item.events)}
                      </span>
                      <Frame
                        className="home-song-art"
                        media={media['artist:' + item.key]}
                        name={item.name}
                        identity={item.key}
                        width="48px"
                      />
                      <div>
                        <button
                          type="button"
                          className="name-button"
                          onClick={() => open('artist', item)}
                        >
                          {item.name}
                        </button>
                        <small>{share(item.share)}</small>
                      </div>
                      <small className="home-count">
                        {listens(item.events)}
                      </small>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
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
