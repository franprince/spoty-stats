import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { RotateCcw } from 'lucide-react';
import type { CatalogKind, Filters, Ranking } from '../../shared/types';
import type {
  RankingSelectionSummary,
  RankingSort,
} from '../../shared/rankings';
import type { RecordedSpan } from '../filters/period-years';
import { hours, number } from '../../api';
import { ArtistThumbnail } from '../artwork/ArtistArt';
import { Frame } from '../home/Frame';
import { Countdown, type CountdownEntry } from '../motion/Countdown';
import { drum } from '../motion/countdown-sound';
import { useMotionPreference } from '../motion/motion-preference';
import { useCountdown, type CountdownState } from '../motion/useCountdown';
import { Dialog } from '../ui';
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
function periodPhrase(
  period?: { from: string | null; to: string | null } | null,
  firstDay?: string | null,
): string {
  const from = period?.from;
  const to = period?.to;
  if (from && to) return `from ${day(from)} to ${day(to)}`;
  if (from) return `since ${day(from)}`;
  if (to) return `through ${day(to)}`;
  const first = firstDay?.slice(0, 7);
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

export function CountdownModal({
  leaders,
  kind,
  sort = 'events',
  period,
  archive,
  filters,
  selection,
  onClose,
}: {
  leaders: readonly (Ranking & { artist_key?: string })[];
  kind: ChartKind;
  sort?: RankingSort;
  period?: { from: string | null; to: string | null } | null;
  archive?: RecordedSpan;
  filters?: Pick<Filters, 'content'>;
  selection?: RankingSelectionSummary;
  onClose: () => void;
}) {
  const [sound, setSound] = useState(false);
  const { reducedMotion } = useMotionPreference();

  const dismiss = useCallback(() => {
    drum.cancel();
    onClose();
  }, [onClose]);

  const music = filters?.content === 'music';
  const nouns: Record<ChartKind, { label: string; noun: string }> = {
    artists: { label: 'Artists', noun: 'artists' },
    tracks: music
      ? { label: 'Songs', noun: 'songs' }
      : { label: 'Tracks', noun: 'tracks' },
    albums: { label: 'Albums', noun: 'albums' },
  };
  const rows = chartRows(leaders, kind, undefined, sort);
  const { noun } = nouns[kind];
  const allTime = !period?.from && !period?.to;
  const periodText = periodPhrase(period, archive?.first_day);

  const countdown = useCountdown(rows.length, { sound });
  const { play, finish, playing } = countdown;
  const started = useRef(false);

  // Start the countdown when the modal opens unless reduced motion is active.
  useLayoutEffect(() => {
    if (started.current || reducedMotion || !rows.length) return;
    started.current = true;
    play();
  }, [reducedMotion, rows.length, play]);

  // Motion turned off mid-count: land on number one at once.
  useEffect(() => {
    if (playing && reducedMotion) finish(false);
  }, [playing, reducedMotion, finish]);

  const replay = () => {
    started.current = true;
    play();
  };

  const headingId = useId();
  const length = rows.length;
  const entries: CountdownEntry[] = rows.map((row) => ({
    key: row.item.key,
    rank: row.rank,
    value: sort === 'measured_time' ? row.item.measured_ms : row.item.count,
    art: picture(row, kind, '220px'),
    thumb: picture(row, kind, '44px'),
  }));
  const leader = rows[0];
  const leaderSummary = leader
    ? sort === 'measured_time'
      ? leader.item.measured_events > 0
        ? `${hours(leader.item.measured_ms)} h measured`
        : '0 measured'
      : listens(leader.item.count)
    : '';
  const status = countdown.playing
    ? `Counting down your top ${length} ${noun}.`
    : countdown.reveal > 0 && leader
      ? `${leader.level ? 'Tied at number one' : 'Number one'}: ${leader.item.name}${kind === 'artists' ? '' : ` by ${artistOf(leader)}`}, ${leaderSummary}.`
      : '';
  const progress =
    countdown.playing && countdown.phase === 'count'
      ? `${length - countdown.at} of ${length}`
      : `${length} of ${length}`;

  return (
    <Dialog
      labelledBy={headingId}
      className="countdown-dialog"
      closeLabel="Close countdown"
      closeClassName="countdown-dialog-close"
      floatingClose
      closeOnBackdrop
      onClose={dismiss}
    >
      <section
        className="top-countdown"
        data-moment={reducedMotion ? 'still' : 'play'}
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
                sub={
                  sort === 'measured_time'
                    ? `Your ${length} most-listened ${noun} by measured time ${periodText}, counted down to number one.`
                    : `Your ${length} most-played ${noun} ${periodText}, counted down to number one.`
                }
              />
            }
            callout={
              <Callout
                rows={rows}
                state={countdown}
                kind={kind}
                sort={sort}
                allTime={allTime}
                events={selection?.events ?? 0}
                measuredMs={selection?.measured_ms ?? 0}
              />
            }
            controls={
              <div className="countdown-controls">
                {/* One button, Skip while counting and Replay after, so focus
                    stays on it as the countdown starts and ends. Replay is
                    hidden while motion is off. */}
                {(playing || !reducedMotion) && (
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
            />
          </div>
        )}
        <p className="sr-only" role="status">
          {status}
        </p>
      </section>
    </Dialog>
  );
}

const artistOf = (row: ChartRow) => row.item.artist || 'Unknown artist';

function byline(row: ChartRow, kind: ChartKind, sort: RankingSort) {
  if (kind !== 'artists') return artistOf(row);
  if (sort === 'measured_time') return listens(row.item.count);
  return row.item.measured_events > 0
    ? `${hours(row.item.measured_ms)} h measured`
    : '';
}

function Head({ id, title, sub }: { id: string; title: string; sub: string }) {
  return (
    <div className="countdown-head">
      <div>
        <h2 id={id}>
          <span aria-hidden="true">Favorites / Top lists</span>
          <span className="sr-only">{title}</span>
        </h2>
        <p>{sub}</p>
      </div>
    </div>
  );
}

function Callout({
  rows,
  state,
  kind,
  sort,
  allTime,
  events,
  measuredMs,
}: {
  rows: ChartRow[];
  state: CountdownState;
  kind: ChartKind;
  sort: RankingSort;
  allTime: boolean;
  events: number;
  measuredMs: number;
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
    sort === 'measured_time'
      ? {
          text:
            row.item.measured_events > 0 ? (
              <>
                <b>{hours(row.item.measured_ms)} h</b> measured
              </>
            ) : (
              <>
                <b>0</b> measured
              </>
            ),
        }
      : {
          text: (
            <>
              <b>{number(row.item.count)}</b>{' '}
              {row.item.count === 1 ? 'listen' : 'listens'}
            </>
          ),
        },
  ];
  const gap = gapText(row, sort);
  if (gap) chips.push({ text: gap });
  if (sort === 'measured_time') {
    if (
      kind === 'artists' &&
      row.rank === 1 &&
      measuredMs > 0 &&
      row.item.measured_ms > 0
    )
      chips.push({
        text: (
          <>
            <b>{((row.item.measured_ms / measuredMs) * 100).toFixed(1)}%</b> of
            measured time in this selection
          </>
        ),
        hot: true,
      });
  } else if (kind === 'artists' && row.rank === 1 && events > 0) {
    chips.push({
      text: (
        <>
          <b>{((row.item.count / events) * 100).toFixed(1)}%</b> of everything
          in this selection
        </>
      ),
      hot: true,
    });
  }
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
      <p className="countdown-by">{byline(row, kind, sort)}</p>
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
