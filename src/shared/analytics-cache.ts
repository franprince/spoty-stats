export const ANALYTICS_VERSION = 'weekly-favorites-v3';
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
] as const;
