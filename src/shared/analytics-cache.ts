import { rollingRanges } from './types';

export const ANALYTICS_VERSION = 'analytics-load-v7';
export interface AnalyticsRevision {
  revision: number;
  catalog_revision: number;
  stories_revision?: number;
  version: string;
  instance: string;
  day: string;
  /** Local days of the first and last recorded event; null in an empty archive. */
  first_day?: string | null;
  last_day?: string | null;
  /** UTC ISO timestamps of the first and last effective event; null in an empty archive. */
  first?: string | null;
  last?: string | null;
  /** Counts of ambiguous reconciliation and rejected import records. */
  review?: number;
  rejected?: number;
}
type Policy = {
  paths: readonly string[];
  catalog: boolean;
  stories?: boolean | readonly string[];
  clock?: 'today' | 'anniversaries' | 'ignore-period';
};
export type PathPolicy = Omit<Policy, 'stories'> & { stories: boolean };
// Story favorites share their parent key, including invalidation.
const policies = {
  report: { paths: ['/api/report'], catalog: true },
  'chapter-report': { paths: ['/api/chapter-summary'], catalog: true },
  activity: { paths: ['/api/history'], catalog: true },
  entity: { paths: ['/api/entity'], catalog: true, clock: 'today' },
  'explore-compare': {
    paths: ['/api/explore/compare'],
    catalog: true,
    clock: 'ignore-period',
  },
  'explore-rediscovery': {
    paths: ['/api/explore/rediscovery'],
    catalog: true,
    clock: 'ignore-period',
  },
  'explore-coverage': {
    paths: ['/api/explore/coverage'],
    catalog: false,
    clock: 'ignore-period',
  },
  'explore-journeys': {
    paths: ['/api/explore/journeys'],
    catalog: true,
    clock: 'ignore-period',
  },
  'explore-context': { paths: ['/api/explore/context'], catalog: false },
  'explore-habits': { paths: ['/api/explore/habits'], catalog: false },
  'explore-daily-trend': {
    paths: ['/api/explore/daily-trend'],
    catalog: false,
  },
  'explore-sessions': { paths: ['/api/explore/sessions'], catalog: true },
  'listening-stories': {
    paths: [
      '/api/listening-stories',
      '/api/listening-stories/eras',
      '/api/listening-stories/origins',
      '/api/listening-stories/genre-artists',
      '/api/listening-stories/favorites',
      // The origin editor's archive-wide artist search.
      '/api/artist-origins/artists',
    ],
    catalog: true,
    stories: [
      '/api/listening-stories',
      '/api/listening-stories/eras',
      '/api/listening-stories/origins',
      '/api/artist-origins/artists',
    ],
  },
  'home-timeline': { paths: ['/api/home-timeline'], catalog: true },
  'on-repeat': { paths: ['/api/on-repeat'], catalog: true },
  'weekly-favorites': { paths: ['/api/weekly-favorites'], catalog: true },
  rankings: { paths: ['/api/rankings'], catalog: true },
  search: { paths: ['/api/search'], catalog: true },
  'on-this-day': { paths: ['/api/on-this-day'], catalog: true, clock: 'today' },
  milestones: {
    paths: ['/api/milestones'],
    catalog: true,
    clock: 'anniversaries',
  },
  spoken: { paths: ['/api/spoken'], catalog: false },
  'spoken-episodes': { paths: ['/api/spoken/episodes'], catalog: false },
  soundtrack: {
    paths: ['/api/soundtrack'],
    catalog: false,
    clock: 'ignore-period',
  },
  'soundtrack-choices': {
    paths: ['/api/soundtrack/choices'],
    catalog: true,
    clock: 'ignore-period',
  },
  'track-groups': {
    paths: ['/api/track-groups'],
    catalog: true,
    clock: 'ignore-period',
  },
  'artist-entries': {
    paths: ['/api/artists'],
    catalog: false,
    clock: 'ignore-period',
  },
  'archive-coverage': {
    paths: ['/api/archive/coverage'],
    catalog: false,
    clock: 'ignore-period',
  },
} as const satisfies Record<string, Policy>;
type Name = keyof typeof policies;
export type CalculationKind = (typeof policies)[Name]['paths'][number];
export const analyticsQueryNames = Object.keys(policies) as Name[];
const byPath = new Map<CalculationKind, PathPolicy>();
for (const policy of Object.values(policies) as Policy[])
  for (const path of policy.paths as readonly CalculationKind[]) {
    const stories = Array.isArray(policy.stories)
      ? policy.stories.includes(path)
      : Boolean(policy.stories);
    byPath.set(path, { ...policy, stories });
  }
export const analyticalPaths = [...byPath.keys()];
export function pathPolicy(path: CalculationKind) {
  return byPath.get(path)!;
}
export function queryPolicy(name: unknown): Policy | undefined {
  return typeof name === 'string' && Object.hasOwn(policies, name)
    ? policies[name as Name]
    : undefined;
}
export function dependsOnDay(policy: Policy, params: URLSearchParams) {
  if (policy.clock === 'ignore-period') return false;
  if (
    policy.clock === 'anniversaries' ||
    (policy.clock === 'today' && !params.has('day'))
  )
    return true;
  return (rollingRanges as readonly string[]).includes(
    params.get('range') ?? '',
  );
}
