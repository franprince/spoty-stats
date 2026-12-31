import type { Database } from 'bun:sqlite';
import { readRevisionState, type RevisionState } from './database';

export interface MetadataCoverage {
  tracks: number;
  events: number | null;
  tracks_with_artwork: number | null;
  events_with_artwork: number | null;
}

export interface BacklogCandidate {
  id: string;
  n: number;
}

export interface ArchiveTrackCounts {
  key: string;
  counts: Map<string, number>;
  tracks: number;
  events: number;
}

export interface MetadataCoverageScanResult {
  coverage: MetadataCoverage;
  key: string;
  archiveKey: string;
}

export interface BacklogCandidatesScanResult {
  candidates: BacklogCandidate[];
  archiveKey: string;
}

export function archiveRevisionKey(state: RevisionState): string {
  return `${state.revision ?? ''}\0${state.revision_lineage ?? ''}`;
}

export function coverageRevisionKey(state: RevisionState): string {
  return `${archiveRevisionKey(state)}\0${state.catalog_revision ?? ''}\0${state.catalog_lineage ?? ''}`;
}

/**
 * Revision-keyed read-only metadata scanner shared by the dedicated metadata
 * worker and local synchronous fallback paths.
 */
export function createMetadataScanner(db: Database) {
  let archiveTrackCountsCache: ArchiveTrackCounts | null = null;

  function archiveTrackCounts(archiveKey: string): ArchiveTrackCounts {
    if (archiveTrackCountsCache && archiveTrackCountsCache.key === archiveKey) {
      return archiveTrackCountsCache;
    }
    const rows = db
      .query<{ id: string; n: number }, []>(
        `SELECT substr(uri,15) AS id,COUNT(*) AS n FROM effective_events
        WHERE content_type='music' AND uri>='spotify:track:' AND uri<'spotify:track;'
        GROUP BY uri`,
      )
      .all();
    const counts = new Map<string, number>();
    let events = 0;
    for (const row of rows) {
      counts.set(row.id, row.n);
      events += row.n;
    }
    archiveTrackCountsCache = {
      key: archiveKey,
      counts,
      tracks: rows.length,
      events,
    };
    return archiveTrackCountsCache;
  }

  function coverage(): MetadataCoverageScanResult {
    const state = readRevisionState(db);
    const archiveKey = archiveRevisionKey(state);
    const key = coverageRevisionKey(state);
    const trackCounts = archiveTrackCounts(archiveKey);
    if (trackCounts.tracks === 0) {
      return {
        coverage: {
          tracks: 0,
          events: null,
          tracks_with_artwork: null,
          events_with_artwork: null,
        },
        key,
        archiveKey,
      };
    }
    let tracks_with_artwork = 0;
    let events_with_artwork = 0;
    const rows = db
      .query<{ id: string }, []>(
        "SELECT id FROM catalog WHERE kind='track' AND has_image=1",
      )
      .all();
    for (const row of rows) {
      const count = trackCounts.counts.get(row.id);
      if (count !== undefined) {
        tracks_with_artwork += 1;
        events_with_artwork += count;
      }
    }
    return {
      coverage: {
        tracks: trackCounts.tracks,
        events: trackCounts.events,
        tracks_with_artwork,
        events_with_artwork,
      },
      key,
      archiveKey,
    };
  }

  function selectBacklogCandidates(
    currentNow: number,
    limit: number,
  ): BacklogCandidatesScanResult {
    const state = readRevisionState(db);
    const archiveKey = archiveRevisionKey(state);
    const trackCounts = archiveTrackCounts(archiveKey);
    if (trackCounts.tracks === 0 || limit <= 0) {
      return { candidates: [], archiveKey };
    }

    const excludedJobs = new Set<string>();
    const jobRows = db
      .query<{ id: string }, [number]>(
        `SELECT substr(job_key, 19) AS id FROM metadata_jobs
        WHERE job_key>='spotify-api:track:' AND job_key<'spotify-api:track;'
          AND NOT COALESCE(status IN ('done','failed','unavailable') AND next_attempt<=?, 0)`,
      )
      .all(currentNow);
    for (const row of jobRows) {
      excludedJobs.add(row.id);
    }

    const catalogByTrack = new Map<
      string,
      { has_image: number; has_album_id: number; has_release_date: number }
    >();
    const catalogRows = db
      .query<
        {
          id: string;
          has_image: number;
          has_album_id: number;
          has_release_date: number;
        },
        []
      >(
        "SELECT id, has_image, has_album_id, has_release_date FROM catalog WHERE kind='track'",
      )
      .all();
    for (const row of catalogRows) {
      catalogByTrack.set(row.id, row);
    }

    const candidates: Array<{
      id: string;
      n: number;
      missingArtwork: number;
    }> = [];
    for (const [id, n] of trackCounts.counts) {
      if (excludedJobs.has(id)) continue;
      const cat = catalogByTrack.get(id);
      if (
        cat &&
        cat.has_image !== 0 &&
        cat.has_album_id !== 0 &&
        cat.has_release_date !== 0
      ) {
        continue;
      }
      candidates.push({
        id,
        n,
        missingArtwork: !cat || cat.has_image === 0 ? 1 : 0,
      });
    }

    // Match SQL ORDER BY (c.id IS NULL OR c.has_image=0) DESC, h.n DESC, h.uri ASC.
    // Since h.uri = 'spotify:track:' || h.id, binary order on h.uri equals binary order on h.id.
    candidates.sort((a, b) => {
      if (a.missingArtwork !== b.missingArtwork) {
        return b.missingArtwork - a.missingArtwork;
      }
      if (a.n !== b.n) return b.n - a.n;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    return {
      candidates: candidates.slice(0, limit).map(({ id, n }) => ({ id, n })),
      archiveKey,
    };
  }

  return {
    archiveTrackCounts,
    coverage,
    selectBacklogCandidates,
  };
}
