import { useId, useMemo } from 'react';
import type { HomeMonth } from '../../shared/home-timeline';
import { useReadOnly } from '../../read-only';
import { Odometer } from '../motion/Odometer';
import { Waveform, type WaveTag } from '../motion/Waveform';
import { gapFigure, goalWords, type HomeGoal } from './deck-goal';
import { listens, number, monthName, shortMonthName } from './format';
import { monthBars, monthReigns } from './month-wave';
import type { TimelineNames } from './names-types';

/**
 * The timeline inside the deck, as a mirrored waveform: one bar per month in
 * its leader's colour, a band under each run one artist led, a tag over the
 * playhead and, over All history, a flag at the next listens mark. Under it,
 * the selection's counted listens roll in on a clock beside the way to that
 * mark. Choosing a bar puts its month on the deck; the arrow keys browse in
 * place. With `onSelectSpan`, a drag across months (or Shift with the arrow
 * keys, then Enter) picks them as a span in place of browsing.
 */
export function MonthScrubber({
  months,
  selected,
  onSelect,
  onSelectSpan,
  names,
  total,
  since,
  tag,
  goal,
}: {
  months: HomeMonth[];
  selected: string | null;
  onSelect: (month: string, how: 'pointer' | 'keys') => void;
  /** Makes a run of months, first to last, the period. */
  onSelectSpan?: (first: string, last: string) => void;
  /** Life chapters, once they have loaded: they add to the bars' labels. */
  names?: TimelineNames | null;
  /** The selection's counted listens. */
  total: number;
  /** After the total: "counted listens since Nov 3, 2024, over 2 measured hours". */
  since: string;
  /** Over the playhead: the last listen, or the month on the deck. */
  tag: WaveTag;
  /** The next listens mark, over All history only. */
  goal: HomeGoal | null;
}) {
  const headingId = useId();
  const keyId = useId();
  const readOnly = !!useReadOnly();
  const ordered = useMemo(() => months.map((m) => m.month).sort(), [months]);
  const bars = useMemo(() => monthBars(months, names), [months, names]);
  const bands = useMemo(() => monthReigns(months), [months]);
  const events = (first: string, last: string) =>
    months
      .filter((m) => m.month >= first && m.month <= last)
      .reduce((sum, m) => sum + m.events, 0);
  const counted = (first: string, last: string) => listens(events(first, last));
  return (
    <section className="home-scrub" aria-labelledby={headingId}>
      <h3 id={headingId} className="sr-only">
        Who led each month
      </h3>
      <Waveform
        look="mirrored"
        className="home-wave"
        bars={bars}
        bands={bands}
        selected={selected}
        onSelect={onSelect}
        span={
          onSelectSpan && {
            // A span with no listening would be a period with nothing to
            // show, and no deck to come back from.
            onSelect: (first, last) => {
              if (events(first, last) > 0) onSelectSpan(first, last);
            },
            describe: (first, last) => ({
              tag: {
                title: `${shortMonthName(first)} – ${shortMonthName(last)}`,
                text: counted(first, last),
              },
              spoken: `${monthName(first)} to ${monthName(last)}, ${counted(first, last)}. Enter to apply, Escape to cancel.`,
            }),
          }
        }
        tag={tag}
        goal={
          goal?.wave
            ? {
                from: goal.wave.from,
                at: goal.wave.at,
                label: number(goal.threshold),
              }
            : undefined
        }
        label={`Months from ${monthName(ordered[0])} to ${monthName(ordered[ordered.length - 1])}`}
        describedBy={keyId}
      />
      <div className="ui-deck-clock home-clock">
        <p>
          <span className="ui-deck-clock-figure home-clock-figure">
            <Odometer value={number(total)} />
          </span>{' '}
          <span>{since}</span>
        </p>
        {goal && (
          <p className="ui-deck-clock-callout home-clock-goal">
            <span className="ui-deck-clock-figure home-clock-gap">
              {gapFigure(goal)}
            </span>{' '}
            <span>{goalWords(goal, { readOnly })}</span>
          </p>
        )}
      </div>
      <p id={keyId} className="ui-wave-key">
        Each bar is one month, as tall as its counted listens and coloured by
        the artist who led it. Hollow bars are partial months, faded bars had
        few listens, and a gap had none. A band runs under the months one artist
        kept the lead. Choose a month, or use the arrow keys, to put it on the
        deck.
        {onSelectSpan &&
          ' Drag across months, or hold Shift with the arrow keys and press Enter, to make them the period.'}
      </p>
    </section>
  );
}
