import { useQuery } from '@tanstack/react-query';
import type { WeeklyFavoritesResponse } from '../../shared/types';
import { api } from '../../api';
import { QueryFeedback } from '../QueryFeedback';
import {
  EmptySelectionState,
  filtersFromQuery,
  type FilteredViewProps,
} from '../ui';
import { WeeklyFavorites } from '../WeeklyFavorites';

export function WeeklyFavoritesSection({
  query,
  timezone,
  filters,
  archive,
  recovery,
  focusHeading = false,
}: FilteredViewProps & {
  timezone: string;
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
