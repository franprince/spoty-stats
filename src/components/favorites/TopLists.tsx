import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { RotateCcw, X } from 'lucide-react';
import type { CatalogKind, DashboardReport } from '../../shared/types';
import { hours, number } from '../../api';
import { ArtistThumbnail } from '../artwork/ArtistArt';
import { Frame } from '../home/Frame';
import { Countdown, type CountdownEntry } from '../motion/Countdown';
import { drum } from '../motion/countdown-sound';
import { useMotionPreference } from '../motion/motion-preference';
import { useCountdown, type CountdownState } from '../motion/useCountdown';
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
function periodPhrase(report: DashboardReport): string {
  const from = report.period?.from;
  const to = report.period?.to;
  if (from && to) return `from ${day(from)} to ${day(to)}`;
  if (from) return `since ${day(from)}`;
  if (to) return `through ${day(to)}`;
  const first = report.coverage?.first?.slice(0, 7);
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
  report,
  kind,
  onClose,
}: {
  report: DashboardReport;
  kind: ChartKind;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const closing = useRef(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  const [sound, setSound] = useState(false);
  const { reducedMotion } = useMotionPreference();

  const dismiss = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    drum.cancel();
    const node = dialog.current;
    if (node) {
      if (typeof node.close === 'function') node.close();
      else node.open = false;
    }
    onCloseRef.current();
    if (
      opener.current?.isConnected &&
      document.activeElement !== opener.current
    ) {
      opener.current.focus();
    }
  }, []);

  useEffect(() => {
    opener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const node = dialog.current;
    if (node && !node.open) {
      if (typeof node.showModal === 'function') node.showModal();
      else node.open = true;
    }
    if (node && !node.contains(document.activeElement)) {
      node.querySelector<HTMLElement>('button')?.focus();
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        dismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (node?.open) {
        if (typeof node.close === 'function') node.close();
        else node.open = false;
      }
    };
  }, [dismiss]);

  const music = report.filters?.content === 'music';
  const nouns: Record<ChartKind, { label: string; noun: string }> = {
    artists: { label: 'Artists', noun: 'artists' },
    tracks: music
      ? { label: 'Songs', noun: 'songs' }
      : { label: 'Tracks', noun: 'tracks' },
    albums: { label: 'Albums', noun: 'albums' },
  };
  const rows = chartRows(report[kind] ?? [], report.artists ?? [], kind);
  const { noun } = nouns[kind];
  const allTime = !report.period?.from && !report.period?.to;
  const period = periodPhrase(report);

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
    value: row.item.count,
    art: picture(row, kind, '220px'),
    thumb: picture(row, kind, '44px'),
  }));
  const leader = rows[0];
  const status = countdown.playing
    ? `Counting down your top ${length} ${noun}.`
    : countdown.reveal > 0 && leader
      ? `${leader.level ? 'Tied at number one' : 'Number one'}: ${leader.item.name}${kind === 'artists' ? '' : ` by ${artistOf(leader)}`}, ${listens(leader.item.count)}.`
      : '';
  const progress =
    countdown.playing && countdown.phase === 'count'
      ? `${length - countdown.at} of ${length}`
      : `${length} of ${length}`;

  return createPortal(
    <dialog
      ref={dialog}
      className="ui-dialog countdown-dialog"
      aria-labelledby={headingId}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target === dialog.current) dismiss();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          dismiss();
        }
      }}
    >
      <div className="countdown-dialog-close-row">
        <button
          type="button"
          className="dialog-close countdown-dialog-close"
          onClick={dismiss}
          aria-label="Close countdown"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>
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
                sub={`Your ${length} most-played ${noun} ${period}, counted down to number one.`}
              />
            }
            callout={
              <Callout
                rows={rows}
                state={countdown}
                kind={kind}
                allTime={allTime}
                events={report.summary?.events ?? 0}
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
    </dialog>,
    document.body,
  );
}

const artistOf = (row: ChartRow) => row.item.artist || 'Unknown artist';

function byline(row: ChartRow, kind: ChartKind) {
  if (kind !== 'artists') return artistOf(row);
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
