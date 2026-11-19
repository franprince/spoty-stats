import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import type { DashboardReport } from '../../shared/types';
import { api } from '../../api';
import { QueryFeedback } from '../QueryFeedback';
import { useShown } from '../use-shown';
import { FavoriteCard } from '../WeeklyFavorites';
import { favoriteAccents } from '../weekly-favorites';

/**
 * The latest weeks' favorite tracks as the shareable cards from Favorites →
 * Weekly favorites, side by side on the page grid. It reads the same dashboard report as Favorites (shared
 * cache), and only once the section nears the screen, so Home's first load
 * is unchanged.
 */
export function WeekFavorite({
  query,
  timezone,
  onOpenWeekly,
}: {
  query: string;
  timezone: string;
  onOpenWeekly?: () => void;
}) {
  const headingId = useId();
  const { ref, shown, show } = useShown<HTMLElement>();
  const reportQuery = query + '&insights=0';
  const report = useQuery({
    queryKey: ['report', reportQuery],
    queryFn: ({ signal }) =>
      api<DashboardReport>('/api/report?' + reportQuery, { signal }),
    enabled: shown,
  });
  // Weeks arrive newest first. The week in progress often holds a day or two
  // and a tie of single plays, so full weeks come first when there are any.
  const all = report.data?.weekly ?? [];
  const full = all.filter((item) => item.daily.every((day) => day.in_period));
  const weeks = (full.length ? full : all).slice(0, 3);
  // A steady ink per week, from the cards' own four.
  const accent = (start: string) =>
    favoriteAccents[
      Math.floor(Date.parse(start + 'T12:00:00Z') / 604800000) %
        favoriteAccents.length
    ];
  return (
    <section
      ref={ref}
      className="home-week"
      aria-labelledby={headingId}
      onFocus={show}
    >
      <div className="home-section-head">
        <div className="home-week-head">
          <h2 id={headingId}>Your weeks on repeat</h2>
          <p>
            The track you came back to most in each of your latest full weeks,
            ready to share.
          </p>
        </div>
        {onOpenWeekly && (
          <button type="button" className="home-play" onClick={onOpenWeekly}>
            See every week
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        )}
      </div>
      <QueryFeedback query={report} label="Finding your weekly favorites…" />
      {weeks.length > 0 ? (
        <ol className="home-week-cards" aria-label="Latest weekly favorites">
          {weeks.map((week) => (
            <li key={week.week}>
              <FavoriteCard
                week={week}
                timezone={timezone}
                accent={accent(week.week)}
              />
            </li>
          ))}
        </ol>
      ) : (
        report.data && (
          <p className="muted">No recorded songs in this selection yet.</p>
        )
      )}
    </section>
  );
}
