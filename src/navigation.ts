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
  Layers3,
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
import { isRankingKind, type RankingKind } from './shared/rankings';

export type Destination = 'home' | 'moments' | 'favorites' | 'explore' | 'data';
export type { RankingKind };
export interface Location {
  tab: Destination;
  section: string;
  rankingKind: RankingKind;
  month: string;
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
  report: 'none' | 'dashboard' | 'insights';
  allowEmpty: boolean;
  layout: 'dashboard' | 'table' | 'story';
  prefetch?: 'timeline' | 'stories';
  /**
   * Tracks archive coverage for the view: renders the top banner only for
   * actionable states (empty archive or pending review) and places the routine
   * date span summary in the footer.
   */
  coverageBanner: boolean;
  /**
   * Without the report there is no empty selection to detect, so a view that
   * still wants the import onboarding on an empty archive asks for it here.
   */
  emptyArchiveOnboarding?: boolean;
};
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
// Views that left the dashboard report but keep its coverage banner.
const reportFree: ViewPolicy = { ...independent, coverageBanner: true };
// Explore tools that read their own endpoints instead of the report, and still
// open on the import onboarding while the archive is empty.
const exploreTool: ViewPolicy = { ...reportFree, emptyArchiveOnboarding: true };
const views = {
  independent,
  dashboard,
  exploreTool,
  settings: { ...independent, filters: noFilters },
  timeline: { ...independent, prefetch: 'timeline' },
  stories: { ...independent, prefetch: 'stories', layout: 'story' },
  topLists: { ...dashboard, layout: 'table' },
  insights: { ...dashboard, report: 'insights' },
  // Soundtrack video manages its own period and always uses music.
  video: { ...reportFree, filters: noFilters },
  // Spoken content ignores the dashboard's Content filter.
  spoken: {
    ...reportFree,
    filters: { period: true, content: false, count: true, timezone: true },
  },
  // Compare eras uses its own date pickers and follows Content, Count, Timezone.
  compare: {
    ...exploreTool,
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
};

export const navigation: {
  id: Destination;
  label: string;
  icon: LucideIcon;
  description: string;
  view: ViewPolicy;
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
        view: views.dashboard,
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
        view: views.dashboard,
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
    sections: [
      {
        id: 'compare',
        view: views.compare,
        label: 'Compare eras',
        hint: 'See what changed',
        icon: Layers3,
      },
      {
        id: 'habits',
        view: views.insights,
        label: 'Habits',
        hint: 'Rhythms and patterns',
        icon: Sparkles,
      },
      {
        id: 'chapters',
        view: views.exploreTool,
        label: 'Life chapters',
        hint: 'Name your moments',
        icon: StickyNote,
      },
      {
        id: 'rediscovery',
        view: views.rediscovery,
        label: 'Rediscovery',
        hint: 'Return to old favorites',
        icon: RotateCcw,
      },
      {
        id: 'journeys',
        view: views.journeys,
        label: 'Discovery journeys',
        hint: 'Follow an artist',
        icon: Route,
      },
      {
        id: 'context',
        view: views.exploreTool,
        label: 'Listening context',
        hint: 'Read the details',
        icon: Compass,
      },
      {
        id: 'sessions',
        view: views.exploreTool,
        label: 'Sessions',
        hint: 'Sittings and album runs',
        icon: Headphones,
      },
      {
        id: 'stories',
        view: views.stories,
        label: 'Stories',
        hint: 'Watch it unfold',
        icon: Clapperboard,
      },
    ],
  },
  {
    id: 'data',
    view: views.settings,
    label: 'Your data',
    icon: Database,
    description: 'Your recorded history and the tools that manage it.',
    sections: [
      {
        id: 'import',
        view: views.settings,
        label: 'Import & backup',
        hint: 'Bring in and export',
        icon: FolderInput,
      },
      {
        id: 'activity',
        view: views.independent,
        label: 'Activity',
        hint: 'Every recorded event',
        icon: History,
      },
      {
        id: 'library',
        view: views.settings,
        label: 'Library',
        hint: 'Exclusions and grouping',
        icon: Disc3,
      },
      {
        id: 'connections',
        view: views.settings,
        label: 'Connections & artwork',
        hint: 'Spotify and metadata',
        icon: Plug,
      },
      {
        id: 'access',
        view: views.settings,
        label: 'Access & security',
        hint: 'Passkeys and public page',
        icon: KeyRound,
      },
      {
        id: 'coverage',
        view: views.coverage,
        label: 'Coverage calendar',
        hint: 'Recorded days',
        icon: CalendarDays,
      },
    ],
  },
];

/** The first registered section is the destination's landing page. */
export const defaultSection = Object.fromEntries(
  navigation.map((item) => [item.id, item.sections[0]?.id ?? '']),
) as Record<Destination, string>;
const legacy: Record<string, [Destination, string]> = {
  overview: ['home', ''],
  rankings: ['favorites', 'top'],
  'on-repeat': ['favorites', 'on-repeat'],
  insights: ['explore', 'habits'],
  stories: ['explore', 'stories'],
  activity: ['data', 'activity'],
};

export function parseLocation(search: string): Location {
  const params = new URLSearchParams(search);
  const requested = params.get('tab') || '';
  const kind = params.get('kind');
  const month = params.get('month') || '';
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
  return {
    tab,
    section,
    rankingKind: isRankingKind(kind) ? kind : 'tracks',
    month: /^\d{4}-\d{2}$/.test(month) ? month : '',
  };
}
export const readLocation = () => parseLocation(window.location.search);

export function locationSearch(
  next: Partial<Location> & { tab: Destination },
): string {
  const params = new URLSearchParams({ tab: next.tab });
  if (next.section) params.set('section', next.section);
  if (next.tab === 'favorites' && next.section === 'top' && next.rankingKind)
    params.set('kind', next.rankingKind);
  if (next.month) params.set('month', next.month);
  return '?' + params.toString();
}
