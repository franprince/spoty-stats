import type { Filters, Observation } from '../../shared/types';
import type {
  ContextStarts,
  StartEntity,
  StartKind,
  StartLists,
} from '../../shared/explore-context';
import type { Analytics } from './shared';
import { fieldAt, type ContextIndex } from './context-index';

/** Events with a start reason needed before a song or artist is listed. */
export const START_MINIMUM = { songs: 5, artists: 20 } as const;
const LIST = 10;
const REASONS = 50;

const kinds = new Map<string, StartKind>([
  ['clickrow', 'chosen'],
  ['playbtn', 'chosen'],
  ['trackdone', 'continued'],
  ['fwdbtn', 'skipped'],
  ['backbtn', 'skipped'],
]);
/** Exact export values only; anything else, including `unknown`, is Other. */
export const startKind = (reason: string): StartKind =>
  kinds.get(reason) ?? 'other';

type Tally = StartEntity & { at: number; id: string };

function lists(tallies: Map<string, Tally>, minimum: number): StartLists {
  const qualifying = [...tallies.values()]
    .filter((item) => item.starts >= minimum)
    .map((item): StartEntity => ({
      key: item.key,
      name: item.name,
      artist: item.artist,
      uri: item.uri,
      starts: item.starts,
      chosen: item.chosen,
      continued: item.continued,
      skipped: item.skipped,
      other: item.other,
    }));
  return {
    tracked: tallies.size,
    qualifying: qualifying.length,
    chosen: qualifying
      .filter((item) => item.chosen > 0)
      .sort(
        (a, b) =>
          b.chosen - a.chosen ||
          a.starts - b.starts ||
          a.key.localeCompare(b.key),
      )
      .slice(0, LIST),
    // "Mostly" is more than half; equal shares rank the larger sample first.
    continued: qualifying
      .filter((item) => item.continued * 2 > item.starts)
      .sort(
        (a, b) =>
          b.continued * a.starts - a.continued * b.starts ||
          b.continued - a.continued ||
          a.key.localeCompare(b.key),
      )
      .slice(0, LIST),
  };
}

/** How counted music events started, according to `reason_start` in extended exports. */
export function createContextStarts(analytics: Analytics, index: ContextIndex) {
  const field = fieldAt('reason_start');
  return (filters: Filters): ContextStarts => {
    const data = analytics.exploreData(filters);
    const rows = new Map<string, Observation>();
    let selection = 0;
    for (const row of data.rows) {
      if (row.content_type !== 'music') continue;
      selection++;
      if (row.source === 'extended') rows.set(row.id, row);
    }
    const split = { chosen: 0, continued: 0, skipped: 0, other: 0 };
    const reasons = new Map<string, number>();
    const songs = new Map<string, Tally>();
    const artists = new Map<string, Tally>();
    let supplied = 0;
    function tally(
      map: Map<string, Tally>,
      key: string,
      row: Observation,
      kind: StartKind,
      describe: () => Pick<StartEntity, 'name' | 'artist' | 'uri'>,
    ) {
      let item = map.get(key);
      // The index has no order, so the earliest event names the entity.
      const earlier =
        !item ||
        row.occurred_at < item.at ||
        (row.occurred_at === item.at && row.id < item.id);
      if (!item) {
        item = {
          key,
          name: '',
          artist: '',
          uri: null,
          starts: 0,
          chosen: 0,
          continued: 0,
          skipped: 0,
          other: 0,
          at: row.occurred_at,
          id: row.id,
        };
        map.set(key, item);
      }
      if (earlier)
        Object.assign(item, describe(), { at: row.occurred_at, id: row.id });
      item.starts++;
      item[kind]++;
    }
    index.each(data.statisticalAll, (id, labels) => {
      const row = rows.get(id);
      const reason = labels[field];
      if (!row || !reason) return;
      const kind = startKind(reason);
      supplied++;
      split[kind]++;
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
      const song = data.keyForTrack(row);
      tally(songs, song, row, kind, () => ({
        name: row.title,
        artist: row.artist,
        uri: song.startsWith('spotify:track:') ? song : row.uri,
      }));
      const artist = data.resolveArtist(row);
      tally(artists, artist.key, row, kind, () => ({
        name: artist.name,
        artist: artist.name,
        uri: null,
      }));
    });
    const ordered = [...reasons].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    );
    // Classified values are always listed; only rarer Other values are summed.
    let room = REASONS;
    const hidden: [string, number][] = [];
    const shown = ordered.filter((entry) => {
      if (kinds.has(entry[0]) || room-- > 0) return true;
      hidden.push(entry);
      return false;
    });
    return {
      selection,
      eligible: rows.size,
      supplied,
      split,
      reasons: shown.map(([name, count]) => ({
        name,
        kind: startKind(name),
        count,
      })),
      reasons_more: {
        values: hidden.length,
        events: hidden.reduce((sum, [, count]) => sum + count, 0),
      },
      minimum: { ...START_MINIMUM },
      songs: lists(songs, START_MINIMUM.songs),
      artists: lists(artists, START_MINIMUM.artists),
    };
  };
}
