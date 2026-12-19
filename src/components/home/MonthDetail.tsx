import { Suspense, useId, useState } from 'react';
import { Download, Play } from 'lucide-react';
import type { HomeMonth } from '../../shared/home-timeline';
import type { StoryMedia } from '../../shared/listening-stories';
import { monthName } from './format';
import { LeaderDetail } from './LeaderDetail';
import { monthQuery } from './month-query';
import type { TimelineNames } from './names-types';
import { ErrorBoundary } from '../ui';
import { lazyWithRetry } from '../../lib/lazy-recovery';

// The share card and its PNG exporter load only when the card is asked for.
const MonthCard = lazyWithRetry(
  () => import('./MonthCard').then((module) => ({ default: module.MonthCard })),
  { key: 'home-month-card' },
);

/**
 * Under the deck, with a month on it: what only a month has (its story, its
 * share card and the owner's names for it), then its next leaders and
 * records. The month's figures, note, run and the way back sit on the deck.
 */
export function MonthDetail({
  month,
  media,
  query,
  period,
  timezone,
  onPlayStory,
  names,
  onOpenChapters,
}: {
  month: HomeMonth;
  media: Record<string, StoryMedia>;
  query: string;
  period: { from: string | null; to: string | null };
  timezone: string;
  onPlayStory?: (month: string) => void;
  /** Life chapters and era names, once they have loaded. */
  names?: TimelineNames | null;
  onOpenChapters?: () => void;
}) {
  const cardId = useId();
  const [card, setCard] = useState(false);
  return (
    <>
      <div className="home-actions home-month-actions">
        {onPlayStory && (
          <button
            type="button"
            className="ui-button is-primary home-play"
            onClick={() => onPlayStory(month.month)}
          >
            <Play size={14} aria-hidden="true" />
            Play as story
          </button>
        )}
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
      </div>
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
          <ErrorBoundary tier="widget" name="The share card">
            <Suspense fallback={<p role="status">Preparing the card…</p>}>
              <MonthCard month={month} media={media} timezone={timezone} />
            </Suspense>
          </ErrorBoundary>
        )}
      </div>
      <LeaderDetail
        counts={month}
        name={monthName(month.month)}
        noun="month"
        media={media}
        query={monthQuery(query, month.month, period)}
        timezone={timezone}
      />
    </>
  );
}
