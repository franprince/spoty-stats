import type {
  CoverageDay,
  YearSummary,
} from '../../../src/components/explore/coverage-tape';
import type { EraSummary } from '../../../src/shared/explore';

export interface ExploreCoveragePayload {
  first: string | null;
  last: string | null;
  year: number | null;
  days: CoverageDay[];
  yearSummaries: YearSummary[];
}

export interface ExploreCompareOverrides extends Omit<
  Partial<EraSummary>,
  'earlier' | 'later' | 'relationship'
> {
  earlier?: Partial<EraSummary['earlier']>;
  later?: Partial<EraSummary['later']>;
  relationship?: Partial<EraSummary['relationship']>;
}

export interface ThreeYearCoverageOverrides extends Partial<ExploreCoveragePayload> {
  latestYear?: Partial<YearSummary>;
}

export const exploreCompare = (
  extra: ExploreCompareOverrides = {},
): EraSummary => {
  const { earlier, later, relationship, ...rest } = extra;
  return {
    from: '2025-01-01',
    to: '2026-06-15',
    events: 10,
    measured_ms: 300000,
    measured_events: 10,
    active_days: 5,
    earlier: {
      from: '2025-01-01',
      to: '2025-12-31',
      events: 4,
      measured_ms: 120000,
      measured_events: 4,
      active_days: 2,
      ...earlier,
    },
    later: {
      from: '2026-01-01',
      to: '2026-06-15',
      events: 6,
      measured_ms: 180000,
      measured_events: 6,
      active_days: 3,
      ...later,
    },
    relationship: {
      earlier_artists: 1,
      later_artists: 1,
      shared_artists: 1,
      new_artists: 0,
      past_artists: 0,
      overlap_percent: 100,
      ...relationship,
    },
    leaders: [],
    ...rest,
  };
};

export const defaultExploreCompare: EraSummary = exploreCompare();

export const singleYearCoverage = (
  extra: Partial<ExploreCoveragePayload> = {},
): ExploreCoveragePayload => ({
  first: '2026-01-01',
  last: '2026-06-15',
  year: 2026,
  days: [{ day: '2026-06-15', total: 2, sources: { extended: 2 } }],
  yearSummaries: [
    {
      year: 2026,
      onTape: 166,
      recorded: 1,
      records: 2,
      monthOnTape: [31, 28, 31, 30, 31, 15, 0, 0, 0, 0, 0, 0],
      monthRecorded: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
      gapCount: 1,
      longestGap: { from: '2026-01-02', to: '2026-06-14', days: 164 },
    },
  ],
  ...extra,
});

export const defaultSingleYearCoverage: ExploreCoveragePayload =
  singleYearCoverage();

export const threeYearCoverage = (
  extra: ThreeYearCoverageOverrides = {},
): ExploreCoveragePayload => {
  const { latestYear, yearSummaries, ...rest } = extra;
  return {
    first: '2024-01-01',
    last: '2026-06-15',
    year: 2026,
    days: [{ day: '2026-06-15', total: 2, sources: { extended: 2 } }],
    yearSummaries: yearSummaries ?? [
      {
        year: 2024,
        onTape: 366,
        recorded: 0,
        records: 0,
        monthOnTape: [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31],
        monthRecorded: Array<number>(12).fill(0),
        gapCount: 1,
        longestGap: { from: '2024-01-02', to: '2024-12-31', days: 365 },
      },
      {
        year: 2025,
        onTape: 365,
        recorded: 0,
        records: 0,
        monthOnTape: [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31],
        monthRecorded: Array<number>(12).fill(0),
        gapCount: 1,
        longestGap: { from: '2025-01-01', to: '2025-12-31', days: 365 },
      },
      {
        year: 2026,
        onTape: 166,
        recorded: 1,
        records: 2,
        monthOnTape: [31, 28, 31, 30, 31, 15, 0, 0, 0, 0, 0, 0],
        monthRecorded: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
        gapCount: 1,
        longestGap: { from: '2026-01-01', to: '2026-06-14', days: 165 },
        ...latestYear,
      },
    ],
    ...rest,
  };
};

export const defaultThreeYearCoverage: ExploreCoveragePayload =
  threeYearCoverage();
