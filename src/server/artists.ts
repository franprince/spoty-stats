import type { Database } from 'bun:sqlite';
import type {
  ArtistConfiguration,
  ArtistEntry,
  ArtistGroup,
  ArtistProfile,
} from '../shared/artists';
import { isRecord } from '../shared/guards';
import type { CatalogItem, Observation } from '../shared/types';
import {
  createCatalog,
  getCatalog,
  mergeCatalog,
  validId,
  type CatalogSnapshot,
} from './catalog';
import { bumpRevision, readRevisionState, readState } from './database';
import { normalize } from './importer';
import { statisticalEvents } from './activity-estimates';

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

export function artistProfileMap(db: Database): Map<string, string> {
  return new Map(
    exportArtistSettings(db).artist_profiles.map((p) => [
      p.artist_key,
      p.artist_id,
    ]),
  );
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
export function artistResolver(
  db: Database,
  settings: ReturnType<typeof exportArtistSettings> = exportArtistSettings(db),
) {
  const aliases = new Map(
    settings.artist_groups.flatMap((g) =>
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
        !isRecord(value) ||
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
        !isRecord(value) ||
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

export type ArtistEntriesSnapshot = {
  revision: number;
  revision_lineage?: string;
  entries: ArtistEntry[];
};

export type ArtistLookupSnapshot = {
  has: (key: string) => boolean;
  groupMemberNames: (key: string) => string[] | undefined;
  find: (
    key: string,
    catalogSnapshot?: Pick<CatalogSnapshot, 'find' | 'artistById'>,
  ) => CatalogItem | null;
};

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
  let cachedLineage: string | undefined;
  let entries: ArtistEntry[] = [];
  let searchNames: string[] | null = null;
  let entriesByKey = new Map<string, ArtistEntry>();
  let groupsByKey = new Map<string, ArtistGroup>();
  let profilesByKey = new Map<string, ArtistProfile>();
  function applyLoaded(
    revision: number,
    lineage: string | undefined,
    loadedSettings: ReturnType<typeof exportArtistSettings>,
    loadedEntries: ArtistEntry[],
    loadedEntriesByKey?: Map<string, ArtistEntry>,
  ) {
    entries = loadedEntries;
    searchNames = null;
    entriesByKey =
      loadedEntriesByKey ?? new Map(loadedEntries.map((e) => [e.key, e]));
    groupsByKey = new Map(loadedSettings.artist_groups.map((g) => [g.key, g]));
    profilesByKey = new Map(
      loadedSettings.artist_profiles.map((p) => [p.artist_key, p]),
    );
    cachedRevision = revision;
    cachedLineage = lineage;
  }
  function load(preloaded?: ArtistEntriesSnapshot) {
    const state = readRevisionState(db);
    const revision = Number(state.revision ?? '');
    const lineage = state.revision_lineage;
    if (cachedRevision === revision && cachedLineage === lineage) return;
    if (
      preloaded &&
      preloaded.revision === revision &&
      (preloaded.revision_lineage === undefined ||
        preloaded.revision_lineage === lineage)
    ) {
      applyLoaded(
        revision,
        lineage,
        exportArtistSettings(db),
        preloaded.entries,
      );
      return;
    }
    const loadedSettings = exportArtistSettings(db);
    const aliases = new Map(
      loadedSettings.artist_groups.flatMap((g) =>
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
    const sorted = [...names.values()].sort(
      (a, b) => b.count - a.count || a.key.localeCompare(b.key),
    );
    applyLoaded(revision, lineage, loadedSettings, sorted, names);
  }
  function sortedGroupMembers(
    loadedEntriesByKey: Map<string, ArtistEntry>,
    group: ArtistGroup,
  ) {
    return group.members
      .map((member) => loadedEntriesByKey.get(member))
      .filter((e): e is ArtistEntry => !!e)
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  }
  function hasInLoaded(
    loadedEntriesByKey: Map<string, ArtistEntry>,
    loadedGroupsByKey: Map<string, ArtistGroup>,
    key: string,
  ) {
    const entry = loadedEntriesByKey.get(key);
    return loadedGroupsByKey.has(key) || (!!entry && !entry.group_key);
  }
  function contextInLoaded(
    loadedEntriesByKey: Map<string, ArtistEntry>,
    loadedGroupsByKey: Map<string, ArtistGroup>,
    key: string,
  ) {
    const group = loadedGroupsByKey.get(key) ?? null;
    const entry = loadedEntriesByKey.get(key);
    if (!group && (!entry || entry.group_key))
      throw new Error(
        'Choose a current music artist entry. Refresh the artist details.',
      );
    const members = group
      ? sortedGroupMembers(loadedEntriesByKey, group)
      : [entry!];
    return { key, name: group?.name ?? entry!.name, group, members };
  }
  function groupMemberNamesInLoaded(
    loadedEntriesByKey: Map<string, ArtistEntry>,
    loadedGroupsByKey: Map<string, ArtistGroup>,
    key: string,
  ): string[] | undefined {
    const group = loadedGroupsByKey.get(key);
    if (!group) return undefined;
    return sortedGroupMembers(loadedEntriesByKey, group).map(
      (member) => member.name,
    );
  }
  function findInLoaded(
    loadedEntriesByKey: Map<string, ArtistEntry>,
    loadedGroupsByKey: Map<string, ArtistGroup>,
    loadedProfilesByKey: Map<string, ArtistProfile>,
    key: string,
    catalogSnapshot?: Pick<CatalogSnapshot, 'find' | 'artistById'>,
  ): CatalogItem | null {
    const base = contextInLoaded(loadedEntriesByKey, loadedGroupsByKey, key);
    const profile = loadedProfilesByKey.get(key) ?? null;
    const lookup = catalogSnapshot ?? catalog;
    if (profile) return lookup.artistById(profile.artist_id);
    // Every original name must agree on one verified profile before automatic display.
    const matches = base.members.map((m) =>
      lookup.find('artist', m.name, m.name),
    );
    return matches.every((m) => m && m.id === matches[0]?.id)
      ? matches[0]
      : null;
  }
  function context(key: string) {
    load();
    return contextInLoaded(entriesByKey, groupsByKey, key);
  }
  function configuration(
    key: string,
    catalogSnapshot?: Pick<CatalogSnapshot, 'artistCandidates'>,
  ): ArtistConfiguration {
    const base = context(key);
    const lookup = catalogSnapshot ?? catalog;
    return {
      ...base,
      revision: cachedRevision,
      profile: profilesByKey.get(key) ?? null,
      candidates: lookup.artistCandidates(base.members.map((m) => m.name)),
    };
  }
  function find(
    key: string,
    catalogSnapshot?: Pick<CatalogSnapshot, 'find' | 'artistById'>,
  ) {
    load();
    return findInLoaded(
      entriesByKey,
      groupsByKey,
      profilesByKey,
      key,
      catalogSnapshot,
    );
  }
  function lookupSnapshot(): ArtistLookupSnapshot {
    load();
    const loadedEntriesByKey = entriesByKey;
    const loadedGroupsByKey = groupsByKey;
    const loadedProfilesByKey = profilesByKey;
    return {
      has: (key: string) =>
        hasInLoaded(loadedEntriesByKey, loadedGroupsByKey, key),
      groupMemberNames: (key: string) =>
        groupMemberNamesInLoaded(loadedEntriesByKey, loadedGroupsByKey, key),
      find: (
        key: string,
        catalogSnapshot?: Pick<CatalogSnapshot, 'find' | 'artistById'>,
      ) =>
        findInLoaded(
          loadedEntriesByKey,
          loadedGroupsByKey,
          loadedProfilesByKey,
          key,
          catalogSnapshot,
        ),
    };
  }
  function check(
    input: unknown,
  ): asserts input is Record<string, unknown> & { key: string } {
    if (!isRecord(input) || typeof input.key !== 'string')
      throw new Error('An artist entry is required.');
    if (input.revision !== Number(readState(db, 'revision')))
      throw new Error(
        'The archive changed. Refresh and review your artist selection again.',
      );
  }
  function profile(
    input: unknown,
    remove = false,
    preloaded?: ArtistEntriesSnapshot,
  ) {
    return db.transaction(() => {
      check(input);
      load(preloaded);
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
  function group(input: unknown, preloaded?: ArtistEntriesSnapshot) {
    return db.transaction(() => {
      check(input);
      load(preloaded);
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
      const validMember = (m: unknown): m is string => {
        if (!memberKey(m)) return false;
        const entry = entriesByKey.get(m);
        return (
          !!entry && (!entry.group_key || entry.group_key === config.group?.key)
        );
      };
      if (
        new Set(members).size !== members.length ||
        members.some((m) => !validMember(m)) ||
        !config.members.some((m) => members.includes(m.key))
      )
        throw new Error(
          config.group
            ? 'Choose ungrouped music artists and keep at least one current member in the group.'
            : 'Choose ungrouped music artists and include the current artist.',
        );
      const key = config.group?.key ?? `artist-group:${crypto.randomUUID()}`;
      if (config.group)
        db.query('DELETE FROM artist_groups WHERE key=?').run(key);
      saveGroup(db, {
        key,
        name: input.name.trim(),
        members: (members as string[]).toSorted(),
        updated_at: new Date().toISOString(),
      });
      bumpRevision(db);
      return { key };
    })();
  }
  function undo(input: unknown, preloaded?: ArtistEntriesSnapshot) {
    return db.transaction(() => {
      check(input);
      load(preloaded);
      const config = configuration(input.key);
      if (!config.group) throw new Error('This artist is not grouped.');
      db.query('DELETE FROM artist_groups WHERE key=?').run(input.key);
      db.query('DELETE FROM artist_profiles WHERE artist_key=?').run(input.key);
      db.query('DELETE FROM artist_origins WHERE artist_key=?').run(input.key);
      bumpRevision(db);
      return { key: config.members[0].key };
    })();
  }
  function getSearchNames() {
    if (!searchNames) searchNames = entries.map((e) => normalize(e.name));
    return searchNames;
  }
  function list(search: string) {
    load();
    const term = normalize(search);
    if (!term) {
      return {
        revision: cachedRevision,
        total: entries.length,
        entries: entries.slice(0, 100),
      };
    }
    const names = getSearchNames();
    let total = 0;
    const matches: ArtistEntry[] = [];
    for (let i = 0; i < names.length; i++) {
      if (!names[i].includes(term)) continue;
      total++;
      if (matches.length < 100) matches.push(entries[i]);
    }
    return {
      revision: cachedRevision,
      total,
      entries: matches,
    };
  }
  function snapshot() {
    load();
    return {
      revision: cachedRevision,
      entries,
    };
  }
  function has(key: string) {
    load();
    return hasInLoaded(entriesByKey, groupsByKey, key);
  }
  function validate(input: unknown) {
    check(input);
  }
  return {
    validate,
    configuration,
    find,
    profile,
    group,
    undo,
    list,
    has,
    snapshot,
    lookupSnapshot,
  };
}
