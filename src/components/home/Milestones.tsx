import { useId, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import {
  MILESTONE_RULES as RULES,
  type Anniversary,
  type Milestone,
  type Milestones as MilestonesResult,
} from '../../shared/milestones';
import type { StoryMedia } from '../../shared/listening-stories';
import type { CatalogKind } from '../../shared/types';
import { api, hours, number } from '../../api';
import { QueryFeedback } from '../QueryFeedback';
import { StoryArtwork } from '../listening-stories/StoryArtwork';
import { PanelDetails } from './PanelDetails';
import {
  contentLabel,
  dayName,
  historyQuery,
  measuredTime,
  panelQuery,
  ranking,
  type PanelDetail,
  type PanelProps,
} from './panel-query';

type Open = (
  kind: CatalogKind,
  entity: { key: string; name: string; artist?: string },
) => void;
const load = (params: string) => async () => {
  const body = await api<MilestonesResult>('/api/milestones?' + params);
  if (
    !body ||
    !Array.isArray(body.reached) ||
    !Array.isArray(body.upcoming) ||
    !body.next?.listens
  )
    throw new Error('Unexpected response.');
  return body;
};
const until = (days: number) =>
  days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`;
const pool = `your ${RULES.anniversaryArtists} most-recorded artists with ${RULES.anniversaryMinimumListens} or more counted listens`;

export function Milestones({ query, timezone, ready }: PanelProps) {
  const headingId = useId();
  const base = panelQuery(query);
  const [expanded, setExpanded] = useState(false);
  const [detail, setDetail] = useState<PanelDetail | null>(null);
  const milestones = useQuery({
    queryKey: ['milestones', base],
    queryFn: load(base),
    enabled: ready,
  });
  const data = milestones.data;
  const open: Open = (kind, entity) =>
    setDetail({ kind, item: ranking(entity), query: historyQuery(base) });
  const reached = data?.reached ?? [];
  const visible = expanded ? reached : reached.slice(0, RULES.shown);
  return (
    <section
      className="panel home-panel milestones"
      aria-labelledby={headingId}
    >
      <header className="home-panel-head">
        <div>
          <span className="eyebrow">
            ALL HISTORY ·{' '}
            {contentLabel(
              new URLSearchParams(base).get('content'),
            ).toUpperCase()}
          </span>
          <h2 id={headingId}>Milestones</h2>
          {data && (
            <p className="home-panel-lead">
              {number(data.events)} counted listens recorded
              <span>
                {' '}
                · {measuredTime(data.measured_ms, data.measured_events)}
              </span>
            </p>
          )}
        </div>
      </header>
      <QueryFeedback query={milestones} label="Counting your milestones…" />
      {data && (
        <>
          <div className="ms-group">
            <h3>Coming up</h3>
            {data.upcoming.length ? (
              <>
                <ul className="ms-list">
                  {data.upcoming.map((item) => (
                    <Upcoming
                      key={item.key}
                      item={item}
                      media={data.media}
                      open={open}
                    />
                  ))}
                </ul>
                <p className="home-panel-note">
                  Anniversaries in the next {RULES.anniversaryDays} days among{' '}
                  {pool}.
                </p>
              </>
            ) : (
              <p className="home-panel-note">
                No anniversaries of a first recorded listen in the next{' '}
                {RULES.anniversaryDays} days among {pool}.
              </p>
            )}
          </div>
          <div className="ms-group">
            <h3>Reached</h3>
            {reached.length ? (
              <ol className="ms-list">
                {visible.map((item) => (
                  <Reached
                    key={item.id}
                    item={item}
                    media={data.media}
                    open={open}
                  />
                ))}
              </ol>
            ) : (
              <p>
                {data.events
                  ? 'No milestones recorded yet.'
                  : 'Nothing is recorded for this content yet.'}
              </p>
            )}
            {reached.length > RULES.shown && (
              <button
                type="button"
                className="home-panel-more"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded
                  ? 'Show fewer milestones'
                  : data.total > reached.length
                    ? `Show the latest ${reached.length} milestones`
                    : `Show all ${reached.length} milestones`}
              </button>
            )}
            {expanded && data.total > reached.length && (
              <p className="home-panel-note">
                Showing the latest {number(reached.length)} of{' '}
                {number(data.total)} recorded milestones.
              </p>
            )}
            <p className="home-panel-note">
              Next: {number(data.next.listens.threshold)} counted listens (
              {number(data.next.listens.remaining)} to go)
              {data.next.hours &&
                ` · ${number(data.next.hours.threshold)} measured hours (${hours(data.next.hours.remaining_ms)} to go)`}
              . Recorded archive only: dates can move if older history is
              imported.
            </p>
          </div>
        </>
      )}
      <PanelDetails
        detail={detail}
        timezone={timezone}
        close={() => setDetail(null)}
      />
    </section>
  );
}

function Row({
  art,
  title,
  note,
  day,
  when,
}: {
  art: ReactNode;
  title: ReactNode;
  note: ReactNode;
  day: string;
  when: string;
}) {
  return (
    <li>
      {art}
      <div>
        <span className="ms-title">{title}</span>
        <small>{note}</small>
      </div>
      <time dateTime={day}>{when}</time>
    </li>
  );
}
const name = (
  open: Open,
  kind: CatalogKind,
  entity: { key: string; name: string; artist?: string },
) => (
  <button
    type="button"
    className="name-button"
    onClick={() => open(kind, entity)}
  >
    {entity.name}
  </button>
);
const artwork = (
  media: Record<string, StoryMedia>,
  kind: 'artist' | 'track',
  entity: { key: string; name: string },
) => (
  <StoryArtwork
    media={media[`${kind}:${entity.key}`]}
    name={entity.name}
    identity={entity.key}
  />
);

function Reached({
  item,
  media,
  open,
}: {
  item: Milestone;
  media: Record<string, StoryMedia>;
  open: Open;
}) {
  const count = number(item.threshold);
  const shared = { day: item.day, when: dayName(item.day) };
  if (item.kind === 'artist' && item.artist)
    return (
      <Row
        {...shared}
        art={artwork(media, 'artist', item.artist)}
        title={name(open, 'artist', item.artist)}
        note={`Reached ${count} counted listens`}
      />
    );
  if (item.kind === 'song' && item.track)
    return (
      <Row
        {...shared}
        art={artwork(media, 'track', item.track)}
        title={name(open, 'track', item.track)}
        note={`Reached ${count} counted listens · ${item.track.artist || 'Unknown artist'}`}
      />
    );
  if (item.kind === 'listens' && item.track)
    return (
      <Row
        {...shared}
        art={artwork(media, 'track', item.track)}
        title={`${count}th counted listen`}
        note={
          <>
            {name(open, 'track', item.track)} ·{' '}
            {item.track.artist || 'Unknown artist'}
          </>
        }
      />
    );
  return (
    <Row
      {...shared}
      art={
        <span className="ms-badge" aria-hidden="true">
          <Clock size={16} />
        </span>
      }
      title={`${count} measured hours`}
      note="Measured listening time only"
    />
  );
}

function Upcoming({
  item,
  media,
  open,
}: {
  item: Anniversary;
  media: Record<string, StoryMedia>;
  open: Open;
}) {
  return (
    <Row
      day={item.day}
      when={until(item.days_until)}
      art={artwork(media, 'artist', item)}
      title={name(open, 'artist', item)}
      note={`${item.years} ${item.years === 1 ? 'year' : 'years'} since your first recorded listen on ${dayName(item.first_day)}`}
    />
  );
}
