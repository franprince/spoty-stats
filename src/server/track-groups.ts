import { createHash } from 'node:crypto';
import type { Database } from 'bun:sqlite';
import type {
  Observation,
  TrackGroupMember,
  TrackGroupReview,
  TrackGroupSet,
} from '../shared/types';
import { bumpRevision, readState } from './database';
import { normalize } from './importer';
import { statisticalEvents } from './activity-estimates';

const validUri = (uri: unknown): uri is string =>
  typeof uri === 'string' && /^spotify:track:[a-zA-Z0-9]{22}$/.test(uri);
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
interface SavedGroup {
  key: string;
  members: string[];
  joined_at: string;
}
export function exportTrackGroups(db: Database): SavedGroup[] {
  const groups = new Map<string, SavedGroup>();
  for (const row of db
    .query<{ uri: string; group_key: string; joined_at: string }, []>(
      'SELECT * FROM track_group_members ORDER BY group_key,uri',
    )
    .all()) {
    const group = groups.get(row.group_key) ?? {
      key: row.group_key,
      members: [],
      joined_at: row.joined_at,
    };
    group.members.push(row.uri);
    groups.set(group.key, group);
  }
  return [...groups.values()];
}
export function trackGroupAliases(db: Database): Map<string, string> {
  return new Map(
    db
      .query<{ uri: string; group_key: string }, []>(
        'SELECT uri,group_key FROM track_group_members',
      )
      .all()
      .map((row) => [row.uri, row.group_key]),
  );
}
function save(db: Database, group: SavedGroup) {
  const insert = db.query('INSERT INTO track_group_members VALUES (?,?,?)');
  for (const uri of group.members) insert.run(uri, group.key, group.joined_at);
}

/** Backup decisions are explicit owner data, not newly inferred matches. */
export function restoreTrackGroups(db: Database, input: unknown): number {
  if (!Array.isArray(input)) throw new Error('Invalid track groups.');
  return db.transaction(() => {
    const observed = new Set(
      db
        .query<{ uri: string }, []>(
          "SELECT DISTINCT uri FROM observations WHERE content_type='music' AND uri IS NOT NULL",
        )
        .all()
        .map((row) => row.uri),
    );
    const existing = new Map(
      exportTrackGroups(db).map((group) => [group.key, group]),
    );
    const aliases = trackGroupAliases(db);
    const seen = new Set<string>();
    let inserted = 0;
    for (const value of input) {
      if (
        !object(value) ||
        !validUri(value.key) ||
        !Array.isArray(value.members) ||
        value.members.length < 2 ||
        typeof value.joined_at !== 'string' ||
        !Number.isFinite(Date.parse(value.joined_at))
      )
        throw new Error('Invalid track group.');
      const members: string[] = [];
      for (const uri of value.members) {
        if (!validUri(uri) || !observed.has(uri) || seen.has(uri))
          throw new Error('Invalid or overlapping track group member.');
        seen.add(uri);
        members.push(uri);
      }
      members.sort();
      if (members[0] !== value.key)
        throw new Error('Invalid track group representative.');
      const previous = existing.get(value.key);
      if (
        previous &&
        JSON.stringify(previous.members) === JSON.stringify(members)
      )
        continue;
      if (members.some((uri) => aliases.has(uri)))
        throw new Error(
          'Track groups conflict with this archive. Restore into a fresh archive or undo the conflicting group first.',
        );
      save(db, { key: value.key, members, joined_at: value.joined_at });
      inserted++;
    }
    if (inserted) bumpRevision(db);
    return inserted;
  })();
}

export type TrackGroupReviewSnapshot = {
  revision: number;
  revision_lineage?: string;
  suggestions: TrackGroupSet[];
};

export type TrackGroupsOptions = {
  statisticalEvents?: () => readonly Pick<
    Observation,
    | 'content_type'
    | 'uri'
    | 'title'
    | 'artist'
    | 'album'
    | 'ms_played'
    | 'occurred_at'
  >[];
};

export function createTrackGroups(
  db: Database,
  options: TrackGroupsOptions = {},
) {
  const loadStatisticalEvents =
    options.statisticalEvents ?? (() => statisticalEvents(db));
  const readRevisionStamp = (): { revision: number; lineage: string } => {
    const rows = db
      .query<{ key: string; value: string }, []>(
        "SELECT key,value FROM state WHERE key IN ('revision','revision_lineage')",
      )
      .all();
    let revision = '';
    let lineage = '';
    for (const row of rows) {
      if (row.key === 'revision') revision = row.value;
      else if (row.key === 'revision_lineage') lineage = row.value;
    }
    return { revision: Number(revision), lineage };
  };
  let cached:
    { revision: number; lineage: string; review: TrackGroupReview } | undefined;
  let cachedGroups:
    | { revision: number; lineage: string; byKey: Map<string, TrackGroupSet> }
    | undefined;
  type MetadataTuple = {
    title: string;
    artist: string;
    album: string | null;
  };
  type UriAggregate = MetadataTuple & {
    count: number;
    measured_ms: number;
    measured_events: number;
    first: number;
    extraTuples?: MetadataTuple[];
  };
  const set = (key: string, list: TrackGroupMember[]): TrackGroupSet => ({
    key,
    name: list[0].name,
    artist: list[0].artist,
    album: list[0].album,
    members: list,
  });
  const fallback = (uri: string): TrackGroupMember => {
    const row = db
      .query<{ title: string; artist: string; album: string | null }, [string]>(
        "SELECT title,artist,album FROM observations WHERE content_type='music' AND uri=? ORDER BY occurred_at,id LIMIT 1",
      )
      .get(uri)!;
    return {
      key: uri,
      uri,
      name: row.title,
      artist: row.artist,
      album: row.album,
      count: 0,
      measured_ms: 0,
      measured_events: 0,
      first_observed: '',
    };
  };
  function collectMembers(filter?: Set<string>) {
    const members = new Map<string, TrackGroupMember>();
    const identities = new Map<string, string>();
    const aggregates = new Map<string, UriAggregate>();
    for (const event of loadStatisticalEvents()) {
      if (event.content_type !== 'music' || !event.uri) continue;
      if (filter && !filter.has(event.uri)) continue;
      let acc = aggregates.get(event.uri);
      if (!acc) {
        if (!validUri(event.uri)) continue;
        acc = {
          title: event.title,
          artist: event.artist,
          album: event.album,
          count: 0,
          measured_ms: 0,
          measured_events: 0,
          first: event.occurred_at,
        };
        aggregates.set(event.uri, acc);
      } else if (
        event.title !== acc.title ||
        event.artist !== acc.artist ||
        event.album !== acc.album
      ) {
        const extras = acc.extraTuples ?? (acc.extraTuples = []);
        let seen = false;
        for (const tuple of extras) {
          if (
            tuple.title === event.title &&
            tuple.artist === event.artist &&
            tuple.album === event.album
          ) {
            seen = true;
            break;
          }
        }
        if (!seen) {
          extras.push({
            title: event.title,
            artist: event.artist,
            album: event.album,
          });
        }
      }
      acc.count++;
      acc.measured_ms += event.ms_played ?? 0;
      acc.measured_events += Number(event.ms_played !== null);
      if (event.occurred_at < acc.first) acc.first = event.occurred_at;
    }
    const normalized = filter ? undefined : new Map<string, string>();
    const norm = (value: string) => {
      let cachedValue = normalized!.get(value);
      if (cachedValue === undefined) {
        cachedValue = normalize(value);
        normalized!.set(value, cachedValue);
      }
      return cachedValue;
    };
    const tupleSignature = (
      artist: string,
      title: string,
      album: string | null,
    ) => {
      const identity = [norm(artist), norm(title), norm(album ?? '')];
      return identity.every(Boolean) &&
        identity[0] !== 'unidentified artist' &&
        identity[1] !== 'unidentified item'
        ? JSON.stringify(identity)
        : '';
    };
    for (const [uri, acc] of aggregates) {
      let best: MetadataTuple = acc;
      if (acc.extraTuples) {
        for (const tuple of acc.extraTuples) {
          const cmp =
            tuple.title.localeCompare(best.title) ||
            tuple.artist.localeCompare(best.artist);
          if (cmp < 0) best = tuple;
        }
      }
      if (!filter) {
        // Missing values and conflicting tuples disqualify the whole URI, avoiding
        // transitive joins between different albums through a shared Spotify ID.
        let signature = tupleSignature(acc.artist, acc.title, acc.album);
        if (signature && acc.extraTuples) {
          for (const tuple of acc.extraTuples) {
            if (
              tupleSignature(tuple.artist, tuple.title, tuple.album) !==
              signature
            ) {
              signature = '';
              break;
            }
          }
        }
        if (signature) identities.set(uri, signature);
      }
      members.set(uri, {
        key: uri,
        uri,
        name: best.title,
        artist: best.artist,
        album: best.album,
        count: acc.count,
        measured_ms: acc.measured_ms,
        measured_events: acc.measured_events,
        first_observed: new Date(acc.first).toISOString(),
      });
    }
    return { members, identities };
  }
  function findGroup(groupKey: string): TrackGroupSet | null {
    const { revision, lineage } = readRevisionStamp();
    if (
      cachedGroups?.revision === revision &&
      cachedGroups.lineage === lineage
    ) {
      return cachedGroups.byKey.get(groupKey) ?? null;
    }
    if (cached?.revision === revision && cached.lineage === lineage) {
      cachedGroups = {
        revision,
        lineage,
        byKey: new Map(cached.review.groups.map((group) => [group.key, group])),
      };
      return cachedGroups.byKey.get(groupKey) ?? null;
    }
    const saved = exportTrackGroups(db);
    if (!saved.length) {
      cachedGroups = { revision, lineage, byKey: new Map() };
      return null;
    }
    if (!saved.some((group) => group.key === groupKey)) return null;
    const uris = new Set<string>();
    for (const group of saved) {
      for (const uri of group.members) uris.add(uri);
    }
    const { members } = collectMembers(uris);
    const byKey = new Map<string, TrackGroupSet>();
    for (const group of saved) {
      byKey.set(
        group.key,
        set(
          group.key,
          group.members.map((uri) => members.get(uri) ?? fallback(uri)),
        ),
      );
    }
    cachedGroups = { revision, lineage, byKey };
    return byKey.get(groupKey) ?? null;
  }
  function review(): TrackGroupReview {
    const { revision, lineage } = readRevisionStamp();
    if (cached?.revision === revision && cached.lineage === lineage) {
      return cached.review;
    }
    const { members, identities } = collectMembers();
    const saved = exportTrackGroups(db);
    const aliases = trackGroupAliases(db);
    const savedByKey = new Map(saved.map((group) => [group.key, group]));
    const buckets = new Map<string, TrackGroupMember[]>();
    for (const [uri, signature] of identities) {
      const bucket = buckets.get(signature) ?? [];
      bucket.push(members.get(uri)!);
      buckets.set(signature, bucket);
    }
    const suggestions: TrackGroupSet[] = [];
    for (const [signature, list] of buckets) {
      if (list.length < 2) continue;
      const uris = new Set(list.map((member) => member.key));
      // Never include just part of an existing group or auto-absorb a new ID.
      if (
        list.some((member) => {
          const key = aliases.get(member.key);
          return (
            key && savedByKey.get(key)!.members.some((uri) => !uris.has(uri))
          );
        })
      )
        continue;
      if (
        new Set(list.map((member) => aliases.get(member.key) ?? member.key))
          .size < 2
      )
        continue;
      list.sort((a, b) => a.key.localeCompare(b.key));
      suggestions.push(
        set(createHash('sha256').update(signature).digest('hex'), list),
      );
    }
    const groups = saved.map((group) =>
      set(
        group.key,
        group.members.map((uri) => members.get(uri) ?? fallback(uri)),
      ),
    );
    const order = (a: TrackGroupSet, b: TrackGroupSet) =>
      b.members.reduce((sum, m) => sum + m.count, 0) -
        a.members.reduce((sum, m) => sum + m.count, 0) ||
      a.key.localeCompare(b.key);
    const result: TrackGroupReview = {
      revision,
      suggestions: suggestions.sort(order),
      groups: groups.sort(order),
    };
    cached = { revision, lineage, review: result };
    cachedGroups = {
      revision,
      lineage,
      byKey: new Map(result.groups.map((group) => [group.key, group])),
    };
    return result;
  }
  function checkRevision(input: Record<string, unknown>) {
    if (input.revision !== Number(readState(db, 'revision')))
      throw new Error(
        'The archive changed. Refresh the suggestions and review your selection again.',
      );
  }
  function validateJoin(input: unknown) {
    if (
      !object(input) ||
      !Array.isArray(input.groups) ||
      !input.groups.length ||
      input.groups.length > 1000
    )
      throw new Error('Select between 1 and 1000 suggested groups.');
    checkRevision(input);
  }
  function join(input: unknown, preloaded?: TrackGroupReviewSnapshot) {
    if (
      !object(input) ||
      !Array.isArray(input.groups) ||
      !input.groups.length ||
      input.groups.length > 1000
    )
      throw new Error('Select between 1 and 1000 suggested groups.');
    const selected = input.groups;
    return db.transaction(() => {
      checkRevision(input);
      const revision = Number(readState(db, 'revision'));
      const lineage = readState(db, 'revision_lineage') ?? undefined;
      const suggestions =
        preloaded &&
        preloaded.revision === revision &&
        preloaded.revision_lineage === lineage
          ? preloaded.suggestions
          : review().suggestions;
      const available = new Map(suggestions.map((group) => [group.key, group]));
      const seen = new Set<string>();
      const groups = selected.map((value) => {
        if (
          !object(value) ||
          typeof value.key !== 'string' ||
          !Array.isArray(value.members)
        )
          throw new Error('Invalid group selection.');
        const group = available.get(value.key);
        if (
          !group ||
          JSON.stringify(group.members.map((m) => m.key).sort()) !==
            JSON.stringify([...value.members].sort())
        )
          throw new Error(
            'This suggestion changed. Refresh and review it again.',
          );
        for (const member of group.members) {
          if (seen.has(member.key))
            throw new Error('Overlapping group selections.');
          seen.add(member.key);
        }
        return group;
      });
      const remove = db.query('DELETE FROM track_group_members WHERE uri=?');
      for (const group of groups) {
        const members = group.members.map((m) => m.key).sort();
        for (const uri of members) remove.run(uri);
        save(db, {
          key: members[0],
          members,
          joined_at: new Date().toISOString(),
        });
      }
      bumpRevision(db);
      return { joined: groups.length };
    })();
  }
  function undo(input: unknown) {
    if (
      !object(input) ||
      !validUri(input.key) ||
      (input.uri !== undefined && !validUri(input.uri))
    )
      throw new Error('Invalid track group.');
    return db.transaction(() => {
      checkRevision(input);
      const group = exportTrackGroups(db).find(
        (group) => group.key === input.key,
      );
      if (
        !group ||
        (input.uri !== undefined &&
          !group.members.includes(input.uri as string))
      )
        throw new Error('Track group no longer exists. Refresh the review.');
      db.query('DELETE FROM track_group_members WHERE group_key=?').run(
        group.key,
      );
      if (input.uri !== undefined) {
        const members = group.members.filter((uri) => uri !== input.uri);
        if (members.length > 1)
          save(db, { ...group, key: members[0], members });
      }
      bumpRevision(db);
      return { updated: true };
    })();
  }
  return { validateJoin, review, findGroup, join, undo };
}
