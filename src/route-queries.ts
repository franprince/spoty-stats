import type { QueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { ArchiveData } from './components/archive/types';
import {
  rankingPageQueryOptions,
  type RankingQueryPage,
} from './components/favorites/ranking-query';
import { isValidComparePeriods, type Location } from './navigation';
import type { PasskeyList } from './shared/auth';
import type {
  CompactArchiveCoverage,
  ContextField,
  EraSummary,
  ExploreSessions,
  Journey,
  JourneyChoice,
  RediscoveryItem,
  YearCoverage,
} from './shared/explore';
import type { ContextPlaces, ContextStarts } from './shared/explore-context';
import type { Milestones as MilestonesResult } from './shared/milestones';
import type { OnThisDay as OnThisDayResult } from './shared/on-this-day';
import type { PublicPageState } from './shared/public-page';
import type { SoundtrackBounds } from './shared/soundtrack';
import type { SpokenReport } from './shared/spoken';
import type {
  ActivityHistoryItem,
  OnRepeatResponse,
  WeeklyFavoritesResponse,
} from './shared/types';

const ACTIVITY_PAGE_SIZE = 50;

/**
 * Prefetches the primary React Query data for non-Home routes once the session
 * is authenticated, using the exact same `queryKey`, `viewQuery`, and
 * `AbortSignal` forwarding as the mounted sections.
 */
export function prefetchRouteQuery(
  client: QueryClient,
  {
    location,
    sectionQuery,
    timezone,
    journeySearch,
    journeyContent,
  }: {
    location: Location;
    sectionQuery: string;
    timezone: string;
    journeySearch?: string;
    journeyContent?: 'music';
  },
): void {
  const { tab, section } = location;

  if (tab === 'moments') {
    if (section === 'on-this-day' && !location.day) {
      void client.prefetchQuery({
        queryKey: ['on-this-day', sectionQuery],
        queryFn: async ({ signal }) => {
          const body = await api<OnThisDayResult>(
            '/api/on-this-day?' + sectionQuery,
            { signal },
          );
          if (
            !body ||
            !Array.isArray(body.years) ||
            typeof body.day !== 'string'
          )
            throw new Error('Unexpected response.');
          return body;
        },
      });
    } else if (section === 'milestones') {
      void client.prefetchQuery({
        queryKey: ['milestones', sectionQuery],
        queryFn: async ({ signal }) => {
          const body = await api<MilestonesResult>(
            '/api/milestones?' + sectionQuery,
            { signal },
          );
          if (
            !body ||
            !Array.isArray(body.reached) ||
            !Array.isArray(body.upcoming) ||
            (body.next !== null && !body.next?.listens)
          )
            throw new Error('Unexpected response.');
          return body;
        },
      });
    }
    return;
  }

  if (tab === 'favorites') {
    if (section === 'top') {
      void client.prefetchQuery(
        rankingPageQueryOptions<RankingQueryPage>(
          sectionQuery,
          location.rankingKind,
          location.rankingSort,
          0,
          location.search,
        ),
      );
    } else if (section === 'on-repeat') {
      void client.prefetchQuery({
        queryKey: ['on-repeat', sectionQuery],
        queryFn: ({ signal }) =>
          api<OnRepeatResponse>('/api/on-repeat?' + sectionQuery, { signal }),
      });
    } else if (section === 'weekly') {
      void client.prefetchQuery({
        queryKey: ['weekly-favorites', 'section', sectionQuery],
        queryFn: ({ signal }) =>
          api<WeeklyFavoritesResponse>(
            '/api/weekly-favorites?' + sectionQuery,
            {
              signal,
            },
          ),
      });
    } else if (section === 'spoken') {
      const params = new URLSearchParams(sectionQuery);
      params.delete('content');
      const spokenQuery = params.toString();
      void client.prefetchQuery({
        queryKey: ['spoken', spokenQuery],
        queryFn: ({ signal }) =>
          api<SpokenReport>('/api/spoken?' + spokenQuery, { signal }),
      });
    } else if (section === 'video') {
      void client.prefetchQuery({
        queryKey: ['soundtrack', timezone],
        queryFn: ({ signal }) =>
          api<SoundtrackBounds>(
            '/api/soundtrack?timezone=' + encodeURIComponent(timezone),
            { signal },
          ),
      });
    }
    return;
  }

  if (tab === 'explore') {
    if (section === 'chapters') {
      if (!client.getQueryData(['listening-stories', sectionQuery])) {
        void client.prefetchQuery({
          queryKey: ['listening-stories', sectionQuery, 'eras'],
          queryFn: ({ signal }) =>
            api<unknown>('/api/listening-stories/eras?' + sectionQuery, {
              signal,
            }),
        });
      }
    } else if (section === 'compare') {
      if (isValidComparePeriods(location.compare)) {
        const compareQuery = new URLSearchParams(sectionQuery);
        for (const [key, value] of Object.entries(location.compare)) {
          compareQuery.set(key, value);
        }
        const serialized = compareQuery.toString();
        void client.prefetchQuery({
          queryKey: ['explore-compare', serialized],
          queryFn: ({ signal }) =>
            api<EraSummary>('/api/explore/compare?' + serialized, { signal }),
        });
      }
    } else if (section === 'sessions') {
      void client.prefetchQuery({
        queryKey: ['explore-sessions', sectionQuery],
        queryFn: ({ signal }) =>
          api<ExploreSessions>(
            '/api/explore/sessions?' + new URLSearchParams(sectionQuery),
            { signal },
          ),
      });
    } else if (section === 'context') {
      if (location.contextView === 'starts') {
        void client.prefetchQuery({
          queryKey: ['explore-context', sectionQuery, 'starts'],
          queryFn: ({ signal }) => {
            const params = new URLSearchParams(sectionQuery);
            params.set('view', 'starts');
            return api<ContextStarts>('/api/explore/context?' + params, {
              signal,
            });
          },
        });
      } else if (location.contextView === 'places') {
        void client.prefetchQuery({
          queryKey: ['explore-context', sectionQuery, 'places'],
          queryFn: ({ signal }) => {
            const params = new URLSearchParams(sectionQuery);
            params.set('view', 'places');
            return api<ContextPlaces>('/api/explore/context?' + params, {
              signal,
            });
          },
        });
      } else {
        void client.prefetchQuery({
          queryKey: ['explore-context', sectionQuery],
          queryFn: ({ signal }) =>
            api<{ eligible: number; fields: Record<string, ContextField> }>(
              '/api/explore/context?' + new URLSearchParams(sectionQuery),
              { signal },
            ),
        });
      }
    } else if (section === 'rediscovery') {
      void client.prefetchQuery({
        queryKey: ['explore-rediscovery', sectionQuery],
        queryFn: ({ signal }) =>
          api<{ anchor: string | null; items: RediscoveryItem[] }>(
            '/api/explore/rediscovery?' + new URLSearchParams(sectionQuery),
            { signal },
          ),
      });
    } else if (section === 'journeys') {
      const journeyQuery = new URLSearchParams(sectionQuery);
      if (journeyContent) journeyQuery.set('content', journeyContent);
      if (location.artist) journeyQuery.set('key', location.artist);
      if (journeySearch) journeyQuery.set('search', journeySearch);
      const serialized = journeyQuery.toString();
      void client.prefetchQuery({
        queryKey: ['explore-journeys', serialized],
        queryFn: ({ signal }) =>
          api<{ choices: JourneyChoice[]; journey: Journey | null }>(
            '/api/explore/journeys?' + serialized,
            { signal },
          ),
      });
    }
    // `explore / habits` is queried directly in App via `habitsQuery`,
    // and `explore / stories` is prefetched directly in App.
    return;
  }

  if (tab === 'data') {
    if (section === 'activity') {
      void client.prefetchQuery({
        queryKey: ['activity', sectionQuery, 0, location.search],
        queryFn: ({ signal }) =>
          api<{
            total: number;
            items: ActivityHistoryItem[];
            offset?: number;
          }>(
            `/api/history?${sectionQuery}&offset=0&limit=${ACTIVITY_PAGE_SIZE}&search=${encodeURIComponent(location.search)}`,
            { signal },
          ),
      });
    } else if (section === 'coverage') {
      if (!client.getQueryState(['archive'])) {
        void client.prefetchQuery({
          queryKey: ['archive'],
          queryFn: ({ signal }) => api<ArchiveData>('/api/archive', { signal }),
        });
      }
      const summaryQueryKey = [
        'explore-coverage',
        timezone,
        'compact',
      ] as const;
      const selectedYear = location.coverageYear;
      void client.prefetchQuery({
        queryKey: summaryQueryKey,
        queryFn: async ({ signal }) => {
          const compactParams = new URLSearchParams({ timezone, compact: '1' });
          if (
            !client.getQueryData(summaryQueryKey) &&
            selectedYear !== null &&
            Number.isSafeInteger(selectedYear) &&
            selectedYear >= 1900 &&
            selectedYear <= 2100
          ) {
            compactParams.set('year', String(selectedYear));
          }
          const data = await api<CompactArchiveCoverage>(
            '/api/explore/coverage?' + compactParams,
            { signal },
          );
          if (data && data.year !== null && data.year !== undefined) {
            client.setQueryData<YearCoverage>(
              ['explore-coverage', timezone, data.year],
              {
                year: data.year,
                days: data.days,
                first: data.first,
                last: data.last,
              },
            );
          }
          return data;
        },
      });
    } else if (
      section === 'import' ||
      section === 'library' ||
      section === 'connections'
    ) {
      if (!client.getQueryState(['archive'])) {
        void client.prefetchQuery({
          queryKey: ['archive'],
          queryFn: ({ signal }) => api<ArchiveData>('/api/archive', { signal }),
        });
      }
    } else if (section === 'access') {
      void client.prefetchQuery({
        queryKey: ['passkeys'],
        queryFn: ({ signal }) => api<PasskeyList>('/api/passkeys', { signal }),
      });
      void client.prefetchQuery({
        queryKey: ['public-page'],
        queryFn: ({ signal }) =>
          api<PublicPageState>('/api/public-page', { signal }),
      });
    }
  }
}
