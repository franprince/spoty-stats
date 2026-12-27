import type { Database } from 'bun:sqlite';
import type { ArchiveCoverage, YearCoverage } from '../shared/explore';
import type { Filters } from '../shared/types';
import type { Analytics } from './explore/shared';
import { compare } from './explore/compare';
import { rediscovery } from './explore/rediscovery';
import { coverage, coverageCompact } from './explore/coverage';
import { createJourneys } from './explore/journeys';
import { createContext } from './explore/context';
import { createContextIndex } from './explore/context-index';
import { createContextStarts } from './explore/context-starts';
import { createContextPlaces } from './explore/context-places';
import { sessions } from './explore/sessions';

export function createExplore(db: Database, analytics: Analytics) {
  // One bounded index serves every Listening context view.
  const contextIndex = createContextIndex(db);
  return {
    journeys: createJourneys(analytics),
    context: createContext(db, analytics, contextIndex),
    contextStarts: createContextStarts(analytics, contextIndex),
    contextPlaces: createContextPlaces(analytics, contextIndex),
    compare: (
      filters: Filters,
      earlierFrom: string,
      earlierTo: string,
      laterFrom: string,
      laterTo: string,
    ) =>
      compare(analytics, filters, earlierFrom, earlierTo, laterFrom, laterTo),
    rediscovery: (filters: Filters) => rediscovery(analytics, filters),
    coverage: ((timezone: string, year?: number) =>
      coverage(analytics, timezone, year)) as {
      (timezone: string, year: number): YearCoverage;
      (timezone: string, year?: undefined): ArchiveCoverage;
      (timezone: string, year?: number): YearCoverage | ArchiveCoverage;
    },
    coverageCompact: (timezone: string, year?: number) =>
      coverageCompact(analytics, timezone, year),
    sessions: (filters: Filters) => sessions(analytics, filters),
  };
}
