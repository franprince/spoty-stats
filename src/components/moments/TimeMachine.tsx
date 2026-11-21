import {
  Fragment,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from 'react';
import { ChevronsLeft, ChevronsRight, Play, RotateCcw } from 'lucide-react';
import type {
  OnThisDay as OnThisDayResult,
  OnThisDayEntry,
} from '../../shared/on-this-day';
import type { CatalogKind } from '../../shared/types';
import { number } from '../../api';
import { Frame } from '../home/Frame';
import { identityColor } from '../motion/identityColor';
import { useMotionPreference } from '../motion/motion-preference';
import { TapeDeck } from '../motion/TapeDeck';
import { TapeSpine } from '../motion/TapeSpine';
import {
  dayName,
  listens,
  measuredTime,
  monthDayName,
  weekday,
} from './panel-query';
import {
  landingYear,
  REWIND_LEAD_MS,
  stepDelay,
  woundShare,
  yearsAgo,
  type Tape,
} from './time-machine';
import { useWind } from './useWind';
import './time-machine.css';

export type OpenEntry = (
  kind: CatalogKind,
  item: OnThisDayEntry,
  day: string,
) => void;

/** The name that pictures and colours a year: its top artist, else its top song. */
const leadOf = (tape: Tape | undefined) =>
  tape?.record?.artists[0] ?? tape?.record?.songs[0] ?? null;
const names = (tape: Tape) =>
  tape.record?.artists.map((artist) => artist.name).join(' / ') ||
  'no artist names recorded';
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

/**
 * On this day as a time machine: a cassette deck that rewinds year by year to
 * the date in earlier years, and a tower with one tape per year since the
 * history starts, blank where nothing was recorded. The deck is decorative;
 * the tower is the list a screen reader reads, and the card under the deck
 * says in words what is loaded.
 *
 * `playing` is the page's moment: each time it starts, the deck rewinds from
 * today to the oldest year with records. Otherwise the deck rests there. A
 * new day remounts this (the page keys it on the day).
 */
export function TimeMachine({
  data,
  tapes,
  wholeHistory,
  period,
  thisYear,
  playing,
  rewind,
  open,
}: {
  data: OnThisDayResult;
  /** Newest first, never empty. */
  tapes: Tape[];
  wholeHistory: boolean;
  period: string;
  /**
   * Today's year, which the rewind starts from and "years ago" counts from;
   * 29 February is asked for in the next leap year, so not the date's year.
   */
  thisYear: number;
  playing: boolean;
  /** Replay the moment, or undefined when it cannot play. */
  rewind?: () => void;
  open: OpenEntry;
}) {
  const { reducedMotion } = useMotionPreference();
  const date = monthDayName(data.day.slice(5));
  const landing = landingYear(tapes) ?? tapes[0].year;
  const first = tapes.at(-1)!.year;
  const busiest = Math.max(1, ...tapes.map((tape) => tape.record?.events ?? 0));
  const wind = useWind(playing && !reducedMotion ? thisYear : landing);
  // The year a visitor asked for, announced once the tape rests there.
  const [asked, setAsked] = useState<number | null>(null);
  const deck = useRef<HTMLDivElement>(null);
  const earlier = useRef<HTMLButtonElement>(null);
  const later = useRef<HTMLButtonElement>(null);
  // A key that disables itself hands focus to the other one, after render.
  const refocus = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    refocus.current?.focus();
    refocus.current = null;
  });

  const startRewind = useEffectEvent(() =>
    wind.goTo(landing, {
      from: thisYear,
      step: stepDelay(thisYear - landing),
      lead: REWIND_LEAD_MS,
    }),
  );
  useEffect(() => {
    if (playing) startRewind();
  }, [playing]);

  const tapeOf = (year: number) => tapes.find((tape) => tape.year === year);
  const index = Math.max(
    0,
    tapes.findIndex((tape) => tape.year === wind.goal),
  );
  const load = (year: number) => {
    setAsked(year);
    wind.goTo(year);
  };
  // Newest first: Earlier steps down the list, Later up it.
  const step = (by: -1 | 1) => {
    const next = index + by;
    load(tapes[next].year);
    if (next >= tapes.length - 1) refocus.current = later.current;
    if (next <= 0) refocus.current = earlier.current;
  };
  const pick = (year: number) => {
    load(year);
    // On a phone the deck sits above the tower: bring it into view.
    const box = deck.current?.getBoundingClientRect();
    if (box && (box.top < 0 || box.top > window.innerHeight * 0.5))
      deck.current?.scrollIntoView?.({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
  };

  const shown = tapeOf(wind.shown);
  const moving = wind.dir !== 0;
  const lead = leadOf(shown);
  const subtitle = moving
    ? wind.shown >= thisYear
      ? 'Today · rewinding to earlier years'
      : wind.dir < 0
        ? 'Rewinding'
        : 'Winding forward'
    : shown
      ? `${capital(yearsAgo(wind.shown, thisYear))} today · ${
          shown.record ? names(shown) : 'No records on this date'
        }`
      : 'Today';
  // Until the first rewind rests, the card already shows where it stops.
  const settled = tapeOf(wind.settled) ?? tapeOf(landing) ?? tapes[0];
  const recorded = tapes.filter((tape) => tape.record).length;
  const valueText = (tape: Tape) =>
    tape.record
      ? `${tape.year}, ${listens(tape.record.events)}`
      : `${tape.year}, no records`;
  const told =
    asked !== null && !moving && wind.settled === asked ? settled : null;

  return (
    <div className="otd-machine">
      <div className="otd-deck-col">
        <div className="otd-deck" ref={deck}>
          <TapeDeck
            plate={
              <>
                <span className="otd-plate-name">Time machine</span>
                <span className="otd-plate-model">{date}, every year</span>
              </>
            }
            title={String(wind.shown)}
            subtitle={subtitle}
            picture={
              !moving && lead ? (
                <Frame
                  media={
                    data.media[
                      `${shown?.record?.artists[0] ? 'artist' : 'track'}:${lead.key}`
                    ]
                  }
                  name={lead.name}
                  identity={lead.key}
                  width="100px"
                />
              ) : undefined
            }
            color={lead ? identityColor(lead.key) : undefined}
            blank={!!shown && !shown.record}
            counter={String(wind.shown)}
            reels={wind.reels}
            progress={woundShare(wind.shown, first, thisYear)}
            level={(shown?.record?.events ?? 0) / busiest}
          >
            {/* The meter's reading; the tower and the card say it in words. */}
            <span className="otd-meter-read" aria-hidden="true">
              <b>{number(shown?.record?.events ?? 0)}</b>
              {shown?.record ? 'listens that day' : 'no records'}
            </span>
            <span className="otd-keys" role="group" aria-label="Transport">
              <button
                ref={earlier}
                type="button"
                className="otd-key"
                disabled={index >= tapes.length - 1}
                onClick={() => step(1)}
              >
                <ChevronsLeft size={18} aria-hidden="true" />
                Earlier
              </button>
              <button
                ref={later}
                type="button"
                className="otd-key"
                disabled={index <= 0}
                onClick={() => step(-1)}
              >
                Later
                <ChevronsRight size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="otd-key otd-key-rewind"
                onClick={() => {
                  setAsked(null);
                  if (rewind) rewind();
                  else wind.goTo(landing);
                }}
              >
                <RotateCcw size={18} aria-hidden="true" />
                Rewind from today
              </button>
            </span>
            <Scrub
              tapes={tapes}
              index={index}
              valueText={valueText}
              onPick={(i) => load(tapes[i].year)}
            />
          </TapeDeck>
        </div>
        <Loaded tape={settled} data={data} date={date} open={open} />
      </div>
      <div className="otd-tower-col">
        <p className="otd-tower-sum">
          <strong>
            {recorded} of {tapes.length}
          </strong>{' '}
          earlier years have records on {date}. Pick one to load it into the
          deck.
        </p>
        <ol className="otd-tower" aria-label={`Every ${date} since ${first}`}>
          {tapes.map((tape, i) => {
            const current = !moving && tape.year === wind.settled;
            const id = leadOf(tape);
            const record = tape.record;
            return (
              <li key={tape.year}>
                <TapeSpine
                  size="large"
                  title={String(tape.year)}
                  sub={`${weekday(tape.day)}, ${yearsAgo(tape.year, thisYear)}`}
                  color={id ? identityColor(id.key) : undefined}
                  blank={!record}
                  current={current}
                  index={i}
                  level={record ? record.events / busiest : undefined}
                  side={
                    <>
                      {record && (
                        <span className="otd-spine-count">
                          <b>{number(record.events)}</b>{' '}
                          {record.events === 1 ? 'listen' : 'listens'}
                        </span>
                      )}
                      {record && current && ' '}
                      {current && (
                        <span className="otd-spine-tag">
                          <Play aria-hidden="true" />
                          In the deck
                        </span>
                      )}
                    </>
                  }
                >
                  <button
                    type="button"
                    className="otd-spine-load"
                    aria-current={
                      tape.year === wind.settled ? 'true' : undefined
                    }
                    onClick={() => pick(tape.year)}
                  >
                    <span className="sr-only">
                      Load {tape.year} into the deck
                    </span>
                  </button>{' '}
                  {!record ? (
                    <span className="otd-spine-blank">
                      No records on this date.
                    </span>
                  ) : record.artists.length ? (
                    <span className="otd-spine-names">
                      {record.artists.map((artist, k) => (
                        <Fragment key={artist.key}>
                          {k > 0 && (
                            <span
                              className="otd-spine-slash"
                              aria-hidden="true"
                            >
                              {' / '}
                            </span>
                          )}
                          <button
                            type="button"
                            className="name-button"
                            onClick={() => open('artist', artist, tape.day)}
                          >
                            {artist.name}
                          </button>
                        </Fragment>
                      ))}
                    </span>
                  ) : (
                    <span className="otd-spine-blank">
                      No artist names recorded.
                    </span>
                  )}
                </TapeSpine>
              </li>
            );
          })}
        </ol>
        <p className="otd-tower-foot">
          {wholeHistory && data.first_day ? (
            <strong>Your history starts {dayName(data.first_day)}.</strong>
          ) : (
            <strong>Within {period}.</strong>
          )}{' '}
          A blank tape means no records on this date, which isn’t proof that
          nothing was played. The bars compare each day’s listens with the
          busiest one.
        </p>
      </div>
      <p className="sr-only" aria-live="polite">
        {told &&
          `In the deck: ${told.year}, ${weekday(told.day)}, ${yearsAgo(
            told.year,
            thisYear,
          )}: ${told.record ? `${listens(told.record.events)}.` : 'no records on this date.'}`}
      </p>
    </div>
  );
}

/** Wind straight to a year; dots mark the years with records, rings the blank ones. */
function Scrub({
  tapes,
  index,
  valueText,
  onPick,
}: {
  tapes: Tape[];
  index: number;
  valueText: (tape: Tape) => string;
  onPick: (index: number) => void;
}) {
  const id = useId();
  // Oldest on the left, as the counter runs.
  const last = tapes.length - 1;
  const oldestFirst = [...tapes].reverse();
  return (
    <span className="otd-scrub">
      <label className="otd-scrub-label" htmlFor={id}>
        Wind to a year
      </label>
      <input
        id={id}
        className="otd-scrub-range"
        type="range"
        min={0}
        max={last}
        step={1}
        value={last - index}
        aria-valuetext={valueText(tapes[index])}
        disabled={last === 0}
        onChange={(event) => onPick(last - Number(event.target.value))}
      />
      <span className="otd-scrub-dots" aria-hidden="true">
        {oldestFirst.map((tape) => (
          <span key={tape.year} data-blank={tape.record ? undefined : ''} />
        ))}
      </span>
      <span className="otd-scrub-ends" aria-hidden="true">
        <span>{oldestFirst[0].year}</span>
        <span>{tapes[0].year}</span>
      </span>
    </span>
  );
}

/** What is in the deck, in words: the year's figures and its top names. */
function Loaded({
  tape,
  data,
  date,
  open,
}: {
  tape: Tape;
  data: OnThisDayResult;
  date: string;
  open: OpenEntry;
}) {
  const id = useId();
  const year = tape.record;
  const list = (
    kind: 'artist' | 'track',
    title: string,
    items: OnThisDayEntry[],
  ) => (
    <div>
      <h4>{title}</h4>
      <ol>
        {items.map((item) => (
          <li key={item.key}>
            <Frame
              className="otd-art"
              media={data.media[`${kind}:${item.key}`]}
              name={item.name}
              identity={item.key}
            />
            <div>
              <button
                type="button"
                className="name-button"
                onClick={() => open(kind, item, tape.day)}
              >
                {item.name}
              </button>
              {kind === 'track' && (
                <small>{item.artist || 'Unknown artist'}</small>
              )}
            </div>
            <small className="otd-count">{listens(item.events)}</small>
          </li>
        ))}
      </ol>
    </div>
  );
  return (
    <section className="otd-loaded" aria-labelledby={id}>
      <h3 id={id}>In the deck: {tape.year}</h3>
      {year ? (
        <>
          <p className="otd-loaded-line">
            {weekday(tape.day)} · {listens(year.events)} counted ·{' '}
            {measuredTime(year.measured_ms, year.measured_events)}
          </p>
          <div className="otd-lists">
            {year.artists.length ? (
              list('artist', 'Top artists', year.artists)
            ) : (
              <p className="moments-panel-note">No artist names recorded.</p>
            )}
            {!!year.songs.length && list('track', 'Top songs', year.songs)}
          </div>
        </>
      ) : (
        <>
          <p className="otd-loaded-line">
            No records on {date}, {tape.year}.
          </p>
          <p className="moments-panel-note">
            A date without records isn’t proof that nothing was played.
          </p>
        </>
      )}
    </section>
  );
}
