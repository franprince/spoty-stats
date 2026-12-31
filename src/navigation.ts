import {
  CalendarClock,
  CalendarHeart,
  CalendarDays,
  Clapperboard,
  Compass,
  Database,
  Disc3,
  FolderInput,
  Headphones,
  History,
  House,
  KeyRound,
  Layers,
  Film,
  Library,
  Medal,
  ListMusic,
  PanelsTopLeft,
  Plug,
  Podcast,
  Route,
  RotateCcw,
  Sparkles,
  StickyNote,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import { isValidIsoDate, isValidMonthDay } from './shared/calendar';
import type { ComparePeriods } from './shared/explore';
import {
  isRankingKind,
  isRankingSort,
  type RankingKind,
  type RankingSort,
} from './shared/rankings';
import type { SpokenKind } from './shared/spoken';
import { homeMonthParam } from './shared/home-timeline';
import { rollingRanges, type Filters } from './shared/types';
import { defaultFilters } from './home-bootstrap';

export type Destination = 'home' | 'moments' | 'favorites' | 'explore' | 'data';
export type { ComparePeriods, RankingKind, RankingSort, SpokenKind };
export const contextViews = ['details', 'starts', 'places'] as const;
export type ContextView = (typeof contextViews)[number];
const allowedContextViews = new Set<string>(contextViews);
export function isContextView(value: unknown): value is ContextView {
  return typeof value === 'string' && allowedContextViews.has(value);
}
export const spokenKinds = ['podcast', 'audiobook'] as const;
const allowedSpokenKinds = new Set<string>(spokenKinds);
export function isSpokenKind(value: unknown): value is SpokenKind {
  return typeof value === 'string' && allowedSpokenKinds.has(value);
}
export const storyMetrics = ['share', 'events', 'hours'] as const;
export type StoryMetric = (typeof storyMetrics)[number];
const allowedStoryMetrics = new Set<string>(storyMetrics);
export function isStoryMetric(value: unknown): value is StoryMetric {
  return typeof value === 'string' && allowedStoryMetrics.has(value);
}
const YEAR_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export function isValidYearMonth(value: unknown): value is string {
  return typeof value === 'string' && YEAR_MONTH_RE.test(value);
}
export function isValidCoverageYear(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1900 &&
    value <= 2100
  );
}
function parseCoverageYear(raw: string | null): number | null {
  const trimmed = (raw ?? '').trim();
  if (!/^\d{4}$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return isValidCoverageYear(parsed) ? parsed : null;
}
const CHAPTER_RECORD_RE = /^chapter:[^\s]+$/;
const ERA_RECORD_RE = /^era:\d{4}-(0[1-9]|1[0-2])$/;
export function isValidChapterRecordId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (CHAPTER_RECORD_RE.test(value) || ERA_RECORD_RE.test(value))
  );
}
export { isValidIsoDate, isValidMonthDay };
export type UrlFilters = Omit<Filters, 'timezone'>;
export interface Location {
  tab: Destination;
  section: string;
  rankingKind: RankingKind;
  rankingSort: RankingSort;
  spokenKind: SpokenKind;
  month: string;
  search: string;
  artist: string;
  compare: ComparePeriods | null;
  contextView: ContextView;
  day: string;
  coverageYear: number | null;
  coverageDay: string;
  storyMetric: StoryMetric;
  chapter: string;
  filters: UrlFilters;
}
export type FilterCapabilities = {
  period: boolean;
  content: boolean;
  count: boolean;
  timezone: boolean;
};
export const allFilters: FilterCapabilities = {
  period: true,
  content: true,
  count: true,
  timezone: true,
};
export const noFilters: FilterCapabilities = {
  period: false,
  content: false,
  count: false,
  timezone: false,
};
export function hasAnyFilter(filters: FilterCapabilities): boolean {
  return filters.period || filters.content || filters.count || filters.timezone;
}
/** The query params each filter dimension sends. */
const filterParams: Record<keyof FilterCapabilities, readonly string[]> = {
  period: ['range', 'from', 'to', 'anchor'],
  content: ['content'],
  count: ['minimum_ms'],
  timezone: ['timezone'],
};
/**
 * The filter query a view sends: a dimension the header hides there is left
 * out, so a filter the view cannot show never narrows or invalidates it.
 */
export function viewQuery(query: string, filters: FilterCapabilities) {
  const params = new URLSearchParams(query);
  for (const dimension of Object.keys(filterParams) as Array<
    keyof FilterCapabilities
  >)
    if (!filters[dimension])
      for (const key of filterParams[dimension]) params.delete(key);
  return params.toString();
}

type ViewPolicy = {
  filters: FilterCapabilities;
  report: 'none' | 'dashboard';
  allowEmpty: boolean;
  layout: 'dashboard' | 'table' | 'story';
  prefetch?: 'timeline' | 'stories';
  /** Shows the archive coverage banner above the view. */
  coverageBanner: boolean;
  /**
   * Without the report there is no empty selection to detect, so a view that
   * still wants the import onboarding on an empty archive asks for it here.
   */
  emptyArchiveOnboarding?: boolean;
  /** True when the view ignores the header Period filter in favor of its own date pickers. */
  ownDates?: boolean;
  /** Short cue when a period-following view excludes a header filter dimension (e.g. spoken-only). */
  scopeCue?: string;
};

export type ViewFilterScope = {
  kind: 'period' | 'own-dates' | 'full-archive';
  label: string;
  railLabel: string | null;
};

export function viewFilterScope(view: ViewPolicy): ViewFilterScope | null {
  if (view.filters.period) {
    const cue = view.scopeCue ?? null;
    return {
      kind: 'period',
      label: cue ? `Follows header period · ${cue}` : 'Follows header period',
      railLabel: cue,
    };
  }
  if (view.ownDates) {
    return {
      kind: 'own-dates',
      label: 'Own dates',
      railLabel: 'Own dates',
    };
  }
  if (!hasAnyFilter(view.filters) && !view.coverageBanner) {
    return null;
  }
  return {
    kind: 'full-archive',
    label: 'Full archive',
    railLabel: 'Full archive',
  };
}

/**
 * True when a destination's sections diverge in how header filters apply,
 * so rail and banner scope cues add clarity without noise on uniform tabs.
 */
export function destinationHasMixedFilterScopes(
  destination: Pick<(typeof navigation)[number], 'sections'>,
): boolean {
  if (destination.sections.length < 2) return false;
  const scopes = new Set(
    destination.sections.map((section) => {
      const scope = viewFilterScope(section.view);
      return scope ? `${scope.kind}:${scope.railLabel ?? ''}` : 'none';
    }),
  );
  return scopes.size > 1;
}
const independent: ViewPolicy = {
  filters: allFilters,
  report: 'none',
  allowEmpty: true,
  layout: 'dashboard',
  coverageBanner: false,
};
const dashboard: ViewPolicy = {
  ...independent,
  report: 'dashboard',
  allowEmpty: false,
  coverageBanner: true,
};
// Views that left the dashboard report but keep its coverage banner and
// empty-archive onboarding.
const reportFree: ViewPolicy = {
  ...independent,
  coverageBanner: true,
  emptyArchiveOnboarding: true,
};
// Explore tools that read their own endpoints instead of the report, and still
// open on the import onboarding while the archive is empty.
const exploreTool: ViewPolicy = reportFree;
const views = {
  independent,
  dashboard,
  exploreTool,
  settings: { ...independent, filters: noFilters },
  timeline: { ...independent, prefetch: 'timeline' },
  stories: { ...independent, prefetch: 'stories', layout: 'story' },
  topLists: { ...reportFree, layout: 'table' },
  // Soundtrack video manages its own period and always uses music.
  video: { ...reportFree, ownDates: true, filters: noFilters },
  // On repeat reads /api/on-repeat directly instead of /api/report.
  onRepeat: reportFree,
  // Weekly favorites reads /api/weekly-favorites directly instead of /api/report.
  weekly: reportFree,
  // Spoken content ignores the dashboard's Content filter.
  spoken: {
    ...reportFree,
    scopeCue: 'Spoken only',
    filters: { period: true, content: false, count: true, timezone: true },
  },
  // Compare eras uses its own date pickers and follows Content, Count, Timezone.
  compare: {
    ...exploreTool,
    ownDates: true,
    filters: { period: false, content: true, count: true, timezone: true },
  },
  // Rediscovery reads the full music archive in the selected timezone.
  rediscovery: {
    ...exploreTool,
    filters: { period: false, content: false, count: false, timezone: true },
  },
  // Discovery journeys reads full history for the selected content and timezone.
  journeys: {
    ...exploreTool,
    filters: { period: false, content: true, count: false, timezone: true },
  },
  // Coverage calendar shows full years in the selected timezone.
  coverage: {
    ...reportFree,
    filters: { period: false, content: false, count: false, timezone: true },
    layout: 'table',
  },
} satisfies Record<string, ViewPolicy>;
type Section = {
  view: ViewPolicy;
  id: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  group?: string;
};

export const navigation: {
  id: Destination;
  label: string;
  icon: LucideIcon;
  description: string;
  view: ViewPolicy;
  defaultSection?: string;
  sections: Section[];
}[] = [
  {
    id: 'home',
    view: views.timeline,
    label: 'Home',
    icon: House,
    description: 'How your artists change from month to month.',
    sections: [],
  },
  {
    id: 'moments',
    view: views.independent,
    label: 'Moments',
    icon: CalendarClock,
    description: 'Dates and round numbers from your listening.',
    sections: [
      {
        id: 'on-this-day',
        view: views.independent,
        label: 'On this day',
        hint: 'Earlier years, same date',
        icon: CalendarHeart,
      },
      {
        id: 'milestones',
        view: views.independent,
        label: 'Milestones',
        hint: 'Round numbers reached',
        icon: Medal,
      },
    ],
  },
  {
    id: 'favorites',
    view: views.dashboard,
    label: 'Favorites',
    icon: Trophy,
    description: 'Your most played artists, songs and albums.',
    sections: [
      {
        id: 'top',
        view: views.topLists,
        label: 'Top lists',
        hint: 'Search every ranking',
        icon: Library,
      },
      {
        id: 'on-repeat',
        view: views.onRepeat,
        label: 'On repeat',
        hint: 'Cards to share',
        icon: PanelsTopLeft,
      },
      {
        id: 'video',
        view: views.video,
        label: 'Soundtrack video',
        hint: 'An artist race to share',
        icon: Film,
      },
      {
        id: 'weekly',
        view: views.weekly,
        label: 'Weekly favorites',
        hint: 'One card per week',
        icon: ListMusic,
      },
      {
        id: 'spoken',
        view: views.spoken,
        label: 'Podcasts & audiobooks',
        hint: 'Ranked by time',
        icon: Podcast,
      },
    ],
  },
  {
    id: 'explore',
    view: views.dashboard,
    label: 'Explore',
    icon: Compass,
    description: 'Deeper questions about your listening history.',
    defaultSection: 'compare',
    sections: [
      {
        id: 'chapters',
        view: views.exploreTool,
        label: 'Life chapters',
        hint: 'Name your moments',
        icon: StickyNote,
        group: 'Timeline & eras',
      },
      {
        id: 'stories',
        view: views.stories,
        label: 'Stories',
        hint: 'Watch it unfold',
        icon: Clapperboard,
        group: 'Timeline & eras',
      },
      {
        id: 'compare',
        view: views.compare,
        label: 'Compare eras',
        hint: 'See what changed',
        icon: Layers,
        group: 'Timeline & eras',
      },
      {
        id: 'habits',
        view: views.exploreTool,
        label: 'Habits',
        hint: 'Rhythms and patterns',
        icon: Sparkles,
        group: 'Habits & sessions',
      },
      {
        id: 'sessions',
        view: views.exploreTool,
        label: 'Sessions',
        hint: 'Sittings and album runs',
        icon: Headphones,
        group: 'Habits & sessions',
      },
      {
        id: 'context',
        view: views.exploreTool,
        label: 'Listening context',
        hint: 'Read the details',
        icon: Compass,
        group: 'Habits & sessions',
      },
      {
        id: 'rediscovery',
        view: views.rediscovery,
        label: 'Rediscovery',
        hint: 'Return to old favorites',
        icon: RotateCcw,
        group: 'Rediscovery & artists',
      },
      {
        id: 'journeys',
        view: views.journeys,
        label: 'Discovery journeys',
        hint: 'Follow an artist',
        icon: Route,
        group: 'Rediscovery & artists',
      },
    ],
  },
  {
    id: 'data',
    view: views.settings,
    label: 'Your data',
    icon: Database,
    description: 'Your recorded history and the tools that manage it.',
    defaultSection: 'import',
    sections: [
      {
        id: 'import',
        view: views.settings,
        label: 'Import & backup',
        hint: 'Bring in and export',
        icon: FolderInput,
        group: 'Manage & settings',
      },
      {
        id: 'library',
        view: views.settings,
        label: 'Library',
        hint: 'Exclusions and grouping',
        icon: Disc3,
        group: 'Manage & settings',
      },
      {
        id: 'connections',
        view: views.settings,
        label: 'Connections & artwork',
        hint: 'Spotify and metadata',
        icon: Plug,
        group: 'Manage & settings',
      },
      {
        id: 'access',
        view: views.settings,
        label: 'Access & security',
        hint: 'Passkeys and public page',
        icon: KeyRound,
        group: 'Manage & settings',
      },
      {
        id: 'activity',
        view: views.independent,
        label: 'Activity',
        hint: 'Every recorded event',
        icon: History,
        group: 'Inspect archive',
      },
      {
        id: 'coverage',
        view: views.coverage,
        label: 'Coverage calendar',
        hint: 'Recorded days',
        icon: CalendarDays,
        group: 'Inspect archive',
      },
    ],
  },
];

/** A destination's landing page: its explicit defaultSection, or its first registered section. */
export const defaultSection = Object.fromEntries(
  navigation.map((item) => [
    item.id,
    item.defaultSection ?? item.sections[0]?.id ?? '',
  ]),
) as Record<Destination, string>;
const legacy: Record<string, [Destination, string]> = {
  overview: ['home', ''],
  rankings: ['favorites', 'top'],
  'on-repeat': ['favorites', 'on-repeat'],
  insights: ['explore', 'habits'],
  stories: ['explore', 'stories'],
  activity: ['data', 'activity'],
};

const defaultUrlFilters: UrlFilters = (() => {
  const { timezone: _timezone, ...rest } = defaultFilters('UTC');
  void _timezone;
  return rest;
})();
const allowedRanges = new Set<string>(['all', 'custom', ...rollingRanges]);
const allowedAnchors = new Set<string>(['latest', 'today']);
const allowedContent = new Set<string>([
  'all',
  'music',
  'podcast',
  'audiobook',
  'unknown',
]);
const allowedMinimumMs = new Set<number>([0, 30000]);

const isRolling = (range: string | undefined) =>
  (rollingRanges as readonly string[]).includes(range ?? '');

export type InvalidCustomPeriod = {
  from: string;
  to: string;
  inverted: boolean;
};

export type UrlHistoryMode = 'replace' | 'push';

export function readUrlParam(
  name: string,
  options?: { trim?: boolean },
): string {
  if (typeof window === 'undefined') return '';
  const value = new URLSearchParams(window.location.search).get(name) ?? '';
  return options?.trim ? value.trim() : value;
}

export function writeUrlParam(
  name: string,
  value: string,
  mode: UrlHistoryMode = 'replace',
): void {
  if (typeof window === 'undefined') return;
  const normalized = value.trim();
  const params = new URLSearchParams(window.location.search);
  if (mode === 'replace') {
    const current = (params.get(name) ?? '').trim();
    if (normalized === current) return;
  }
  if (normalized) params.set(name, normalized);
  else params.delete(name);
  const nextSearch = params.toString();
  const nextUrl = nextSearch ? '?' + nextSearch : window.location.pathname;
  if (mode === 'push') {
    if (nextUrl !== (window.location.search || window.location.pathname))
      window.history.pushState(null, '', nextUrl);
    return;
  }
  window.history.replaceState(null, '', nextUrl);
}

export function comparePeriodsKey(
  periods: ComparePeriods | null | undefined,
): string {
  return periods
    ? `${periods.earlier_from}|${periods.earlier_to}|${periods.later_from}|${periods.later_to}`
    : '';
}

function setComparePeriodParams(
  params: URLSearchParams,
  periods: ComparePeriods,
): void {
  params.set('earlier_from', periods.earlier_from);
  params.set('earlier_to', periods.earlier_to);
  params.set('later_from', periods.later_from);
  params.set('later_to', periods.later_to);
}

export function isValidComparePeriods(
  periods: Partial<ComparePeriods> | null | undefined,
): periods is ComparePeriods {
  if (!periods) return false;
  const { earlier_from, earlier_to, later_from, later_to } = periods;
  return (
    isValidIsoDate(earlier_from) &&
    isValidIsoDate(earlier_to) &&
    earlier_from <= earlier_to &&
    isValidIsoDate(later_from) &&
    isValidIsoDate(later_to) &&
    later_from <= later_to
  );
}

export function parseComparePeriods(
  params: URLSearchParams,
): ComparePeriods | null {
  const candidate: ComparePeriods = {
    earlier_from: params.get('earlier_from') ?? '',
    earlier_to: params.get('earlier_to') ?? '',
    later_from: params.get('later_from') ?? '',
    later_to: params.get('later_to') ?? '',
  };
  return isValidComparePeriods(candidate) ? candidate : null;
}

export function readUrlCompare(): ComparePeriods | null {
  return typeof window === 'undefined'
    ? null
    : parseComparePeriods(new URLSearchParams(window.location.search));
}

export function writeUrlCompare(
  periods: ComparePeriods,
  mode: UrlHistoryMode = 'replace',
): void {
  if (typeof window === 'undefined' || !isValidComparePeriods(periods)) return;
  const params = new URLSearchParams(window.location.search);
  setComparePeriodParams(params, periods);
  const nextUrl = '?' + params.toString();
  if (nextUrl === window.location.search) return;
  if (mode === 'push') window.history.pushState(null, '', nextUrl);
  else window.history.replaceState(null, '', nextUrl);
}

/**
 * Detects a deep-linked URL whose `range=custom` parameters are missing,
 * malformed, or inverted so the UI can offer actionable recovery controls.
 */
export function parseInvalidCustomPeriod(
  search: string,
): InvalidCustomPeriod | null {
  const params = new URLSearchParams(search);
  if (params.get('range') !== 'custom') return null;
  const rawFrom = params.get('from') ?? '';
  const rawTo = params.get('to') ?? '';
  const fromValid = isValidIsoDate(rawFrom);
  const toValid = isValidIsoDate(rawTo);
  if (fromValid && toValid && rawFrom <= rawTo) return null;
  return {
    from: fromValid ? rawFrom : '',
    to: toValid ? rawTo : '',
    inverted: fromValid && toValid && rawFrom > rawTo,
  };
}

export function parseUrlFilters(params: URLSearchParams): UrlFilters {
  const rawRange = params.get('range');
  let range =
    rawRange && allowedRanges.has(rawRange)
      ? (rawRange as Filters['range'])
      : defaultUrlFilters.range;

  const rawFrom = params.get('from') ?? '';
  const rawTo = params.get('to') ?? '';
  // A link's custom dates must make a whole span, as the server requires;
  // anything less opens All history rather than a failed request.
  const customValid =
    isValidIsoDate(rawFrom) && isValidIsoDate(rawTo) && rawFrom <= rawTo;
  if (range === 'custom' && !customValid) range = defaultUrlFilters.range;
  // Only a rolling window has an end to anchor.
  const rawAnchor = params.get('anchor');
  const anchor =
    isRolling(range) && rawAnchor && allowedAnchors.has(rawAnchor)
      ? (rawAnchor as Filters['anchor'])
      : defaultUrlFilters.anchor;
  const from = range === 'custom' ? rawFrom : defaultUrlFilters.from;
  const to = range === 'custom' ? rawTo : defaultUrlFilters.to;
  const rawContent = params.get('content');
  const content =
    rawContent && allowedContent.has(rawContent)
      ? (rawContent as Filters['content'])
      : defaultUrlFilters.content;
  const rawMin = params.get('minimum_ms');
  const parsedMin =
    rawMin !== null && rawMin !== ''
      ? Number(rawMin)
      : defaultUrlFilters.minimum_ms;
  const minimum_ms = allowedMinimumMs.has(parsedMin)
    ? parsedMin
    : defaultUrlFilters.minimum_ms;
  return { range, anchor, from, to, content, minimum_ms };
}

export function parseLocation(search: string): Location {
  const params = new URLSearchParams(search);
  const requested = params.get('tab') || '';
  const kind = params.get('kind');
  let tab: Destination = 'home',
    section = '';
  const destination = navigation.find((item) => item.id === requested);
  if (destination) {
    tab = destination.id;
    const wanted = params.get('section');
    section = destination.sections.some((s) => s.id === wanted)
      ? wanted!
      : defaultSection[tab];
  } else if (legacy[requested]) [tab, section] = legacy[requested];
  const searchParam =
    (tab === 'data' && section === 'activity') ||
    (tab === 'favorites' && section === 'top')
      ? (params.get('search') ?? '').trim()
      : '';
  const artist =
    tab === 'explore' && section === 'journeys'
      ? (params.get('artist') ?? '').trim()
      : '';
  const compare =
    tab === 'explore' && section === 'compare'
      ? parseComparePeriods(params)
      : null;
  const rawContextView =
    tab === 'explore' && section === 'context'
      ? (params.get('view') ?? '').trim()
      : '';
  const contextView: ContextView = isContextView(rawContextView)
    ? rawContextView
    : 'details';
  const rawDay =
    tab === 'moments' && section === 'on-this-day'
      ? (params.get('day') ?? '').trim()
      : '';
  const day = isValidMonthDay(rawDay) ? rawDay : '';
  const rawSpokenKind =
    tab === 'favorites' && section === 'spoken'
      ? (params.get('kind') ?? '').trim()
      : '';
  const spokenKind: SpokenKind = isSpokenKind(rawSpokenKind)
    ? rawSpokenKind
    : 'podcast';
  const rawCoverageYear =
    tab === 'data' && section === 'coverage'
      ? parseCoverageYear(params.get('year'))
      : null;
  const rawCoverageDay =
    tab === 'data' && section === 'coverage'
      ? (params.get('day') ?? '').trim()
      : '';
  const validCoverageDay = isValidIsoDate(rawCoverageDay) ? rawCoverageDay : '';
  const coverageYear =
    rawCoverageYear ??
    (validCoverageDay ? Number(validCoverageDay.slice(0, 4)) : null);
  const coverageDay =
    validCoverageDay &&
    coverageYear !== null &&
    validCoverageDay.startsWith(`${coverageYear}-`)
      ? validCoverageDay
      : '';
  const rawStoryMetric =
    tab === 'explore' && section === 'stories'
      ? (params.get('metric') ?? '').trim()
      : '';
  const storyMetric: StoryMetric = isStoryMetric(rawStoryMetric)
    ? rawStoryMetric
    : 'share';
  const rawChapter =
    tab === 'explore' && section === 'chapters'
      ? (params.get('chapter') ?? '').trim()
      : '';
  const chapter = isValidChapterRecordId(rawChapter) ? rawChapter : '';
  const rawMonth = params.get('month');
  const month =
    tab === 'explore' && section === 'stories'
      ? isValidYearMonth(rawMonth)
        ? rawMonth
        : ''
      : homeMonthParam(rawMonth);
  const rawRankingSort =
    tab === 'favorites' && section === 'top'
      ? (params.get('sort') ?? '').trim()
      : '';
  const rankingSort: RankingSort = isRankingSort(rawRankingSort)
    ? rawRankingSort
    : 'events';
  return {
    tab,
    section,
    rankingKind: isRankingKind(kind) ? kind : 'tracks',
    rankingSort,
    spokenKind,
    month,
    search: searchParam,
    artist,
    compare,
    contextView,
    day,
    coverageYear,
    coverageDay,
    storyMetric,
    chapter,
    filters: parseUrlFilters(params),
  };
}
export const readLocation = () => parseLocation(window.location.search);

export function locationSearch(
  next: Partial<Omit<Location, 'filters'>> & {
    tab: Destination;
    filters?: Partial<UrlFilters>;
  },
): string {
  const params = new URLSearchParams({ tab: next.tab });
  if (next.section) params.set('section', next.section);
  if (next.tab === 'favorites' && next.section === 'top' && next.rankingKind)
    params.set('kind', next.rankingKind);
  if (
    next.tab === 'favorites' &&
    next.section === 'top' &&
    next.rankingSort &&
    next.rankingSort !== 'events' &&
    isRankingSort(next.rankingSort)
  ) {
    params.set('sort', next.rankingSort);
  }
  if (
    next.tab === 'favorites' &&
    next.section === 'spoken' &&
    next.spokenKind &&
    next.spokenKind !== 'podcast' &&
    isSpokenKind(next.spokenKind)
  ) {
    params.set('kind', next.spokenKind);
  }
  if (next.month) params.set('month', next.month);
  if (
    (next.tab === 'data' && next.section === 'activity') ||
    (next.tab === 'favorites' && next.section === 'top')
  ) {
    const trimmed = next.search?.trim();
    if (trimmed) params.set('search', trimmed);
  }
  if (next.tab === 'explore' && next.section === 'journeys') {
    const trimmed = next.artist?.trim();
    if (trimmed) params.set('artist', trimmed);
  }
  if (
    next.tab === 'explore' &&
    next.section === 'compare' &&
    isValidComparePeriods(next.compare)
  ) {
    setComparePeriodParams(params, next.compare);
  }
  if (
    next.tab === 'explore' &&
    next.section === 'context' &&
    next.contextView &&
    next.contextView !== 'details' &&
    isContextView(next.contextView)
  ) {
    params.set('view', next.contextView);
  }
  if (
    next.tab === 'explore' &&
    next.section === 'stories' &&
    next.storyMetric &&
    next.storyMetric !== 'share' &&
    isStoryMetric(next.storyMetric)
  ) {
    params.set('metric', next.storyMetric);
  }
  if (
    next.tab === 'explore' &&
    next.section === 'chapters' &&
    isValidChapterRecordId(next.chapter)
  ) {
    params.set('chapter', next.chapter);
  }
  if (
    next.tab === 'moments' &&
    next.section === 'on-this-day' &&
    isValidMonthDay(next.day)
  ) {
    params.set('day', next.day);
  }
  if (next.tab === 'data' && next.section === 'coverage') {
    const validYear = isValidCoverageYear(next.coverageYear)
      ? next.coverageYear
      : null;
    const validDay =
      next.coverageDay && isValidIsoDate(next.coverageDay)
        ? next.coverageDay
        : '';
    const resolvedYear =
      validYear ?? (validDay ? Number(validDay.slice(0, 4)) : null);
    if (resolvedYear !== null) params.set('year', String(resolvedYear));
    if (
      validDay &&
      resolvedYear !== null &&
      validDay.startsWith(`${resolvedYear}-`)
    ) {
      params.set('day', validDay);
    }
  }
  const filters = next.filters;
  if (filters) {
    const range =
      filters.range && allowedRanges.has(filters.range)
        ? filters.range
        : defaultUrlFilters.range;
    if (range !== defaultUrlFilters.range) params.set('range', range);
    if (range === 'custom') {
      if (
        filters.from &&
        filters.from !== defaultUrlFilters.from &&
        isValidIsoDate(filters.from)
      )
        params.set('from', filters.from);
      if (
        filters.to &&
        filters.to !== defaultUrlFilters.to &&
        isValidIsoDate(filters.to)
      )
        params.set('to', filters.to);
    }
    if (
      isRolling(range) &&
      filters.anchor &&
      allowedAnchors.has(filters.anchor) &&
      filters.anchor !== defaultUrlFilters.anchor
    )
      params.set('anchor', filters.anchor);
    if (
      filters.content &&
      allowedContent.has(filters.content) &&
      filters.content !== defaultUrlFilters.content
    )
      params.set('content', filters.content);
    if (
      filters.minimum_ms !== undefined &&
      allowedMinimumMs.has(filters.minimum_ms) &&
      filters.minimum_ms !== defaultUrlFilters.minimum_ms
    )
      params.set('minimum_ms', String(filters.minimum_ms));
  }
  return '?' + params.toString();
}

/**
 * True only for an unmodified primary-button click that has not already been
 * handled; modifier-key and non-primary clicks stay with the browser.
 */
export function isPlainLeftClick(
  event: Pick<
    MouseEvent,
    | 'defaultPrevented'
    | 'button'
    | 'metaKey'
    | 'ctrlKey'
    | 'shiftKey'
    | 'altKey'
  >,
): boolean {
  return !(
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}
