import { useId } from 'react';
import type { HomeMonth } from '../../shared/home-timeline';
import { number } from '../../api';
import { MomentReplay } from '../motion/MomentReplay';
import { Odometer } from '../motion/Odometer';
import type { Moment } from '../motion/useMoment';
import { Waveform } from '../motion/Waveform';
import { monthName } from './format';
import { monthBars, monthReigns } from './month-wave';
import type { TimelineNames } from './names-types';

/**
 * The timeline as a waveform: one bar per month in its leader's colour, a
 * band under each run one artist led, and the selection's counted listens on
 * a clock that rolls in with the page's moment. Choosing a bar opens its
 * month below; the arrow keys browse in place.
 */
export function MonthScrubber({
  months,
  selected,
  onSelect,
  names,
  total,
  since,
  moment,
}: {
  months: HomeMonth[];
  selected: string | null;
  onSelect: (month: string, how: 'pointer' | 'keys') => void;
  /** Life chapters, once they have loaded: they add to the bars' labels. */
  names?: TimelineNames | null;
  /** The selection's counted listens. */
  total: number;
  /** What the total counts, after the figure: "counted listens since …". */
  since: string;
  moment: Moment;
}) {
  const headingId = useId();
  const keyId = useId();
  const ordered = months.map((m) => m.month).sort();
  return (
    <div className="home-scrub">
      <section className="home-wave" aria-labelledby={headingId}>
        <div className="home-section-head">
          <h2 id={headingId}>Who led each month</h2>
          <p id={keyId}>
            Each bar is one month, as tall as its counted listens and coloured
            by the artist who led it. Outlined bars are partial months, faded
            bars had few listens, and a gap had none. A band runs under the
            months one artist kept the lead. Choose a month, or use the arrow
            keys, to see it below.
          </p>
        </div>
        <Waveform
          bars={monthBars(months, names)}
          bands={monthReigns(months)}
          selected={selected}
          onSelect={onSelect}
          label={`Months from ${monthName(ordered[0])} to ${monthName(ordered[ordered.length - 1])}`}
          describedBy={keyId}
        />
      </section>
      <div className="home-clock">
        <p>
          <span className="home-clock-figure">
            <Odometer value={number(total)} />
          </span>{' '}
          <span>{since}</span>
        </p>
        <MomentReplay moment={moment} />
      </div>
    </div>
  );
}
