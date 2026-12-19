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

const KIND_CHOSEN = 0;
const KIND_CONTINUED = 1;
const KIND_SKIPPED = 2;
const KIND_OTHER = 3;

function kindCodeOf(kind: StartKind): number {
  if (kind === 'chosen') return KIND_CHOSEN;
  if (kind === 'continued') return KIND_CONTINUED;
  if (kind === 'skipped') return KIND_SKIPPED;
  return KIND_OTHER;
}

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

function incrementTallyKind(item: Tally, kindCode: number) {
  item.starts++;
  if (kindCode === KIND_CHOSEN) item.chosen++;
  else if (kindCode === KIND_CONTINUED) item.continued++;
  else if (kindCode === KIND_SKIPPED) item.skipped++;
  else item.other++;
}

/** How counted music events started, according to `reason_start` in extended exports. */
export function createContextStarts(analytics: Analytics, index: ContextIndex) {
  const field = fieldAt('reason_start');
  return (filters: Filters): ContextStarts => {
    const data = analytics.exploreData(filters);
    let selection = 0;
    for (let i = 0; i < data.rows.length; i++) {
      if (data.rows[i].content_type === 'music') selection++;
    }
    const split = { chosen: 0, continued: 0, skipped: 0, other: 0 };
    const songs = new Map<string, Tally>();
    const artists = new Map<string, Tally>();
    let eligible = 0;
    let supplied = 0;

    function tallySong(
      key: string,
      row: Observation,
      kindCode: number,
      ordered: boolean,
    ) {
      let item = songs.get(key);
      if (!item) {
        item = {
          key,
          name: row.title,
          artist: row.artist,
          uri: key.startsWith('spotify:track:') ? key : row.uri,
          starts: 0,
          chosen: 0,
          continued: 0,
          skipped: 0,
          other: 0,
          at: row.occurred_at,
          id: row.id,
        };
        songs.set(key, item);
      } else if (
        !ordered &&
        (row.occurred_at < item.at ||
          (row.occurred_at === item.at && row.id < item.id))
      ) {
        item.name = row.title;
        item.artist = row.artist;
        item.uri = key.startsWith('spotify:track:') ? key : row.uri;
        item.at = row.occurred_at;
        item.id = row.id;
      }
      incrementTallyKind(item, kindCode);
    }

    function tallyArtist(
      key: string,
      name: string,
      row: Observation,
      kindCode: number,
      ordered: boolean,
    ) {
      let item = artists.get(key);
      if (!item) {
        item = {
          key,
          name,
          artist: name,
          uri: null,
          starts: 0,
          chosen: 0,
          continued: 0,
          skipped: 0,
          other: 0,
          at: row.occurred_at,
          id: row.id,
        };
        artists.set(key, item);
      } else if (
        !ordered &&
        (row.occurred_at < item.at ||
          (row.occurred_at === item.at && row.id < item.id))
      ) {
        item.name = name;
        item.artist = name;
        item.uri = null;
        item.at = row.occurred_at;
        item.id = row.id;
      }
      incrementTallyKind(item, kindCode);
    }

    const reasonEntries: [string, number][] = [];
    if (selection > 0) {
      const scan = index.prepare(data.statisticalAll);
      if (scan) {
        const reasonDict = scan.dicts[field];
        const reasonCol = scan.columns[field];
        const kindByCode = new Uint8Array(reasonDict.length);
        for (let code = 1; code < reasonDict.length; code++) {
          kindByCode[code] = kindCodeOf(startKind(reasonDict[code]));
        }
        const reasonCounts = new Uint32Array(reasonDict.length);
        const splitCounts = new Uint32Array(4);
        scan.forEachRow(data.rows, (row, slot) => {
          if (row.content_type !== 'music') return;
          eligible++;
          const code = reasonCol[slot];
          if (code === 0) return;
          const kindCode = kindByCode[code];
          supplied++;
          splitCounts[kindCode]++;
          reasonCounts[code]++;
          const song = data.keyForTrack(row);
          tallySong(song, row, kindCode, true);
          const artist = data.resolveArtist(row);
          tallyArtist(artist.key, artist.name, row, kindCode, true);
        });
        split.chosen = splitCounts[KIND_CHOSEN];
        split.continued = splitCounts[KIND_CONTINUED];
        split.skipped = splitCounts[KIND_SKIPPED];
        split.other = splitCounts[KIND_OTHER];
        for (let code = 1; code < reasonDict.length; code++) {
          const count = reasonCounts[code];
          if (count > 0) reasonEntries.push([reasonDict[code], count]);
        }
      } else {
        const reasons = new Map<string, number>();
        index.streamFiltered(data.rows, (row, labels) => {
          if (row.content_type !== 'music') return;
          eligible++;
          const reason = labels[field];
          if (!reason) return;
          const kind = startKind(reason);
          const kindCode = kindCodeOf(kind);
          supplied++;
          split[kind]++;
          reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
          const song = data.keyForTrack(row);
          tallySong(song, row, kindCode, false);
          const artist = data.resolveArtist(row);
          tallyArtist(artist.key, artist.name, row, kindCode, false);
        });
        for (const entry of reasons) reasonEntries.push(entry);
      }
    }

    const ordered = reasonEntries.sort(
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
      eligible,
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
