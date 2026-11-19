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
import { Frame } from '../home/Frame';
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
    (body.next !== null && !body.next?.listens)
  )
    throw new Error('Unexpected response.');
  return body;
};
/** How far along from the previous mark to the next one; the meter clamps it. */
const fill = (from: number, threshold: number, remaining: number) =>
  (threshold - from - remaining) / (threshold - from);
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
  const next = data?.next ?? null;
  const nextListens =
    next &&
    `${number(next.listens.threshold)} counted listens (${number(next.listens.remaining)} to go)`;
  const songs = reached.filter((item) => item.kind === 'song').length;
  const songsCapped = !!data && songs < data.total;
  // The card's picture: the newest milestone that belongs to an artist or song.
  const pictured = reached.find((item) => item.artist || item.track);
  return (
    <section
      className={`panel home-panel milestones${expanded ? ' is-open' : ''}`}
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
          {nextListens && (
            <p className="home-panel-note">Next: {nextListens}</p>
          )}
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
          {next && (
            <div className="ms-group">
              <h3>Next</h3>
              <ul className="ms-meters" aria-label="Next">
                <Meter
                  label={`${number(next.listens.threshold)} counted listens`}
                  togo={`${number(next.listens.remaining)} to go`}
                  done={fill(
                    next.listens.from,
                    next.listens.threshold,
                    next.listens.remaining,
                  )}
                />
                {next.hours && (
                  <Meter
                    label={`${number(next.hours.threshold)} measured hours`}
                    togo={`${hours(next.hours.remaining_ms)} to go`}
                    done={fill(
                      next.hours.from * 3600000,
                      next.hours.threshold * 3600000,
                      next.hours.remaining_ms,
                    )}
                  />
                )}
              </ul>
            </div>
          )}
          <div className="ms-group">
            <h3>Coming up</h3>
            {data.upcoming.length ? (
              <>
                <ul className="ms-list" aria-label="Coming up">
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
              <ol className="ms-years" aria-label="Reached">
                {byYear(reached).map(([year, items]) => (
                  <li key={year}>
                    <Year
                      year={year}
                      items={items}
                      media={data.media}
                      open={open}
                    />
                  </li>
                ))}
              </ol>
            ) : (
              <p>{empty}</p>
            )}
            {songsCapped && (
              <p className="home-panel-note">
                Showing the latest {number(songs)} of {number(data.total)} song
                milestones.
              </p>
            )}
            <p className="home-panel-note">
              Recorded archive only: dates can move if older history is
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
              : songsCapped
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
  // Opened, rows sit under their year, so the date drops the year.
  const shared = {
    day: item.day,
    when: short ? dayName(item.day) : monthDay(item.day),
    short,
  };
  const crossed = `${count} counted listens`;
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

const monthDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
/** Reached milestones by calendar year, newest year first. */
const byYear = (items: Milestone[]) => {
  const years = new Map<string, Milestone[]>();
  for (const item of items) {
    const year = item.day.slice(0, 4);
    years.set(year, [...(years.get(year) ?? []), item]);
  }
  return [...years];
};
const weight = { artist: 3, song: 2, listens: 1, hours: 0 };

function Year({
  year,
  items,
  media,
  open,
}: {
  year: string;
  items: Milestone[];
  media: Record<string, StoryMedia>;
  open: Open;
}) {
  const id = useId();
  // The year's picture: its biggest artist milestone, else its biggest song,
  // preferring one with saved artwork.
  const keyOf = (item: Milestone) =>
    item.artist ? `artist:${item.artist.key}` : `track:${item.track?.key}`;
  const pictured = items
    .filter((item) => item.artist || item.track)
    .sort(
      (a, b) =>
        Number(!!media[keyOf(b)]?.image) - Number(!!media[keyOf(a)]?.image) ||
        weight[b.kind] - weight[a.kind] ||
        b.threshold - a.threshold,
    )[0];
  const entity = pictured?.artist ?? pictured?.track;
  // Archive-wide and artist milestones lead beside the picture; songs follow,
  // grouped by the count they reached, so a round number is said once.
  const songs = items.filter((item) => item.kind === 'song' && item.track);
  const headline = items.filter((item) => !songs.includes(item));
  const groups = [...new Set(songs.map((item) => item.threshold))]
    .sort((a, b) => b - a)
    .map((threshold) => ({
      threshold,
      items: songs.filter((item) => item.threshold === threshold),
    }));
  const songList = !!groups.length && (
    <div className="ms-songs">
      {groups.map((group) => (
        <section key={group.threshold} className="ms-song-group">
          <h5>
            {number(group.threshold)} counted listens{' '}
            <span>
              · {group.items.length}{' '}
              {group.items.length === 1 ? 'song' : 'songs'}
            </span>
          </h5>
          <ol className="ms-list ms-lines">
            {group.items.map((item) =>
              item.track ? (
                <li key={item.id}>
                  {artwork(media, 'track', item.track)}
                  <div>
                    {name(open, 'track', item.track)}
                    <small>{item.track.artist || 'Unknown artist'}</small>
                  </div>
                  <time dateTime={item.day}>{monthDay(item.day)}</time>
                </li>
              ) : null,
            )}
          </ol>
        </section>
      ))}
    </div>
  );
  return (
    <article className="otd-year ms-year" aria-labelledby={id}>
      {/* Decorative: the same name and picture appear in the year's list. */}
      <div className="otd-year-art" aria-hidden="true">
        {pictured && entity ? (
          <Frame
            media={media[keyOf(pictured)]}
            name={entity.name}
            identity={entity.key}
            width="240px"
          />
        ) : (
          <span className="frame otd-year-blank" />
        )}
      </div>
      <div className="otd-year-body">
        <div className="otd-year-head">
          <h4 id={id}>{year}</h4>
          <p>
            {items.length} {items.length === 1 ? 'milestone' : 'milestones'}
          </p>
        </div>
        {!!headline.length && (
          <ol className="ms-list ms-headline">
            {headline.map((item) => (
              <Reached key={item.id} item={item} media={media} open={open} />
            ))}
          </ol>
        )}
        {/* With nothing to lead, the songs sit beside the picture instead. */}
        {!headline.length && songList}
      </div>
      {!!headline.length && songList}
    </article>
  );
}

function Meter({
  label,
  togo,
  done,
}: {
  label: string;
  togo: string;
  done: number;
}) {
  const share = Math.min(Math.max(done, 0), 1);
  return (
    <li>
      <span className="ms-title">{label}</span>
      <small>{togo}</small>
      <span className="ms-meter" aria-hidden="true">
        <span style={{ width: `${(share * 100).toFixed(1)}%` }} />
      </span>
    </li>
  );
}
