export const ANALYTICS_VERSION = 'analytics-load-v5';
export interface AnalyticsRevision {
  revision: number;
  catalog_revision: number;
  version: string;
  instance: string;
  day: string;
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
  'listening-stories',
  'home-timeline',
  'on-this-day',
  'milestones',
] as const;
