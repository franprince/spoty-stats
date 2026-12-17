import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Headphones } from 'lucide-react';
import { api, number } from '../../api';
import { navigation } from '../../navigation';
import type { CatalogKind, Filters } from '../../shared/types';
import type { InsightEntity } from '../../shared/insights';
import type {
  ExploreSessions,
  SessionOpener,
  SessionSummary,
} from '../../shared/explore';
import type { RecordedSpan } from '../filters/period-years';
import { identityColor } from '../motion/identityColor';
import { MomentReplay } from '../motion/MomentReplay';
import { TapeSpine } from '../motion/TapeSpine';
import { useMoment } from '../motion/useMoment';
import { EntityDetailsDialog } from '../EntityDetailsDialog';
import { QueryFeedback } from '../QueryFeedback';
import { EmptySelectionState, filtersFromQuery } from '../ui';
import { AlbumRuns } from './AlbumRuns';
import { sentence } from './format';
import './habits.css';
import './sessions.css';

export type SessionName = (
  entity: InsightEntity,
  kind: CatalogKind,
) => ReactNode;

const decimal = (value: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value);
/** Measured listening time; never a span on the clock. */
function duration(ms: number | null) {
  if (ms === null) return 'Unknown';
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return 'Under 1 min';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours
    ? `${number(hours)} h${rest ? ` ${rest} min` : ''}`
    : `${rest} min`;
}
const percent = (count: number, total: number) => {
  const value = total ? (count / total) * 100 : 0;
  return value > 0 && value < 1 ? 'under 1%' : `${Math.round(value)}%`;
};
const clock = (hour: number) => String(hour).padStart(2, '0') + ':00';

const sessionsCapabilities = navigation
  .find((item) => item.id === 'explore')!
  .sections.find((item) => item.id === 'sessions')!.view.filters;

export function Sessions({
  active,
  query,
  filters,
  archive,
  onOpenImport,
  onAllHistory,
  onAnchorLatest,
  onClearMinimumMs,
  onShowAllMusic,
  onResetFilters,
}: {
  active: boolean;
  query: string;
  filters?: Filters;
  archive?: RecordedSpan;
  onOpenImport?: () => void;
  onAllHistory?: () => void;
  onAnchorLatest?: () => void;
  onClearMinimumMs?: () => void;
  onShowAllMusic?: () => void;
  onResetFilters?: () => void;
}) {
  const sessions = useQuery({
    queryKey: ['explore-sessions', query],
    queryFn: () =>
      api<ExploreSessions>(
        '/api/explore/sessions?' + new URLSearchParams(query),
      ),
    enabled: active,
  });
  const [selected, setSelected] = useState<{
    entity: InsightEntity;
    kind: CatalogKind;
  } | null>(null);
  if (!active) return null;
  const timezone = new URLSearchParams(query).get('timezone') || 'UTC';
  const detailQuery = new URLSearchParams(query);
  if (selected) detailQuery.set('content', selected.entity.content_type);
  const name: SessionName = (entity, kind) => (
    <button
      type="button"
      className="name-button"
      onClick={() => setSelected({ entity, kind })}
    >
      {entity.name}
    </button>
  );
  return (
    <>
      <QueryFeedback
        query={sessions}
        label="Reading your archive…"
        layout="cards"
      />
      <section
        className="panel ui-section-body explore-panel explore-sessions"
        aria-labelledby="sessions-title"
      >
        <header className="explore-panel-heading explore-heading-action">
          <div>
            <h2 className="sr-only" id="sessions-title">
              Estimated sessions
            </h2>
            <p>
              Your counted events grouped into sittings. A new estimated session
              begins when more than 30 minutes pass between one event ending and
              the next one starting. Archive gaps and missing records mean a
              boundary is not proof that you stopped listening.
            </p>
          </div>
        </header>
        {sessions.data && (
          <SessionsBody
            data={sessions.data.sessions}
            timezone={timezone}
            name={name}
            filters={filters ?? filtersFromQuery(query)}
            period={sessions.data.period ?? null}
            archive={archive}
            onOpenImport={onOpenImport}
            onAllHistory={onAllHistory}
            onAnchorLatest={onAnchorLatest}
            onClearMinimumMs={onClearMinimumMs}
            onShowAllMusic={onShowAllMusic}
            onResetFilters={onResetFilters}
          />
        )}
      </section>
      {sessions.data && (
        <AlbumRuns
          data={sessions.data.album_runs}
          gapMinutes={sessions.data.sessions.gap_minutes}
          name={name}
        />
      )}
      <EntityDetailsDialog
        detail={
          selected
            ? {
                kind: selected.kind,
                item: {
                  key: selected.entity.key,
                  name: selected.entity.name,
                  artist: selected.entity.artist,
                  uri: selected.entity.uri,
                },
              }
            : null
        }
        query={detailQuery.toString()}
        timezone={timezone}
        onClose={() => setSelected(null)}
      />
    </>
  );
}

function SessionsBody({
  data,
  timezone,
  name,
  filters,
  period,
  archive,
  onOpenImport,
  onAllHistory,
  onAnchorLatest,
  onClearMinimumMs,
  onShowAllMusic,
  onResetFilters,
}: {
  data: SessionSummary;
  timezone: string;
  name: SessionName;
  filters: Filters;
  period: { from: string | null; to: string | null } | null;
  archive?: RecordedSpan;
  onOpenImport?: () => void;
  onAllHistory?: () => void;
  onAnchorLatest?: () => void;
  onClearMinimumMs?: () => void;
  onShowAllMusic?: () => void;
  onResetFilters?: () => void;
}) {
  if (!data.sessions)
    return (
      <EmptySelectionState
        variant="inset"
        icon={<Headphones size={30} aria-hidden="true" />}
        headingLevel={3}
        title="No counted events in this selection."
        filters={filters}
        capabilities={sessionsCapabilities}
        archive={archive}
        resolvedPeriod={period}
        onAllHistory={onAllHistory}
        onAnchorLatest={onAnchorLatest}
        onClearMinimumMs={onClearMinimumMs}
        onShowAllMusic={onShowAllMusic}
        onResetFilters={onResetFilters}
        onOpenData={onOpenImport}
      />
    );
  const unmeasured = data.sessions - data.measured_sessions;
  const lengths = [
    ...data.lengths,
    ...(unmeasured ? [{ label: 'Unknown', count: unmeasured }] : []),
  ];
  const startTime = (value: string) =>
    new Intl.DateTimeFormat(undefined, {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(value));
  return (
    <>
      <div className="explore-summary session-summary">
        <article>
          <span className="explore-card-label">ESTIMATED SESSIONS</span>
          <strong>{number(data.sessions)}</strong>
          <small>from {sentence(data.events, 'counted event')}</small>
        </article>
        <article>
          <span className="explore-card-label">MEASURED TIME PER SESSION</span>
          <strong>
            {duration(data.median_measured_ms)}
            {data.median_measured_ms !== null && <small> median</small>}
          </strong>
          <small>
            {data.average_measured_ms !== null &&
              `Average ${duration(data.average_measured_ms)} · `}
            {number(data.measured_sessions)} of{' '}
            {sentence(data.sessions, 'estimated session')} with measured time
          </small>
        </article>
        <article>
          <span className="explore-card-label">EVENTS PER SESSION</span>
          <strong>
            {decimal(data.median_events ?? 0)}
            <small> median</small>
          </strong>
          <small>
            Average {decimal(data.average_events ?? 0)} · all{' '}
            {sentence(data.sessions, 'estimated session')}
          </small>
        </article>
      </div>

      <div className="session-charts">
        <article>
          <span className="explore-card-label">SESSION LENGTH</span>
          <h3>How long they last</h3>
          <ul
            className="session-lengths"
            aria-label="Estimated sessions by measured length"
          >
            {lengths.map((bucket) => (
              <li key={bucket.label}>
                <div>
                  <span>{bucket.label}</span>
                  <strong>
                    {number(bucket.count)}{' '}
                    <small>· {percent(bucket.count, data.sessions)}</small>
                  </strong>
                </div>
                <span className="explore-context-track" aria-hidden="true">
                  <span
                    style={{
                      width: `${bucket.count ? Math.max(3, (bucket.count / data.sessions) * 100) : 0}%`,
                    }}
                  />
                </span>
              </li>
            ))}
          </ul>
          <p className="explore-footnote">
            Share of all {sentence(data.sessions, 'estimated session')}. Length
            is measured listening time, not the span on the clock.
            {unmeasured > 0 &&
              ' Sessions without any measured time stay Unknown.'}
          </p>
        </article>
        <StartHours data={data} timezone={timezone} />
      </div>

      <div className="explore-list-heading">
        <div>
          <span className="explore-kicker">LONGEST SITTINGS</span>
          <h3>Longest estimated sessions</h3>
        </div>
        <span>By measured time</span>
      </div>
      {data.longest.length ? (
        <TapeRack data={data} startTime={startTime} name={name} />
      ) : (
        <p className="explore-footnote">
          No estimated session in this selection has measured listening time, so
          none can be ranked by length.
        </p>
      )}

      <div className="explore-list-heading">
        <div>
          <span className="explore-kicker">FIRST UP</span>
          <h3>Session openers</h3>
        </div>
        <span>
          {sentence(data.openers.eligible_sessions, 'session')} with{' '}
          {data.openers.minimum_events}+ events
        </span>
      </div>
      <div className="session-openers">
        <Openers
          title="Artists"
          kind="artist"
          items={data.openers.artists}
          data={data}
          name={name}
        />
        <Openers
          title="Songs"
          kind="track"
          items={data.openers.tracks}
          data={data}
          name={name}
        />
      </div>
      <p className="explore-footnote">
        The first event of each estimated session with at least{' '}
        {data.openers.minimum_events} events. An artist or song is listed after
        opening at least {data.openers.minimum_sessions} of them.
        {data.openers.undetermined_sessions > 0 &&
          ` ${sentence(data.openers.undetermined_sessions, 'session')} had no determinable first event and ${data.openers.undetermined_sessions === 1 ? 'is' : 'are'} left out.`}{' '}
        Select a name for its details.
      </p>

      <details className="session-method">
        <summary>How this is counted</summary>
        <p>
          Counted events are the ones left after skip rules, your exclusions and
          the selected dates, content and duration filter. Sessions are formed
          from counted events only, by time alone. An event that is left out
          neither ends a session nor adds to it; a left-out stretch splits a
          session only when it leaves a gap of more than {data.gap_minutes}{' '}
          minutes between counted events.
        </p>
        <p>
          When an event has an end timestamp and measured listening time, its
          start is the end minus the measured time. Two consecutive counted
          events share an estimated session when the later one starts at most{' '}
          {data.gap_minutes} minutes after the earlier one ended. Events without
          measured time, and recent plays whose timestamps Spotify only reports,
          are compared by their timestamps instead and add no measured time.
        </p>
        <p>
          A session also ends when the next counted event has a different
          content type, or when export timestamps give way to recent-play
          timestamps. Events that share a timestamp stay in the same session,
          because belonging to a session does not depend on their order. Only
          the first event can become unknown: when two or more events share a
          session's earliest timestamp, that session is left out of Session
          openers and their denominator.{' '}
          {data.openers.undetermined_sessions > 0 &&
            `${sentence(data.openers.undetermined_sessions, 'session')} with ${data.openers.minimum_events} or more events had no determinable first event.`}
        </p>
        <p>
          Session time is the sum of measured listening time, never the span on
          the clock, and stays Unknown when no event in the session has measured
          time. A session belongs to the local day and hour it started, even
          when it runs past midnight. Standard exports record end times to the
          minute.
        </p>
        <p>
          These are estimates. Archive gaps and missing records mean a boundary
          is not proof that you stopped listening, and a pause longer than{' '}
          {data.gap_minutes} minutes splits one sitting in two.
        </p>
      </details>
    </>
  );
}

/**
 * The longest sittings as a rack of tapes, one per session, each labelled
 * with its day and start and showing its running time. The rack is the
 * section's moment: the tapes slide in once a visit.
 */
function TapeRack({
  data,
  startTime,
  name,
}: {
  data: SessionSummary;
  startTime: (value: string) => string;
  name: SessionName;
}) {
  const root = useRef<HTMLDivElement>(null);
  const moment = useMoment('explore-sessions', root);
  return (
    <div ref={root} className="session-rack" data-moment={moment.state}>
      <MomentReplay moment={moment} className="session-replay" />
      <ol className="session-tapes" aria-label="Longest estimated sessions">
        {data.longest.map((session, index) => (
          <li key={session.start + ':' + index}>
            <TapeSpine
              className="session-tape"
              index={index}
              color={
                session.artists[0]
                  ? identityColor(session.artists[0].entity.key)
                  : undefined
              }
              title={`${session.day} · ${session.start_derived ? 'started' : 'first recorded at'} ${startTime(session.start)}`}
              sub={`${sentence(session.events, 'event')}${session.measured_events < session.events ? ` · ${number(session.measured_events)} with measured time` : ''}`}
              side={
                <strong className="session-value">
                  {duration(session.measured_ms)}
                  <small>measured</small>
                </strong>
              }
            >
              <span className="session-artists">
                {session.artists.length
                  ? session.artists.map((artist, i) => (
                      <span key={artist.entity.key}>
                        {i > 0 && ', '}
                        {name(artist.entity, 'artist')} ({number(artist.count)})
                      </span>
                    ))
                  : 'No identified artist'}
              </span>
            </TapeSpine>
          </li>
        ))}
      </ol>
    </div>
  );
}

function StartHours({
  data,
  timezone,
}: {
  data: SessionSummary;
  timezone: string;
}) {
  const hours = data.start_hours;
  const peak = hours.indexOf(Math.max(...hours));
  const [hour, setHour] = useState<number | null>(null);
  const shown = hour ?? peak;
  const maximum = Math.max(1, ...hours);
  return (
    <article>
      <span className="explore-card-label">START HOUR</span>
      <h3>When they start</h3>
      <div
        className="rhythm-highlight session-hour-highlight"
        aria-live="polite"
      >
        <strong>
          {String(shown).padStart(2, '0')}
          <span>:00</span>
        </strong>
        <div>
          <b>
            {number(hours[shown])} · {percent(hours[shown], data.sessions)}
          </b>
          <span>
            of {sentence(data.sessions, 'estimated session')} started in this
            hour
          </span>
        </div>
      </div>
      <div
        className="rhythm-bars"
        role="group"
        aria-label="Estimated sessions by start hour"
      >
        {hours.map((count, index) => (
          <button
            type="button"
            key={index}
            aria-label={`${clock(index)} · ${sentence(count, 'estimated session')} started`}
            aria-pressed={index === shown}
            onClick={() => setHour(index)}
            style={
              { '--bar-height': (count / maximum) * 100 + '%' } as CSSProperties
            }
          >
            <span />
            <i>{index % 6 === 0 ? String(index).padStart(2, '0') : ''}</i>
          </button>
        ))}
      </div>
      <p className="rhythm-caption">
        Select an hour · Local start of each session · {timezone}
      </p>
    </article>
  );
}

function Openers({
  title,
  kind,
  items,
  data,
  name,
}: {
  title: string;
  kind: 'artist' | 'track';
  items: SessionOpener[];
  data: SessionSummary;
  name: SessionName;
}) {
  const eligible = data.openers.eligible_sessions;
  return (
    <article>
      <h4>{title}</h4>
      {items.length ? (
        <ol>
          {items.map((item) => (
            <li key={item.entity.content_type + ':' + item.entity.key}>
              <div>
                {name(item.entity, kind)}
                {kind === 'track' && <span>{item.entity.artist}</span>}
              </div>
              <strong>
                {number(item.count)}
                <small>
                  {percent(item.count, eligible)} of {number(eligible)}
                </small>
              </strong>
            </li>
          ))}
        </ol>
      ) : (
        <p>
          {eligible
            ? `No ${kind === 'artist' ? 'artist' : 'song'} opened ${data.openers.minimum_sessions} or more of these sessions.`
            : `No estimated session in this selection has ${data.openers.minimum_events} or more events and a determinable first event.`}
        </p>
      )}
    </article>
  );
}
