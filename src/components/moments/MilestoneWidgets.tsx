import type { CSSProperties } from 'react';
import {
  MILESTONE_RULES as RULES,
  type Anniversary,
  type Milestones as MilestonesResult,
} from '../../shared/milestones';
import type { StoryMedia } from '../../shared/listening-stories';
import { hours, number } from '../../api';
import { Frame } from '../home/Frame';
import { NameButton, type Open } from './Badge';
import { EQUALIZER_BARS, goalMood, litBars } from './milestone-badges';
import { dayName } from './panel-query';
import './milestone-widgets.css';

type Vars = CSSProperties & Record<`--${string}`, string | number>;

/**
 * A number that rolls into place digit by digit. The rolling digits are drawn
 * by CSS from their values, so the number is read once, from the hidden copy.
 */
export function Odometer({ value }: { value: string }) {
  return (
    <span className="ms-odo">
      <span className="ms-odo-roll" aria-hidden="true">
        {[...value].map((char, i) =>
          /\d/.test(char) ? (
            <span
              key={i}
              className="ms-odo-digit"
              style={{ '--n': Number(char), '--i': i } as Vars}
            />
          ) : (
            <span key={i} className="ms-odo-sep" data-char={char} />
          ),
        )}
      </span>
      <span className="sr-only">{value}</span>
    </span>
  );
}

/** Split-flap tiles that flip in one after another; decorative. */
function Flaps({ text }: { text: string }) {
  return (
    <span className="ms-flaps" aria-hidden="true">
      {[...text].map((char, i) => (
        <span
          key={i}
          className="ms-flap"
          data-char={char}
          style={{ '--i': i } as Vars}
        />
      ))}
    </span>
  );
}

// Fixed, uneven heights and tempos, so the bars look like music, not a chart.
const bars = Array.from({ length: EQUALIZER_BARS }, (_, i) => ({
  height: 30 + Math.round(70 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6))),
  tempo: 380 + ((i * 137) % 420),
}));

/**
 * One Next goal as an equalizer: what is left rolls in like an odometer, and
 * the bars light up to the share of the way already covered and keep
 * dancing, faster within a quarter of the mark.
 */
export function GoalCard({
  kind,
  target,
  left,
  share,
}: {
  kind: 'listens' | 'hours';
  target: number;
  left: string;
  share: number;
}) {
  const done = Math.min(Math.max(share, 0), 1);
  const lit = litBars(done);
  const near = done >= 0.75;
  return (
    <li className={`ms-goal ms-goal-${kind}${near ? ' is-near' : ''}`}>
      <span className="ms-goal-head">
        <span className="ms-goal-target">
          <b>{kind}</b> until {number(target)}
        </span>
        <span className="ms-goal-pct">{Math.floor(done * 100)}%</span>
      </span>
      <span className="ms-goal-left">
        <Odometer value={left} />
        <span className="ms-goal-togo">to go</span>
      </span>
      <span className="ms-eq" aria-hidden="true">
        {bars.map((bar, i) => (
          <span
            key={i}
            className={
              i < lit ? (i === lit - 1 ? 'is-lit is-head' : 'is-lit') : ''
            }
            style={{ '--h': bar.height, '--tempo': bar.tempo } as Vars}
          />
        ))}
      </span>
      <span className="ms-goal-mood">{goalMood(done)}</span>
    </li>
  );
}

const until = (days: number) =>
  days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`;

/** Coming up as an arrivals board: who arrives, and the days left on flaps. */
export function ArrivalBoard({
  items,
  media,
  open,
}: {
  items: Anniversary[];
  media: Record<string, StoryMedia>;
  open: Open;
}) {
  return (
    <div className="ms-board">
      <div className="ms-board-head">
        <span className="ms-board-live" aria-hidden="true" />
        Arrivals
        <span className="ms-board-sub">
          first recorded listens · next {RULES.anniversaryDays} days
        </span>
      </div>
      <ul className="ms-board-rows" aria-label="Coming up">
        {items.map((item) => (
          <li key={item.key} className="ms-board-row">
            <span className="ms-board-pic">
              <Frame
                media={media[`artist:${item.key}`]}
                name={item.name}
                identity={item.key}
                width="44px"
              />
            </span>
            <span className="ms-board-who">
              <NameButton open={open} kind="artist" entity={item} />
              <small>
                {item.years} {item.years === 1 ? 'year' : 'years'} since{' '}
                {dayName(item.first_day)}
              </small>
            </span>
            <span className="ms-board-when">
              {item.days_until === 0 ? (
                <span className="ms-board-today">Today</span>
              ) : (
                <>
                  <Flaps text={String(item.days_until).padStart(2, '0')} />
                  <small aria-hidden="true">
                    {item.days_until === 1 ? 'day' : 'days'}
                  </small>
                  <span className="sr-only">{until(item.days_until)}</span>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const monthYear = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/**
 * The selection's totals as three objects: a counter, the calendar page the
 * count starts on, and a clock of measured time turned into days of music.
 * Decorative: the same facts are read from the sentence beside them.
 */
export function ArchiveWidgets({
  data,
  wholeHistory,
  period,
}: {
  data: MilestonesResult;
  wholeHistory: boolean;
  period: string;
}) {
  const days = data.measured_ms / 86_400_000;
  return (
    <div className="ms-widgets" aria-hidden="true">
      <div className="ms-widget ms-widget-count">
        <span className="ms-widget-label">Counted listens</span>
        <Odometer value={number(data.events)} />
        <span className="ms-widget-note">
          {wholeHistory ? 'recorded so far' : `in ${period}`}
        </span>
      </div>
      {data.first_day && (
        <div className="ms-widget ms-widget-cal">
          <span className="ms-cal-top">{monthYear(data.first_day)}</span>
          <span className="ms-cal-day">{Number(data.first_day.slice(8))}</span>
          <span className="ms-widget-note">
            {wholeHistory ? 'Recording since' : 'Counting from'}
          </span>
        </div>
      )}
      <div className="ms-widget ms-widget-clock">
        <span className="ms-widget-label">Measured time</span>
        {data.measured_events ? (
          <>
            <span className="ms-clock">
              {hours(data.measured_ms)}
              <small>h</small>
            </span>
            <span className="ms-widget-note">
              {days >= 1
                ? `about ${number(Math.round(days))} days of nonstop music`
                : 'less than a day of nonstop music'}
            </span>
          </>
        ) : (
          <span className="ms-widget-note">Not measured yet</span>
        )}
      </div>
    </div>
  );
}
