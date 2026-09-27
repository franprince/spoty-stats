import type { Database } from 'bun:sqlite';
import type { Filters } from '../shared/types';
import type { Analytics } from './explore/shared';
import { compare } from './explore/compare';
import { rediscovery } from './explore/rediscovery';
import { coverage } from './explore/coverage';
import { journeys } from './explore/journeys';
import { context } from './explore/context';

export function createExplore(db: Database, analytics: Analytics) {
  return {
    compare: (
      filters: Filters,
      earlierFrom: string,
      earlierTo: string,
      laterFrom: string,
      laterTo: string,
    ) =>
      compare(analytics, filters, earlierFrom, earlierTo, laterFrom, laterTo),
    rediscovery: (filters: Filters) => rediscovery(analytics, filters),
    coverage: (timezone: string, year: number) =>
      coverage(analytics, timezone, year),
    journeys: (filters: Filters, key?: string, search = '') =>
      journeys(analytics, filters, key, search),
    context: (filters: Filters) => context(db, analytics, filters),
  };
}
