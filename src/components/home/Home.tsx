import {
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { flushSync } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import {
  homeTimelineQuery,
  monthHasDetail,
  type HomeTimeline,
  type HomeTimelineMonth,
} from '../../shared/home-timeline';
import { api } from '../../api';
import { allFilters } from '../../navigation';
import { useReadOnly } from '../../read-only';
import {
  isAllHistory,
  selectionLabel,
  selectionPhrase,
} from '../filters/selection-label';
import { dayName } from '../moments/panel-query';
import { identityColor } from '../motion/identityColor';
import { useMotionPreference } from '../motion/motion-preference';
import { useMoment } from '../motion/useMoment';
import { QueryFeedback } from '../QueryFeedback';
import {
  EmptyArchiveState,
  EmptySelectionState,
  ErrorBoundary,
  filtersFromQuery,
  type FilteredViewProps,
} from '../ui';
import { monthNote, wholeHours } from './deck-copy';
import { homeGoal, paceNote } from './deck-goal';
import { monthName } from './format';
import { LeaderDetail } from './LeaderDetail';
import { leadRun } from './lead-run';
import { MonthDetail } from './MonthDetail';
import { monthQuery, spanDates } from './month-query';
import { MonthScrubber } from './MonthScrubber';
import { monthTag, restTag } from './month-wave';
import { NowPlayingDeck } from './NowPlayingDeck';
import { useRecordWall } from './record-wall-loader';
import { useTimelineNames } from './timeline-names';
import { wallQuery } from './wall-query';
import { lazyWithRetry } from '../../lib/lazy-recovery';
import './home.css';

// The latest week's favorite: its own chunk, loaded as it nears the screen.
const WeekFavorite = lazyWithRetry(
  () => import('./WeekFavorite'),
  'WeekFavorite',
  { key: 'home-week-favorite' },
);

/** The room kept above the deck's heading when it scrolls back (its scroll-margin-top). */
const HEADING_ROOM = 32;
/** Wait for a chosen month to settle before requesting its full detail. */
const MONTH_DETAIL_DELAY_MS = 250;

type Props = FilteredViewProps & {
  timezone: string;
  month?: string;
  readMonth?: () => string;
  monthSyncVersion?: number;
  onMonthChange?: (month: string | null) => void;
  archiveEmpty?: boolean;
  onPlayStory?: (month: string) => void;
  onOpenData?: () => void;
  onOpenConnections?: () => void;
  onOpenChapters?: () => void;
  onOpenWeekly?: () => void;
  /** Makes local days, from and to, the period: a span dragged on the timeline. */
  onSelectPeriod?: (from: string, to: string) => void;
  /** The period held before a span was dragged, and the way back to it. */
  periodBack?: { label: string; onBack: () => void };
};

/**
 * What the record wall keeps across a change of period: whether Home has
 * answered once (the wall is drawn from then on), whether all its years are
 * open, and a month chosen on it that opens once the period is All history.
 */
type WallHold = {
  ready: boolean;
  opened: boolean;
  pending: { query: string; month: string } | null;
};

/**
 * Brings the deck's heading into view and gives it focus, for a month chosen
 * on the wall far below it. Under reduced motion (the system's or the app's)
 * it jumps there.
 */
function reveal(heading: HTMLElement | null, reducedMotion: boolean) {
  heading?.scrollIntoView?.({
    block: 'start',
    behavior: reducedMotion ? 'auto' : 'smooth',
  });
  heading?.focus({ preventScroll: true });
}

export function Home(props: Props) {
  // The wall's state and code live above the keyed view, so a new period
  // never reloads the wall, closes its years or drops the month waiting for
  // the switch to All history.
  const [wall, setWall] = useState<WallHold>({
    ready: false,
    opened: false,
    pending: null,
  });
  const RecordWall = useRecordWall(wall.ready);
  // A span picked on the timeline, or the way back from one, redraws the
  // view: the next one drawn takes focus on its heading.
  const [arriving, setArriving] = useState(false);
  const {
    query,
    month,
    readMonth,
    monthSyncVersion,
    onMonthChange,
    onSelectPeriod,
    periodBack,
  } = props;
  const currentMonth = (readMonth ? readMonth() : month) || null;
  const [queryState, setQueryState] = useState({ query, changed: false });
  if (queryState.query !== query) setQueryState({ query, changed: true });
  const activeMonthRef = useRef<string | null>(currentMonth);
  const onMonthChangeRef = useRef(onMonthChange);
  useEffect(() => {
    onMonthChangeRef.current = onMonthChange;
  }, [onMonthChange]);
  useEffect(() => {
    activeMonthRef.current = currentMonth;
  }, [currentMonth, monthSyncVersion]);
  const handleMonthChange = useCallback((nextMonth: string | null) => {
    activeMonthRef.current = nextMonth;
    onMonthChangeRef.current?.(nextMonth);
  }, []);
  const syncedQuery = useRef(query);
  useEffect(() => {
    if (syncedQuery.current === query) return;
    syncedQuery.current = query;
    const nextMonth = wall.pending?.query === query ? wall.pending.month : null;
    if (activeMonthRef.current !== nextMonth) {
      activeMonthRef.current = nextMonth;
      onMonthChangeRef.current?.(nextMonth);
    }
  }, [query, wall.pending]);
  // Keyed on the query: a new selection closes any open month and opens on
  // its summary, or on the month chosen on the wall that asked for it.
  return (
    <HomeView
      key={props.query}
      {...props}
      month={currentMonth ?? undefined}
      onMonthChange={handleMonthChange}
      queryChanged={queryState.changed}
      onSelectPeriod={
        onSelectPeriod &&
        ((from, to) => {
          setArriving(true);
          onSelectPeriod(from, to);
        })
      }
      periodBack={
        periodBack && {
          label: periodBack.label,
          onBack: () => {
            setArriving(true);
            periodBack.onBack();
          },
        }
      }
      arriving={arriving}
      onArrived={() => setArriving(false)}
      wall={wall}
      setWall={setWall}
      RecordWall={RecordWall}
    />
  );
}

function HomeView({
  query,
  filters,
  archive,
  timezone,
  month,
  monthSyncVersion,
  onMonthChange,
  archiveEmpty,
  onPlayStory,
  onOpenData,
  onOpenConnections,
  onOpenChapters,
  onOpenWeekly,
  recovery,
  onSelectPeriod,
  periodBack,
  queryChanged,
  arriving,
  onArrived,
  wall,
  setWall,
  RecordWall,
}: Props & {
  queryChanged: boolean;
  arriving: boolean;
  onArrived: () => void;
  wall: WallHold;
  setWall: Dispatch<SetStateAction<WallHold>>;
  RecordWall: ReturnType<typeof useRecordWall>;
}) {
  const urlMonth = month || null;
  const syncVersion = monthSyncVersion ?? 0;
  const [picked, setPicked] = useState<string | null>(() =>
    wall.pending?.query === query
      ? wall.pending.month
      : queryChanged
        ? null
        : urlMonth,
  );
  const [prevSync, setPrevSync] = useState({
    month: urlMonth,
    version: syncVersion,
  });
  if (prevSync.month !== urlMonth || prevSync.version !== syncVersion) {
    setPrevSync({ month: urlMonth, version: syncVersion });
    setPicked(urlMonth);
  }
  const pickedRef = useRef(picked);
  useEffect(() => {
    pickedRef.current = picked;
  }, [picked]);
  const timeline = useQuery({
    queryKey: ['home-timeline', query],
    queryFn: ({ signal }) =>
      api<HomeTimeline>(
        '/api/home-timeline?' +
          homeTimelineQuery(query, {
            view: 'overview',
            month: pickedRef.current ?? undefined,
          }),
        { signal },
      ),
  });
  // The wall's month waiting as this view opened: its own to reveal, or a
  // leftover from a switch that never came.
  const arrival = useRef(wall.pending);
  const top = useRef<HTMLDivElement>(null);
  const nameId = useId();
  const deckHeading = useRef<HTMLHeadingElement>(null);
  const { reducedMotion } = useMotionPreference();
  const data = timeline.data;
  // Home's first answer fetches the wall's code, for good.
  const answered = !!data;
  useEffect(() => {
    if (answered) setWall((was) => (was.ready ? was : { ...was, ready: true }));
  }, [answered, setWall]);
  // Life chapters and era names: their own chunk and requests, after the timeline.
  const readOnly = !!useReadOnly();
  const { names, loader } = useTimelineNames(!!data && !readOnly);
  const listened = useMemo(
    () => data?.months.filter((m) => m.events > 0) ?? [],
    [data?.months],
  );
  const shown = !!data && listened.length > 0;
  // The page's one moment: the timeline rises and its clock rolls in, once a
  // session. It starts with the timeline's first drawing, not before.
  const moment = useMoment('home', top, { ready: shown });
  // Pause motion holds every loop on the page, from the deck's bars to the
  // spinning record, across months. It waits for a playing moment to land,
  // so no entrance is frozen half way, and Replay ends it.
  const [paused, setPaused] = useState(false);
  const held = paused && moment.state === 'still';
  const deckMoment = {
    ...moment,
    replay: () => {
      setPaused(false);
      moment.replay();
    },
  };
  // Until a month is picked, the view is the summary of the whole selection.
  const selected = listened.find((m) => m.month === picked);
  const needsMonthDetail = Boolean(
    selected && data && !readOnly && !monthHasDetail(data, selected.month),
  );
  const selectedMonthKey = selected?.month ?? '';
  const [settledMonth, setSettledMonth] = useState('');
  if (
    settledMonth &&
    (!needsMonthDetail || settledMonth !== selectedMonthKey)
  ) {
    setSettledMonth('');
  }
  useEffect(() => {
    if (!needsMonthDetail || !selectedMonthKey) return;
    const timer = window.setTimeout(() => {
      setSettledMonth(selectedMonthKey);
    }, MONTH_DETAIL_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [needsMonthDetail, selectedMonthKey]);
  const monthDetail = useQuery({
    queryKey: ['home-timeline', 'month', query, selectedMonthKey],
    queryFn: ({ signal }) =>
      api<HomeTimelineMonth>(
        '/api/home-timeline?' +
          homeTimelineQuery(query, {
            view: 'month',
            month: selectedMonthKey,
          }),
        { signal },
      ),
    enabled: needsMonthDetail && settledMonth === selectedMonthKey,
    staleTime: Infinity,
  });
  const loadedMonth =
    needsMonthDetail && monthDetail.data?.month?.month === selectedMonthKey
      ? monthDetail.data.month
      : null;
  const activeMonth = loadedMonth ?? selected;
  const detailMedia = needsMonthDetail ? monthDetail.data?.media : undefined;
  const activeMedia = useMemo(() => {
    if (!data) return {};
    if (!detailMedia) return data.media;
    return { ...data.media, ...detailMedia };
  }, [data, detailMedia]);
  const monthDetailReady = !needsMonthDetail || loadedMonth !== null;
  // Drop an out-of-range or silent URL month once the timeline has answered.
  useEffect(() => {
    if (!data || !picked || selected) return;
    onMonthChange?.(null);
  }, [data, picked, selected, onMonthChange]);
  const label = selectionLabel(query);
  // The deck steps through the months with listening; from the summary, its
  // first step back is the latest one.
  const steps = useMemo(() => listened.map((m) => m.month).sort(), [listened]);
  const at = selected ? steps.indexOf(selected.month) : -1;
  const earlier = selected ? (steps[at - 1] ?? null) : (steps.at(-1) ?? null);
  const later = selected ? (steps[at + 1] ?? null) : null;
  const run = shown && selected ? leadRun(data.months, selected.month) : null;
  // The way to the next listens mark, over All history only.
  const goal = useMemo(
    () => (shown && data ? homeGoal(data, isAllHistory(query)) : null),
    [shown, data, query],
  );
  const chapterMonths = useMemo(
    () => data?.months.map((m) => m.month) ?? [],
    [data?.months],
  );
  const pace = goal && paceNote(goal, { readOnly });
  // The view's one accent is its leading artist's colour; the top bar's
  // marker follows it for as long as Home is shown.
  const leader = shown ? (selected ?? data.summary).leaders[0]?.key : undefined;
  const accent = leader ? identityColor(leader) : undefined;
  useLayoutEffect(() => {
    if (!accent) return;
    const root = document.documentElement;
    root.style.setProperty('--view-accent', accent);
    return () => {
      root.style.removeProperty('--view-accent');
    };
  }, [accent]);
  const select = (nextMonth: string, how: 'pointer' | 'keys') => {
    // Arrow keys, drags and the deck's steps browse in place.
    if (how !== 'pointer') {
      setPicked(nextMonth);
      onMonthChange?.(nextMonth);
      return;
    }
    // A clicked bar puts its month on the deck. When the deck's words have
    // scrolled away above, they come back into view, but only if the
    // waveform still fits under them: on a phone the deck is taller than the
    // screen, and the bar stays under the finger. Measured once the month is
    // drawn, since a month's deck is taller than the summary's.
    const wave = top.current?.querySelector('.home-wave');
    const was = wave?.getBoundingClientRect().top ?? 0;
    flushSync(() => setPicked(nextMonth));
    onMonthChange?.(nextMonth);
    const heading = deckHeading.current;
    if (!heading || !wave) return;
    const above = heading.getBoundingClientRect().top;
    if (above >= 0) return;
    const box = wave.getBoundingClientRect();
    if (box.bottom - above + HEADING_ROOM <= window.innerHeight)
      heading.scrollIntoView?.({
        block: 'start',
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)')
          .matches
          ? 'auto'
          : 'smooth',
      });
    // The month's words above it run longer than the summary's: hold the
    // waveform where it was.
    else if (box.top !== was)
      window.scrollBy({ top: box.top - was, behavior: 'instant' });
  };
  const back = () => {
    // Back leaves the month on the deck, so focus moves to the deck's heading.
    flushSync(() => setPicked(null));
    onMonthChange?.(null);
    deckHeading.current?.focus();
  };
  // The wall's whole history: its query differs from the deck's in the
  // range only.
  const allQuery = wallQuery(query);
  const chooseDeps = useRef({
    onMonthChange,
    allHistory: recovery?.onAllHistory,
    reducedMotion,
  });
  useEffect(() => {
    chooseDeps.current = {
      onMonthChange,
      allHistory: recovery?.onAllHistory,
      reducedMotion,
    };
  }, [onMonthChange, recovery?.onAllHistory, reducedMotion]);
  const choose = useCallback(
    (nextMonth: string, whole: boolean) => {
      const {
        onMonthChange: notifyMonth,
        allHistory: openAllHistory,
        reducedMotion: reduceMotion,
      } = chooseDeps.current;
      if (whole || isAllHistory(query)) {
        flushSync(() => setPicked(nextMonth));
        notifyMonth?.(nextMonth);
        reveal(deckHeading.current, reduceMotion);
        return;
      }
      if (!openAllHistory) return;
      setWall((was) => ({
        ...was,
        pending: { query: allQuery, month: nextMonth },
      }));
      openAllHistory();
    },
    [query, allQuery, setWall],
  );
  const openWall = useCallback(() => {
    setWall((was) => ({ ...was, opened: true }));
  }, [setWall]);
  // The view the switch opens shows the chosen month once its deck is drawn;
  // any other view drops the leftover.
  useEffect(() => {
    const pending = arrival.current;
    if (!pending) return;
    const mine = pending.query === query;
    if (mine && !shown) return;
    arrival.current = null;
    if (mine) reveal(deckHeading.current, reducedMotion);
    setWall((was) =>
      was.pending === pending ? { ...was, pending: null } : was,
    );
  }, [query, shown, setWall, reducedMotion]);
  // After a span or the way back from one, focus lands on the new period's
  // name, where the timeline that held it was redrawn.
  useEffect(() => {
    if (!arriving || !shown) return;
    deckHeading.current?.focus({ preventScroll: true });
    onArrived();
  }, [arriving, shown, onArrived]);
  return (
    <div
      className="home"
      ref={top}
      data-moment={moment.state}
      data-paused={held ? '' : undefined}
      style={
        accent ? ({ '--view-accent': accent } as CSSProperties) : undefined
      }
    >
      {archiveEmpty && !shown ? (
        <EmptyArchiveState
          variant="hero"
          onImport={onOpenData}
          onConnectSpotify={onOpenConnections}
        />
      ) : (
        <>
          <QueryFeedback
            query={timeline}
            label={
              readOnly
                ? 'Gathering the monthly timeline…'
                : 'Gathering your monthly timeline…'
            }
            layout="cards"
          />
          {data && !listened.length && (
            <EmptySelectionState
              variant="poster"
              title="No listening in this selection."
              filters={filters ?? filtersFromQuery(query)}
              capabilities={allFilters}
              archive={
                archive ??
                (data.from && data.to
                  ? { first_day: data.from, last_day: data.to }
                  : undefined)
              }
              resolvedPeriod={data.period}
              recovery={
                recovery || (!readOnly && onOpenData)
                  ? {
                      ...recovery,
                      onOpenData: readOnly
                        ? undefined
                        : (recovery?.onOpenData ?? onOpenData),
                    }
                  : undefined
              }
            />
          )}
        </>
      )}
      {loader}
      {/* The cap limits the timeline under either view; the summary counts
          every listen. */}
      {shown && data.truncated && (
        <p className="home-notice" role="note">
          The timeline shows the latest 240 months.
        </p>
      )}
      {shown && (
        <section className="home-view" aria-labelledby={nameId}>
          <NowPlayingDeck
            counts={activeMonth ?? data.summary}
            month={selected?.month ?? null}
            detailReady={monthDetailReady}
            label={label}
            nameId={nameId}
            headingRef={deckHeading}
            media={activeMedia}
            query={
              selected ? monthQuery(query, selected.month, data.period) : query
            }
            timezone={timezone}
            note={selected ? monthNote(selected) : null}
            run={
              run && {
                months: run.months,
                atLeast: run.open && (data.truncated || !!data.period.from),
              }
            }
            earlier={earlier}
            later={later}
            onStep={(m) => select(m, 'keys')}
            onBack={back}
            periodBack={periodBack}
            moment={deckMoment}
            paused={paused}
            onPause={() => setPaused((was) => !was)}
            since={data.from!.slice(0, 4)}
          >
            <MonthScrubber
              months={data.months}
              selected={selected?.month ?? null}
              onSelect={select}
              onSelectSpan={
                onSelectPeriod && !readOnly
                  ? (first, last) => {
                      const days = spanDates(first, last, data.period);
                      onSelectPeriod(days.from, days.to);
                    }
                  : undefined
              }
              names={names}
              total={data.summary.events}
              since={
                (isAllHistory(query) && data.from
                  ? `counted listens since ${dayName(data.from)}`
                  : `counted listens in ${selectionPhrase(query, { readOnly })}`) +
                (data.summary.measured_events === 0
                  ? ', measured time unknown'
                  : `, over ${wholeHours(data.summary.measured_ms)} measured hours`)
              }
              tag={selected ? monthTag(selected) : restTag(data.to!)}
              goal={goal}
            />
          </NowPlayingDeck>
          {selected ? (
            monthDetailReady && activeMonth ? (
              <MonthDetail
                key={activeMonth.month}
                month={activeMonth}
                media={activeMedia}
                query={query}
                period={data.period}
                timezone={timezone}
                onPlayStory={onPlayStory}
                names={names}
                onOpenChapters={onOpenChapters}
              />
            ) : (
              <QueryFeedback
                query={monthDetail}
                label={`Gathering ${monthName(selected.month)}…`}
                layout="cards"
              />
            )
          ) : (
            <LeaderDetail
              counts={data.summary}
              name={label}
              noun="selection"
              media={data.media}
              query={query}
              timezone={timezone}
            />
          )}
        </section>
      )}
      {/* The record wall: the whole history whatever the period, below the
          parts that follow it. Once Home has answered it is drawn in every
          state of the view: a new period loading, a period with no
          listening, and the deck. Over All history it shares the deck's
          answer, and until that comes the deck's own loading state stands
          alone. */}
      {RecordWall && (
        <RecordWall
          query={allQuery}
          shared={allQuery === query}
          activeMonth={picked}
          deck={data?.months ?? null}
          period={shown && !isAllHistory(query) ? label : null}
          selected={selected?.month ?? null}
          names={names}
          opened={wall.opened}
          onOpen={openWall}
          onChoose={choose}
        />
      )}
      {/* Life chapters load after the timeline: below the summary or month
          view, their arrival moves nothing above it. */}
      {shown && names && (
        <names.Chapters names={names} months={chapterMonths} />
      )}
      {shown && wall.ready && !readOnly && (
        // Space for the card is held, so nothing below moves when it arrives.
        // Silent: a card that cannot load is left out, never the page reloaded.
        <ErrorBoundary tier="widget" silent resetKey={query}>
          <Suspense fallback={<div className="home-week" />}>
            <WeekFavorite
              query={query}
              timezone={timezone}
              onOpenWeekly={onOpenWeekly}
            />
          </Suspense>
        </ErrorBoundary>
      )}
      {shown && (
        <p className="home-footnote">
          Share is an artist’s counted listens divided by all counted listens{' '}
          {selected ? 'that month' : 'in the selection'}.
          {selected?.partial &&
            ` ${monthName(selected.month)} is a partial month${
              data.to?.startsWith(selected.month)
                ? `: records run through ${data.to}`
                : ''
            }.`}{' '}
          Where no portrait or cover is saved, the frame shows the first letters
          of the name on its colour.
          {pace && ` ${pace}`}
        </p>
      )}
    </div>
  );
}
