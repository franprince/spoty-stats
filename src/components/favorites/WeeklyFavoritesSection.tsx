import { useQuery } from '@tanstack/react-query';
import type { Filters, WeeklyFavoritesResponse } from '../../shared/types';
import { api } from '../../api';
import type { RecordedSpan } from '../filters/period-years';
import { QueryFeedback } from '../QueryFeedback';
import {
  EmptySelectionState,
  filtersFromQuery,
  type FilterRecoveryActions,
} from '../ui';
import { WeeklyFavorites } from '../WeeklyFavorites';

export function WeeklyFavoritesSection({
  query,
  timezone,
  filters,
  archive,
  recovery,
  focusHeading = false,
}: {
  query: string;
  timezone: string;
  filters?: Filters;
  archive?: RecordedSpan;
  recovery?: FilterRecoveryActions;
  /** Focus the heading on arrival, as when opened from Top lists. */
  focusHeading?: boolean;
}) {
  const weekly = useQuery({
    queryKey: ['weekly-favorites', 'section', query],
    queryFn: ({ signal }) =>
      api<WeeklyFavoritesResponse>('/api/weekly-favorites?' + query, {
        signal,
      }),
  });
  const weeks = weekly.data?.weekly;
  return (
    <>
      <QueryFeedback
        query={weekly}
        label="Finding your weekly favorites…"
        layout="cards"
      />
      {weeks &&
        (weeks.length > 0 ? (
          <WeeklyFavorites
            weeks={weeks}
            timezone={timezone}
            focusHeading={focusHeading}
          />
        ) : (
          <EmptySelectionState
            filters={filters ?? filtersFromQuery(query)}
            archive={archive}
            recovery={recovery}
          />
        ))}
    </>
  );
}
