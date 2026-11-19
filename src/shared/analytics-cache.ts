export const ANALYTICS_VERSION = 'analytics-load-v7';
export interface AnalyticsRevision {
  revision: number;
  catalog_revision: number;
  version: string;
  instance: string;
  day: string;
  /** Local days of the first and last recorded event; null in an empty archive. */
  first_day?: string | null;
  last_day?: string | null;
}
export const analyticsQueryNames = [
  'report',
  'activity',
  'entity',
  'chapter-report',
  'explore-compare',
  'explore-rediscovery',
  'explore-coverage',
  'explore-journeys',
  'explore-context',
  'explore-sessions',
  'listening-stories',
  'home-timeline',
  'rankings',
  'on-this-day',
  'milestones',
  'spoken',
  'spoken-episodes',
] as const;
