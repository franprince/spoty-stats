import { useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Podcast } from 'lucide-react';
import { api, number } from '../../api';
import { navigation } from '../../navigation';
import { useRetainedQuery } from '../../retained-query';
import type { Filters } from '../../shared/types';
import type {
  SpokenEpisodes,
  SpokenKind,
  SpokenReport,
  SpokenShow,
  SpokenSide,
} from '../../shared/spoken';
import type { RecordedSpan } from '../filters/period-years';
import { QueryFeedback } from '../QueryFeedback';
import { EmptySelectionState, filtersFromQuery } from '../ui';
import { sentence } from '../explore/format';
import { identityColor } from '../motion/identityColor';
import { MomentReplay } from '../motion/MomentReplay';
import { TapeSpine } from '../motion/TapeSpine';
import { useMoment } from '../motion/useMoment';
import './spoken.css';

const SHOW_STEP = 20,
  MONTH_STEP = 12,
  EPISODE_PAGE = 25;
const words = {
  podcast: {
    tab: 'Podcasts',
    show: 'show',
    episode: 'episode',
    none: 'No podcast records in this selection.',
  },
  audiobook: {
    tab: 'Audiobooks',
    show: 'book',
    episode: 'chapter',
    none: 'No audiobook records in this selection.',
  },
} as const;
const kinds: SpokenKind[] = ['podcast', 'audiobook'];
// Leaving the section unmounts it; keep the chosen side for the return.
let rememberedKind: SpokenKind = 'podcast';

/** Measured listening time, or Unknown when no event carried a measurement. */
function time(ms: number, measuredEvents: number) {
  if (!measuredEvents) return 'Unknown';
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return 'Under 1 min';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours
    ? `${number(hours)} h${rest ? ` ${rest} min` : ''}`
    : `${rest} min`;
}
const dayFormat = new Intl.DateTimeFormat(undefined, {
  timeZone: 'UTC',
  dateStyle: 'medium',
});
const monthFormat = new Intl.DateTimeFormat(undefined, {
  timeZone: 'UTC',
  month: 'short',
  year: 'numeric',
});
// Days and months arrive as local calendar labels; format them without shifting.
const day = (value: string) => dayFormat.format(new Date(value + 'T12:00:00Z'));
const monthName = (value: string) =>
  monthFormat.format(new Date(value + '-15T12:00:00Z'));
const credit = (name: string, kind: SpokenKind) =>
  name === 'Unidentified artist' ? `Unidentified ${words[kind].show}` : name;
/** States the denominator whenever only part of the events carry a time. */
const partly = (measured: number, events: number) =>
  measured > 0 && measured < events
    ? ` · time measured for ${number(measured)} of ${sentence(events, 'event')}`
    : '';

const spokenCapabilities = navigation
  .find((item) => item.id === 'favorites')!
  .sections.find((item) => item.id === 'spoken')!.view.filters;

export function SpokenContent({
  query,
  filters,
  archive,
  onOpenImport,
  onAllHistory,
  onAnchorLatest,
  onClearMinimumMs,
  onResetFilters,
}: {
  query: string;
  filters?: Filters;
  archive?: RecordedSpan;
  onOpenImport?: () => void;
  onAllHistory?: () => void;
  onAnchorLatest?: () => void;
  onClearMinimumMs?: () => void;
  onResetFilters?: () => void;
}) {
  // The endpoint ignores the Content filter, so it stays out of the query key.
  const params = new URLSearchParams(query);
  params.delete('content');
  const spokenQuery = params.toString();
  const timezone = params.get('timezone') || 'UTC';
  const spoken = useQuery({
    queryKey: ['spoken', spokenQuery],
    queryFn: () => api<SpokenReport>('/api/spoken?' + spokenQuery),
  });
  const [wanted, setWanted] = useState<SpokenKind>(rememberedKind);
  const data = spoken.data;
  const available = data ? kinds.filter((kind) => data[kind].events > 0) : [];
  const kind = available.includes(wanted) ? wanted : available[0];
  return (
    <>
      <QueryFeedback
        query={spoken}
        label="Reading your archive…"
        layout="cards"
      />
      <section
        className="panel ui-section-body explore-panel spoken"
        aria-labelledby="spoken-title"
      >
        <header className="explore-panel-heading explore-heading-action">
          <div>
            <h2 className="sr-only" id="spoken-title">
              Podcasts &amp; audiobooks
            </h2>
            <p>
              Shows and books ranked by measured listening time. This section
              always reads your podcast and audiobook records, whatever the
              Content filter is set to. An episode heard in several sittings
              appears as several recorded events, and the archive holds no
              episode lengths, so nothing here says an episode was finished.
            </p>
          </div>
        </header>
        {data && (
          <p className="spoken-period">
            {data.period.from || data.period.to ? (
              <>
                Records from{' '}
                <strong>
                  {data.period.from ? day(data.period.from) : '—'}
                </strong>{' '}
                through{' '}
                <strong>{data.period.to ? day(data.period.to) : '—'}</strong>
              </>
            ) : (
              <strong>All recorded history</strong>
            )}{' '}
            · local days in {timezone}
          </p>
        )}
        {data && !kind && (
          <EmptySelectionState
            variant="inset"
            icon={<Podcast size={26} aria-hidden="true" />}
            className="spoken-empty"
            headingLevel={3}
            title="No podcast or audiobook records in this selection"
            filters={filters ?? filtersFromQuery(spokenQuery)}
            capabilities={spokenCapabilities}
            archive={archive}
            resolvedPeriod={data.period}
            note={
              <>
                <p>
                  Extended streaming-history exports carry podcasts and
                  audiobooks. Standard exports carry podcast episodes but no
                  audiobooks. Recent plays fetched from Spotify carry music
                  only.
                </p>
                {data.minimum_ms > 0 && (
                  <p>
                    The Count filter is set to “Measured listens ≥30s”, which
                    also leaves out spoken events shorter than 30 seconds.
                  </p>
                )}
              </>
            }
            onAllHistory={onAllHistory}
            onAnchorLatest={onAnchorLatest}
            onClearMinimumMs={onClearMinimumMs}
            onResetFilters={onResetFilters}
            onOpenData={onOpenImport}
          />
        )}
        {data && kind && (
          <>
            {available.length > 1 ? (
              <div
                className="segmented spoken-switch"
                role="group"
                aria-label="Spoken content type"
              >
                {kinds.map((item) => (
                  <button
                    type="button"
                    key={item}
                    aria-pressed={kind === item}
                    className={kind === item ? 'selected' : ''}
                    onClick={() => {
                      rememberedKind = item;
                      setWanted(item);
                    }}
                  >
                    {words[item].tab}
                  </button>
                ))}
              </div>
            ) : (
              <p className="spoken-only">
                <strong>{words[kind].tab}</strong> ·{' '}
                {words[kind === 'podcast' ? 'audiobook' : 'podcast'].none}
              </p>
            )}
            <Side key={kind} side={data[kind]} query={spokenQuery} />
            <Rules minimum={data.minimum_ms} />
          </>
        )}
      </section>
    </>
  );
}

function Side({ side, query }: { side: SpokenSide; query: string }) {
  const { kind } = side;
  const noun = words[kind];
  const [shown, setShown] = useState(SHOW_STEP);
  const [open, setOpen] = useState<string | null>(null);
  const [allMonths, setAllMonths] = useState(false);
  const id = useId();
  // The page's one moment: the tapes slide into the rack once per session.
  const shelf = useRef<HTMLElement>(null);
  const moment = useMoment('favorites-spoken', shelf);
  // Newest month first; the bar scale is the busiest month in the selection.
  // Each tape's bar is its share of the longest show's measured time.
  const longest = Math.max(1, ...side.shows.map((show) => show.measured_ms));
  const months = [...side.months].reverse();
  const peak = Math.max(1, ...months.map((month) => month.measured_ms));
  const visibleMonths = allMonths ? months : months.slice(0, MONTH_STEP);
  return (
    <>
      <div className="explore-summary spoken-summary">
        <article>
          <span className="explore-card-label">MEASURED LISTENING TIME</span>
          <strong>{time(side.measured_ms, side.measured_events)}</strong>
          <small>
            Measured for {number(side.measured_events)} of{' '}
            {sentence(side.events, 'recorded event')}
          </small>
        </article>
        <article>
          <span className="explore-card-label">{noun.show.toUpperCase()}S</span>
          <strong>{number(side.shows_total)}</strong>
          <small>
            {sentence(side.episodes, noun.episode)} with a record ·{' '}
            {sentence(side.events, 'recorded event')}
          </small>
        </article>
        <article>
          <span className="explore-card-label">RECORDED DAYS</span>
          <strong>{number(side.days)}</strong>
          <small>
            First recorded {side.first_day && day(side.first_day)} · last
            recorded {side.last_day && day(side.last_day)}
          </small>
        </article>
      </div>

      <section
        ref={shelf}
        className="spoken-block"
        aria-labelledby={id + '-shows'}
        data-moment={moment.state}
      >
        <div className="spoken-block-head">
          <h3 id={id + '-shows'}>
            {kind === 'podcast' ? 'Shows' : 'Books'} by measured listening time
          </h3>
          <MomentReplay moment={moment} label="Replay the rack" />
        </div>
        <p className="muted">
          Most measured time first, then recorded events.
          {side.shows_total > side.shows.length &&
            ` Showing the top ${number(side.shows.length)} of ${number(side.shows_total)} ${noun.show}s.`}
        </p>
        <ol className="spoken-rack" aria-labelledby={id + '-shows'}>
          {side.shows.slice(0, shown).map((show, index) => {
            const expanded = open === show.key;
            const panel = `${id}-episodes-${index}`;
            const name = credit(show.name, kind);
            return (
              <li key={show.key}>
                <button
                  type="button"
                  className="spoken-tape"
                  aria-expanded={expanded}
                  aria-controls={panel}
                  aria-label={`${expanded ? 'Hide' : 'Show'} ${noun.episode}s of ${name}`}
                  // The label names the action; the tape itself is read as
                  // its description, counts and time included.
                  aria-describedby={`${panel}-tape`}
                  onClick={() => setOpen(expanded ? null : show.key)}
                >
                  <span id={`${panel}-tape`} className="spoken-tape-body">
                    <TapeSpine
                      title={name}
                      sub={`${sentence(show.events, 'recorded event')} · ${sentence(show.episodes, noun.episode)} · ${sentence(show.days, 'recorded day')}`}
                      color={identityColor('spoken:' + show.key)}
                      current={expanded}
                      index={index}
                      side={
                        <>
                          <strong className="spoken-time">
                            {time(show.measured_ms, show.measured_events)}
                          </strong>{' '}
                          <span>
                            measured time{' '}
                            <ChevronDown
                              className="spoken-chevron"
                              size={14}
                              aria-hidden="true"
                            />
                          </span>
                        </>
                      }
                      level={show.measured_ms / longest}
                    />
                  </span>
                </button>
                <p className="spoken-dates">
                  First recorded {day(show.first_day)} · last recorded{' '}
                  {day(show.last_day)}
                  {partly(show.measured_events, show.events)}
                </p>
                {expanded && (
                  <Episodes id={panel} show={show} kind={kind} query={query} />
                )}
              </li>
            );
          })}
        </ol>
        {shown < side.shows.length && (
          <button
            type="button"
            className="spoken-more"
            onClick={() => setShown(shown + SHOW_STEP)}
          >
            Show {Math.min(SHOW_STEP, side.shows.length - shown)} more{' '}
            {noun.show}s
          </button>
        )}
      </section>

      <section className="spoken-block" aria-labelledby={id + '-months'}>
        <h3 id={id + '-months'}>Listening over time</h3>
        <p className="muted">
          Measured {kind} time in each local month, newest first, with the{' '}
          {noun.show} that had the most measured time. A month without a record
          is not proof of silence, and months at the edge of the period may be
          partial.
        </p>
        <ol className="spoken-months">
          {visibleMonths.map((month) => (
            <li key={month.month}>
              <span className="spoken-month-name">
                {monthName(month.month)}
              </span>
              {month.events ? (
                <>
                  <span
                    className="explore-context-track"
                    role="img"
                    aria-label={`${monthName(month.month)}: ${time(month.measured_ms, month.measured_events)} measured`}
                  >
                    <span
                      style={{
                        width: `${month.measured_ms ? Math.max(2, (month.measured_ms / peak) * 100) : 0}%`,
                      }}
                    />
                  </span>
                  <strong>
                    {time(month.measured_ms, month.measured_events)}
                  </strong>
                  <small>
                    {sentence(month.events, 'recorded event')} across{' '}
                    {sentence(month.shows, noun.show)}
                    {month.leader && (
                      <>
                        {' · '}
                        {month.leader.measured_events
                          ? 'Most time: '
                          : 'Most recorded events: '}
                        <b>{credit(month.leader.name, kind)}</b> (
                        {month.leader.measured_events
                          ? time(
                              month.leader.measured_ms,
                              month.leader.measured_events,
                            )
                          : sentence(month.leader.events, 'event')}
                        )
                      </>
                    )}
                  </small>
                </>
              ) : (
                <small className="spoken-month-empty">No record</small>
              )}
            </li>
          ))}
        </ol>
        {months.length > MONTH_STEP && (
          <button
            type="button"
            className="spoken-more"
            aria-expanded={allMonths}
            onClick={() => setAllMonths(!allMonths)}
          >
            {allMonths
              ? `Show the latest ${MONTH_STEP} months`
              : `Show all ${number(months.length)} months`}
          </button>
        )}
      </section>

      <section className="spoken-block" aria-labelledby={id + '-recent'}>
        <h3 id={id + '-recent'}>Recently recorded {noun.episode}s</h3>
        <p className="muted">
          The latest {sentence(side.recent.length, 'recorded event')} in this
          selection, newest first.
        </p>
        <ul className="spoken-recent">
          {side.recent.map((item) => (
            <li key={item.id}>
              <span>{day(item.day)}</span>
              <div>
                <strong>{item.title}</strong>
                <small>{credit(item.show, kind)}</small>
              </div>
              <span className="spoken-recent-time">
                {item.ms_played === null ? 'Unknown' : time(item.ms_played, 1)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function Episodes({
  id,
  show,
  kind,
  query,
}: {
  id: string;
  show: SpokenShow;
  kind: SpokenKind;
  query: string;
}) {
  const noun = words[kind];
  const [offset, setOffset] = useState(0);
  const [lastQuery, setLastQuery] = useState(query);
  if (query !== lastQuery) {
    setLastQuery(query);
    setOffset(0);
  }
  const episodes = useRetainedQuery<SpokenEpisodes>({
    queryKey: ['spoken-episodes', query, kind, show.key, offset],
    path: `/api/spoken/episodes?${query}&kind=${kind}&show=${encodeURIComponent(show.key)}&offset=${offset}&limit=${EPISODE_PAGE}`,
  });
  const data = episodes.data;
  const loaded = episodes.isPlaceholderData ? undefined : data;
  // The list can shrink under a later page; step back to its last page.
  if (
    loaded &&
    loaded.offset === offset &&
    offset > 0 &&
    offset >= loaded.total
  ) {
    setOffset(
      Math.floor(Math.max(0, loaded.total - 1) / EPISODE_PAGE) * EPISODE_PAGE,
    );
  }
  return (
    <div
      id={id}
      className="spoken-episodes"
      role="region"
      aria-label={`${noun.episode}s of ${credit(show.name, kind)}`}
    >
      <QueryFeedback
        query={episodes}
        label={`Loading ${noun.episode}s…`}
        layout="table"
      />
      {data && (
        <>
          <p className="muted">
            {data.total
              ? data.items.length
                ? `${noun.episode}s ${number(data.offset + 1)}–${number(data.offset + data.items.length)} of ${number(data.total)}, most measured time first. Several events for one ${noun.episode} can be separate sittings: they are recorded events, not plays.`
                : `${sentence(data.total, noun.episode)}, most measured time first. Several events for one ${noun.episode} can be separate sittings: they are recorded events, not plays.`
              : `No ${noun.episode} records in this selection.`}
          </p>
          <ul className="query-results" aria-busy={episodes.isPlaceholderData}>
            {data.items.map((item) => (
              <li key={item.key}>
                <div>
                  <strong>{item.title}</strong>
                  <small>
                    {sentence(item.events, 'recorded event')}
                    {partly(item.measured_events, item.events)} ·{' '}
                    {item.first_day === item.last_day
                      ? `recorded ${day(item.first_day)}`
                      : `first recorded ${day(item.first_day)} · last recorded ${day(item.last_day)}`}
                  </small>
                </div>
                <span className="spoken-recent-time">
                  {time(item.measured_ms, item.measured_events)}
                </span>
              </li>
            ))}
          </ul>
          {(data.total > EPISODE_PAGE || offset > 0) && (
            <div className="spoken-pager">
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - EPISODE_PAGE))}
              >
                Previous {noun.episode}s
              </button>
              <button
                type="button"
                disabled={offset + EPISODE_PAGE >= data.total}
                onClick={() => setOffset(offset + EPISODE_PAGE)}
              >
                Next {noun.episode}s
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Rules({ minimum }: { minimum: number }) {
  return (
    <aside className="spoken-rules" aria-label="What is counted">
      <h3>What is counted</h3>
      <ul>
        <li>
          The skip rule applies to music only, so every recorded podcast and
          audiobook event counts here, however short.
        </li>
        <li>
          {minimum > 0
            ? 'The Count filter is set to “Measured listens ≥30s”, so spoken events shorter than 30 seconds, or without a measured time, are left out.'
            : 'The Count filter is set to “Every event”. Choosing “Measured listens ≥30s” in More filters also leaves out spoken events shorter than 30 seconds.'}
        </li>
        <li>
          Exclusions are music rules and never remove a show or a book. The
          Period and Timezone filters apply; a rolling period that ends on your
          latest recorded day uses the latest record of any content type.
        </li>
        <li>
          Shows and books are matched by the name in your export, so a renamed
          show appears as two entries. No artwork or catalog data is used.
        </li>
      </ul>
    </aside>
  );
}
