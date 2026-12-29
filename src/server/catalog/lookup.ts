import type { Database } from 'bun:sqlite';
import type {
  AlbumArtwork,
  CatalogItem,
  CatalogKind,
  CatalogSource,
  Ranking,
} from '../../shared/types';
import { readState } from '../database';
import {
  bumpAssociationsRevision,
  bumpCatalogRevision,
  displayCatalog,
  exportCatalog,
  slimCatalog,
} from './storage';
import {
  candidateName,
  isImageHidden,
  normalize,
  safeImage,
  validId,
  validate,
} from './validation';

const BULK_DELTA_THRESHOLD = 0.25;

type ArtistCredit = {
  name: string;
  source: CatalogSource;
  recovered_at: string;
  fetched_at: string | null;
};

export type TrackArtworkIndex = {
  hasTrackArtwork: boolean;
  trackWithArtwork: (
    name: string,
    artist: string,
    uri?: string | null,
  ) => CatalogItem | null;
};

export type CatalogSnapshot = {
  find: (
    kind: CatalogKind,
    name: string,
    artist: string,
    uri?: string | null,
  ) => CatalogItem | null;
  artistById: (id: string) => CatalogItem | null;
  artistCandidates: (names: string[]) => CatalogItem[];
  albumArtwork: (name: string, artist: string) => AlbumArtwork | null;
  trackArtworkIndex: () => TrackArtworkIndex;
  isEmpty: boolean;
};

function addRefcountedEntry(
  countsByOuter: Map<string, Map<string, number>>,
  companionByKey: Map<string, Set<string>>,
  outerKey: string,
  innerKey: string,
  companionKey: string,
  companionValue: string,
) {
  let counts = countsByOuter.get(outerKey);
  if (!counts) {
    counts = new Map();
    countsByOuter.set(outerKey, counts);
  }
  const prev = counts.get(innerKey) ?? 0;
  counts.set(innerKey, prev + 1);
  if (prev === 0) {
    let companion = companionByKey.get(companionKey);
    if (!companion) {
      companion = new Set();
      companionByKey.set(companionKey, companion);
    }
    companion.add(companionValue);
  }
}

function removeRefcountedEntry(
  countsByOuter: Map<string, Map<string, number>>,
  companionByKey: Map<string, Set<string>>,
  outerKey: string,
  innerKey: string,
  companionKey: string,
  companionValue: string,
): boolean {
  const counts = countsByOuter.get(outerKey);
  if (!counts) return false;
  const prev = counts.get(innerKey) ?? 0;
  if (prev <= 1) {
    counts.delete(innerKey);
    if (counts.size === 0) countsByOuter.delete(outerKey);
    const companion = companionByKey.get(companionKey);
    if (companion) {
      companion.delete(companionValue);
      if (companion.size === 0) companionByKey.delete(companionKey);
    }
  } else {
    counts.set(innerKey, prev - 1);
  }
  return true;
}

export function createCatalog(db: Database) {
  let revision: string | null = null;
  let loadedRev: number | null = null;
  let associationsRevision: string | null = null;
  let realById = new Map<string, CatalogItem>();
  let byId = new Map<string, CatalogItem>();
  let aliases = new Map<string, CatalogItem | null>();
  let aliasContributors = new Map<string, Map<string, number>>();
  let aliasesByTarget = new Map<string, Set<string>>();
  let artistNames = new Map<string, Set<string>>();
  let trackCandidates = new Map<string, Set<string>>();
  let artistNameCounts = new Map<string, Map<string, number>>();
  let artistCreditContributors = new Map<string, Map<string, ArtistCredit>>();
  let albumTracks = new Map<string, CatalogItem[]>();
  let tracksByAlbumId = new Map<string, Set<string>>();
  let albumArtworkCache = new Map<string, AlbumArtwork | null>();
  let artworkTrackByUri = new Map<string, CatalogItem>();
  let artworkTrackByKey = new Map<string, CatalogItem>();
  let associations = new Map<
    string,
    { track_id: string; selected_at: string }
  >();
  let associationsByTrackKey = new Map<string, string>();
  let associationsByTrackId = new Map<string, Set<string>>();

  const hasTrackArtworkOrOverride = (item: CatalogItem) =>
    safeImage(item.image) !== null || isImageHidden(item);
  const albumKey = (name: string, artist: string) =>
    JSON.stringify([normalize(artist), normalize(name)]);
  const associationKey = (name: string, artist: string) =>
    JSON.stringify([normalize(name), normalize(artist)]);
  const trackCandidateKey = (name: string, artist: string) =>
    JSON.stringify([candidateName(name), candidateName(artist)]);

  const recomputeArtworkTrackByKey = (trackKey: string) => {
    const assocTrackId = associationsByTrackKey.get(trackKey);
    if (assocTrackId !== undefined) {
      const selected = byId.get(`track:${assocTrackId}`);
      if (selected && hasTrackArtworkOrOverride(selected))
        artworkTrackByKey.set(trackKey, selected);
      else artworkTrackByKey.delete(trackKey);
      return;
    }
    const aliased = aliases.get(`track:${trackKey}`);
    if (aliased && hasTrackArtworkOrOverride(aliased))
      artworkTrackByKey.set(trackKey, aliased);
    else artworkTrackByKey.delete(trackKey);
  };

  const recomputeAlias = (aliasKey: string) => {
    const targets = aliasContributors.get(aliasKey);
    if (!targets || targets.size === 0) {
      aliases.delete(aliasKey);
    } else if (targets.size === 1) {
      const [onlyTarget] = targets.keys();
      const item = byId.get(onlyTarget);
      if (item) aliases.set(aliasKey, item);
      else aliases.delete(aliasKey);
    } else {
      aliases.set(aliasKey, null);
    }
    if (aliasKey.startsWith('track:')) {
      recomputeArtworkTrackByKey(aliasKey.slice(6));
    }
  };

  const addAlias = (
    aliasKey: string,
    targetKey: string,
    dirtyAliases: Set<string>,
  ) => {
    addRefcountedEntry(
      aliasContributors,
      aliasesByTarget,
      aliasKey,
      targetKey,
      targetKey,
      aliasKey,
    );
    dirtyAliases.add(aliasKey);
  };

  const removeAlias = (
    aliasKey: string,
    targetKey: string,
    dirtyAliases: Set<string>,
  ) => {
    if (
      removeRefcountedEntry(
        aliasContributors,
        aliasesByTarget,
        aliasKey,
        targetKey,
        targetKey,
        aliasKey,
      )
    ) {
      dirtyAliases.add(aliasKey);
    }
  };

  const queueAliasesForTarget = (
    targetKey: string,
    dirtyAliases: Set<string>,
  ) => {
    const targetAliases = aliasesByTarget.get(targetKey);
    if (!targetAliases) return;
    for (const aliasKey of targetAliases) {
      dirtyAliases.add(aliasKey);
    }
  };

  const addArtistName = (name: string, id: string) => {
    const key = candidateName(name);
    addRefcountedEntry(artistNameCounts, artistNames, key, id, key, id);
  };

  const removeArtistName = (name: string, id: string) => {
    const key = candidateName(name);
    removeRefcountedEntry(artistNameCounts, artistNames, key, id, key, id);
  };

  const addTrackCandidate = (item: CatalogItem) => {
    const key = trackCandidateKey(item.name, item.artist);
    let ids = trackCandidates.get(key);
    if (!ids) {
      ids = new Set();
      trackCandidates.set(key, ids);
    }
    ids.add(item.id);
  };

  const removeTrackCandidate = (item: CatalogItem) => {
    const key = trackCandidateKey(item.name, item.artist);
    const ids = trackCandidates.get(key);
    if (!ids) return;
    ids.delete(item.id);
    if (ids.size === 0) trackCandidates.delete(key);
  };

  const addAlbumTrack = (item: CatalogItem) => {
    if (!item.album?.trim() || !item.artist.trim()) return;
    const key = albumKey(item.album, item.artist);
    const tracks = albumTracks.get(key);
    if (!tracks) {
      albumTracks.set(key, [item]);
      return;
    }
    let lo = 0;
    let hi = tracks.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (tracks[mid].id < item.id) lo = mid + 1;
      else hi = mid;
    }
    if (lo < tracks.length && tracks[lo].id === item.id) tracks[lo] = item;
    else tracks.splice(lo, 0, item);
  };

  const removeAlbumTrack = (item: CatalogItem) => {
    if (!item.album?.trim() || !item.artist.trim()) return;
    const key = albumKey(item.album, item.artist);
    const tracks = albumTracks.get(key);
    if (!tracks) return;
    const idx = tracks.findIndex((t) => t.id === item.id);
    if (idx !== -1) tracks.splice(idx, 1);
    if (tracks.length === 0) albumTracks.delete(key);
  };

  const recomputeArtistIdentity = (
    artistId: string,
    dirtyAliases: Set<string>,
  ) => {
    const key = `artist:${artistId}`;
    const real = realById.get(key);
    if (real) {
      byId.set(key, real);
      queueAliasesForTarget(key, dirtyAliases);
      return;
    }
    const credits = artistCreditContributors.get(artistId);
    if (!credits || credits.size === 0) {
      byId.delete(key);
      queueAliasesForTarget(key, dirtyAliases);
      return;
    }
    let bestOwner: string | null = null;
    let bestCredit: ArtistCredit | null = null;
    for (const [ownerKey, credit] of credits) {
      if (bestOwner === null || ownerKey < bestOwner) {
        bestOwner = ownerKey;
        bestCredit = credit;
      }
    }
    const credit = bestCredit!;
    const synthetic: CatalogItem = {
      kind: 'artist',
      id: artistId,
      name: credit.name,
      artist: credit.name,
      album: null,
      album_id: null,
      image: null,
      genres: [],
      release_date: null,
      source: credit.source,
      recovered_at: credit.recovered_at,
      fields: {
        name: {
          source: credit.source,
          status: 'supplied',
          fetched_at: credit.fetched_at,
        },
      },
    };
    byId.set(key, synthetic);
    queueAliasesForTarget(key, dirtyAliases);
  };

  const addArtistCredits = (
    item: CatalogItem,
    dirtyArtistIds: Set<string>,
    dirtyAliases: Set<string>,
  ) => {
    const artists = item.artists;
    if (!artists?.length) return;
    let ownerKey: string | null = null;
    let source: CatalogSource | null = null;
    let fetched_at: string | null = null;
    let seenIds: Set<string> | null = null;
    for (const artist of artists) {
      if (!artist.name.trim()) continue;
      const targetKey = `artist:${artist.id}`;
      if (!realById.has(targetKey)) {
        if (!seenIds) {
          seenIds = new Set();
          ownerKey = `${item.kind}:${item.id}`;
          source = item.fields?.artists?.source ?? item.source;
          fetched_at =
            item.fields?.artists?.fetched_at ?? item.fetched_at ?? null;
        }
        if (!seenIds.has(artist.id)) {
          seenIds.add(artist.id);
          let credits = artistCreditContributors.get(artist.id);
          if (!credits) {
            credits = new Map();
            artistCreditContributors.set(artist.id, credits);
          }
          credits.set(ownerKey!, {
            name: artist.name,
            source: source!,
            recovered_at: item.recovered_at,
            fetched_at,
          });
          dirtyArtistIds.add(artist.id);
        }
      }
      addArtistName(artist.name, artist.id);
      addAlias(`artist:${normalize(artist.name)}`, targetKey, dirtyAliases);
    }
  };

  const removeArtistCredits = (
    item: CatalogItem,
    dirtyArtistIds: Set<string>,
    dirtyAliases: Set<string>,
  ) => {
    const artists = item.artists;
    if (!artists?.length) return;
    const ownerKey = `${item.kind}:${item.id}`;
    const removedIds = new Set<string>();
    for (const artist of artists) {
      if (!artist.name.trim()) continue;
      removeArtistName(artist.name, artist.id);
      removeAlias(
        `artist:${normalize(artist.name)}`,
        `artist:${artist.id}`,
        dirtyAliases,
      );
      removedIds.add(artist.id);
    }
    for (const artistId of removedIds) {
      const credits = artistCreditContributors.get(artistId);
      if (credits) {
        credits.delete(ownerKey);
        if (credits.size === 0) artistCreditContributors.delete(artistId);
      }
      dirtyArtistIds.add(artistId);
    }
  };

  const applyItem = (
    item: CatalogItem,
    dirtyArtistIds: Set<string>,
    dirtyAliases: Set<string>,
  ) => {
    const key = `${item.kind}:${item.id}`;
    const prev = realById.get(key);

    if (item.kind === 'artist') {
      if (prev) {
        removeArtistName(prev.name, prev.id);
        if (prev.source !== 'owner-selection')
          removeAlias(`artist:${normalize(prev.name)}`, key, dirtyAliases);
      }
      realById.set(key, item);
      byId.set(key, item);
      artistCreditContributors.delete(item.id);
      addArtistName(item.name, item.id);
      if (item.source !== 'owner-selection')
        addAlias(`artist:${normalize(item.name)}`, key, dirtyAliases);
      queueAliasesForTarget(key, dirtyAliases);
      return;
    }

    if (item.kind === 'album') {
      const wasNewAlbum = !prev;
      if (prev) removeArtistCredits(prev, dirtyArtistIds, dirtyAliases);
      realById.set(key, item);
      byId.set(key, item);
      if (wasNewAlbum) {
        const trackIds = tracksByAlbumId.get(item.id);
        if (trackIds) {
          for (const trackId of trackIds) {
            const track = realById.get(`track:${trackId}`);
            if (track && track.album) {
              addAlias(
                `album:${normalize(track.artist)}:${normalize(track.album)}`,
                key,
                dirtyAliases,
              );
            }
          }
        }
      } else {
        queueAliasesForTarget(key, dirtyAliases);
      }
      addArtistCredits(item, dirtyArtistIds, dirtyAliases);
      return;
    }

    // item.kind === 'track'
    if (prev) {
      removeTrackCandidate(prev);
      removeAlbumTrack(prev);
      if (prev.album_id && prev.album) {
        const set = tracksByAlbumId.get(prev.album_id);
        if (set) {
          set.delete(prev.id);
          if (set.size === 0) tracksByAlbumId.delete(prev.album_id);
        }
        if (realById.has(`album:${prev.album_id}`)) {
          removeAlias(
            `album:${normalize(prev.artist)}:${normalize(prev.album)}`,
            `album:${prev.album_id}`,
            dirtyAliases,
          );
        }
      }
      removeAlias(
        `track:${normalize(prev.artist)}:${normalize(prev.name)}`,
        key,
        dirtyAliases,
      );
      removeArtistCredits(prev, dirtyArtistIds, dirtyAliases);
    }

    realById.set(key, item);
    byId.set(key, item);
    addTrackCandidate(item);
    const uriKey = `spotify:track:${item.id}`;
    if (hasTrackArtworkOrOverride(item)) artworkTrackByUri.set(uriKey, item);
    else artworkTrackByUri.delete(uriKey);
    addAlbumTrack(item);
    addAlias(
      `track:${normalize(item.artist)}:${normalize(item.name)}`,
      key,
      dirtyAliases,
    );
    if (item.album_id && item.album) {
      let set = tracksByAlbumId.get(item.album_id);
      if (!set) {
        set = new Set();
        tracksByAlbumId.set(item.album_id, set);
      }
      set.add(item.id);
      if (realById.has(`album:${item.album_id}`)) {
        addAlias(
          `album:${normalize(item.artist)}:${normalize(item.album)}`,
          `album:${item.album_id}`,
          dirtyAliases,
        );
      }
    }
    const assocKeys = associationsByTrackId.get(item.id);
    if (assocKeys) {
      for (const trackKey of assocKeys) {
        recomputeArtworkTrackByKey(trackKey);
      }
    }
    addArtistCredits(item, dirtyArtistIds, dirtyAliases);
  };

  const applyItems = (items: CatalogItem[]) => {
    const dirtyArtistIds = new Set<string>();
    const dirtyAliases = new Set<string>();
    for (const item of items) {
      if (item.kind === 'artist') applyItem(item, dirtyArtistIds, dirtyAliases);
    }
    for (const item of items) {
      if (item.kind !== 'artist') applyItem(item, dirtyArtistIds, dirtyAliases);
    }
    for (const artistId of dirtyArtistIds) {
      recomputeArtistIdentity(artistId, dirtyAliases);
    }
    for (const aliasKey of dirtyAliases) {
      recomputeAlias(aliasKey);
    }
  };

  const reloadAssociations = () => {
    const affectedTrackKeys = new Set<string>(associationsByTrackKey.keys());
    associations = new Map();
    associationsByTrackKey = new Map();
    associationsByTrackId = new Map();
    const savedAssociations = db
      .query(
        'SELECT name, artist, track_id, selected_at FROM catalog_associations',
      )
      .all() as Array<{
      name: string;
      artist: string;
      track_id: string;
      selected_at: string;
    }>;
    for (const row of savedAssociations) {
      associations.set(associationKey(row.name, row.artist), {
        track_id: row.track_id,
        selected_at: row.selected_at,
      });
      const trackKey = `${normalize(row.artist)}:${normalize(row.name)}`;
      associationsByTrackKey.set(trackKey, row.track_id);
      let keysForTrack = associationsByTrackId.get(row.track_id);
      if (!keysForTrack) {
        keysForTrack = new Set();
        associationsByTrackId.set(row.track_id, keysForTrack);
      }
      keysForTrack.add(trackKey);
      affectedTrackKeys.add(trackKey);
    }
    for (const trackKey of affectedTrackKeys) {
      recomputeArtworkTrackByKey(trackKey);
    }
  };

  const fullLoad = (
    current: string | null,
    currentRev: number | null,
    currentAssocRev: string | null,
  ) => {
    revision = current;
    loadedRev = currentRev;
    associationsRevision = currentAssocRev;
    realById = new Map();
    byId = new Map();
    aliases = new Map();
    aliasContributors = new Map();
    aliasesByTarget = new Map();
    artistNames = new Map();
    trackCandidates = new Map();
    artistNameCounts = new Map();
    artistCreditContributors = new Map();
    albumTracks = new Map();
    tracksByAlbumId = new Map();
    albumArtworkCache = new Map();
    artworkTrackByUri = new Map();
    artworkTrackByKey = new Map();
    associations = new Map();
    associationsByTrackKey = new Map();
    associationsByTrackId = new Map();
    const items = exportCatalog(db).map(displayCatalog);
    applyItems(items);
    reloadAssociations();
  };

  function load() {
    const current = readState(db, 'catalog_revision');
    if (revision === current) return;
    const currentRev =
      current !== null && /^\d+$/.test(current) ? Number(current) : null;
    const currentAssocRev = readState(db, 'associations_revision');

    if (
      revision === null ||
      loadedRev === null ||
      currentRev === null ||
      !Number.isSafeInteger(currentRev) ||
      currentRev < loadedRev
    ) {
      fullLoad(current, currentRev, currentAssocRev);
      return;
    }

    const changedCount = db
      .query<{ n: number }, [number]>(
        'SELECT COUNT(*) AS n FROM catalog WHERE updated_rev > ?',
      )
      .get(loadedRev)!.n;

    if (
      changedCount > 1 &&
      realById.size > 0 &&
      changedCount > realById.size * BULK_DELTA_THRESHOLD
    ) {
      fullLoad(current, currentRev, currentAssocRev);
      return;
    }

    if (changedCount > 0) {
      const deltaRows = db
        .query<{ data_json: string }, [number]>(
          'SELECT data_json FROM catalog WHERE updated_rev > ?',
        )
        .all(loadedRev);
      const deltaItems = deltaRows.map((row) =>
        displayCatalog(validate(JSON.parse(row.data_json))),
      );
      if (deltaItems.length > 1) {
        deltaItems.sort((a, b) =>
          a.kind < b.kind
            ? -1
            : a.kind > b.kind
              ? 1
              : a.id < b.id
                ? -1
                : a.id > b.id
                  ? 1
                  : 0,
        );
      }
      applyItems(deltaItems);
    }

    albumArtworkCache = new Map();
    if (associationsRevision !== currentAssocRev) {
      reloadAssociations();
      associationsRevision = currentAssocRev;
    }

    revision = current;
    loadedRev = currentRev;
  }
  function artistCandidatesInLoaded(
    loadedById: Map<string, CatalogItem>,
    loadedArtistNames: Map<string, Set<string>>,
    names: string[],
  ) {
    const ids = new Set(
      names.flatMap((name) => [
        ...(loadedArtistNames.get(candidateName(name)) ?? []),
      ]),
    );
    return [...ids]
      .map((id) => loadedById.get(`artist:${id}`)!)
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }
  function artistCandidates(names: string[]) {
    load();
    return artistCandidatesInLoaded(byId, artistNames, names);
  }
  function artistById(id: string) {
    load();
    return byId.get(`artist:${id}`) ?? null;
  }
  function association(name: string, artist: string) {
    load();
    const saved = associations.get(associationKey(name, artist));
    return saved ? { ...saved } : null;
  }
  function candidates(name: string, artist: string) {
    load();
    const ids = trackCandidates.get(trackCandidateKey(name, artist));
    if (!ids) return [];
    return [...ids]
      .map((id) => byId.get(`track:${id}`)!)
      .sort(
        (a, b) =>
          (a.album || '').localeCompare(b.album || '') ||
          a.id.localeCompare(b.id),
      );
  }
  function select(name: unknown, artist: unknown, id: unknown, remove = false) {
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof artist !== 'string' ||
      !artist.trim()
    )
      throw new Error('Track and artist names are required.');
    if (
      !remove &&
      (!validId(id) || !candidates(name, artist).some((c) => c.id === id))
    )
      throw new Error('Choose a saved edition matching this track and artist.');
    return db.transaction(() => {
      if (remove)
        db.query(
          'DELETE FROM catalog_associations WHERE name=? AND artist=?',
        ).run(normalize(name), normalize(artist));
      else
        db.query(
          'INSERT INTO catalog_associations VALUES (?,?,?,?) ON CONFLICT(name,artist) DO UPDATE SET track_id=excluded.track_id,selected_at=excluded.selected_at',
        ).run(
          normalize(name),
          normalize(artist),
          id as string,
          new Date().toISOString(),
        );
      bumpAssociationsRevision(db);
      bumpCatalogRevision(db);
    })();
  }
  function trackArtworkIndexInLoaded(
    byUri: Map<string, CatalogItem>,
    byKey: Map<string, CatalogItem>,
  ): TrackArtworkIndex {
    return {
      hasTrackArtwork: byUri.size > 0,
      trackWithArtwork(
        name: string,
        artist: string,
        uri: string | null = null,
      ): CatalogItem | null {
        if (!byUri.size) return null;
        if (uri && !uri.startsWith('local:music:'))
          return byUri.get(uri) ?? null;
        if (!byKey.size) return null;
        return byKey.get(`${normalize(artist)}:${normalize(name)}`) ?? null;
      },
    };
  }
  /**
   * Saved tracks that carry artwork (or a hidden-artwork override), from one
   * catalog read. Callers scanning many rows use the returned lookup, which
   * never re-reads the catalog revision, so a build pays for one load.
   */
  function trackArtworkIndex(): TrackArtworkIndex {
    load();
    return trackArtworkIndexInLoaded(artworkTrackByUri, artworkTrackByKey);
  }
  function findInLoaded(
    loadedById: Map<string, CatalogItem>,
    loadedAliases: Map<string, CatalogItem | null>,
    loadedAssociations: Map<string, { track_id: string; selected_at: string }>,
    kind: CatalogKind,
    name: string,
    artist: string,
    uri: string | null = null,
  ) {
    if (kind === 'track' && uri && !uri.startsWith('local:music:')) {
      const match = uri.match(/^spotify:track:([a-zA-Z0-9]{22})$/);
      // A known URI must never fall back to an unrelated namesake.
      return match ? (loadedById.get(`track:${match[1]}`) ?? null) : null;
    }
    const normalizedName = normalize(name);
    if (kind === 'artist')
      return loadedAliases.get(`artist:${normalizedName}`) ?? null;
    const normalizedArtist = normalize(artist);
    if (kind === 'track' && loadedAssociations.size) {
      const selected = loadedAssociations.get(
        JSON.stringify([normalizedName, normalizedArtist]),
      );
      if (selected) return loadedById.get('track:' + selected.track_id) ?? null;
    }
    return (
      loadedAliases.get(`${kind}:${normalizedArtist}:${normalizedName}`) ?? null
    );
  }
  function find(
    kind: CatalogKind,
    name: string,
    artist: string,
    uri: string | null = null,
  ) {
    load();
    return findInLoaded(byId, aliases, associations, kind, name, artist, uri);
  }
  // Artwork is presentation evidence, not an edition selection. Keep ambiguous
  // catalog identities unresolved while reusing covers from exact album credits.
  function albumArtworkInLoaded(
    loadedById: Map<string, CatalogItem>,
    loadedAliases: Map<string, CatalogItem | null>,
    loadedAssociations: Map<string, { track_id: string; selected_at: string }>,
    loadedAlbumTracks: Map<string, CatalogItem[]>,
    loadedAlbumArtworkCache: Map<string, AlbumArtwork | null>,
    name: string,
    artist: string,
  ): AlbumArtwork | null {
    const key = albumKey(name, artist);
    if (loadedAlbumArtworkCache.has(key))
      return loadedAlbumArtworkCache.get(key)!;
    const album = findInLoaded(
      loadedById,
      loadedAliases,
      loadedAssociations,
      'album',
      name,
      artist,
    );
    const covers = new Map<string, { count: number; track: string }>();
    if (!safeImage(album?.image) && !isImageHidden(album)) {
      for (const track of loadedAlbumTracks.get(key) ?? []) {
        if (album && track.album_id !== album.id) continue;
        // A track-specific manual image must not become an album-wide override.
        if (isImageHidden(track) || safeImage(track.overrides?.image) !== null)
          continue;
        const saved = track.album_id
          ? loadedById.get('album:' + track.album_id)
          : null;
        if (isImageHidden(saved)) continue;
        const image = safeImage(saved?.image) ?? safeImage(track.image);
        if (!image) continue;
        const cover = covers.get(image) ?? { count: 0, track: track.id };
        cover.count++;
        covers.set(image, cover);
      }
    }
    // Favor the cover supported by the most saved tracks; break ties stably.
    const best = [...covers].sort(
      ([a, x], [b, y]) => y.count - x.count || a.localeCompare(b),
    )[0];
    const artwork = best
      ? { image: best[0], source_track_id: best[1].track }
      : null;
    loadedAlbumArtworkCache.set(key, artwork);
    return artwork;
  }
  function snapshot(): CatalogSnapshot {
    load();
    const loadedById = byId;
    const loadedAliases = aliases;
    const loadedAssociations = associations;
    const loadedArtistNames = artistNames;
    const loadedAlbumTracks = albumTracks;
    const loadedAlbumArtworkCache = albumArtworkCache;
    const loadedArtworkTrackByUri = artworkTrackByUri;
    const loadedArtworkTrackByKey = artworkTrackByKey;
    return {
      find: (
        kind: CatalogKind,
        name: string,
        artist: string,
        uri: string | null = null,
      ) =>
        findInLoaded(
          loadedById,
          loadedAliases,
          loadedAssociations,
          kind,
          name,
          artist,
          uri,
        ),
      artistById: (id: string) => loadedById.get(`artist:${id}`) ?? null,
      artistCandidates: (names: string[]) =>
        artistCandidatesInLoaded(loadedById, loadedArtistNames, names),
      albumArtwork: (name: string, artist: string) =>
        albumArtworkInLoaded(
          loadedById,
          loadedAliases,
          loadedAssociations,
          loadedAlbumTracks,
          loadedAlbumArtworkCache,
          name,
          artist,
        ),
      trackArtworkIndex: () =>
        trackArtworkIndexInLoaded(
          loadedArtworkTrackByUri,
          loadedArtworkTrackByKey,
        ),
      isEmpty: loadedById.size === 0,
    };
  }
  function albumArtwork(name: string, artist: string): AlbumArtwork | null {
    load();
    return albumArtworkInLoaded(
      byId,
      aliases,
      associations,
      albumTracks,
      albumArtworkCache,
      name,
      artist,
    );
  }
  const decorate = <T extends Ranking>(
    kind: CatalogKind,
    items: T[],
    snap?: CatalogSnapshot,
  ) => {
    if (!items.length) return [];
    const resolved = snap ?? snapshot();
    return items.map((item) => ({
      ...item,
      ...(kind === 'album'
        ? { album_artwork: resolved.albumArtwork(item.name, item.artist) }
        : {}),
      catalog: slimCatalog(
        resolved.find(
          kind,
          item.name,
          item.artist,
          kind === 'track' ? item.uri || item.key : null,
        ),
      ),
    }));
  };
  return {
    find,
    trackArtworkIndex,
    albumArtwork,
    decorate,
    candidates,
    association,
    select,
    artistCandidates,
    artistById,
    snapshot,
  };
}
