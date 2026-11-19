import { useId, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Clock } from 'lucide-react';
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
import {
  isAllHistory,
  selectionLabel,
  selectionPhrase,
} from '../filters/selection-label';
import { PanelDetails } from './PanelDetails';
import {
  contentLabel,
  dayName,
  historyQuery,
  measuredTime,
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
/** A song group this short stays open: folding a few rows saves little. */
const SHORT_GROUP = 3;

export function Milestones({ query, timezone }: PanelProps) {
  const headingId = useId();
  const label = selectionLabel(query);
  const period = selectionPhrase(query);
  const wholeHistory = isAllHistory(query);
  const [detail, setDetail] = useState<PanelDetail | null>(null);
  const milestones = useQuery({
    queryKey: ['milestones', query],
    queryFn: load(query),
  });
  const data = milestones.data;
  const open: Open = (kind, entity) =>
    setDetail({ kind, item: ranking(entity), query: historyQuery(query) });
  const reached = data?.reached ?? [];
  const inPeriod = wholeHistory ? '' : ` within ${period}`;
  const empty = !data?.events
    ? `Nothing is recorded for this content${wholeHistory ? ' yet' : inPeriod}.`
    : wholeHistory
      ? 'No milestones recorded yet.'
      : `No milestones reached${inPeriod}.`;
  const next = data?.next ?? null;
  const songs = reached.filter((item) => item.kind === 'song').length;
  const songsCapped = !!data && songs < data.total;
  return (
    <section
      className="panel moments-panel milestones"
      aria-labelledby={headingId}
    >
      <header className="moments-panel-head">
        <h2 id={headingId}>Milestones</h2>
        <span className="moments-panel-sub">
          {label} · {contentLabel(new URLSearchParams(query).get('content'))}
        </span>
      </header>
      <QueryFeedback query={milestones} label="Counting your milestones…" />
      {data && (
        <>
          <p className="moments-panel-lead">
            {number(data.events)} counted listens{' '}
            {wholeHistory ? 'recorded' : `in ${period}`}
            <span>
              {' '}
              · {measuredTime(data.measured_ms, data.measured_events)}
            </span>
          </p>
          {!wholeHistory && data.first_day && (
            <p className="moments-panel-note">
              Counted within {period}: totals start on {dayName(data.first_day)}
              .
            </p>
          )}
          {next ? (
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
          ) : (
            <p className="moments-panel-note">
              Coming up and Next count your whole history. Choose All history to
              see them.
            </p>
          )}
          {next && (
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
                  <p className="moments-panel-note">
                    Anniversaries in the next {RULES.anniversaryDays} days among{' '}
                    {pool}.
                  </p>
                </>
              ) : (
                <p className="moments-panel-note">
                  No anniversaries of a first recorded listen in the next{' '}
                  {RULES.anniversaryDays} days among {pool}.
                </p>
              )}
            </div>
          )}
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
              <p className="moments-panel-note">
                Showing the latest {number(songs)} of {number(data.total)} song
                milestones.
              </p>
            )}
            <p className="moments-panel-note">
              Recorded archive only: dates can move if older history is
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
}: {
  item: Milestone;
  media: Record<string, StoryMedia>;
  open: Open;
}) {
  const count = number(item.threshold);
  // Rows sit under their year, so the date drops the year.
  const shared = { day: item.day, when: monthDay(item.day) };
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
        note={`${crossed} · ${item.track.artist || 'Unknown artist'}`}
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
            {` · ${item.track.artist || 'Unknown artist'}`}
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
  const years = `${item.years} ${item.years === 1 ? 'year' : 'years'}`;
  return (
    <Row
      day={item.day}
      when={until(item.days_until)}
      art={artwork(media, 'artist', item)}
      title={name(open, 'artist', item)}
      note={`${years} since your first recorded listen on ${dayName(item.first_day)}`}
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
  // The picture is shown only when it is saved: a blank square would say
  // nothing, so a year without one leads with its heading.
  const art =
    pictured && entity && media[keyOf(pictured)]?.image
      ? { media: media[keyOf(pictured)], entity }
      : null;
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
        <details
          key={group.threshold}
          className="ms-song-group"
          open={group.items.length <= SHORT_GROUP}
        >
          <summary>
            <ChevronRight size={14} aria-hidden="true" />
            <h5>
              {number(group.threshold)} counted listens{' '}
              <span>
                · {group.items.length}{' '}
                {group.items.length === 1 ? 'song' : 'songs'}
              </span>
            </h5>
          </summary>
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
        </details>
      ))}
    </div>
  );
  return (
    <article
      className={`otd-year ms-year${art ? '' : ' no-art'}`}
      aria-labelledby={id}
    >
      {/* Decorative: the same name and picture appear in the year's list. */}
      {art && (
        <div className="otd-year-art" aria-hidden="true">
          <Frame
            media={art.media}
            name={art.entity.name}
            identity={art.entity.key}
            width="240px"
          />
        </div>
      )}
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
