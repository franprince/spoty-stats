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
import { Frame } from './Frame';
import { PanelArt } from './PanelArt';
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
  const empty = data?.events
    ? 'No milestones recorded yet.'
    : 'Nothing is recorded for this content yet.';
  const nextListens =
    data &&
    `${number(data.next.listens.threshold)} counted listens (${number(data.next.listens.remaining)} to go)`;
  // The card's picture: the newest milestone that belongs to an artist or song.
  const pictured = reached.find((item) => item.artist || item.track);
  return (
    <section
      className="panel home-panel milestones"
      aria-labelledby={headingId}
    >
      <PanelArt
        media={data?.media}
        kind={pictured?.artist ? 'artist' : 'track'}
        entity={pictured?.artist ?? pictured?.track}
      />
      <header className="home-panel-head">
        <h2 id={headingId}>Milestones</h2>
        <span className="home-panel-sub">
          all history · {contentLabel(new URLSearchParams(base).get('content'))}
        </span>
      </header>
      <QueryFeedback query={milestones} label="Counting your milestones…" />
      {data && !expanded && (
        <>
          {reached.length ? (
            <ol className="ms-list ms-short">
              {reached.slice(0, RULES.shown).map((item) => (
                <Reached
                  key={item.id}
                  item={item}
                  media={data.media}
                  open={open}
                  short
                />
              ))}
            </ol>
          ) : (
            <p>{empty}</p>
          )}
          {data.upcoming[0] && (
            <ul className="ms-list ms-short" aria-label="Coming up">
              <Upcoming
                item={data.upcoming[0]}
                media={data.media}
                open={open}
                short
              />
            </ul>
          )}
          <p className="home-panel-note">Next: {nextListens}</p>
        </>
      )}
      {data && expanded && (
        <>
          <p className="home-panel-lead">
            {number(data.events)} counted listens recorded
            <span>
              {' '}
              · {measuredTime(data.measured_ms, data.measured_events)}
            </span>
          </p>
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
                {reached.map((item) => (
                  <Reached
                    key={item.id}
                    item={item}
                    media={data.media}
                    open={open}
                  />
                ))}
              </ol>
            ) : (
              <p>{empty}</p>
            )}
            {data.total > reached.length && (
              <p className="home-panel-note">
                Showing the latest {number(reached.length)} of{' '}
                {number(data.total)} recorded milestones.
              </p>
            )}
            <p className="home-panel-note">
              Next: {nextListens}
              {data.next.hours &&
                ` · ${number(data.next.hours.threshold)} measured hours (${hours(data.next.hours.remaining_ms)} to go)`}
              . Recorded archive only: dates can move if older history is
              imported.
            </p>
          </div>
        </>
      )}
      {data && (
        <button
          type="button"
          className="home-panel-more"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? 'Show less'
            : reached.length <= RULES.shown
              ? 'Show details'
              : data.total > reached.length
                ? `Show the latest ${reached.length} milestones`
                : `Show all ${reached.length} milestones`}
        </button>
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
  short,
}: {
  art: ReactNode;
  title: ReactNode;
  note: ReactNode;
  day: string;
  when: string;
  short?: boolean;
}) {
  // The short form keeps the date beside the fact, so a row is two lines.
  if (short)
    return (
      <li>
        {art}
        <div>
          <span className="ms-title">{title}</span>
          <small>
            {note} · <time dateTime={day}>{when}</time>
          </small>
        </div>
      </li>
    );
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
  <Frame
    media={media[`${kind}:${entity.key}`]}
    name={entity.name}
    identity={entity.key}
  />
);

function Reached({
  item,
  media,
  open,
  short,
}: {
  item: Milestone;
  media: Record<string, StoryMedia>;
  open: Open;
  short?: boolean;
}) {
  const count = number(item.threshold);
  const shared = { day: item.day, when: dayName(item.day), short };
  const crossed = short
    ? `${count} counted listens`
    : `Reached ${count} counted listens`;
  if (item.kind === 'artist' && item.artist)
    return (
      <Row
        {...shared}
        art={artwork(media, 'artist', item.artist)}
        title={name(open, 'artist', item.artist)}
        note={crossed}
      />
    );
  if (item.kind === 'song' && item.track)
    return (
      <Row
        {...shared}
        art={artwork(media, 'track', item.track)}
        title={name(open, 'track', item.track)}
        note={
          short
            ? crossed
            : `${crossed} · ${item.track.artist || 'Unknown artist'}`
        }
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
            {name(open, 'track', item.track)}
            {!short && ` · ${item.track.artist || 'Unknown artist'}`}
          </>
        }
      />
    );
  return (
    <Row
      {...shared}
      art={
        <span className="ms-badge" aria-hidden="true">
          <Clock size={14} />
        </span>
      }
      title={`${count} measured hours`}
      note={short ? 'Measured time only' : 'Measured listening time only'}
    />
  );
}

function Upcoming({
  item,
  media,
  open,
  short,
}: {
  item: Anniversary;
  media: Record<string, StoryMedia>;
  open: Open;
  short?: boolean;
}) {
  const years = `${item.years} ${item.years === 1 ? 'year' : 'years'}`;
  return (
    <Row
      short={short}
      day={item.day}
      when={until(item.days_until)}
      art={artwork(media, 'artist', item)}
      title={name(open, 'artist', item)}
      note={
        short
          ? `${years} since first recorded listen`
          : `${years} since your first recorded listen on ${dayName(item.first_day)}`
      }
    />
  );
}
