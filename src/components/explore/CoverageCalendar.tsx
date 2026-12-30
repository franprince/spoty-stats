import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useCoverageYears } from './useCoverageYears';
import {
  liveGridColumns,
  useRovingGrid,
  type RovingCellHandlers,
} from '../use-roving-grid';
import { Play } from 'lucide-react';
import { number } from '../../api';
import type {
  CoverageDayRecord,
  CoverageYearSummary,
} from '../../shared/explore';
import type { Coverage, DashboardReport, Source } from '../../shared/types';
import type { RecordedSpan } from '../filters/period-years';
import { formatSource } from '../../shared/labels';
import { QueryFeedback } from '../QueryFeedback';
import { ActivityDayLink, Button } from '../ui';
import { dayName } from '../moments/panel-query';
import { MomentReplay } from '../motion/MomentReplay';
import { useMotionPreference } from '../motion/motion-preference';
import { TapeDeck, type Reels } from '../motion/TapeDeck';
import {
  scrollDeckIntoView,
  TapeDeckTransport,
  TapeYearScrub,
  type TapeYearState,
} from '../motion/TapeDeckTransport';
import { TapeSpine } from '../motion/TapeSpine';
import { useMoment } from '../motion/useMoment';
import {
  dayLevel,
  dayState,
  gapWords,
  monthShare,
  tapeLevel,
  type MonthTape,
} from './coverage-tape';
import { sentence } from './format';
import './coverage-tape.css';

/** How long the reels wind after a year is loaded. */
const WIND_MS = 600;
const pad = (n: number) => String(n).padStart(2, '0');
const monthNameFormat = new Intl.DateTimeFormat(undefined, {
  month: 'long',
  timeZone: 'UTC',
});
const monthName = (year: number, month: number) =>
  monthNameFormat.format(new Date(Date.UTC(year, month, 1)));
const days = (tape: { recorded: number; onTape: number }) =>
  `${number(tape.recorded)} of ${number(tape.onTape)} days`;
const records = (n: number) => (
  <>
    <b>{number(n)}</b> {n === 1 ? 'record' : 'records'}
  </>
);
/**
 * How a year of the tower reads: not yet read (loading or failed), wholly
 * off the tape, on the tape with no records, or recorded.
 */
const statusOf = (
  tape: { onTape: number; recorded: number } | null,
): TapeYearState =>
  !tape
    ? 'unread'
    : !tape.onTape
      ? 'off'
      : tape.recorded
        ? 'recorded'
        : 'blank';

/**
 * Coverage as tape (proposal 02's deck and tower): the deck holds the loaded
 * year, the tower holds one tape per year of the archive, and the loaded
 * year's months are tapes of day buttons. A day on the tape with no record
 * is part of a blank stretch, said in words on every tape; days before the
 * first record or after the last are not on the tape. The deck is drawn; the
 * tower, the keys, the scrub and the words under the deck are what is read.
 */
export function CoverageCalendar({
  active,
  report,
  archive,
  timezone,
  sources: archiveSources,
  year: controlledYear,
  selectedDay: controlledSelectedDay,
  onYearChange,
  onSelectDayChange,
  onOpenActivityDay,
}: {
  active: boolean;
  report?: DashboardReport;
  archive?: RecordedSpan;
  timezone?: string;
  /** Sources from the archive's coverage, when the report is not loaded. */
  sources?: Coverage['sources'];
  year?: number | null;
  selectedDay?: string;
  onYearChange?: (
    year: number | null,
    options?: { historyMode?: 'push' | 'replace' },
  ) => void;
  onSelectDayChange?: (day: string) => void;
  onOpenActivityDay?: (day: string) => void;
}) {
  const isYearControlled = controlledYear !== undefined;
  const [localYear, setLocalYear] = useState<number | null>(null);
  const year = isYearControlled ? controlledYear : localYear;
  const {
    first,
    last,
    firstYear,
    lastYear,
    shown,
    years,
    summaries,
    activeTape,
    settled,
    summaryError,
    summaryFeedback,
    loaded,
  } = useCoverageYears({ report, archive, timezone }, active, year);
  const isDayControlled = controlledSelectedDay !== undefined;
  const [localSelectedDay, setLocalSelectedDay] = useState('');
  const selectedDay = isDayControlled
    ? controlledSelectedDay
    : localSelectedDay;
  const [reels, setReels] = useState<Reels>('still');
  // The year the polite line announces: set by the keys and the tower, not
  // by the scrub, which its own value text already says.
  const [told, setTold] = useState<number | null>(null);
  const wind = useRef<ReturnType<typeof setTimeout>>(undefined);
  const root = useRef<HTMLElement>(null);
  const deck = useRef<HTMLDivElement>(null);
  const monthsId = useId();
  const sourcesId = useId();
  const { reducedMotion } = useMotionPreference();
  useEffect(() => () => clearTimeout(wind.current), []);

  const [drawn, setDrawn] = useState(false);
  if (active && settled && !drawn) setDrawn(true);
  const ready = active && (drawn || settled);
  const moment = useMoment('coverage-tape', root, { ready });

  const summary = summaries[lastYear - shown] ?? null;
  const shownStatus = statusOf(summary);
  /** What a year with no answer says: failed, or still being read. */
  const unread = () =>
    summaryError ? "Couldn't read this year" : 'Reading this year…';
  const loadedDays = loaded.data?.days;
  const daysByKey = useMemo(() => {
    const map = new Map<string, CoverageDayRecord>();
    if (loadedDays) {
      for (const item of loadedDays) {
        map.set(item.day, item);
      }
    }
    return map;
  }, [loadedDays]);
  const loadedYear = loaded.data?.year ?? shown;
  const isYearFetching = loaded.isFetching;
  const isYearBusy = isYearFetching || loaded.isPlaceholderData;
  const showingPreviousYear =
    loaded.isPlaceholderData &&
    loaded.data !== undefined &&
    loadedYear !== shown;
  const dayDetails = selectedDay ? daysByKey.get(selectedDay) : undefined;
  const deckReels = reducedMotion ? 'still' : reels;
  const winding = deckReels !== 'still';
  const onTapeMonths = useMemo(
    () =>
      activeTape ? activeTape.months.filter((month) => month.onTape > 0) : [],
    [activeTape],
  );
  const monthStarts = useMemo(() => {
    const starts: number[] = [];
    let offset = 0;
    for (const month of onTapeMonths) {
      starts.push(offset);
      offset += month.days;
    }
    return starts;
  }, [onTapeMonths]);
  const monthItems = useMemo(() => {
    if (!activeTape) return [];
    const items: (
      | { kind: 'month'; month: MonthTape; startIndex: number }
      | { kind: 'off-tape'; startMonth: number; endMonth: number }
    )[] = [];
    let onTapeIndex = 0;
    for (const month of activeTape.months) {
      if (month.onTape > 0) {
        items.push({
          kind: 'month',
          month,
          startIndex: monthStarts[onTapeIndex] ?? 0,
        });
        onTapeIndex++;
      } else {
        const previous = items[items.length - 1];
        if (previous && previous.kind === 'off-tape') {
          previous.endMonth = month.month;
        } else {
          items.push({
            kind: 'off-tape',
            startMonth: month.month,
            endMonth: month.month,
          });
        }
      }
    }
    return items;
  }, [activeTape, monthStarts]);
  const totalDays = useMemo(
    () => onTapeMonths.reduce((sum, month) => sum + month.days, 0),
    [onTapeMonths],
  );
  /** The month a day index falls in, by its position in `monthStarts`. */
  const monthOf = useCallback(
    (index: number) => {
      let monthIndex = 0;
      for (let i = 0; i < monthStarts.length; i++) {
        if (index >= monthStarts[i]) monthIndex = i;
        else break;
      }
      return monthIndex;
    },
    [monthStarts],
  );
  const moveMonth = useCallback(
    (index: number, direction: -1 | 1) => {
      if (!onTapeMonths.length || !monthStarts.length) return index;
      const monthIndex = monthOf(index);
      const targetMonth = Math.max(
        0,
        Math.min(onTapeMonths.length - 1, monthIndex + direction),
      );
      const dayOffset = index - monthStarts[monthIndex];
      const clampedDay = Math.min(
        dayOffset,
        onTapeMonths[targetMonth].days - 1,
      );
      return monthStarts[targetMonth] + clampedDay;
    },
    [monthOf, monthStarts, onTapeMonths],
  );
  // The arrows stay inside a month's own grid; PageUp and PageDown change
  // month. Each month starts on its first column with no weekday offset, and
  // its column count follows the strip's width (7 to 31), so Up and Down
  // read the count the grid shows when the key is pressed.
  const monthSegment = useCallback(
    (index: number): readonly [number, number] => {
      if (!onTapeMonths.length || !monthStarts.length) return [0, totalDays];
      const monthIndex = monthOf(index);
      const start = monthStarts[monthIndex];
      return [start, start + onTapeMonths[monthIndex].days];
    },
    [monthOf, monthStarts, onTapeMonths, totalDays],
  );
  const { activeIndex, getCellHandlers, setActiveIndex } = useRovingGrid({
    count: totalDays,
    columns: liveGridColumns,
    segment: monthSegment,
    initialIndex: 0,
    resetKey: loadedYear,
    onPageMove: moveMonth,
  });
  const handleSelectDay = useCallback(
    (day: string, dayIndex: number) => {
      setActiveIndex(dayIndex);
      if (!isDayControlled) setLocalSelectedDay(day);
      onSelectDayChange?.(day);
    },
    [isDayControlled, onSelectDayChange, setActiveIndex],
  );

  const load = (
    next: number,
    {
      scroll = false,
      tell = true,
      historyMode = 'push',
    }: {
      scroll?: boolean;
      tell?: boolean;
      historyMode?: 'push' | 'replace';
    } = {},
  ) => {
    if (next !== shown) {
      clearTimeout(wind.current);
      if (!reducedMotion) {
        setReels(next > shown ? 'wind' : 'rewind');
        wind.current = setTimeout(() => setReels('still'), WIND_MS);
      }
      if (!isYearControlled) setLocalYear(next);
      if (!isDayControlled) setLocalSelectedDay('');
      onYearChange?.(next, { historyMode });
    }
    setTold(tell ? next : null);
    // On a phone the deck sits above the tower: bring it into view, for a
    // pointer only, so a keyboard's focus never stays behind off screen.
    if (scroll) scrollDeckIntoView(deck.current, reducedMotion);
  };
  const step = (by: -1 | 1) => load(shown + by);

  if (!active) return null;
  const sources = archiveSources ?? report?.coverage.sources ?? [];
  // Only the years read count: one still loading or failed says so instead.
  const onTape = summaries.filter((item) => item && item.onTape > 0);
  const recordedYears = onTape.filter((item) => item!.recorded).length;
  const unreadYears = summaries.filter((item) => !item).length;
  const said = (status: TapeYearState, item: CoverageYearSummary | null) =>
    status === 'unread'
      ? unread()
      : status === 'off'
        ? 'not on the tape'
        : status === 'blank'
          ? 'no records'
          : sentence(item!.recorded, 'recorded day');
  return (
    <>
      <QueryFeedback
        query={{
          data: ready ? summaryFeedback.data : undefined,
          error: summaryFeedback.error,
          isFetching: summaryFeedback.isFetching,
          isPaused: summaryFeedback.isPaused,
          refetch: () => summaryFeedback.refetch(),
        }}
        label="Reading your archive…"
        layout="chart"
      />
      <section
        ref={root}
        className="ui-panel ui-section-body is-tool explore-coverage"
        data-moment={moment.state}
      >
        <header className="ui-panel-tool-head is-action cov-head">
          <div>
            <h2 className="sr-only">A year, day by day.</h2>
            <p>
              Each colored day has a retained effective record. An uncolored day
              means no record here; it does not prove you did not listen.
            </p>
          </div>
          {ready && <MomentReplay moment={moment} className="cov-replay" />}
        </header>
        {ready && (
          <div className="cov-machine">
            <div className="cov-deck-col">
              <div className="cov-deck" ref={deck}>
                <TapeDeck
                  plate={
                    <>
                      <span className="kit-deck-plate-name">Archive tape</span>
                      <span className="kit-deck-plate-model">
                        {first && last
                          ? `${dayName(first)} – ${dayName(last)}`
                          : 'No records yet'}
                      </span>
                    </>
                  }
                  counter={String(shown)}
                  title={String(shown)}
                  subtitle={
                    shownStatus === 'unread'
                      ? unread()
                      : shownStatus === 'off'
                        ? 'Not on the tape'
                        : shownStatus === 'blank'
                          ? 'No records this year'
                          : `${sentence(summary!.recorded, 'recorded day')} · ${sentence(summary!.records, 'record')}`
                  }
                  picture={
                    summary && (
                      <span className="cov-photo">
                        {summary.monthOnTape.map((monthOnTape, month) => (
                          <span
                            key={month}
                            data-state={monthShare({
                              onTape: monthOnTape,
                              recorded: summary.monthRecorded[month],
                            })}
                          />
                        ))}
                      </span>
                    )
                  }
                  blank={shownStatus === 'blank'}
                  color="var(--accent)"
                  progress={
                    (shown - firstYear) / Math.max(1, lastYear - firstYear)
                  }
                  level={summary ? tapeLevel(summary) : 0}
                  reels={deckReels}
                >
                  {/* The meter's reading; the tower says it in words. */}
                  <span className="kit-deck-meter-read" aria-hidden="true">
                    <b>{number(summary?.recorded ?? 0)}</b>
                    {summary?.onTape
                      ? `of ${number(summary.onTape)} days`
                      : 'days on the tape'}
                  </span>
                  <TapeDeckTransport
                    disableEarlier={shown <= firstYear}
                    disableLater={shown >= lastYear}
                    onEarlier={() => step(-1)}
                    onLater={() => step(1)}
                  />
                  <TapeYearScrub
                    items={years.map((item, i) => ({
                      year: item,
                      state: statusOf(summaries[i]),
                    }))}
                    year={shown}
                    valueText={`${shown}: ${said(shownStatus, summary)}`}
                    onPick={(next) =>
                      load(next, { tell: false, historyMode: 'replace' })
                    }
                  />
                </TapeDeck>
              </div>
              {summary && (
                <div className="cov-summary">
                  <span>
                    <strong>{sentence(summary.recorded, 'active day')}</strong>{' '}
                    in {shown}
                  </span>
                  <span>
                    <strong>{sentence(summary.records, 'record')}</strong>{' '}
                    retained
                  </span>
                  <div
                    className="cov-legend"
                    aria-label="Daily record intensity"
                  >
                    <span>Fewer</span>
                    {[1, 2, 3, 4].map((level) => (
                      <i key={level} className={`level-${level}`} />
                    ))}
                    <span>More</span>
                  </div>
                  <div className="cov-legend cov-legend-keys">
                    <span className="cov-legend-key">
                      <i data-gap="" />
                      Blank stretch
                    </span>
                    <span className="cov-legend-key">
                      <i data-off="" />
                      Not on the tape
                    </span>
                  </div>
                </div>
              )}
              {activeTape &&
                loaded.data &&
                selectedDay.startsWith(`${loaded.data.year}-`) && (
                  <Selection
                    day={selectedDay}
                    details={dayDetails}
                    onOpenActivityDay={onOpenActivityDay}
                  />
                )}
              {sources.length > 0 && (
                <div className="cov-sources">
                  <h3 id={sourcesId}>Sources on the tape</h3>
                  <ul aria-labelledby={sourcesId}>
                    {sources.map((source) => (
                      <li key={source.source}>
                        <span className="cov-source-name">
                          {formatSource(source.source)}
                        </span>{' '}
                        <span className="cov-source-count">
                          {number(source.count)}
                        </span>{' '}
                        <span className="cov-source-span">
                          {dayName(source.first.slice(0, 10))} →{' '}
                          {dayName(source.last.slice(0, 10))}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="cov-sources-note">Source days are in UTC.</p>
                </div>
              )}
            </div>
            <div className="cov-tower-col">
              <p className="cov-tower-sum">
                {onTape.length > 0 && (
                  <>
                    <strong>
                      {recordedYears} of {onTape.length}
                    </strong>{' '}
                    {onTape.length === 1 ? 'year' : 'years'} on the tape{' '}
                    {recordedYears === 1 ? 'has' : 'have'} records.{' '}
                  </>
                )}
                {unreadYears > 0 &&
                  `${sentence(unreadYears, 'year')} not read yet. `}
                {onTape.length || unreadYears
                  ? 'Pick one to load it into the deck.'
                  : 'Nothing is on the tape yet.'}
              </p>
              <ol className="cov-tower" aria-label="Every year on the tape">
                {years.map((item, i) => {
                  const each = summaries[i];
                  const status = statusOf(each);
                  const read = status === 'recorded' || status === 'blank';
                  const current = !winding && item === shown;
                  return (
                    <li key={item}>
                      <button
                        type="button"
                        className="kit-spine-button cov-year"
                        aria-pressed={item === shown}
                        onClick={(event) =>
                          load(item, { scroll: event.detail > 0 })
                        }
                      >
                        <TapeSpine
                          size="large"
                          title={String(item)}
                          sub={
                            status === 'unread'
                              ? unread()
                              : status === 'off'
                                ? 'Not on the tape'
                                : status === 'blank'
                                  ? 'No records'
                                  : days(each!)
                          }
                          color="var(--accent)"
                          blank={status === 'blank'}
                          current={current}
                          index={i}
                          level={read ? tapeLevel(each!) : undefined}
                          side={
                            each?.records || current ? (
                              <>
                                {!!each?.records && (
                                  <span className="kit-spine-count">
                                    {records(each.records)}
                                  </span>
                                )}
                                {!!each?.records && current && ' '}
                                {current && (
                                  <span className="kit-spine-tag">
                                    <Play aria-hidden="true" />
                                    In the deck
                                  </span>
                                )}
                              </>
                            ) : undefined
                          }
                        >
                          {read && (
                            <>
                              <span className="cov-strip" aria-hidden="true">
                                {each!.monthOnTape.map((monthOnTape, month) => (
                                  <span
                                    key={month}
                                    data-state={monthShare({
                                      onTape: monthOnTape,
                                      recorded: each!.monthRecorded[month],
                                    })}
                                  />
                                ))}
                              </span>{' '}
                              <span className="cov-words">
                                {gapWords(each!)}
                              </span>
                            </>
                          )}
                        </TapeSpine>
                      </button>
                    </li>
                  );
                })}
              </ol>
              {ready && summaryFeedback.data !== undefined && (
                <section className="cov-loaded" aria-labelledby={monthsId}>
                  <div className="cov-loaded-head">
                    <h3 id={monthsId}>In the deck: {shown}, month by month</h3>
                    {(loaded.isPaused || isYearFetching) && (
                      <span className="cov-loaded-status" role="status">
                        {loaded.isPaused
                          ? showingPreviousYear
                            ? `Waiting for a connection. Showing ${loadedYear}.`
                            : 'Waiting for a connection.'
                          : `Reading ${shown}…`}
                      </span>
                    )}
                  </div>
                  {loaded.isError && loaded.error && (
                    <div
                      className="ui-notice is-error cov-loaded-error"
                      role="alert"
                    >
                      <div className="cov-loaded-error-copy">
                        <strong>Couldn&apos;t load {shown}.</strong>
                        <span>{loaded.error.message}</span>
                      </div>
                      <Button onClick={() => void loaded.refetch()}>
                        Try again
                      </Button>
                    </div>
                  )}
                  {activeTape && loaded.data && (
                    <ol className="cov-months" aria-busy={isYearBusy}>
                      {monthItems.map((item) => {
                        if (item.kind === 'off-tape') {
                          const startName = monthName(
                            loadedYear,
                            item.startMonth,
                          );
                          const range =
                            item.startMonth === item.endMonth
                              ? startName
                              : `${startName} – ${monthName(loadedYear, item.endMonth)}`;
                          // A day picked from the URL can fall in this range;
                          // narrow and short windows only show it down here.
                          const pickedMonth = selectedDay.startsWith(
                            `${loadedYear}-`,
                          )
                            ? Number(selectedDay.slice(5, 7)) - 1
                            : -1;
                          return (
                            <li
                              key={`off-${item.startMonth}-${item.endMonth}`}
                              className="cov-off-tape-note"
                            >
                              {range} · Not on the tape
                              {pickedMonth >= item.startMonth &&
                                pickedMonth <= item.endMonth && (
                                  <Selection
                                    day={selectedDay}
                                    details={dayDetails}
                                    near
                                    onOpenActivityDay={onOpenActivityDay}
                                  />
                                )}
                            </li>
                          );
                        }
                        const { month, startIndex } = item;
                        const prefix = `${loadedYear}-${pad(month.month + 1)}-`;
                        const monthSelectedDay = selectedDay.startsWith(prefix)
                          ? selectedDay
                          : '';
                        const monthActiveIndex =
                          activeIndex >= startIndex &&
                          activeIndex < startIndex + month.days
                            ? activeIndex
                            : -1;
                        return (
                          <li key={month.month}>
                            <Month
                              year={loadedYear}
                              month={month}
                              daysByKey={daysByKey}
                              first={first}
                              last={last}
                              selectedDay={monthSelectedDay}
                              startIndex={startIndex}
                              activeIndex={monthActiveIndex}
                              getCellHandlers={getCellHandlers}
                              onSelect={handleSelectDay}
                            />
                            {/* Where the deck's own line would be out of view
                                (one column, a short window), the picked day is
                                said under its month instead; CSS shows one. */}
                            {monthSelectedDay && (
                              <Selection
                                day={monthSelectedDay}
                                details={dayDetails}
                                near
                                onOpenActivityDay={onOpenActivityDay}
                              />
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </section>
              )}
            </div>
          </div>
        )}
        <p className="sr-only" aria-live="polite">
          {told === shown &&
            ready &&
            `In the deck: ${shown}, ${shownStatus === 'recorded' ? `${days(summary!)} recorded, ${gapWords(summary!)}` : shownStatus === 'unread' ? unread().toLowerCase() : said(shownStatus, summary)}`}
        </p>
      </section>
    </>
  );
}

const COVERAGE_SOURCES: readonly Source[] = ['extended', 'standard', 'recent'];

/** The picked day and its sources, worded as the calendar always has. */
function Selection({
  day,
  details,
  near = false,
  onOpenActivityDay,
}: {
  day: string;
  details: CoverageDayRecord | undefined;
  /** The copy under the day's month, shown where the deck's is not. */
  near?: boolean;
  onOpenActivityDay?: (day: string) => void;
}) {
  return (
    <p
      className={
        near ? 'coverage-selection cov-selection-near' : 'coverage-selection'
      }
    >
      <span className="ui-kicker is-accent">SELECTED DAY</span>
      <span className="cov-selection-copy">
        <strong>{day}</strong>:{' '}
        {details
          ? `${sentence(details.total, 'record')} (${COVERAGE_SOURCES.filter(
              (source) => details.sources[source] > 0,
            )
              .map(
                (source) =>
                  `${formatSource(source)} ${details.sources[source]}`,
              )
              .join(', ')})`
          : 'No recorded effective events'}
      </span>
      {details && details.total > 0 && (
        <ActivityDayLink
          day={day}
          onOpenActivityDay={onOpenActivityDay}
          className="cov-selection-link"
        />
      )}
    </p>
  );
}

/** One month as a tape: its day buttons, then its blank stretches in words. */
const Month = memo(function Month({
  year,
  month,
  daysByKey,
  first,
  last,
  selectedDay,
  startIndex,
  activeIndex,
  getCellHandlers,
  onSelect,
}: {
  year: number;
  month: MonthTape;
  daysByKey: ReadonlyMap<string, CoverageDayRecord>;
  first: string | null;
  last: string | null;
  selectedDay: string;
  startIndex: number;
  activeIndex: number;
  getCellHandlers: (index: number) => RovingCellHandlers;
  onSelect: (day: string, dayIndex: number) => void;
}) {
  const prefix = `${year}-${pad(month.month + 1)}`;
  return (
    <TapeSpine
      size="large"
      title={monthName(year, month.month)}
      sub={month.onTape ? days(month) : 'Not on the tape'}
      color="var(--accent)"
      blank={!month.recorded}
      index={month.month}
      level={tapeLevel(month)}
      side={
        <span className="kit-spine-count cov-count">
          {records(month.records)}
        </span>
      }
    >
      <span className="cov-days">
        <span className="cov-days-grid">
          {Array.from({ length: month.days }, (_, index) => {
            const dayIndex = startIndex + index;
            const day = `${prefix}-${pad(index + 1)}`;
            const count = daysByKey.get(day)?.total ?? 0;
            const state = dayState(day, count > 0, first, last);
            const label = `${day}: ${sentence(count, 'record')}`;
            return (
              <button
                key={day}
                {...getCellHandlers(dayIndex)}
                tabIndex={dayIndex === activeIndex ? 0 : -1}
                className={count ? `recorded level-${dayLevel(count)}` : ''}
                aria-pressed={selectedDay === day}
                aria-label={label}
                title={label}
                data-gap={state === 'gap' ? '' : undefined}
                data-off={state === 'off' ? '' : undefined}
                onClick={() => onSelect(day, dayIndex)}
              >
                {index + 1}
              </button>
            );
          })}
        </span>
      </span>{' '}
      <span className="cov-words">{gapWords(month)}</span>
    </TapeSpine>
  );
});
