import { useEffect, useId, useRef, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { ChevronsLeft, ChevronsRight, Play } from 'lucide-react';
import { api, number } from '../../api';
import type { DashboardReport } from '../../shared/types';
import { QueryFeedback } from '../QueryFeedback';
import { dayName } from '../moments/panel-query';
import { MomentReplay } from '../motion/MomentReplay';
import { useMotionPreference } from '../motion/motion-preference';
import { TapeDeck, type Reels } from '../motion/TapeDeck';
import { TapeSpine } from '../motion/TapeSpine';
import { useMoment } from '../motion/useMoment';
import {
  dayLevel,
  dayState,
  gapWords,
  monthShare,
  tapeLevel,
  yearTape,
  type CoverageDay,
  type MonthTape,
  type YearTape,
} from './coverage-tape';
import { sentence, yearOf } from './format';
import './coverage-tape.css';

type Coverage = {
  year: number;
  first: string | null;
  last: string | null;
  days: CoverageDay[];
};

/** How long the reels wind after a year is loaded. */
const WIND_MS = 600;
/**
 * Years read at once. The analytics service takes nine calculations at a
 * time, for the whole app, and answers any more "busy"; a long archive has
 * more years than that.
 */
const YEARS_AT_ONCE = 4;
/** Runs at most `limit` of the reads it is given at once, in the order asked. */
function turns(limit: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T,>(read: () => Promise<T>): Promise<T> => {
    // A read that waited is handed its slot by the one that finished.
    if (running < limit) running++;
    else await new Promise<void>((turn) => waiting.push(turn));
    try {
      return await read();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}
const pad = (n: number) => String(n).padStart(2, '0');
const day10 = (value: string | null | undefined) => value?.slice(0, 10) || null;
const monthName = (year: number, month: number) =>
  new Intl.DateTimeFormat(undefined, { month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month, 1)),
  );
const days = (tape: { recorded: number; onTape: number }) =>
  `${number(tape.recorded)} of ${number(tape.onTape)} days`;
const records = (n: number) => (
  <>
    <b>{number(n)}</b> {n === 1 ? 'record' : 'records'}
  </>
);
/** Every year from `last` down to `first`, newest first. */
const span = (first: number, last: number) =>
  Array.from({ length: Math.max(1, last - first + 1) }, (_, i) => last - i);
/**
 * The years an instant can fall in: its UTC year and its local year in
 * `timezone`, the way the server counts days (or the years either side, if
 * the zone can't be read here).
 */
function yearsOf(instant: string | null, timezone: string) {
  const utc = yearOf(instant);
  if (!instant) return [utc];
  try {
    const local = Number(
      new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
      }).format(new Date(instant)),
    );
    if (Number.isInteger(local)) return [utc, local];
  } catch {
    // An unknown zone: ask for the years either side as well.
  }
  return [utc - 1, utc, utc + 1];
}
/**
 * How a year of the tower reads: not yet read (loading or failed), wholly
 * off the tape, on the tape with no records, or recorded.
 */
type Status = 'unread' | 'off' | 'blank' | 'recorded';
const statusOf = (tape: YearTape | null): Status =>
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
}: {
  active: boolean;
  report: DashboardReport;
}) {
  const timezone = report.filters.timezone;
  // The report's first and last are UTC instants; the tape runs between the
  // archive's local days. Ask for every year either could fall in, and for
  // the archive's own years once an answer says them.
  const reportFirst = yearsOf(report.coverage.first, timezone);
  const reportLast = yearsOf(report.coverage.last, timezone);
  const [archive, setArchive] = useState<[number, number] | null>(null);
  const asked = span(
    Math.min(...reportFirst, archive?.[0] ?? Infinity),
    Math.max(...reportLast, archive?.[1] ?? -Infinity),
  );
  const [year, setYear] = useState(() => Math.max(...reportLast));
  const [selectedDay, setSelectedDay] = useState('');
  const [reels, setReels] = useState<Reels>('still');
  // The year the polite line announces: set by the keys and the tower, not
  // by the scrub, which its own value text already says.
  const [told, setTold] = useState<number | null>(null);
  const wind = useRef<ReturnType<typeof setTimeout>>(undefined);
  const root = useRef<HTMLElement>(null);
  const deck = useRef<HTMLDivElement>(null);
  const earlier = useRef<HTMLButtonElement>(null);
  const later = useRef<HTMLButtonElement>(null);
  // A key that disables itself hands focus to the other one, after render.
  const refocus = useRef<HTMLButtonElement | null>(null);
  const monthsId = useId();
  const sourcesId = useId();
  const { reducedMotion } = useMotionPreference();
  useEffect(() => () => clearTimeout(wind.current), []);
  useEffect(() => {
    refocus.current?.focus();
    refocus.current = null;
  });

  const [inTurn] = useState(() => turns(YEARS_AT_ONCE));
  const queries = useQueries({
    queries: asked.map((item) => {
      const params = new URLSearchParams({ timezone, year: String(item) });
      return {
        queryKey: ['explore-coverage', params.toString()],
        queryFn: () =>
          inTurn(() => api<Coverage>('/api/explore/coverage?' + params)),
        enabled: active,
      };
    }),
  });
  const queryOf = (item: number) =>
    queries[asked.indexOf(item)] as (typeof queries)[number] | undefined;
  // Every answer carries the archive's own first and last local days.
  const answered = queries.find((query) => query.data)?.data;
  const first = day10(answered ? answered.first : report.coverage.first);
  const last = day10(answered ? answered.last : report.coverage.last);
  const own: [number, number] | null =
    answered?.first && answered.last
      ? [yearOf(answered.first), yearOf(answered.last)]
      : null;
  if (own && (own[0] !== archive?.[0] || own[1] !== archive?.[1]))
    setArchive(own);
  // The tower holds the archive's own years once known; until then, every
  // year asked (none is drawn before its answer is in).
  const firstYear = own?.[0] ?? asked.at(-1)!;
  const lastYear = own?.[1] ?? asked[0];
  const years = span(firstYear, lastYear);
  const tapes: (YearTape | null)[] = years.map((item) => {
    const data = queryOf(item)?.data;
    return data ? yearTape(item, data.days, first, last) : null;
  });
  // The tower is drawn once every year is read (or failed), so no year shows
  // blank before its answer is in. Once drawn it stays: a year asked again
  // (a retry, a new year after an import) reads as unread meanwhile.
  const settled = years.every((item) => {
    const query = queryOf(item);
    return !!query && (query.data !== undefined || query.isError);
  });
  const [drawn, setDrawn] = useState(false);
  if (active && settled && !drawn) setDrawn(true);
  const ready = active && (drawn || settled);
  const moment = useMoment('coverage-tape', root, { ready });

  const shown = Math.min(lastYear, Math.max(firstYear, year));
  const loaded = queryOf(shown);
  const tape = tapes[lastYear - shown];
  const shownStatus = statusOf(tape);
  /** What a year with no answer says: failed, or still being read. */
  const unread = (item: number) =>
    queryOf(item)?.isError ? "Couldn't read this year" : 'Reading this year…';
  const dayDetails = loaded?.data?.days.find(
    (item) => item.day === selectedDay,
  );
  const deckReels = reducedMotion ? 'still' : reels;
  const winding = deckReels !== 'still';

  const load = (
    next: number,
    { scroll = false, tell = true }: { scroll?: boolean; tell?: boolean } = {},
  ) => {
    if (next !== shown) {
      clearTimeout(wind.current);
      if (!reducedMotion) {
        setReels(next > shown ? 'wind' : 'rewind');
        wind.current = setTimeout(() => setReels('still'), WIND_MS);
      }
      setYear(next);
      setSelectedDay('');
    }
    setTold(tell ? next : null);
    // On a phone the deck sits above the tower: bring it into view, for a
    // pointer only, so a keyboard's focus never stays behind off screen.
    const box = scroll ? deck.current?.getBoundingClientRect() : null;
    if (box && (box.top < 0 || box.top > window.innerHeight * 0.5))
      deck.current?.scrollIntoView?.({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
  };
  const step = (by: -1 | 1) => {
    const next = shown + by;
    load(next);
    if (next <= firstYear) refocus.current = later.current;
    if (next >= lastYear) refocus.current = earlier.current;
  };

  if (!active) return null;
  const sources = report.coverage.sources ?? [];
  // Only the years read count: one still loading or failed says so instead.
  const onTape = tapes.filter((item) => item && item.onTape > 0);
  const recordedYears = onTape.filter((item) => item!.recorded).length;
  const unreadYears = tapes.filter((item) => !item).length;
  const said = (status: Status, item: YearTape | null) =>
    status === 'unread'
      ? unread(shown)
      : status === 'off'
        ? 'not on the tape'
        : status === 'blank'
          ? 'no records'
          : sentence(item!.recorded, 'recorded day');
  return (
    <>
      <QueryFeedback
        query={{
          data: ready ? loaded?.data : undefined,
          error: loaded?.error ?? null,
          isFetching: loaded?.isFetching ?? true,
          isPaused: loaded?.isPaused ?? false,
          refetch: () => loaded?.refetch(),
        }}
        label="Reading your archive…"
        layout="chart"
      />
      <section
        ref={root}
        className="panel explore-panel explore-coverage"
        data-moment={moment.state}
      >
        <header className="explore-panel-heading explore-heading-action cov-head">
          <div>
            <span className="explore-kicker">04 / THE RECORDED DAYS</span>
            <h2>A year, day by day.</h2>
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
                      <span className="cov-plate-name">Archive tape</span>
                      <span className="cov-plate-model">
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
                      ? unread(shown)
                      : shownStatus === 'off'
                        ? 'Not on the tape'
                        : shownStatus === 'blank'
                          ? 'No records this year'
                          : `${sentence(tape!.recorded, 'recorded day')} · ${sentence(tape!.records, 'record')}`
                  }
                  picture={
                    tape && (
                      <span className="cov-photo">
                        {tape.months.map((month) => (
                          <span
                            key={month.month}
                            data-state={monthShare(month)}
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
                  level={tape ? tapeLevel(tape) : 0}
                  reels={deckReels}
                >
                  {/* The meter's reading; the tower says it in words. */}
                  <span className="cov-meter-read" aria-hidden="true">
                    <b>{number(tape?.recorded ?? 0)}</b>
                    {tape?.onTape
                      ? `of ${number(tape.onTape)} days`
                      : 'days on the tape'}
                  </span>
                  <span
                    className="cov-keys"
                    role="group"
                    aria-label="Transport"
                  >
                    <button
                      ref={earlier}
                      type="button"
                      className="cov-key"
                      disabled={shown <= firstYear}
                      onClick={() => step(-1)}
                    >
                      <ChevronsLeft size={18} aria-hidden="true" />
                      Earlier
                    </button>
                    <button
                      ref={later}
                      type="button"
                      className="cov-key"
                      disabled={shown >= lastYear}
                      onClick={() => step(1)}
                    >
                      Later
                      <ChevronsRight size={18} aria-hidden="true" />
                    </button>
                  </span>
                  <Scrub
                    years={years}
                    statuses={tapes.map(statusOf)}
                    shown={shown}
                    valueText={`${shown}: ${said(shownStatus, tape)}`}
                    onPick={(next) => load(next, { tell: false })}
                  />
                </TapeDeck>
              </div>
              {tape && (
                <div className="cov-summary">
                  <span>
                    <strong>{sentence(tape.recorded, 'active day')}</strong> in{' '}
                    {shown}
                  </span>
                  <span>
                    <strong>{sentence(tape.records, 'record')}</strong> retained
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
              {tape && selectedDay && (
                <Selection day={selectedDay} details={dayDetails} />
              )}
              {sources.length > 0 && (
                <div className="cov-sources">
                  <h3 id={sourcesId}>Sources on the tape</h3>
                  <ul aria-labelledby={sourcesId}>
                    {sources.map((source) => (
                      <li key={source.source}>
                        <span className="cov-source-name">{source.source}</span>{' '}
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
                  const each = tapes[i];
                  const status = statusOf(each);
                  const read = status === 'recorded' || status === 'blank';
                  const current = !winding && item === shown;
                  return (
                    <li key={item}>
                      <button
                        type="button"
                        className="cov-year"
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
                              ? unread(item)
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
                                  <span className="cov-count">
                                    {records(each.records)}
                                  </span>
                                )}
                                {!!each?.records && current && ' '}
                                {current && (
                                  <span className="cov-tag">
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
                                {each!.months.map((month) => (
                                  <span
                                    key={month.month}
                                    data-state={monthShare(month)}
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
              {tape && loaded?.data && (
                <section className="cov-loaded" aria-labelledby={monthsId}>
                  <h3 id={monthsId}>In the deck: {shown}, month by month</h3>
                  <ol className="cov-months">
                    {tape.months.map((month) => (
                      <li key={month.month}>
                        <Month
                          year={shown}
                          month={month}
                          days={loaded.data!.days}
                          first={first}
                          last={last}
                          selectedDay={selectedDay}
                          onSelect={setSelectedDay}
                        />
                        {/* Where the deck's own line would be out of view
                            (one column, a short window), the picked day is
                            said under its month instead; CSS shows one. */}
                        {selectedDay.startsWith(
                          `${shown}-${pad(month.month + 1)}-`,
                        ) && (
                          <Selection
                            day={selectedDay}
                            details={dayDetails}
                            near
                          />
                        )}
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </div>
          </div>
        )}
        <p className="sr-only" aria-live="polite">
          {told === shown &&
            ready &&
            `In the deck: ${shown}, ${shownStatus === 'recorded' ? `${days(tape!)} recorded, ${gapWords(tape!)}` : shownStatus === 'unread' ? unread(shown).toLowerCase() : said(shownStatus, tape)}`}
        </p>
      </section>
    </>
  );
}

/** The picked day and its sources, worded as the calendar always has. */
function Selection({
  day,
  details,
  near = false,
}: {
  day: string;
  details: CoverageDay | undefined;
  /** The copy under the day's month, shown where the deck's is not. */
  near?: boolean;
}) {
  return (
    <p
      className={
        near ? 'coverage-selection cov-selection-near' : 'coverage-selection'
      }
    >
      <span className="explore-card-label">SELECTED DAY</span>
      <strong>{day}</strong>:{' '}
      {details
        ? `${sentence(details.total, 'record')} (${Object.entries(
            details.sources,
          )
            .filter(([, count]) => count)
            .map(([source, count]) => `${source} ${count}`)
            .join(', ')})`
        : 'No recorded effective events'}
    </p>
  );
}

/** One month as a tape: its day buttons, then its blank stretches in words. */
function Month({
  year,
  month,
  days: recorded,
  first,
  last,
  selectedDay,
  onSelect,
}: {
  year: number;
  month: MonthTape;
  days: CoverageDay[];
  first: string | null;
  last: string | null;
  selectedDay: string;
  onSelect: (day: string) => void;
}) {
  const totals = new Map(recorded.map((item) => [item.day, item.total]));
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
      side={<span className="cov-count">{records(month.records)}</span>}
    >
      <span className="cov-days">
        <span className="cov-days-grid">
          {Array.from({ length: month.days }, (_, index) => {
            const day = `${prefix}-${pad(index + 1)}`;
            const count = totals.get(day) ?? 0;
            const state = dayState(day, count > 0, first, last);
            return (
              <button
                key={day}
                className={count ? `recorded level-${dayLevel(count)}` : ''}
                aria-pressed={selectedDay === day}
                aria-label={`${day}: ${sentence(count, 'record')}`}
                title={`${day}: ${sentence(count, 'record')}`}
                data-gap={state === 'gap' ? '' : undefined}
                data-off={state === 'off' ? '' : undefined}
                onClick={() => onSelect(day)}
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
}

/**
 * Wind straight to a year; dots mark the years with records, rings the blank
 * ones, and a faint point a year not read (or off the tape).
 */
function Scrub({
  years,
  statuses,
  shown,
  valueText,
  onPick,
}: {
  /** Newest first. */
  years: number[];
  statuses: Status[];
  shown: number;
  valueText: string;
  onPick: (year: number) => void;
}) {
  const id = useId();
  const oldest = years.at(-1)!;
  // Oldest on the left, as the counter runs.
  const oldestFirst = years
    .map((item, i) => ({ item, status: statuses[i] }))
    .reverse();
  return (
    <span className="cov-scrub">
      <label htmlFor={id}>Wind to a year</label>
      <input
        id={id}
        type="range"
        min={0}
        max={years.length - 1}
        step={1}
        value={shown - oldest}
        aria-valuetext={valueText}
        disabled={years.length === 1}
        onChange={(event) => onPick(oldest + Number(event.target.value))}
      />
      <span className="cov-scrub-dots" aria-hidden="true">
        {oldestFirst.map(({ item, status }) => (
          <span key={item} data-state={status} />
        ))}
      </span>
      <span className="cov-scrub-ends" aria-hidden="true">
        <span>{oldest}</span>
        <span>{years[0]}</span>
      </span>
    </span>
  );
}
