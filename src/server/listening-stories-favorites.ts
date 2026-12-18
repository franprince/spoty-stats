import type {
  FavoriteTimeline,
  FavoriteWindow,
  FavoriteMoment,
  FavoriteRank,
} from '../shared/listening-stories';
import {
  FAVORITE_WINDOW_DAYS,
  favoriteKinds,
  favoriteMetrics,
  shiftDay as shift,
  type FavoriteKind,
  type FavoriteMetric,
} from '../shared/listening-stories-favorites';
export interface StoryEvent {
  day: string;
  artist_key: string;
  artist_name: string;
  track_key: string;
  track_name: string;
  ms: number;
  measured: boolean;
}
const TOP_RANKS = 12;
const MAX_LEADERS = 50;

interface PopulationEntry {
  id: number;
  key: string;
  name: string;
  events: number;
  ms: number;
}

function popcount32(x: number): number {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function frontierPush(
  frontier: number[],
  hIdx: number,
  heap: Int32Array,
  entries: PopulationEntry[],
  hours: boolean,
  tieRanks: Int32Array | null,
) {
  let i = frontier.length;
  frontier.push(hIdx);
  const id = heap[hIdx];
  const score = hours ? entries[id].ms : entries[id].events;
  const rank = tieRanks ? tieRanks[id] : 0;
  while (i > 0) {
    const p = (i - 1) >>> 1;
    const pHIdx = frontier[p];
    const pId = heap[pHIdx];
    const pScore = hours ? entries[pId].ms : entries[pId].events;
    if (
      pScore > score ||
      (pScore === score && (!tieRanks || tieRanks[pId] < rank))
    ) {
      break;
    }
    frontier[i] = pHIdx;
    i = p;
  }
  frontier[i] = hIdx;
}

function frontierPop(
  frontier: number[],
  heap: Int32Array,
  entries: PopulationEntry[],
  hours: boolean,
  tieRanks: Int32Array | null,
): number {
  const top = frontier[0];
  const last = frontier.pop()!;
  const n = frontier.length;
  if (n > 0) {
    const id = heap[last];
    const score = hours ? entries[id].ms : entries[id].events;
    const rank = tieRanks ? tieRanks[id] : 0;
    let i = 0;
    while (true) {
      let best = i;
      let bestScore = score;
      let bestRank = rank;
      const l = (i << 1) + 1;
      if (l < n) {
        const lId = heap[frontier[l]];
        const lScore = hours ? entries[lId].ms : entries[lId].events;
        const lRank = tieRanks ? tieRanks[lId] : 0;
        if (
          lScore > bestScore ||
          (lScore === bestScore && tieRanks !== null && lRank < bestRank)
        ) {
          best = l;
          bestScore = lScore;
          bestRank = lRank;
        }
      }
      const r = l + 1;
      if (r < n) {
        const rId = heap[frontier[r]];
        const rScore = hours ? entries[rId].ms : entries[rId].events;
        const rRank = tieRanks ? tieRanks[rId] : 0;
        if (
          rScore > bestScore ||
          (rScore === bestScore && tieRanks !== null && rRank < bestRank)
        ) {
          best = r;
        }
      }
      if (best === i) break;
      frontier[i] = frontier[best];
      i = best;
    }
    frontier[i] = last;
  }
  return top;
}

interface TopKSelector {
  tieRanks: Int32Array | null;
  setTieRanks(ranks: Int32Array): void;
  update(id: number): void;
  selectTop(ensureTieRanks: () => Int32Array): {
    top: PopulationEntry[];
    leaders: string[];
  };
}

class ScoreBucketSelector implements TopKSelector {
  readonly entries: PopulationEntry[];
  readonly next: Int32Array;
  readonly prev: Int32Array;
  readonly bucketScore: Int32Array;
  bucketHead: Int32Array;
  bucketCount: Int32Array;
  maxScore = 0;
  tieRanks: Int32Array | null = null;
  private tieWork = 0;
  private readonly chosenIds = new Int32Array(MAX_LEADERS);

  constructor(entries: PopulationEntry[]) {
    this.entries = entries;
    this.next = new Int32Array(entries.length);
    this.prev = new Int32Array(entries.length);
    this.next.fill(-1);
    this.prev.fill(-1);
    this.bucketScore = new Int32Array(entries.length);
    this.bucketHead = new Int32Array(64);
    this.bucketHead.fill(-1);
    this.bucketCount = new Int32Array(64);
  }

  setTieRanks(ranks: Int32Array) {
    this.tieRanks = ranks;
  }

  private ensureBucketCapacity(score: number) {
    if (score < this.bucketHead.length) return;
    let nextLen = this.bucketHead.length;
    while (nextLen <= score) nextLen <<= 1;
    const nextHead = new Int32Array(nextLen);
    nextHead.fill(-1);
    nextHead.set(this.bucketHead);
    const nextCount = new Int32Array(nextLen);
    nextCount.set(this.bucketCount);
    this.bucketHead = nextHead;
    this.bucketCount = nextCount;
  }

  update(id: number) {
    const oldScore = this.bucketScore[id];
    const newScore = this.entries[id].events;
    if (oldScore === newScore) return;
    if (oldScore > 0) {
      const p = this.prev[id];
      const n = this.next[id];
      if (p !== -1) this.next[p] = n;
      else this.bucketHead[oldScore] = n;
      if (n !== -1) this.prev[n] = p;
      this.prev[id] = -1;
      this.next[id] = -1;
      this.bucketCount[oldScore]--;
    }
    this.bucketScore[id] = newScore;
    if (newScore > 0) {
      if (newScore >= this.bucketHead.length) {
        this.ensureBucketCapacity(newScore);
      }
      const head = this.bucketHead[newScore];
      this.next[id] = head;
      if (head !== -1) this.prev[head] = id;
      this.bucketHead[newScore] = id;
      this.bucketCount[newScore]++;
      if (newScore > this.maxScore) this.maxScore = newScore;
    }
    while (this.maxScore > 0 && this.bucketHead[this.maxScore] === -1) {
      this.maxScore--;
    }
  }

  selectTop(ensureTieRanks: () => Int32Array) {
    const top: PopulationEntry[] = [];
    const leaders: string[] = [];
    const entries = this.entries;
    const next = this.next;
    for (let s = this.maxScore; s > 0; s--) {
      const head = this.bucketHead[s];
      if (head === -1) continue;
      const count = this.bucketCount[s];
      if (count === 1) {
        const entry = entries[head];
        if (top.length === 0) leaders.push(entry.key);
        top.push(entry);
        if (top.length === TOP_RANKS) break;
        continue;
      }
      const isLeaderTier = top.length === 0;
      const limit = isLeaderTier
        ? Math.min(count, MAX_LEADERS)
        : Math.min(count, TOP_RANKS - top.length);
      if (
        this.tieRanks !== null ||
        count > 32 ||
        this.tieWork + count > Math.max(128, entries.length >>> 1)
      ) {
        const ranks = this.tieRanks ?? (this.tieRanks = ensureTieRanks());
        const chosenIds = this.chosenIds;
        let chosenLen = 0;
        let worstRank = -1;
        for (let id = head; id !== -1; id = next[id]) {
          const r = ranks[id];
          if (chosenLen === limit && r >= worstRank) continue;
          let pos = chosenLen < limit ? chosenLen++ : limit - 1;
          while (pos > 0 && ranks[chosenIds[pos - 1]] > r) {
            chosenIds[pos] = chosenIds[pos - 1];
            pos--;
          }
          chosenIds[pos] = id;
          if (chosenLen === limit) worstRank = ranks[chosenIds[limit - 1]];
        }
        if (isLeaderTier) {
          for (let i = 0; i < chosenLen; i++) {
            leaders.push(entries[chosenIds[i]].key);
          }
        }
        const need = Math.min(chosenLen, TOP_RANKS - top.length);
        for (let i = 0; i < need; i++) top.push(entries[chosenIds[i]]);
      } else {
        this.tieWork += count;
        const tier: PopulationEntry[] = [];
        for (let id = head; id !== -1; id = next[id]) tier.push(entries[id]);
        tier.sort((a, b) => a.key.localeCompare(b.key));
        if (isLeaderTier) {
          for (let i = 0; i < limit; i++) leaders.push(tier[i].key);
        }
        const need = Math.min(tier.length, TOP_RANKS - top.length);
        for (let i = 0; i < need; i++) top.push(tier[i]);
      }
      if (top.length === TOP_RANKS) break;
    }
    return { top, leaders };
  }
}

class IndexedTopKHeap implements TopKSelector {
  readonly heap: Int32Array;
  readonly pos: Int32Array;
  readonly entries: PopulationEntry[];
  readonly hours: boolean;
  size = 0;
  tieRanks: Int32Array | null = null;
  private tieWork = 0;
  private readonly frontier: number[] = [];

  constructor(entries: PopulationEntry[], hours: boolean) {
    this.entries = entries;
    this.hours = hours;
    this.heap = new Int32Array(entries.length);
    this.pos = new Int32Array(entries.length);
    this.pos.fill(-1);
  }

  setTieRanks(ranks: Int32Array) {
    if (this.tieRanks === ranks) return;
    this.tieRanks = ranks;
    for (let i = (this.size >>> 1) - 1; i >= 0; i--) this.siftDown(i);
  }

  update(id: number) {
    const entry = this.entries[id];
    const active = this.hours ? entry.ms > 0 : entry.events > 0;
    const idx = this.pos[id];
    if (!active) {
      if (idx === -1) return;
      const lastIdx = --this.size;
      this.pos[id] = -1;
      if (idx < lastIdx) {
        const lastId = this.heap[lastIdx];
        this.heap[idx] = lastId;
        this.pos[lastId] = idx;
        if (!this.siftUp(idx)) this.siftDown(idx);
      }
      return;
    }
    if (idx === -1) {
      const newIdx = this.size++;
      this.heap[newIdx] = id;
      this.pos[id] = newIdx;
      this.siftUp(newIdx);
    } else if (!this.siftUp(idx)) {
      this.siftDown(idx);
    }
  }

  private siftUp(i: number): boolean {
    const heap = this.heap;
    const pos = this.pos;
    const entries = this.entries;
    const hours = this.hours;
    const tieRanks = this.tieRanks;
    const id = heap[i];
    const score = hours ? entries[id].ms : entries[id].events;
    const rank = tieRanks ? tieRanks[id] : 0;
    const start = i;
    while (i > 0) {
      const p = (i - 1) >>> 1;
      const pId = heap[p];
      const pScore = hours ? entries[pId].ms : entries[pId].events;
      if (
        pScore > score ||
        (pScore === score && (!tieRanks || tieRanks[pId] < rank))
      ) {
        break;
      }
      heap[i] = pId;
      pos[pId] = i;
      i = p;
    }
    if (i !== start) {
      heap[i] = id;
      pos[id] = i;
      return true;
    }
    return false;
  }

  private siftDown(i: number) {
    const heap = this.heap;
    const pos = this.pos;
    const entries = this.entries;
    const hours = this.hours;
    const tieRanks = this.tieRanks;
    const n = this.size;
    const id = heap[i];
    const score = hours ? entries[id].ms : entries[id].events;
    const rank = tieRanks ? tieRanks[id] : 0;
    while (true) {
      let best = i;
      let bestScore = score;
      let bestRank = rank;
      const l = (i << 1) + 1;
      if (l < n) {
        const lId = heap[l];
        const lScore = hours ? entries[lId].ms : entries[lId].events;
        const lRank = tieRanks ? tieRanks[lId] : 0;
        if (
          lScore > bestScore ||
          (lScore === bestScore && tieRanks !== null && lRank < bestRank)
        ) {
          best = l;
          bestScore = lScore;
          bestRank = lRank;
        }
      }
      const r = l + 1;
      if (r < n) {
        const rId = heap[r];
        const rScore = hours ? entries[rId].ms : entries[rId].events;
        const rRank = tieRanks ? tieRanks[rId] : 0;
        if (
          rScore > bestScore ||
          (rScore === bestScore && tieRanks !== null && rRank < bestRank)
        ) {
          best = r;
        }
      }
      if (best === i) break;
      const bestId = heap[best];
      heap[i] = bestId;
      pos[bestId] = i;
      i = best;
    }
    heap[i] = id;
    pos[id] = i;
  }

  selectTop(ensureTieRanks: () => Int32Array) {
    const top: PopulationEntry[] = [];
    const leaders: string[] = [];
    if (this.size === 0) return { top, leaders };

    const heap = this.heap;
    const entries = this.entries;
    const hours = this.hours;
    const n = this.size;
    const frontier = this.frontier;
    frontier.length = 0;

    if (this.tieRanks !== null) {
      const tieRanks = this.tieRanks;
      frontierPush(frontier, 0, heap, entries, hours, tieRanks);
      let topScore = -1;
      while (frontier.length > 0) {
        const hIdx = frontierPop(frontier, heap, entries, hours, tieRanks);
        const entry = entries[heap[hIdx]];
        const score = hours ? entry.ms : entry.events;
        if (top.length === 0) topScore = score;
        if (top.length === TOP_RANKS && score < topScore) break;
        if (top.length < TOP_RANKS) top.push(entry);
        if (score === topScore && leaders.length < MAX_LEADERS) {
          leaders.push(entry.key);
        }
        if (
          top.length === TOP_RANKS &&
          (score < topScore || leaders.length === MAX_LEADERS)
        ) {
          break;
        }
        const l = (hIdx << 1) + 1;
        if (l < n) frontierPush(frontier, l, heap, entries, hours, tieRanks);
        const r = l + 1;
        if (r < n) frontierPush(frontier, r, heap, entries, hours, tieRanks);
      }
      return { top, leaders };
    }

    // Score-only mode: no localeCompare has been needed yet.
    frontierPush(frontier, 0, heap, entries, hours, null);
    let upgradedRanks: Int32Array | null = null;
    while (frontier.length > 0) {
      const tierScore = hours
        ? entries[heap[frontier[0]]].ms
        : entries[heap[frontier[0]]].events;
      const tier: PopulationEntry[] = [];
      while (frontier.length > 0) {
        const headId = heap[frontier[0]];
        const headScore = hours ? entries[headId].ms : entries[headId].events;
        if (headScore !== tierScore) break;
        const hIdx = frontierPop(frontier, heap, entries, hours, null);
        tier.push(entries[heap[hIdx]]);
        const l = (hIdx << 1) + 1;
        if (l < n) frontierPush(frontier, l, heap, entries, hours, null);
        const r = l + 1;
        if (r < n) frontierPush(frontier, r, heap, entries, hours, null);
      }
      if (tier.length === 1) {
        const entry = tier[0];
        if (top.length === 0) leaders.push(entry.key);
        if (top.length < TOP_RANKS) top.push(entry);
      } else {
        if (
          upgradedRanks ||
          tier.length > 16 ||
          this.tieWork + tier.length > 128 ||
          entries.length <= 2048
        ) {
          const ranks: Int32Array = upgradedRanks ?? ensureTieRanks();
          upgradedRanks = ranks;
          tier.sort((a, b) => ranks[a.id] - ranks[b.id]);
        } else {
          this.tieWork += tier.length;
          tier.sort((a, b) => a.key.localeCompare(b.key));
        }
        if (top.length === 0) {
          const leaderLimit = Math.min(tier.length, MAX_LEADERS);
          for (let i = 0; i < leaderLimit; i++) leaders.push(tier[i].key);
        }
        const need = Math.min(tier.length, TOP_RANKS - top.length);
        for (let i = 0; i < need; i++) top.push(tier[i]);
      }
      if (top.length === TOP_RANKS) break;
    }
    if (upgradedRanks) this.setTieRanks(upgradedRanks);
    return { top, leaders };
  }
}

const days = (a: string, b: string) =>
  (Date.parse(b) - Date.parse(a)) / 86400000;
/** Every kind and measure, or only the one timeline named by `only`. */
export function favoriteTimelines(
  events: StoryEvent[],
  firstRecorded: Map<string, string>,
  only?: { kind: FavoriteKind; metric: FavoriteMetric },
): FavoriteTimeline[] {
  const kinds = only ? [only.kind] : favoriteKinds;
  const metrics = only ? [only.metric] : favoriteMetrics;
  if (!events.length)
    return kinds.flatMap((kind) =>
      metrics.map((metric): FavoriteTimeline => ({
        kind,
        metric,
        windows: [],
        moments: [],
      })),
    );
  const first = events[0].day,
    last = events.at(-1)!.day;
  const firstEpoch = Date.parse(first + 'T12:00:00Z');
  const dayOffsets = new Int32Array(events.length);
  let prevDay = first;
  let prevOffset = 0;
  for (let i = 0; i < events.length; i++) {
    const d = events[i].day;
    if (d !== prevDay) {
      prevDay = d;
      prevOffset = Math.round(
        (Date.parse(d + 'T12:00:00Z') - firstEpoch) / 86400000,
      );
    }
    dayOffsets[i] = prevOffset;
  }
  const ends: string[] = [];
  for (let day = first; day <= last; day = shift(day, 7)) ends.push(day);

  return kinds.flatMap((kind) => {
    const isArtist = kind === 'artist';
    const timelines = metrics.map((metric): FavoriteTimeline => ({
      kind,
      metric,
      windows: [],
      moments: [],
    }));
    const idByKey = new Map<string, number>();
    const entries: PopulationEntry[] = [];
    const eventEntityIds = new Int32Array(events.length);
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      const key = isArtist ? e.artist_key : e.track_key;
      let id = idByKey.get(key);
      if (id === undefined) {
        id = entries.length;
        idByKey.set(key, id);
        entries.push({
          id,
          key,
          name: isArtist ? e.artist_name : e.track_name,
          events: 0,
          ms: 0,
        });
      }
      eventEntityIds[i] = id;
    }

    let sharedTieRanks: Int32Array | null = null;
    const ensureTieRanks = (): Int32Array => {
      if (sharedTieRanks) return sharedTieRanks;
      const order = new Int32Array(entries.length);
      for (let i = 0; i < entries.length; i++) order[i] = i;
      order.sort((a, b) => entries[a].key.localeCompare(entries[b].key));
      const ranks = new Int32Array(entries.length);
      for (let i = 0; i < order.length; i++) ranks[order[i]] = i;
      sharedTieRanks = ranks;
      return ranks;
    };

    const selectors: TopKSelector[] = timelines.map((timeline) =>
      timeline.metric === 'hours'
        ? new IndexedTopKHeap(entries, true)
        : new ScoreBucketSelector(entries),
    );
    const activeCounts = new Int32Array(FAVORITE_WINDOW_DAYS);
    let activeDays = 0;
    const rankSlotByEntity = new Int8Array(entries.length);
    rankSlotByEntity.fill(-1);
    const topDayMasks = new Int32Array(TOP_RANKS);
    const keyPrefix = kind + ':';

    let left = 0,
      right = 0,
      total = 0,
      ms = 0,
      measured = 0;
    function update(index: number, d: number) {
      const e = events[index];
      const id = eventEntityIds[index];
      const v = entries[id];
      if (d > 0 && v.events === 0) {
        v.name = isArtist ? e.artist_name : e.track_name;
      }
      v.events += d;
      v.ms += e.ms * d;
      for (let s = 0; s < selectors.length; s++) selectors[s].update(id);
      total += d;
      ms += e.ms * d;
      if (e.measured) measured += d;
      const offset = dayOffsets[index];
      const slot =
        ((offset % FAVORITE_WINDOW_DAYS) + FAVORITE_WINDOW_DAYS) %
        FAVORITE_WINDOW_DAYS;
      if (d > 0) {
        if (activeCounts[slot]++ === 0) activeDays++;
      } else {
        if (--activeCounts[slot] === 0) activeDays--;
      }
    }

    for (let wIdx = 0; wIdx < ends.length; wIdx++) {
      const to = ends[wIdx];
      const toOffset = wIdx * 7;
      const fromOffset = toOffset + 1 - FAVORITE_WINDOW_DAYS;
      const from = shift(to, 1 - FAVORITE_WINDOW_DAYS);
      while (left < right && dayOffsets[left] < fromOffset) update(left++, -1);
      while (right < events.length && dayOffsets[right] <= toOffset)
        update(right++, 1);
      while (left < right && dayOffsets[left] < fromOffset) update(left++, -1);
      for (let tIdx = 0; tIdx < timelines.length; tIdx++) {
        const timeline = timelines[tIdx];
        const selector = selectors[tIdx];
        if (sharedTieRanks && !selector.tieRanks) {
          selector.setTieRanks(sharedTieRanks);
        }
        const hours = timeline.metric === 'hours';
        const { top, leaders } = selector.selectTop(ensureTieRanks);
        if (top.length > 0) {
          for (let i = 0; i < top.length; i++) {
            rankSlotByEntity[top[i].id] = i;
            topDayMasks[i] = 0;
          }
          for (let i = left; i < right; i++) {
            const slot = rankSlotByEntity[eventEntityIds[i]];
            if (slot !== -1) {
              topDayMasks[slot] |= 1 << (dayOffsets[i] - fromOffset);
            }
          }
          for (let i = 0; i < top.length; i++) {
            rankSlotByEntity[top[i].id] = -1;
          }
        }
        let previous = -1,
          rank = 0;
        const ranks: FavoriteRank[] = [];
        for (let i = 0; i < top.length; i++) {
          const v = top[i],
            score = hours ? v.ms : v.events;
          if (score !== previous) rank = i + 1;
          previous = score;
          ranks.push({
            key: v.key,
            name: v.name,
            events: v.events,
            measured_ms: v.ms,
            share: total ? v.events / total : 0,
            time_share: ms ? v.ms / ms : 0,
            rank,
            first_recorded: firstRecorded.get(keyPrefix + v.key) ?? first,
            active_days: popcount32(topDayMasks[i]),
          });
        }
        timeline.windows.push({
          from,
          to,
          events: total,
          measured_events: measured,
          measured_ms: ms,
          active_days: activeDays,
          supported:
            from >= first &&
            total >= 20 &&
            activeDays >= 5 &&
            (!hours || measured / total >= 0.8),
          ranks,
          leaders,
        });
      }
    }
    for (const timeline of timelines) {
      const windows = timeline.windows,
        moments: FavoriteMoment[] = [];
      const formerLeaders = new Set<string>();
      let exchanges = 0,
        lastPair = '';
      const emit = (
        w: FavoriteWindow,
        type: FavoriteMoment['type'],
        keys: string[],
        previous: string[],
        evidence: string,
        follow = 'Future persistence is unknown.',
      ) =>
        moments.push({
          id: `${kind}:${timeline.metric}:${w.to}:${type}`,
          day: w.to,
          type,
          keys,
          previous_leaders: previous,
          evidence,
          follow_up: follow,
        });
      for (let i = 1; i < windows.length; i++) {
        const w = windows[i],
          prev = windows[i - 1];
        if (!w.supported || !prev.supported) {
          exchanges = 0;
          lastPair = '';
          continue;
        }
        const newly = w.leaders.filter((k) => !prev.leaders.includes(k));
        if (newly.length) {
          emit(
            w,
            'new number one',
            newly,
            prev.leaders,
            `Co-leaders are preserved. Ranking covers ${w.from} to ${w.to}: ${w.events} counted events on ${w.active_days} days.`,
          );
          for (const key of newly) {
            const r = w.ranks.find((v) => v.key === key);
            if (!r) continue;
            if (
              days(r.first_recorded, w.to) <= 28 &&
              r.events >= 10 &&
              r.active_days >= 5
            )
              emit(
                w,
                'instant obsession',
                [key],
                prev.leaders,
                `${r.events} events on ${r.active_days} days; first recorded ${r.first_recorded}, within 28 days of this lead.`,
              );
            // A comeback requires a former lead and three non-overlapping adequate
            // windows in which the artist/track was outside the displayed top ranks.
            if (
              formerLeaders.has(key) &&
              i >= 12 &&
              windows.slice(i - 12, i + 1).every((a) => a.supported) &&
              [4, 8, 12].every(
                (n) =>
                  windows[i - n].supported &&
                  !windows[i - n].ranks.some((v) => v.key === key),
              )
            )
              emit(
                w,
                'comeback favorite',
                [key],
                prev.leaders,
                'Previously led; outside the displayed top 12 in three supported, non-overlapping 28-day windows before returning.',
              );
            if (days(r.first_recorded, w.to) >= 180 && i >= 12) {
              const prior = [12, 8, 4, 0].map((n) => windows[i - n]);
              const shares = prior.map(
                (a) =>
                  a.ranks.find((v) => v.key === key)?.[
                    timeline.metric === 'events' ? 'share' : 'time_share'
                  ],
              );
              if (
                windows.slice(i - 12, i + 1).every((a) => a.supported) &&
                prior.every((a) => a.supported) &&
                shares.every(
                  (s, j) => s !== undefined && (j === 0 || s > shares[j - 1]!),
                )
              )
                emit(
                  w,
                  'slow burn',
                  [key],
                  prev.leaders,
                  'First recorded at least 180 days ago; listening share rose across four supported non-overlapping 28-day windows.',
                );
            }
          }
          if (w.leaders.length === 1 && prev.leaders.length === 1) {
            const pair = [w.leaders[0], prev.leaders[0]].sort().join('|');
            exchanges = pair === lastPair ? exchanges + 1 : 1;
            lastPair = pair;
            if (exchanges === 3)
              emit(
                w,
                'rivalry',
                [w.leaders[0], prev.leaders[0]],
                prev.leaders,
                'These two entities exchanged sole leadership three times across consecutive supported checkpoints; rolling windows overlap.',
              );
          }
        }
        // Lasting evidence uses 4-week spacing and also requires every intervening
        // checkpoint to be adequate, so sparse gaps cannot be bridged.
        if (
          i >= 12 &&
          windows.slice(i - 12, i + 1).every((a) => a.supported) &&
          w.leaders.length === 1
        ) {
          const key = w.leaders[0];
          if (
            [4, 8, 12].every(
              (n) =>
                windows[i - n].leaders.length === 1 &&
                windows[i - n].leaders[0] === key,
            ) &&
            windows
              .slice(i - 12, i + 1)
              .every((a) => a.leaders.length === 1 && a.leaders[0] === key) &&
            !moments.some(
              (m) =>
                m.type === 'long reign' &&
                m.keys[0] === key &&
                days(m.day, w.to) < 84,
            )
          )
            emit(
              w,
              'long reign',
              [key],
              prev.leaders,
              'Sole leader throughout 13 weekly checkpoints, including four non-overlapping 28-day windows.',
              `Observed through ${w.to}; future persistence is unknown.`,
            );
        }
        if (i >= 12) {
          const peak = windows[i - 12];
          if (peak.supported && peak.leaders.length === 1) {
            const key = peak.leaders[0],
              p = peak.ranks.find((v) => v.key === key);
            const metric =
              timeline.metric === 'events' ? 'share' : 'time_share';
            const later = [8, 4, 0].map((n) => windows[i - n]);
            if (
              p &&
              p[metric] >= 0.3 &&
              windows.slice(i - 12, i + 1).every((a) => a.supported) &&
              later.every((a) => a.supported) &&
              later.every(
                (a) =>
                  (a.ranks.find((v) => v.key === key)?.[metric] ??
                    (a.ranks.length < 12
                      ? 0
                      : (a.ranks.at(-1)?.[metric] ?? 0))) <=
                  p[metric] * 0.25,
              )
            )
              emit(
                w,
                'passing phase',
                [key],
                [],
                `Led on ${peak.to} with ${(p[metric] * 100).toFixed(1)}% share; three non-overlapping later windows each show at most a quarter of that share.`,
                `Decline supported through ${w.to}.`,
              );
          }
        }
        for (const k of prev.leaders) formerLeaders.add(k);
      }
      timeline.moments = moments.slice(-60);
    }
    // Shares display to 0.1%; full-precision floats tripled this payload. Round
    // only after moments, which compare exact shares.
    for (const timeline of timelines)
      for (const window of timeline.windows)
        for (const rank of window.ranks) {
          rank.share = Math.round(rank.share * 10000) / 10000;
          rank.time_share = Math.round(rank.time_share * 10000) / 10000;
        }
    return timelines;
  });
}
