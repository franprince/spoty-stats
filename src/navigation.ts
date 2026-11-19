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
type Section = { id: string; label: string; hint: string; icon: LucideIcon };

export const navigation: {
  id: Destination;
  label: string;
  icon: LucideIcon;
  description: string;
  sections: Section[];
}[] = [
  {
    id: 'home',
    label: 'Home',
    icon: House,
    description: 'How your artists change from month to month.',
    sections: [],
  },
  {
    id: 'moments',
    label: 'Moments',
    icon: CalendarClock,
    description: 'Dates and round numbers from your listening.',
    sections: [
      {
        id: 'on-this-day',
        label: 'On this day',
        hint: 'Earlier years, same date',
        icon: CalendarHeart,
      },
      {
        id: 'milestones',
        label: 'Milestones',
        hint: 'Round numbers reached',
        icon: Medal,
      },
    ],
  },
  {
    id: 'favorites',
    label: 'Favorites',
    icon: Trophy,
    description: 'Your top artists, songs and albums, ready to share.',
    sections: [
      {
        id: 'top',
        label: 'Top lists',
        hint: 'Search every ranking',
        icon: Library,
      },
      {
        id: 'on-repeat',
        label: 'On repeat',
        hint: 'Cards and videos',
        icon: PanelsTopLeft,
      },
      {
        id: 'weekly',
        label: 'Weekly favorites',
        hint: 'One card per week',
        icon: ListMusic,
      },
      {
        id: 'spoken',
        label: 'Podcasts & audiobooks',
        hint: 'Ranked by time',
        icon: Podcast,
      },
    ],
  },
  {
    id: 'explore',
    label: 'Explore',
    icon: Compass,
    description: 'Deeper questions about your listening history.',
    sections: [
      {
        id: 'habits',
        label: 'Habits',
        hint: 'Rhythms and patterns',
        icon: Sparkles,
      },
      {
        id: 'compare',
        label: 'Compare eras',
        hint: 'See what changed',
        icon: Layers3,
      },
      {
        id: 'chapters',
        label: 'Life chapters',
        hint: 'Name your moments',
        icon: StickyNote,
      },
      {
        id: 'rediscovery',
        label: 'Rediscovery',
        hint: 'Return to old favorites',
        icon: RotateCcw,
      },
      {
        id: 'journeys',
        label: 'Discovery journeys',
        hint: 'Follow an artist',
        icon: Route,
      },
      {
        id: 'context',
        label: 'Listening context',
        hint: 'Read the details',
        icon: Compass,
      },
      {
        id: 'sessions',
        label: 'Sessions',
        hint: 'Sittings and album runs',
        icon: Headphones,
      },
      {
        id: 'stories',
        label: 'Stories',
        hint: 'Watch it unfold',
        icon: Clapperboard,
      },
    ],
  },
  {
    id: 'data',
    label: 'Your data',
    icon: Database,
    description: 'Your recorded history and the tools that manage it.',
    sections: [
      {
        id: 'activity',
        label: 'Activity',
        hint: 'Every recorded event',
        icon: History,
      },
      {
        id: 'import',
        label: 'Import & backup',
        hint: 'Bring in and export',
        icon: FolderInput,
      },
      {
        id: 'library',
        label: 'Library',
        hint: 'Exclusions and grouping',
        icon: Disc3,
      },
      {
        id: 'connections',
        label: 'Connections & artwork',
        hint: 'Spotify and metadata',
        icon: Plug,
      },
      {
        id: 'access',
        label: 'Access & security',
        hint: 'Passkeys and password',
        icon: KeyRound,
      },
      {
        id: 'coverage',
        label: 'Coverage calendar',
        hint: 'Recorded days',
        icon: CalendarDays,
      },
    ],
  },
];

export const defaultSection: Record<Destination, string> = {
  home: '',
  moments: 'on-this-day',
  favorites: 'top',
  explore: 'compare',
  data: 'activity',
};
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
  if (requested === 'data' && !params.has('section'))
    [tab, section] = ['data', 'import'];
  else if (destination) {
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
