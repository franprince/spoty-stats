import type { Database } from 'bun:sqlite';
import type { Filters } from '../shared/types';
import type { Analytics } from './explore/shared';
import { compare } from './explore/compare';
import { rediscovery } from './explore/rediscovery';
import { coverage } from './explore/coverage';
import { createJourneys } from './explore/journeys';
import { createContext } from './explore/context';
import { sessions } from './explore/sessions';

export function createExplore(db: Database, analytics: Analytics) {
  return {
    journeys: createJourneys(analytics),
    context: createContext(db, analytics),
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
    sessions: (filters: Filters) => sessions(analytics, filters),
  };
}
