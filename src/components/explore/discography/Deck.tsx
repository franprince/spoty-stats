import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { Pause, Play } from 'lucide-react';
import type { StoryMedia } from '../../../shared/listening-stories';
import { number } from '../../../api';
import { Sleeve } from '../../motion/Sleeve';
import { Turntable } from '../../motion/Turntable';
import {
  monthColor,
  monthLong,
  percent,
  plural,
  sidesOf,
  span,
  wholeHours,
} from './copy';
import { EraCover } from './EraCover';
import type { PressedRecord } from './eras';

/**
 * The deck: the record's sleeve leaning on a turntable, the readout under it
 * (the month under the needle, or the record's summary) and the needle's
 * controls. Sleeve and turntable are keyed on the record, so a pulled record
 * flips in and drops (`entered`). The picture is decorative; the readout and
 * the status line say it in words.
 */
export function Deck({
  record,
  color,
  media,
  most,
  pressing,
  entered,
  index,
  running,
  canPlay,
  onPlay,
  onLift,
  status,
  exact,
  children,
}: {
  record: PressedRecord;
  color: string;
  media: Record<string, StoryMedia>;
  most: number;
  pressing: boolean;
  entered: boolean;
  /** The groove under the needle, −1 for none. */
  index: number;
  running: boolean;
  /** False under reduced motion: the record shows finished. */
  canPlay: boolean;
  onPlay: () => void;
  onLift: () => void;
  status: string;
  /** A chapter's exact figures, on its own days, once its report is in. */
  exact?: { events: number; measured_ms: number };
  children?: ReactNode;
}) {
  const count = record.months.length;
  const single = record.format === 'single';
  const month = index >= 0 ? record.months[index] : null;
  const sides = useMemo(() => sidesOf(record), [record]);
  const grooves = useMemo(
    () =>
      record.months.map((m) => ({
        share: m.leader?.share ?? 0,
        color: monthColor(m),
      })),
    [record],
  );
  const coverArt = useMemo(
    () => (
      <EraCover
        record={record}
        color={color}
        media={media}
        most={most}
        pressing={pressing}
      />
    ),
    [record, color, media, most, pressing],
  );
  const turntableLabel = useMemo(
    () => (
      <span className="disco-label">
        <span>{single ? '' : record.cat}</span>
      </span>
    ),
    [single, record.cat],
  );
  const side = month
    ? sides.find((s) => s.tracks.some((t) => t.index === index))
    : undefined;
  const track = side ? side.tracks.findIndex((t) => t.index === index) : -1;
  const guest =
    !!month?.leader &&
    !!record.leader &&
    month.leader.key !== record.leader.key;
  return (
    <div
      className="disco-deck"
      role="region"
      aria-label="Turntable"
      style={{ '--c': color } as CSSProperties}
    >
      <div className="disco-stage">
        <Sleeve
          key={`sleeve:${record.id}`}
          className="disco-sleeve"
          size="48%"
          art={coverArt}
          enter={entered}
        />
        <Turntable
          key={`deck:${record.id}`}
          className="disco-tt"
          size="62%"
          label={turntableLabel}
          grooves={grooves}
          progress={running ? (index + 1) / count : 1}
          playing={running}
          rpm={single ? 45 : 33}
          enter={entered}
        />
      </div>
      <div className="disco-readout">
        {month ? (
          <>
            <p className="disco-readout-big">{monthLong(month.month)}</p>
            <p className="disco-readout-line">
              {month.leader ? (
                <>
                  <b>{month.leader.name}</b> led with{' '}
                  {percent(month.leader.share)} of {number(month.events)}{' '}
                  listens{guest ? ', as a feature' : ''}
                </>
              ) : (
                'No listening this month'
              )}
            </p>
            <p className="disco-readout-track">
              Side {side?.letter}, track {track + 1}. Month {index + 1} of{' '}
              {count}.
            </p>
          </>
        ) : (
          <>
            <p className="disco-readout-big">{plural(count, 'month')}</p>
            <p className="disco-readout-line">
              <b>{number(exact?.events ?? record.events)}</b> listens and{' '}
              <b>{wholeHours(exact?.measured_ms ?? record.measured_ms)}</b>{' '}
              hours, {span(record.first, record.last)}
            </p>
            <p className="disco-readout-track">
              {record.leader
                ? `${record.leader.name} led ${record.led} of them.`
                : 'No listening recorded in these months.'}
            </p>
          </>
        )}
      </div>
      <div className="disco-controls">
        {canPlay &&
          (running ? (
            <button
              type="button"
              className="disco-button is-primary"
              onClick={onLift}
            >
              <Pause size={16} aria-hidden="true" /> Lift the needle
            </button>
          ) : (
            <button
              type="button"
              className="disco-button is-primary"
              onClick={onPlay}
            >
              <Play size={16} aria-hidden="true" /> Play again
            </button>
          ))}
        {children}
      </div>
      <p className="sr-only" role="status">
        {status}
      </p>
    </div>
  );
}
