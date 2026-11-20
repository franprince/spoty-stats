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
  const firstYear = yearOf(report.coverage.first);
  const lastYear = Math.max(firstYear, yearOf(report.coverage.last));
  // Newest first, as the tower stacks them.
  const years = Array.from(
    { length: lastYear - firstYear + 1 },
    (_, i) => lastYear - i,
  );
  const [year, setYear] = useState(lastYear);
  const [selectedDay, setSelectedDay] = useState('');
  const [reels, setReels] = useState<Reels>('still');
  const [told, setTold] = useState(false);
  const wind = useRef<ReturnType<typeof setTimeout>>(undefined);
  const root = useRef<HTMLElement>(null);
  const deck = useRef<HTMLDivElement>(null);
  const monthsId = useId();
  const sourcesId = useId();
  const { reducedMotion } = useMotionPreference();
  useEffect(() => () => clearTimeout(wind.current), []);

  const queries = useQueries({
    queries: years.map((item) => {
      const params = new URLSearchParams({
        timezone: report.filters.timezone,
        year: String(item),
      });
      return {
        queryKey: ['explore-coverage', params.toString()],
        queryFn: () => api<Coverage>('/api/explore/coverage?' + params),
        enabled: active,
      };
    }),
  });
  // Every answer carries the archive's own first and last local days.
  const answered = queries.find((query) => query.data)?.data;
  const first = day10(answered ? answered.first : report.coverage.first);
  const last = day10(answered ? answered.last : report.coverage.last);
  const tapes: (YearTape | null)[] = queries.map((query, i) =>
    query.data ? yearTape(years[i], query.data.days, first, last) : null,
  );
  // The tower is drawn once every year is read (or failed), so no year shows
  // blank before its answer is in. Once drawn it stays: a year asked again
  // (a retry, a new year after an import) reads as unread meanwhile.
  const settled = queries.every(
    (query) => query.data !== undefined || query.isError,
  );
  const [drawn, setDrawn] = useState(false);
  if (active && settled && !drawn) setDrawn(true);
  const ready = active && (drawn || settled);
  const moment = useMoment('coverage-tape', root, { ready });

  const shown = Math.min(lastYear, Math.max(firstYear, year));
  const loaded = queries[lastYear - shown];
  const tape = tapes[lastYear - shown];
  /** What a year with no answer says: failed, or still being read. */
  const unread = (index: number) =>
    queries[index].isError ? "Couldn't read this year" : 'Reading this year…';
  const dayDetails = loaded.data?.days.find((item) => item.day === selectedDay);
  const deckReels = reducedMotion ? 'still' : reels;
  const winding = deckReels !== 'still';

  const load = (next: number, fromTower = false) => {
    if (next !== shown) {
      clearTimeout(wind.current);
      if (!reducedMotion) {
        setReels(next > shown ? 'wind' : 'rewind');
        wind.current = setTimeout(() => setReels('still'), WIND_MS);
      }
      setYear(next);
      setSelectedDay('');
      setTold(true);
    }
    // On a phone the deck sits above the tower: bring it into view.
    const box = fromTower ? deck.current?.getBoundingClientRect() : null;
    if (box && (box.top < 0 || box.top > window.innerHeight * 0.5))
      deck.current?.scrollIntoView?.({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
  };

  if (!active) return null;
  const sources = report.coverage.sources ?? [];
  const recordedYears = tapes.filter((item) => item?.recorded).length;
  const said = (item: YearTape | null) =>
    !item
      ? unread(lastYear - shown)
      : item.recorded
        ? sentence(item.recorded, 'recorded day')
        : 'no records';
  return (
    <>
      <QueryFeedback
        query={{
          data: ready ? loaded.data : undefined,
          error: loaded.error,
          isFetching: loaded.isFetching,
          isPaused: loaded.isPaused,
          refetch: loaded.refetch,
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
                    !tape
                      ? unread(lastYear - shown)
                      : tape.recorded
                        ? `${sentence(tape.recorded, 'recorded day')} · ${sentence(tape.records, 'record')}`
                        : 'No records this year'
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
                  blank={!!tape && !tape.recorded}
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
                      type="button"
                      className="cov-key"
                      disabled={shown <= firstYear}
                      onClick={() => load(shown - 1)}
                    >
                      <ChevronsLeft size={18} aria-hidden="true" />
                      Earlier
                    </button>
                    <button
                      type="button"
                      className="cov-key"
                      disabled={shown >= lastYear}
                      onClick={() => load(shown + 1)}
                    >
                      Later
                      <ChevronsRight size={18} aria-hidden="true" />
                    </button>
                  </span>
                  <Scrub
                    years={years}
                    tapes={tapes}
                    shown={shown}
                    valueText={`${shown}: ${said(tape)}`}
                    onPick={load}
                  />
                </TapeDeck>
              </div>
              {tape && loaded.data && (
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
              {loaded.data && selectedDay && (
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
                <strong>
                  {recordedYears} of {years.length}
                </strong>{' '}
                {years.length === 1 ? 'year' : 'years'} on the tape{' '}
                {recordedYears === 1 ? 'has' : 'have'} records. Pick one to load
                it into the deck.
              </p>
              <ol className="cov-tower" aria-label="Every year on the tape">
                {years.map((item, i) => {
                  const each = tapes[i];
                  const current = !winding && item === shown;
                  return (
                    <li key={item}>
                      <button
                        type="button"
                        className="cov-year"
                        aria-pressed={item === shown}
                        onClick={() => load(item, true)}
                      >
                        <TapeSpine
                          size="large"
                          title={String(item)}
                          sub={
                            !each
                              ? unread(i)
                              : each.recorded
                                ? days(each)
                                : 'No records'
                          }
                          color="var(--accent)"
                          blank={!!each && !each.recorded}
                          current={current}
                          index={i}
                          level={each ? tapeLevel(each) : undefined}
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
                          {each && (
                            <>
                              <span className="cov-strip" aria-hidden="true">
                                {each.months.map((month) => (
                                  <span
                                    key={month.month}
                                    data-state={monthShare(month)}
                                  />
                                ))}
                              </span>{' '}
                              <span className="cov-words">
                                {gapWords(each)}
                              </span>
                            </>
                          )}
                        </TapeSpine>
                      </button>
                    </li>
                  );
                })}
              </ol>
              {tape && loaded.data && (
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
          {told &&
            ready &&
            `In the deck: ${shown}, ${tape ? (tape.recorded ? `${days(tape)} recorded, ${gapWords(tape)}` : 'no records') : unread(lastYear - shown).toLowerCase()}`}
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

/** Wind straight to a year; dots mark the years with records, rings the blank ones. */
function Scrub({
  years,
  tapes,
  shown,
  valueText,
  onPick,
}: {
  /** Newest first. */
  years: number[];
  tapes: (YearTape | null)[];
  shown: number;
  valueText: string;
  onPick: (year: number) => void;
}) {
  const id = useId();
  const oldest = years.at(-1)!;
  // Oldest on the left, as the counter runs.
  const oldestFirst = years
    .map((item, i) => ({ item, tape: tapes[i] }))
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
        {oldestFirst.map(({ item, tape }) => (
          <span key={item} data-blank={tape?.recorded ? undefined : ''} />
        ))}
      </span>
      <span className="cov-scrub-ends" aria-hidden="true">
        <span>{oldest}</span>
        <span>{years[0]}</span>
      </span>
    </span>
  );
}
