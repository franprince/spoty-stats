import { lazy, Suspense, useId, useState } from 'react';
import { Download, Play } from 'lucide-react';
import type { HomeMonth } from '../../shared/home-timeline';
import type { StoryMedia } from '../../shared/listening-stories';
import type { CatalogKind, Ranking } from '../../shared/types';
import { hours, number } from '../../api';
import { StoryArtwork } from '../listening-stories/StoryArtwork';
import { monthName } from './format';
import { monthQuery } from './month-query';
import { MonthNames } from './MonthNames';
import type { TimelineNames } from './timeline-names';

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
  1 + rows.filter((row) => row.events > events).length;

export function MonthDetail({
  month,
  media,
  query,
  period,
  timezone,
  onPlayStory,
  names,
  onOpenChapters,
}: {
  month: HomeMonth;
  media: Record<string, StoryMedia>;
  query: string;
  period: { from: string | null; to: string | null };
  timezone: string;
  onPlayStory: (month: string) => void;
  /** Life chapters and era names, when they have loaded. */
  names?: TimelineNames;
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
  return (
    <section className="home-detail panel" aria-labelledby={headingId}>
      <div className="home-detail-head">
        <div>
          <span className="eyebrow">THE MONTH IN FOCUS</span>
          <h2 id={headingId}>{name}</h2>
          <p className="home-totals">
            {number(month.events)} counted listens ·{' '}
            {month.measured_events === 0
              ? 'measured time unknown'
              : `${hours(month.measured_ms)} measured hours`}{' '}
            · {number(month.active_days)} active days
          </p>
          {note && <p className="home-note">{note}</p>}
          {names && (
            <MonthNames
              month={month.month}
              names={names}
              onOpenChapters={onOpenChapters}
            />
          )}
        </div>
        <div className="home-actions">
          <button
            type="button"
            className="home-play"
            aria-expanded={card}
            aria-controls={cardId}
            onClick={() => setCard((open) => !open)}
          >
            <Download size={16} aria-hidden="true" />
            Save card
          </button>
          <button
            type="button"
            className="primary home-play"
            onClick={() => onPlayStory(month.month)}
          >
            <Play size={16} aria-hidden="true" />
            Play as story
          </button>
        </div>
      </div>
      <div id={cardId}>
        {card && (
          <Suspense fallback={<p role="status">Preparing the card…</p>}>
            <MonthCard month={month} media={media} timezone={timezone} />
          </Suspense>
        )}
      </div>
      <div className="home-detail-grid">
        <div className="home-leaders">
          <h3>Leading artists</h3>
          {month.leaders.length ? (
            <ol>
              {month.leaders.map((item) => (
                <li key={item.key}>
                  <span className="home-rank">
                    {String(rank(month.leaders, item.events)).padStart(2, '0')}
                  </span>
                  <StoryArtwork
                    className="home-leader-art"
                    media={media['artist:' + item.key]}
                    name={item.name}
                    identity={item.key}
                  />
                  <div className="home-leader-body">
                    <button
                      type="button"
                      className="name-button"
                      onClick={() => open('artist', item)}
                    >
                      {item.name}
                    </button>
                    <span className="home-bar" aria-hidden="true">
                      <span
                        style={{
                          width: `${Math.min(100, item.share * 100)}%`,
                        }}
                      />
                    </span>
                  </div>
                  <span className="home-share">
                    <strong>{share(item.share)}</strong>
                    <small>{listens(item.events)}</small>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">No artist names recorded in this month.</p>
          )}
        </div>
        <div className="home-songs">
          <h3>Top songs</h3>
          {month.songs.length ? (
            <ol>
              {month.songs.map((item) => (
                <li key={item.key}>
                  <span className="home-rank">
                    {String(rank(month.songs, item.events)).padStart(2, '0')}
                  </span>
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
                  <small>{listens(item.events)}</small>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">No song names recorded in this month.</p>
          )}
        </div>
        <div className="home-albums">
          <h3>Top albums</h3>
          {month.albums.length ? (
            <div className="home-album-grid">
              {month.albums.map((item) => (
                <article key={item.key}>
                  <StoryArtwork
                    media={media['album:' + item.key]}
                    image={item.image ?? media['album:' + item.key]?.image}
                    name={item.name}
                    identity={item.key}
                  />
                  <button
                    type="button"
                    className="name-button"
                    onClick={() => open('album', item)}
                  >
                    {item.name}
                  </button>
                  <small>{item.artist}</small>
                  <small>{listens(item.events)}</small>
                </article>
              ))}
            </div>
          ) : (
            <p className="muted">
              Album names aren’t available for this month.
            </p>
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
