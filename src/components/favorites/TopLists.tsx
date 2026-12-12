import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { RotateCcw } from 'lucide-react';
import type {
  CatalogKind,
  DashboardReport,
  Ranking,
  WeeklyFavorite,
} from '../../shared/types';
import { hours, number } from '../../api';
import { ArtistThumbnail } from '../artwork/ArtistArt';
import { Frame } from '../home/Frame';
import { Countdown, type CountdownEntry } from '../motion/Countdown';
import { drum } from '../motion/countdown-sound';
import { rankWeight } from '../motion/countdown-timing';
import { Flaps } from '../motion/Flaps';
import { Sleeve } from '../motion/Sleeve';
import { useCountdown, type CountdownState } from '../motion/useCountdown';
import { useMoment } from '../motion/useMoment';
import { artistRun, runMayContinue } from '../weekly-runs';
import {
  chartRows,
  cover,
  gapText,
  listens,
  nameSize,
  type ChartKind,
  type ChartRow,
} from './countdown-copy';
import './favorites.css';

const EntityDetails = lazy(() =>
  import('../EntityDetails').then((module) => ({
    default: module.EntityDetails,
  })),
);

const KINDS: ChartKind[] = ['artists', 'tracks', 'albums'];
const ENTITY: Record<ChartKind, CatalogKind> = {
  artists: 'artist',
  tracks: 'track',
  albums: 'album',
};

const monthYear = new Intl.DateTimeFormat('en', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const longDay = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});
// Report days are local calendar labels: format them without shifting.
const day = (value: string) => longDay.format(new Date(`${value}T12:00:00Z`));

/** "since September 2015", "from Sep 1, 2026 to Sep 28, 2026", and so on. */
function periodPhrase(report: DashboardReport): string {
  const { from, to } = report.period;
  if (from && to) return `from ${day(from)} to ${day(to)}`;
  if (from) return `since ${day(from)}`;
  if (to) return `through ${day(to)}`;
  const first = report.coverage.first?.slice(0, 7);
  return first
    ? `since ${monthYear.format(new Date(`${first}-15T12:00:00Z`))}`
    : 'in all your history';
}

function picture(row: ChartRow, kind: ChartKind, width: string) {
  if (kind === 'artists')
    return (
      <ArtistThumbnail
        artistKey={row.item.key}
        name={row.item.name}
        media={{
          image: cover(row.item, kind),
          kind: 'artist',
          name: row.item.name,
          artwork_kind: 'artist',
        }}
        width={width}
      />
    );
  return (
    <Frame
      image={cover(row.item, kind)}
      media={{
        image: cover(row.item, kind),
        kind: ENTITY[kind],
        name: row.item.name,
        artwork_kind: 'album',
      }}
      name={row.item.name}
      identity={row.artistKey}
      width={width}
    />
  );
}

export function TopLists({
  coverage,
  report,
  onSection,
}: {
  coverage?: ReactNode;
  report: DashboardReport;
  onSection?: (id: string) => void;
}) {
  const [detail, setDetail] = useState<{
    kind: CatalogKind;
    item: Ranking;
  } | null>(null);
  const [kind, setKind] = useState<ChartKind>('artists');
  const [sound, setSound] = useState(false);
  const query = new URLSearchParams(
    Object.entries(report.filters).map(([k, v]) => [k, String(v)]),
  ).toString();
  const music = report.filters.content === 'music';
  const nouns: Record<ChartKind, { label: string; noun: string }> = {
    artists: { label: 'Artists', noun: 'artists' },
    tracks: music
      ? { label: 'Songs', noun: 'songs' }
      : { label: 'Tracks', noun: 'tracks' },
    albums: { label: 'Albums', noun: 'albums' },
  };
  const rows = chartRows(report[kind], report.artists, kind);
  const { noun } = nouns[kind];
  const allTime = !report.period.from && !report.period.to;
  const period = periodPhrase(report);

  // The page's one moment plays the countdown once per import: the archive's
  // revision names it, read once, so a change made while the page is open
  // (an exclusion, say) never starts it under the visitor.
  const [revision] = useState(report.coverage.revision);
  const root = useRef<HTMLElement>(null);
  const moment = useMoment(`favorites-countdown:${revision}`, root, {
    ready: rows.length > 0,
    scope: 'local',
  });
  const countdown = useCountdown(rows.length, { sound });
  const { play, finish } = countdown;
  const started = useRef(false);
  // Started before the first paint, so number one never shows before the
  // count does.
  useLayoutEffect(() => {
    if (started.current || moment.state !== 'play' || !rows.length) return;
    started.current = true;
    play();
  }, [moment.state, rows.length, play]);
  // Motion turned off mid-count: land on number one at once.
  const { playing } = countdown;
  useEffect(() => {
    if (playing && !moment.canReplay) finish(false);
  }, [playing, moment.canReplay, finish]);
  const replay = () => {
    started.current = true;
    moment.replay();
    play();
  };
  const switchKind = (next: ChartKind) => {
    if (next === kind) return;
    // The new chart shows finished, its number one dropping in. The switch
    // can move between the stage and the empty notice, so focus follows the
    // pressed button.
    flushSync(() => {
      setKind(next);
      finish();
    });
    root.current
      ?.querySelector<HTMLElement>(`.countdown-kinds [data-kind='${next}']`)
      ?.focus();
  };

  const headingId = useId();
  const chartId = useId();
  const length = rows.length;
  const pendingFrom = countdown.playing
    ? countdown.phase === 'count'
      ? countdown.at
      : 1
    : 0;
  const entries: CountdownEntry[] = rows.map((row) => ({
    key: row.item.key,
    rank: row.rank,
    value: row.item.count,
    art: picture(row, kind, '220px'),
    thumb: picture(row, kind, '44px'),
  }));
  const leader = rows[0];
  const status = countdown.playing
    ? `Counting down your top ${length} ${noun}. The full chart is listed below.`
    : countdown.reveal > 0 && leader
      ? `${leader.level ? 'Tied at number one' : 'Number one'}: ${leader.item.name}${kind === 'artists' ? '' : ` by ${artistOf(leader)}`}, ${listens(leader.item.count)}.`
      : '';
  const progress =
    countdown.playing && countdown.phase === 'count'
      ? `${length - countdown.at} of ${length}`
      : `${length} of ${length}`;

  return (
    <div className="top-lists">
      <section
        ref={root}
        className="top-countdown"
        data-moment={moment.state}
        data-kind={kind}
        aria-labelledby={headingId}
      >
        {length ? (
          <Countdown
            entries={entries}
            state={countdown}
            head={
              <Head
                id={headingId}
                title={allTime ? 'The all-time countdown' : 'The countdown'}
                sub={`Your ${length} most-played ${noun} ${period}, counted down to number one.`}
                kind={kind}
                nouns={nouns}
                onKind={switchKind}
              />
            }
            callout={
              <Callout
                rows={rows}
                state={countdown}
                kind={kind}
                allTime={allTime}
                events={report.summary.events}
              />
            }
            controls={
              <div className="countdown-controls">
                {/* One button, Skip while counting and Replay after, so focus
                    stays on it as the countdown starts and ends. Replay is
                    the kit's (kit-replay), and hidden while motion is off. */}
                {(playing || moment.canReplay) && (
                  <button
                    type="button"
                    className={`kit-replay countdown-button${playing ? '' : ' is-primary'}`}
                    onClick={playing ? () => finish() : replay}
                  >
                    {playing ? (
                      'Skip to number one'
                    ) : (
                      <>
                        <RotateCcw aria-hidden size={14} />
                        Replay the countdown
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  className="countdown-button"
                  aria-pressed={sound}
                  onClick={() => {
                    if (!sound) drum.prime();
                    setSound(!sound);
                  }}
                >
                  Drum roll: {sound ? 'on' : 'off'}
                </button>
                <span className="countdown-progress" aria-hidden="true">
                  {progress}
                </span>
              </div>
            }
          />
        ) : (
          <div className="countdown-empty">
            <Head
              id={headingId}
              title={allTime ? 'The all-time countdown' : 'The countdown'}
              sub={
                kind === 'albums'
                  ? 'Album names aren’t available in this selection. Your song and artist rankings still include every eligible event.'
                  : `No ${noun} recorded in this selection.`
              }
              kind={kind}
              nouns={nouns}
              onKind={switchKind}
            />
          </div>
        )}
        <p className="sr-only" role="status">
          {status}
        </p>
      </section>
      {coverage}
      {report.weekly.length > 0 && (
        <WeekTeaser
          weeks={report.weekly}
          onOpen={onSection && (() => onSection('weekly'))}
        />
      )}
      {length > 0 && (
        <section
          className="countdown-chart"
          data-kind={kind}
          aria-labelledby={chartId}
        >
          <div className="countdown-chart-head">
            <h2 id={chartId}>The full chart</h2>
            <p>
              Your top {length} {noun} by listens, {period}. Select a row for
              its details.
            </p>
          </div>
          <ol
            className="countdown-chart-list"
            style={{ '--rows': Math.ceil(length / 2) } as CSSProperties}
          >
            {rows.map((row) => (
              <li
                key={row.item.key}
                className="countdown-row"
                data-first={row.rank === 1 ? '' : undefined}
                data-pending={row.index < pendingFrom ? '' : undefined}
              >
                <button
                  type="button"
                  className="countdown-row-main"
                  onClick={() =>
                    setDetail({ kind: ENTITY[kind], item: row.item })
                  }
                >
                  {/* Words are spaced, so the row is read as words. */}
                  <span
                    className="countdown-row-rank"
                    style={
                      { '--w': rankWeight(row.rank, length) } as CSSProperties
                    }
                  >
                    <span className="sr-only">Number {row.rank}</span>
                    <span aria-hidden="true">{row.rank}</span>
                  </span>{' '}
                  <span className="countdown-row-sleeve" aria-hidden="true">
                    <Sleeve
                      art={picture(row, kind, '56px')}
                      size="var(--row-sleeve)"
                    />
                  </span>
                  <span className="countdown-row-text">
                    <span className="countdown-row-name">{row.item.name}</span>{' '}
                    <span className="countdown-row-by">
                      {byline(row, kind)}
                    </span>
                  </span>{' '}
                  <span className="countdown-row-count">
                    <b>{number(row.item.count)}</b>{' '}
                    {row.item.count === 1 ? 'listen' : 'listens'}
                    {row.level && (
                      <>
                        {' '}
                        <span className="countdown-tie">Tied</span>
                      </>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <p className="countdown-chart-note">
            {kind === 'albums'
              ? 'Ranked from records that identify an album. '
              : ''}
            Listens are the events your Count filter keeps; ties share the
            higher place. Share is out of all {number(report.summary.events)}{' '}
            counted events in this selection.
          </p>
        </section>
      )}
      {detail && (
        <Suspense fallback={<p role="status">Loading listening details…</p>}>
          <EntityDetails
            kind={detail.kind}
            item={detail.item}
            query={query}
            timezone={report.filters.timezone}
            close={() => setDetail(null)}
          />
        </Suspense>
      )}
    </div>
  );
}

const artistOf = (row: ChartRow) => row.item.artist || 'Unknown artist';

function byline(row: ChartRow, kind: ChartKind) {
  if (kind !== 'artists') return artistOf(row);
  return row.item.measured_events > 0
    ? `${hours(row.item.measured_ms)} h measured`
    : '';
}

function Head({
  id,
  title,
  sub,
  kind,
  nouns,
  onKind,
}: {
  id: string;
  title: string;
  sub: string;
  kind: ChartKind;
  nouns: Record<ChartKind, { label: string }>;
  onKind: (kind: ChartKind) => void;
}) {
  return (
    <div className="countdown-head">
      <div>
        <h2 id={id}>
          <span aria-hidden="true">Favorites / Top lists</span>
          <span className="sr-only">{title}</span>
        </h2>
        <p>{sub}</p>
      </div>
      <div
        className="countdown-kinds"
        role="group"
        aria-label="Chart to count down"
      >
        {KINDS.map((option) => (
          <button
            type="button"
            key={option}
            data-kind={option}
            aria-pressed={kind === option}
            onClick={() => onKind(option)}
          >
            {nouns[option].label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Callout({
  rows,
  state,
  kind,
  allTime,
  events,
}: {
  rows: ChartRow[];
  state: CountdownState;
  kind: ChartKind;
  allTime: boolean;
  events: number;
}) {
  if (state.phase === 'roll')
    return (
      <>
        <p className="countdown-kicker">And at number one…</p>
        <p className="countdown-name" data-size="l">
          <span className="countdown-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </p>
      </>
    );
  const row = rows[state.phase === 'count' ? state.at : 0];
  if (!row) return null;
  const kicker =
    state.phase === 'one'
      ? `${row.level ? 'Tied at number one' : 'Number one'}${allTime ? ', all time' : ''}`
      : `${row.level ? 'Tied at number' : 'At number'} ${row.rank}`;
  const chips: { text: ReactNode; hot?: boolean }[] = [
    {
      text: (
        <>
          <b>{number(row.item.count)}</b>{' '}
          {row.item.count === 1 ? 'listen' : 'listens'}
        </>
      ),
    },
  ];
  const gap = gapText(row);
  if (gap) chips.push({ text: gap });
  if (kind === 'artists' && row.rank === 1 && events > 0)
    chips.push({
      text: (
        <>
          <b>{((row.item.count / events) * 100).toFixed(1)}%</b> of everything
          in this selection
        </>
      ),
      hot: true,
    });
  if (kind !== 'artists' && row.rank <= 2) {
    const same = rows.filter((other) => other.artistKey === row.artistKey);
    if (same.length > 1)
      chips.push({
        text: (
          <>
            {artistOf(row)} has <b>{same.length}</b> of these {rows.length}
          </>
        ),
        hot: true,
      });
  }
  return (
    <>
      <p className="countdown-kicker">{kicker}</p>
      <p className="countdown-name" data-size={nameSize(row.item.name)}>
        {row.item.name}
      </p>
      <p className="countdown-by">{byline(row, kind)}</p>
      <ul className="countdown-chips">
        {chips.map((chip, i) => (
          <li key={i} data-hot={chip.hot ? '' : undefined}>
            {chip.text}
          </li>
        ))}
      </ul>
    </>
  );
}

function WeekTeaser({
  weeks,
  onOpen,
}: {
  weeks: WeeklyFavorite[];
  onOpen?: () => void;
}) {
  const latest = weeks[0];
  const artist = latest.artist || 'Unknown artist';
  const run = artistRun(weeks, 0);
  // The report keeps the latest weeks only: a run back to the oldest of them
  // may be longer still.
  const atLeast = runMayContinue(weeks, 0, run);
  return (
    <aside className="week-teaser" aria-labelledby="week-teaser-title">
      <span className="week-teaser-flag">
        <Flaps text="1" />
      </span>
      <div>
        <p className="week-teaser-label">Latest week at number one</p>
        <p className="week-teaser-title" id="week-teaser-title">
          {latest.title}, {artist}
        </p>
        <p className="week-teaser-note">
          {run > 1 ? (
            <>
              {artist} has had your top song{' '}
              <b>
                {atLeast && 'at least '}
                {run} weeks in a row
              </b>
              .
            </>
          ) : (
            <>
              <b>{listens(latest.count)}</b> that week.
            </>
          )}
        </p>
      </div>
      {onOpen && (
        <button type="button" className="countdown-button" onClick={onOpen}>
          See weeks at number one
        </button>
      )}
    </aside>
  );
}
