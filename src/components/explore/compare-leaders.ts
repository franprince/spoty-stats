import type { EraSummary } from '../../shared/explore';

export type Leader = EraSummary['leaders'][number];

export type LeaderFilter =
  'all' | 'rising' | 'falling' | 'shared' | 'new' | 'earlier_only';

export type LeaderSort =
  | 'biggest_shift'
  | 'most_later'
  | 'most_earlier'
  | 'biggest_rise'
  | 'biggest_drop'
  | 'name';

export const LEADER_FILTERS: readonly { id: LeaderFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'rising', label: 'Rising' },
  { id: 'falling', label: 'Falling' },
  { id: 'shared', label: 'Shared' },
  { id: 'new', label: 'New in later' },
  { id: 'earlier_only', label: 'Earlier only' },
];

export const LEADER_SORTS: readonly { id: LeaderSort; label: string }[] = [
  { id: 'biggest_shift', label: 'Biggest shift' },
  { id: 'most_later', label: 'Most plays later' },
  { id: 'most_earlier', label: 'Most plays earlier' },
  { id: 'biggest_rise', label: 'Biggest rise' },
  { id: 'biggest_drop', label: 'Biggest drop' },
  { id: 'name', label: 'A to Z' },
];

export function matchesLeaderFilter(
  leader: Leader,
  filter: LeaderFilter,
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'rising':
      return leader.change > 0;
    case 'falling':
      return leader.change < 0;
    case 'shared':
      return leader.earlier > 0 && leader.later > 0;
    case 'new':
      return leader.earlier === 0 && leader.later > 0;
    case 'earlier_only':
      return leader.earlier > 0 && leader.later === 0;
  }
}

function compareLeaders(a: Leader, b: Leader, sort: LeaderSort): number {
  const tieBreak = () =>
    a.name.localeCompare(b.name) || a.key.localeCompare(b.key);
  switch (sort) {
    case 'biggest_shift':
      return (
        Math.abs(b.change) - Math.abs(a.change) ||
        b.later - a.later ||
        tieBreak()
      );
    case 'most_later':
      return (
        b.later - a.later ||
        Math.abs(b.change) - Math.abs(a.change) ||
        tieBreak()
      );
    case 'most_earlier':
      return (
        b.earlier - a.earlier ||
        Math.abs(b.change) - Math.abs(a.change) ||
        tieBreak()
      );
    case 'biggest_rise':
      return b.change - a.change || b.later - a.later || tieBreak();
    case 'biggest_drop':
      return a.change - b.change || b.earlier - a.earlier || tieBreak();
    case 'name':
      return tieBreak() || Math.abs(b.change) - Math.abs(a.change);
  }
}

export function filterAndSortLeaders(
  leaders: readonly Leader[],
  filter: LeaderFilter,
  sort: LeaderSort,
): Leader[] {
  return leaders
    .filter((item) => matchesLeaderFilter(item, filter))
    .sort((a, b) => compareLeaders(a, b, sort));
}

export function leaderFilterLabel(filter: LeaderFilter): string {
  return LEADER_FILTERS.find((item) => item.id === filter)?.label ?? 'All';
}
