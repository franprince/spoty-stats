import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import type { DashboardReport } from '../../shared/types';
import { api, number } from '../../api';
import { QueryFeedback } from '../QueryFeedback';
import { useShown } from '../use-shown';
import { FavoriteCard } from '../WeeklyFavorites';
import { favoriteAccents, favoriteWeekLabel } from '../weekly-favorites';

/**
 * The latest week's favorite track as the shareable card from Favorites →
 * Weekly favorites. It reads the same dashboard report as Favorites (shared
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
  // Weeks arrive newest first. The newest complete week makes the card: the
  // week in progress often holds a day or two and a tie of single plays.
  const weeks = report.data?.weekly ?? [];
  const week =
    weeks.find((item) => item.daily.every((day) => day.in_period)) ?? weeks[0];
  // A steady ink per week, from the cards' own four.
  const accent = week
    ? favoriteAccents[
        Math.floor(Date.parse(week.week + 'T12:00:00Z') / 604800000) %
          favoriteAccents.length
      ]
    : favoriteAccents[0];
  return (
    <section
      ref={ref}
      className="home-week"
      aria-labelledby={headingId}
      onFocus={show}
    >
      <div className="home-section-head">
        <h2 id={headingId}>Your week on repeat</h2>
        <p>
          The track you came back to most in your latest full week, ready to
          share.
        </p>
      </div>
      <QueryFeedback query={report} label="Finding your weekly favorite…" />
      <div className="home-week-body">
        {week ? (
          <>
            <FavoriteCard week={week} timezone={timezone} accent={accent} />
            <div className="home-week-text">
              <p className="home-eyebrow">{favoriteWeekLabel(week.week)}</p>
              <p className="home-week-title">{week.title}</p>
              <p className="home-week-artist">
                {week.artist || 'Unknown artist'}
              </p>
              <p className="home-totals">
                {number(week.count)} recorded{' '}
                {week.count === 1 ? 'event' : 'events'} that week
                {week.tied_tracks > 1 &&
                  `, tied with ${week.tied_tracks - 1} other ${
                    week.tied_tracks === 2 ? 'track' : 'tracks'
                  }`}
                .
              </p>
              {week.daily.some((day) => !day.in_period) && (
                <p className="home-note">
                  Partial week: some days fall outside the selected period.
                </p>
              )}
              {onOpenWeekly && (
                <button
                  type="button"
                  className="home-play"
                  onClick={onOpenWeekly}
                >
                  See every week
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              )}
            </div>
          </>
        ) : (
          report.data && (
            <p className="muted">No recorded songs in this selection yet.</p>
          )
        )}
      </div>
    </section>
  );
}
