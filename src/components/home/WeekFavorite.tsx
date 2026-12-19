import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import type { WeeklyFavoritesResponse } from '../../shared/types';
import { api } from '../../api';
import { QueryFeedback } from '../QueryFeedback';
import { useShown } from '../use-shown';
import { FavoriteCard } from '../FavoriteCard';
import { favoriteAccents } from '../weekly-favorites';

/**
 * The latest weeks' favorite tracks as the shareable cards from Favorites →
 * Weekly favorites, side by side on the page grid. It queries the dedicated
 * weekly favorites endpoint only once the section nears the screen, so Home's
 * first load is unchanged.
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
  const weekly = useQuery({
    queryKey: ['weekly-favorites', query],
    queryFn: ({ signal }) =>
      api<WeeklyFavoritesResponse>(
        '/api/weekly-favorites?' + query + '&limit=3&full_first=1',
        { signal },
      ),
    enabled: shown,
  });
  const weeks = weekly.data?.weekly ?? [];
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
      <QueryFeedback query={weekly} label="Finding your weekly favorites…" />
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
        weekly.data && (
          <p className="ui-muted">No recorded songs in this selection yet.</p>
        )
      )}
    </section>
  );
}
