import type { Ranking, SlimCatalogItem } from '../../shared/types';
import type { RankingSort } from '../../shared/rankings';
import { formatMeasuredDuration, hours, listens } from '../../api';
export { listens };

export type ChartKind = 'artists' | 'tracks' | 'albums';

/** One entry of the countdown and its full chart. */
export type ChartRow = {
  item: Ranking;
  /** Its position in the list, which sets the reveal order. */
  index: number;
  /** Its place: ties share the better one. */
  rank: number;
  /** Another entry with the same ranking measure, the one listed first. */
  level?: Ranking;
  /** The nearest entry with a higher ranking measure. */
  above?: Ranking;
  /** The nearest entry with a lower ranking measure. */
  next?: Ranking;
  /** The key that gives its artist one colour everywhere. */
  artistKey: string;
};

export const CHART_LIMIT = 20;

const measureOf = (item: Ranking, sort: RankingSort) =>
  sort === 'measured_time' ? item.measured_ms : item.count;

const measuredGap = (diffMs: number) =>
  diffMs >= 180000 ? `${hours(diffMs)} h` : formatMeasuredDuration(diffMs);

/**
 * The first `limit` entries of a ranking as chart rows. Places and gaps are
 * read against the whole ranking, so an entry level with the 21st is still
 * tied. A song's or album's artist takes the key of the artist ranking entry
 * with the same name, so it shares that artist's colour.
 */
export function chartRows(
  items: readonly Ranking[],
  artists: readonly Ranking[],
  kind: ChartKind,
  limit = CHART_LIMIT,
  sort: RankingSort = 'events',
): ChartRow[] {
  const keys = new Map(artists.map((artist) => [artist.name, artist.key]));
  return items.slice(0, limit).map((item, index) => {
    const value = measureOf(item, sort);
    return {
      item,
      index,
      rank: 1 + items.filter((other) => measureOf(other, sort) > value).length,
      level: items.find(
        (other) => other !== item && measureOf(other, sort) === value,
      ),
      above: items
        .slice(0, index)
        .reverse()
        .find((other) => measureOf(other, sort) > value),
      next: items
        .slice(index + 1)
        .find((other) => measureOf(other, sort) < value),
      artistKey:
        kind === 'artists' ? item.key : (keys.get(item.artist) ?? item.artist),
    };
  });
}

/** How far the entry is from its neighbour: level, ahead, or behind. */
export function gapText(row: ChartRow, sort: RankingSort = 'events'): string {
  if (row.level) return `Level with ${row.level.name}`;
  if (sort === 'measured_time') {
    if (row.rank === 1)
      return row.next
        ? `${measuredGap(row.item.measured_ms - row.next.measured_ms)} ahead of ${row.next.name}`
        : '';
    return row.above
      ? `${measuredGap(row.above.measured_ms - row.item.measured_ms)} behind ${row.above.name}`
      : '';
  }
  if (row.rank === 1)
    return row.next
      ? `${listens(row.item.count - row.next.count)} ahead of ${row.next.name}`
      : '';
  return row.above
    ? `${listens(row.above.count - row.item.count)} behind ${row.above.name}`
    : '';
}

const WIDE = /[⺀-鿿가-힯豈-﫿＀-￯]/u;

/** The callout's type size for a name: wide scripts take about twice the room. */
export function nameSize(name: string): 'xl' | 'l' | 'm' | 's' {
  const length = Array.from(name).length * (WIDE.test(name) ? 1.9 : 1);
  return length <= 9 ? 'xl' : length <= 15 ? 'l' : length <= 26 ? 'm' : 's';
}

/**
 * A ranking entry's picture: its own, or for a song or album its album's,
 * honouring an owner's override that hides it.
 */
export function cover(
  item: Pick<Ranking, 'album_artwork'> & { catalog?: SlimCatalogItem | null },
  kind: ChartKind,
): string | null {
  if (item.catalog?.overrides?.image === null) return null;
  return (
    item.catalog?.image ??
    (kind === 'artists' ? null : item.album_artwork?.image) ??
    null
  );
}
