import {
  ChartNoAxesCombined,
  Library,
  Sparkles,
  PanelsTopLeft,
  Clapperboard,
  Compass,
  History,
  Database,
} from 'lucide-react';

export const navigation = [
  {
    id: 'overview',
    label: 'Overview',
    group: 'Library',
    mobile: true,
    icon: ChartNoAxesCombined,
    description:
      'A clear view of your listening, from the big numbers to the familiar favorites.',
  },
  {
    id: 'rankings',
    label: 'Rankings',
    group: 'Library',
    mobile: true,
    icon: Library,
    description:
      'Your top tracks, artists and albums. Search the rankings or open a name for details.',
  },
  {
    id: 'insights',
    label: 'Insights',
    group: 'Library',
    mobile: false,
    icon: Sparkles,
    description:
      'Understand your habits, listening rhythms and connections between artists.',
  },
  {
    id: 'on-repeat',
    label: 'On repeat',
    group: 'Discover',
    mobile: true,
    icon: PanelsTopLeft,
    description:
      'Collect your top artists, songs and albums, and the favorites from every week.',
  },
  {
    id: 'explore',
    label: 'Explore',
    group: 'Discover',
    mobile: true,
    icon: Compass,
    description:
      'Compare periods, rediscover old favorites and follow an artist through your history.',
  },
  {
    id: 'stories',
    label: 'Listening stories',
    group: 'Discover',
    mobile: false,
    icon: Clapperboard,
    description:
      'Watch your artists, genres and favorites change over time, at your own pace.',
  },
  {
    id: 'activity',
    label: 'Activity',
    group: 'Archive',
    mobile: false,
    icon: History,
    description:
      'Browse and search individual recorded events in your listening history.',
  },
  {
    id: 'data',
    label: 'Your data',
    group: 'Archive',
    mobile: false,
    icon: Database,
    description:
      'Import history, manage your library and keep a portable copy of your records.',
  },
];

export function readLocation() {
  const params = new URLSearchParams(window.location.search);
  const requested = params.get('tab');
  const kind = params.get('kind');
  return {
    tab: navigation.some((item) => item.id === requested)
      ? requested!
      : 'overview',
    rankingKind:
      kind === 'artists' || kind === 'albums'
        ? kind
        : ('tracks' as 'tracks' | 'artists' | 'albums'),
  };
}
