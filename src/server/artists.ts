import type { Database } from 'bun:sqlite';
import type {
  ArtistConfiguration,
  ArtistEntry,
  ArtistGroup,
  ArtistProfile,
} from '../shared/artists';
import type { Observation } from '../shared/types';
import { createCatalog, getCatalog, mergeCatalog, validId } from './catalog';
import { bumpRevision, readState } from './database';
import { normalize } from './importer';
import { statisticalEvents } from './activity-estimates';

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const validName = (value: unknown): value is string =>
  typeof value === 'string' &&
  !!value.trim() &&
  value.length <= 300 &&
  ![...value].some((character) => character.charCodeAt(0) < 32);
const groupKey = (value: unknown): value is string =>
  typeof value === 'string' && /^artist-group:[a-f0-9-]{36}$/.test(value);
const memberKey = (value: unknown): value is string =>
  validName(value) &&
  value === normalize(value) &&
  !value.startsWith('artist-group:') &&
  value !== 'unidentified artist';
const validDate = (value: unknown): value is string =>
  typeof value === 'string' && Number.isFinite(Date.parse(value));

/** Parse identity only. User-entered URLs are never fetched. */
export function parseArtistId(value: unknown): string {
  if (typeof value !== 'string')
    throw new Error('Enter a Spotify artist link, URI or ID.');
  const input = value.trim();
  if (/^[a-zA-Z0-9]{22}$/.test(input)) return input;
  const uri = input.match(/^spotify:artist:([a-zA-Z0-9]{22})$/);
  if (uri) return uri[1];
  try {
    const url = new URL(input);
    const match = url.pathname.match(
      /^\/(?:intl-[a-zA-Z-]+\/)?artist\/([a-zA-Z0-9]{22})\/?$/,
    );
    if (
      url.protocol === 'https:' &&
      url.hostname === 'open.spotify.com' &&
      !url.username &&
      !url.password &&
      !url.port &&
      match
    )
      return match[1];
  } catch {
    /* Report the same actionable validation error for every invalid input. */
  }
  throw new Error(
    'Use an exact Spotify artist link, artist URI or 22-character ID.',
  );
}

export function exportArtistSettings(db: Database, names?: Set<string>) {
  const members = db
    .query<{ artist_key: string; group_key: string }, []>(
      'SELECT * FROM artist_group_members ORDER BY artist_key',
    )
    .all();
  const groups = db
    .query<Omit<ArtistGroup, 'members'>, []>(
      'SELECT * FROM artist_groups ORDER BY key',
    )
    .all()
    .map((group) => ({
      ...group,
      members: members
        .filter((m) => m.group_key === group.key)
        .map((m) => m.artist_key),
    }));
  const selected = names
    ? groups.filter((g) => g.members.some((m) => names.has(m)))
    : groups;
  // Complete group definitions preserve the owner's decision in a partial backup;
  // they do not add any listening observations outside the chosen export range.
  const keys =
    names &&
    new Set([...names, ...selected.flatMap((g) => [g.key, ...g.members])]);
  return {
    artist_groups: selected,
    artist_profiles: db
      .query<ArtistProfile, []>(
        'SELECT * FROM artist_profiles ORDER BY artist_key',
      )
      .all()
      .filter((p) => !keys || keys.has(p.artist_key)),
  };
}

function saveGroup(db: Database, group: ArtistGroup) {
  db.query('INSERT INTO artist_groups VALUES (?,?,?)').run(
    group.key,
    group.name,
    group.updated_at,
  );
  const insert = db.query('INSERT INTO artist_group_members VALUES (?,?)');
  for (const member of group.members) insert.run(member, group.key);
}

/** A resolver changes music artist identity only, leaving every source row intact. */
export function artistResolver(db: Database) {
  const aliases = new Map(
    exportArtistSettings(db).artist_groups.flatMap((g) =>
      g.members.map((m) => [m, { key: g.key, name: g.name }] as const),
    ),
  );
  const music = new Map<string, { key: string; name: string }>();
  const other = new Map<string, { key: string; name: string }>();
  return (row: Pick<Observation, 'artist' | 'content_type'>) => {
    const cache = row.content_type === 'music' ? music : other;
    let identity = cache.get(row.artist);
    if (!identity) {
      const key = normalize(row.artist);
      identity = (row.content_type === 'music' && aliases.get(key)) || {
        key,
        name: row.artist,
      };
      cache.set(row.artist, identity);
    }
    return identity;
  };
}

export function restoreArtistSettings(
  db: Database,
  groups: unknown,
  profiles: unknown,
): number {
  if (!Array.isArray(groups) || !Array.isArray(profiles))
    throw new Error('Invalid artist settings.');
  return db.transaction(() => {
    const existing = exportArtistSettings(db);
    const assigned = new Set(existing.artist_groups.flatMap((g) => g.members));
    const seenGroups = new Set<string>();
    const seenMembers = new Set<string>();
    let added = 0;
    for (const value of groups) {
      if (
        !object(value) ||
        !groupKey(value.key) ||
        seenGroups.has(value.key) ||
        !validName(value.name) ||
        !validDate(value.updated_at) ||
        !Array.isArray(value.members) ||
        value.members.length < 2 ||
        value.members.length > 100
      )
        throw new Error('Invalid artist group.');
      seenGroups.add(value.key);
      const members: string[] = [];
      for (const member of value.members) {
        if (!memberKey(member) || seenMembers.has(member))
          throw new Error('Invalid or overlapping artist group member.');
        seenMembers.add(member);
        members.push(member);
      }
      members.sort();
      const previous = existing.artist_groups.find((g) => g.key === value.key);
      if (
        previous &&
        previous.name === value.name &&
        JSON.stringify(previous.members) === JSON.stringify(members)
      )
        continue;
      if (previous || members.some((m) => assigned.has(m)))
        throw new Error(
          'Artist groups conflict with this archive. Undo the conflicting group or restore into a fresh archive.',
        );
      saveGroup(db, {
        key: value.key,
        name: value.name.trim(),
        members,
        updated_at: value.updated_at,
      });
      added++;
    }
    const settings = exportArtistSettings(db);
    const groupKeys = new Set(settings.artist_groups.map((g) => g.key));
    // Name preferences can outlive a group imported with only some observations.
    // Retain them for future music imports even after that group is undone.
    const seenProfiles = new Set<string>();
    for (const value of profiles) {
      if (
        !object(value) ||
        !(
          memberKey(value.artist_key) ||
          (groupKey(value.artist_key) && groupKeys.has(value.artist_key))
        ) ||
        seenProfiles.has(value.artist_key) ||
        !validId(value.artist_id) ||
        !getCatalog(db, 'artist', value.artist_id) ||
        !validDate(value.selected_at)
      )
        throw new Error('Invalid artist profile selection.');
      seenProfiles.add(value.artist_key);
      const previous = existing.artist_profiles.find(
        (p) => p.artist_key === value.artist_key,
      );
      if (previous?.artist_id === value.artist_id) continue;
      if (previous)
        throw new Error(
          'Artist profile selections conflict with this archive. Remove the conflicting selection first.',
        );
      db.query('INSERT INTO artist_profiles VALUES (?,?,?)').run(
        value.artist_key,
        value.artist_id,
        value.selected_at,
      );
      added++;
    }
    if (added) bumpRevision(db);
    return added;
  })();
}

export type ArtistsOptions = {
  statisticalEvents?: () => readonly Pick<
    Observation,
    'content_type' | 'artist'
  >[];
  catalog?: ReturnType<typeof createCatalog>;
};

export function createArtists(db: Database, options: ArtistsOptions = {}) {
  const catalog = options.catalog ?? createCatalog(db);
  const loadStatisticalEvents =
    options.statisticalEvents ?? (() => statisticalEvents(db));
  let cachedRevision = -1;
  let entries: ArtistEntry[] = [];
  let settings: ReturnType<typeof exportArtistSettings>;
  function load() {
    const revision = Number(readState(db, 'revision'));
    if (cachedRevision === revision) return;
    settings = exportArtistSettings(db);
    const aliases = new Map(
      settings.artist_groups.flatMap((g) =>
        g.members.map((m) => [m, g.key] as const),
      ),
    );
    const names = new Map<string, ArtistEntry>();
    const counts = new Map<string, { artist: string; count: number }>();
    for (const event of loadStatisticalEvents()) {
      if (event.content_type !== 'music') continue;
      const row = counts.get(event.artist) ?? {
        artist: event.artist,
        count: 0,
      };
      row.count++;
      counts.set(event.artist, row);
    }
    for (const row of [...counts.values()].sort((a, b) =>
      a.artist.localeCompare(b.artist),
    )) {
      const key = normalize(row.artist);
      if (!memberKey(key)) continue;
      const entry = names.get(key) ?? {
        key,
        name: row.artist,
        count: 0,
        group_key: aliases.get(key) ?? null,
      };
      entry.count += row.count;
      names.set(key, entry);
    }
    for (const [key, group] of aliases)
      if (!names.has(key))
        names.set(key, { key, name: key, count: 0, group_key: group });
    entries = [...names.values()].sort(
      (a, b) => b.count - a.count || a.key.localeCompare(b.key),
    );
    cachedRevision = revision;
  }
  function context(key: string) {
    load();
    const group = settings.artist_groups.find((g) => g.key === key) ?? null;
    const entry = entries.find((e) => e.key === key);
    if (!group && (!entry || entry.group_key))
      throw new Error(
        'Choose a current music artist entry. Refresh the artist details.',
      );
    const members = group
      ? entries.filter((e) => group.members.includes(e.key))
      : [entry!];
    return { key, name: group?.name ?? entry!.name, group, members };
  }
  function configuration(key: string): ArtistConfiguration {
    const base = context(key);
    return {
      ...base,
      revision: cachedRevision,
      profile:
        settings.artist_profiles.find((p) => p.artist_key === key) ?? null,
      candidates: catalog.artistCandidates(base.members.map((m) => m.name)),
    };
  }
  function find(key: string) {
    const config = configuration(key);
    if (config.profile) return catalog.artistById(config.profile.artist_id);
    // Every original name must agree on one verified profile before automatic display.
    const matches = config.members.map((m) =>
      catalog.find('artist', m.name, m.name),
    );
    return matches.every((m) => m && m.id === matches[0]?.id)
      ? matches[0]
      : null;
  }
  function check(
    input: unknown,
  ): asserts input is Record<string, unknown> & { key: string } {
    if (!object(input) || typeof input.key !== 'string')
      throw new Error('An artist entry is required.');
    if (input.revision !== Number(readState(db, 'revision')))
      throw new Error(
        'The archive changed. Refresh and review your artist selection again.',
      );
  }
  function profile(input: unknown, remove = false) {
    return db.transaction(() => {
      check(input);
      const config = configuration(input.key);
      if (remove)
        db.query('DELETE FROM artist_profiles WHERE artist_key=?').run(
          input.key,
        );
      else {
        const id = parseArtistId(input.id);
        // Owner selection is usable before a network lookup, without pretending
        // that the chosen name or an artwork override was supplied by Spotify.
        if (!getCatalog(db, 'artist', id))
          mergeCatalog(
            db,
            'artist',
            id,
            {
              name: catalog.artistById(id)?.name ?? config.name,
            },
            'owner-selection',
          );
        db.query(
          'INSERT INTO artist_profiles VALUES (?,?,?) ON CONFLICT(artist_key) DO UPDATE SET artist_id=excluded.artist_id,selected_at=excluded.selected_at',
        ).run(input.key, id, new Date().toISOString());
      }
      bumpRevision(db);
      return { key: input.key };
    })();
  }
  function group(input: unknown) {
    return db.transaction(() => {
      check(input);
      const config = configuration(input.key);
      if (
        !validName(input.name) ||
        !Array.isArray(input.members) ||
        input.members.length < 2 ||
        input.members.length > 100
      )
        throw new Error(
          'Choose 2–100 music artist entries and a display name.',
        );
      const members = input.members;
      if (
        new Set(members).size !== members.length ||
        members.some(
          (m) =>
            !memberKey(m) ||
            !entries.some(
              (e) =>
                e.key === m &&
                (!e.group_key || e.group_key === config.group?.key),
            ),
        ) ||
        config.members.some((m) => !members.includes(m.key))
      )
        throw new Error(
          'Choose ungrouped music artists and include all current members. Undo an existing group before splitting it.',
        );
      const key = config.group?.key ?? `artist-group:${crypto.randomUUID()}`;
      if (config.group)
        db.query('DELETE FROM artist_groups WHERE key=?').run(key);
      saveGroup(db, {
        key,
        name: input.name.trim(),
        members: (members as string[]).slice().sort(),
        updated_at: new Date().toISOString(),
      });
      bumpRevision(db);
      return { key };
    })();
  }
  function undo(input: unknown) {
    return db.transaction(() => {
      check(input);
      const config = configuration(input.key);
      if (!config.group) throw new Error('This artist is not grouped.');
      db.query('DELETE FROM artist_groups WHERE key=?').run(input.key);
      db.query('DELETE FROM artist_profiles WHERE artist_key=?').run(input.key);
      bumpRevision(db);
      return { key: config.members[0].key };
    })();
  }
  function list(search: string) {
    load();
    const term = normalize(search);
    const matches = entries.filter((e) => normalize(e.name).includes(term));
    return {
      revision: cachedRevision,
      total: matches.length,
      entries: matches.slice(0, 100),
    };
  }
  function has(key: string) {
    load();
    return (
      settings.artist_groups.some((g) => g.key === key) ||
      entries.some((e) => e.key === key && !e.group_key)
    );
  }
  return { configuration, find, profile, group, undo, list, has };
}
