import { createHash } from 'node:crypto';
import type { Database } from 'bun:sqlite';
import type { ListeningExclusion, ExclusionKind } from '../shared/exclusions';
import { isRecord } from '../shared/guards';
import type { Observation } from '../shared/types';
import { bumpRevision } from './database';
import { normalize } from './catalog/validation';

type Identity = Pick<Observation, 'content_type' | 'uri' | 'title' | 'artist'>;
const text = (value: unknown): value is string =>
  typeof value === 'string' &&
  !!value.trim() &&
  value.length <= 2000 &&
  !value.includes('\0');
const trackIdentity = (row: Identity) =>
  row.uri || `local:music:${normalize(row.artist)}:${normalize(row.title)}`;
const ruleId = (kind: ExclusionKind, members: string[]) =>
  createHash('sha256')
    .update(JSON.stringify([kind, members]))
    .digest('hex');

function validate(value: unknown): ListeningExclusion {
  if (
    !isRecord(value) ||
    !(value.kind === 'track' || value.kind === 'artist') ||
    !text(value.name) ||
    typeof value.artist !== 'string' ||
    value.artist.length > 2000 ||
    !Array.isArray(value.members) ||
    !value.members.length ||
    value.members.length > 1000 ||
    typeof value.created_at !== 'string' ||
    !Number.isFinite(Date.parse(value.created_at))
  )
    throw new Error('Invalid listening exclusion.');
  const kind = value.kind as ExclusionKind;
  const members = value.members
    .map((member) => {
      if (
        !text(member) ||
        (kind === 'artist'
          ? member !== normalize(member)
          : !member.startsWith('spotify:track:') &&
            !member.startsWith('local:music:'))
      )
        throw new Error('Invalid exclusion member.');
      return member;
    })
    .sort();
  if (
    new Set(members).size !== members.length ||
    value.id !== ruleId(kind, members)
  )
    throw new Error('Invalid exclusion identity.');
  return {
    id: value.id as string,
    kind,
    name: value.name,
    artist: value.artist,
    members,
    created_at: value.created_at,
  };
}

export function listExclusions(db: Database): ListeningExclusion[] {
  return db
    .query<{ data_json: string }, []>(
      'SELECT data_json FROM listening_exclusions ORDER BY id',
    )
    .all()
    .map((row) => validate(JSON.parse(row.data_json)));
}

export function exclusionMatcher(rules: ListeningExclusion[]) {
  const tracks = new Set(
    rules.filter((r) => r.kind === 'track').flatMap((r) => r.members),
  );
  const artists = new Set(
    rules.filter((r) => r.kind === 'artist').flatMap((r) => r.members),
  );
  const names = new Map<string, string>();
  return (row: Identity): boolean => {
    if (row.content_type !== 'music' || (!tracks.size && !artists.size))
      return false;
    let artist = names.get(row.artist);
    if (artist === undefined) {
      artist = normalize(row.artist);
      names.set(row.artist, artist);
    }
    return artists.has(artist) || tracks.has(trackIdentity(row));
  };
}

export function exportExclusionsForKeys(
  db: Database,
  keys: { tracks: Set<string>; artists: Set<string> },
) {
  return listExclusions(db).filter((rule) =>
    rule.members.some((member) =>
      (rule.kind === 'track' ? keys.tracks : keys.artists).has(member),
    ),
  );
}

export function exportExclusions(db: Database, observations?: Identity[]) {
  if (!observations) return listExclusions(db);
  const music = observations.filter((row) => row.content_type === 'music');
  return exportExclusionsForKeys(db, {
    tracks: new Set(music.map(trackIdentity)),
    artists: new Set(music.map((row) => normalize(row.artist))),
  });
}

export function restoreExclusions(db: Database, input: unknown): number {
  if (!Array.isArray(input) || input.length > 10000)
    throw new Error('Invalid listening exclusions.');
  const rules = input.map(validate);
  if (new Set(rules.map((rule) => rule.id)).size !== rules.length)
    throw new Error('Duplicate listening exclusions.');
  return db.transaction(() => {
    let added = 0;
    const insert = db.query(
      'INSERT OR IGNORE INTO listening_exclusions VALUES (?,?)',
    );
    for (const rule of rules)
      added += insert.run(rule.id, JSON.stringify(rule)).changes;
    if (
      added &&
      db
        .query<{ count: number }, []>(
          'SELECT COUNT(*) AS count FROM listening_exclusions',
        )
        .get()!.count > 10000
    )
      throw new Error(
        'The archive supports up to 10,000 exclusions. Remove an existing exclusion first.',
      );
    if (added) bumpRevision(db);
    return added;
  })();
}

// SQLite's ORDER BY sorts NULL first, then text by its UTF-8 bytes (BINARY),
// which differs from JS string order (UTF-16 code units) outside the BMP.
function compareNullableText(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

type TrackOrderRow = Pick<Observation, 'artist' | 'title' | 'uri'>;

function compareTrackRow(a: TrackOrderRow, b: TrackOrderRow): number {
  return (
    compareNullableText(a.artist, b.artist) ||
    compareNullableText(a.title, b.title) ||
    compareNullableText(a.uri, b.uri)
  );
}

function findTrackTarget(
  db: Database,
  members: string[],
): Identity | undefined {
  const uris = members.filter((member) => !member.startsWith('local:music:'));
  const localKeys = members.filter((member) =>
    member.startsWith('local:music:'),
  );
  let best: Identity | undefined;
  if (uris.length) {
    const placeholders = uris.map(() => '?').join(',');
    best =
      db
        .query<Identity, string[]>(
          `SELECT content_type,uri,title,artist FROM observations WHERE content_type='music' AND uri IS NOT NULL AND uri IN (${placeholders}) ORDER BY artist,title,uri LIMIT 1`,
        )
        .get(...uris) ?? undefined;
  }
  if (localKeys.length) {
    const localSelected = new Set(localKeys);
    // trackIdentity treats an empty URI like a missing one. The partial
    // covering index observations_music_local matches this predicate verbatim
    // so SQLite streams distinct rows in (artist, title, uri) UTF-8 byte order
    // (NULL before '') without table lookups or a temp B-tree.
    const stmt = db.prepare<TrackOrderRow, []>(
      "SELECT DISTINCT artist, title, uri FROM observations WHERE content_type = 'music' AND (uri IS NULL OR uri = '') ORDER BY artist, title, uri",
    );
    let lastArtist: string | undefined;
    let normalizedArtist = '';
    try {
      for (const row of stmt.iterate()) {
        if (best && compareTrackRow(row, best) >= 0) break;
        if (row.artist !== lastArtist) {
          lastArtist = row.artist;
          normalizedArtist = normalize(row.artist);
        }
        if (
          localSelected.has(
            `local:music:${normalizedArtist}:${normalize(row.title)}`,
          )
        ) {
          best = {
            content_type: 'music',
            artist: row.artist,
            title: row.title,
            uri: row.uri,
          };
          break;
        }
      }
    } finally {
      stmt.finalize();
    }
  }
  return best;
}

function findArtistTarget(
  db: Database,
  members: string[],
): { artist: string } | undefined {
  if (!members.length) return undefined;
  const selected = new Set(members);
  // normalize() folds more than SQLite's lower(trim()) (Unicode case, NFKC,
  // every kind of whitespace), so match in JS. The partial artist index keeps
  // this an ordered index-only scan that stops at the first match.
  for (const row of db
    .query<{ artist: string }, []>(
      "SELECT DISTINCT artist FROM observations WHERE content_type='music' ORDER BY artist",
    )
    .iterate())
    if (selected.has(normalize(row.artist))) return row;
  return undefined;
}

export function addExclusion(db: Database, input: unknown): ListeningExclusion {
  if (
    !isRecord(input) ||
    !(input.kind === 'track' || input.kind === 'artist') ||
    !text(input.key) ||
    Object.keys(input).some((key) => !['kind', 'key'].includes(key))
  )
    throw new Error('Choose a music track or artist to exclude.');
  const kind = input.kind as ExclusionKind,
    key = input.key;
  return db.transaction(() => {
    let members = [key],
      groupName: string | undefined;
    if (kind === 'track') {
      const group = db
        .query<{ group_key: string }, [string]>(
          'SELECT group_key FROM track_group_members WHERE uri=?',
        )
        .get(key);
      if (group)
        members = db
          .query<{ uri: string }, [string]>(
            'SELECT uri FROM track_group_members WHERE group_key=? ORDER BY uri',
          )
          .all(group.group_key)
          .map((row) => row.uri);
    } else {
      const group = db
        .query<{ key: string; name: string }, [string, string]>(
          'SELECT g.key,g.name FROM artist_groups g LEFT JOIN artist_group_members m ON m.group_key=g.key WHERE g.key=? OR m.artist_key=? LIMIT 1',
        )
        .get(key, key);
      if (group) {
        groupName = group.name;
        members = db
          .query<{ artist_key: string }, [string]>(
            'SELECT artist_key FROM artist_group_members WHERE group_key=? ORDER BY artist_key',
          )
          .all(group.key)
          .map((row) => row.artist_key);
      }
    }
    const target =
      kind === 'track'
        ? findTrackTarget(db, members)
        : findArtistTarget(db, members);
    if (!target)
      throw new Error(
        'This music entry is no longer available. Refresh and try again.',
      );
    members.sort();
    const rule = validate({
      id: ruleId(kind, members),
      kind,
      members,
      name:
        kind === 'artist'
          ? groupName || target.artist
          : (target as Identity).title,
      artist: target.artist,
      created_at: new Date().toISOString(),
    });
    if (restoreExclusions(db, [rule])) return rule;
    const existing = db
      .query<{ data_json: string }, [string]>(
        'SELECT data_json FROM listening_exclusions WHERE id=?',
      )
      .get(rule.id);
    return validate(JSON.parse(existing!.data_json));
  })();
}

export function removeExclusion(db: Database, input: unknown) {
  if (
    !isRecord(input) ||
    typeof input.id !== 'string' ||
    !/^[a-f0-9]{64}$/.test(input.id) ||
    Object.keys(input).some((key) => key !== 'id')
  )
    throw new Error('Choose an exclusion to remove.');
  return db.transaction(() => {
    const removed = db
      .query('DELETE FROM listening_exclusions WHERE id=?')
      .run(input.id as string).changes;
    if (removed) bumpRevision(db);
    return { removed: !!removed };
  })();
}
