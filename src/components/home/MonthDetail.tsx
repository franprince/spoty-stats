import { lazy, Suspense, useId, useState } from 'react';
import { ArrowLeft, Download, Play } from 'lucide-react';
import type { HomeMonth } from '../../shared/home-timeline';
import type { StoryMedia } from '../../shared/listening-stories';
import { number } from '../../api';
import { monthName } from './format';
import { LeaderDetail } from './LeaderDetail';
import { leadRun } from './lead-run';
import { monthQuery } from './month-query';
import type { TimelineNames } from './names-types';

// The share card and its PNG exporter load only when the card is asked for.
const MonthCard = lazy(() =>
  import('./MonthCard').then((module) => ({ default: module.MonthCard })),
);

/**
 * The selected month in Home's main view, with what only a month has: its run
 * at the top, its notes, its story and share card, the owner's names for it,
 * and a way back to the selection.
 */
export function MonthDetail({
  month,
  months,
  bounded,
  media,
  query,
  period,
  timezone,
  onPlayStory,
  names,
  onOpenChapters,
  selection,
  onBack,
}: {
  month: HomeMonth;
  /** Every month of the timeline, to count a run at the top. */
  months: HomeMonth[];
  /** The timeline starts later than the archive, so a run may be longer. */
  bounded: boolean;
  media: Record<string, StoryMedia>;
  query: string;
  period: { from: string | null; to: string | null };
  timezone: string;
  onPlayStory: (month: string) => void;
  /** Life chapters and era names, once they have loaded. */
  names?: TimelineNames | null;
  onOpenChapters?: () => void;
  /** The selection's label, for the way back to it. */
  selection: string;
  onBack: () => void;
}) {
  const cardId = useId();
  const [card, setCard] = useState(false);
  const name = monthName(month.month);
  const note = month.partial
    ? 'Partial month: the selection or archive starts or ends inside it.'
    : !month.supported
      ? 'Fewer than 40 listens on 7 days: shares can swing on a few plays.'
      : null;
  const run = leadRun(months, month.month);
  const atLeast = !!run && run.open && bounded;
  return (
    <LeaderDetail
      counts={month}
      name={name}
      noun="month"
      media={media}
      query={monthQuery(query, month.month, period)}
      timezone={timezone}
      figure={
        run && (
          <div>
            <dt>
              {run.months === 1 && !atLeast
                ? 'month at the top'
                : 'months running at the top'}
              {atLeast && ', counted within this selection'}
            </dt>
            <dd>
              {number(run.months)}
              {atLeast && '+'}
            </dd>
          </div>
        )
      }
      aside={
        <>
          {/* One line is held for the month's names, which arrive after the timeline. */}
          <div className="home-month-names">
            {names && (
              <names.Detail
                month={month.month}
                names={names}
                onOpenChapters={onOpenChapters}
              />
            )}
          </div>
          <div id={cardId} className="home-card-slot">
            {card && (
              <Suspense fallback={<p role="status">Preparing the card…</p>}>
                <MonthCard month={month} media={media} timezone={timezone} />
              </Suspense>
            )}
          </div>
        </>
      }
    >
      {note && <p className="home-note">{note}</p>}
      <div className="home-actions">
        <button
          type="button"
          className="primary home-play"
          onClick={() => onPlayStory(month.month)}
        >
          <Play size={14} aria-hidden="true" />
          Play as story
        </button>
        <button
          type="button"
          className="home-play"
          aria-expanded={card}
          aria-controls={cardId}
          onClick={() => setCard((open) => !open)}
        >
          <Download size={14} aria-hidden="true" />
          Save card
        </button>
        <button type="button" className="home-play" onClick={onBack}>
          <ArrowLeft size={14} aria-hidden="true" />
          Back to {selection}
        </button>
      </div>
    </LeaderDetail>
  );
}
