import type { Database } from 'bun:sqlite';
import { readRevisionState, type RevisionState } from './database';

export interface MetadataCoverage {
  tracks: number;
  events: number | null;
  tracks_with_artwork: number | null;
  events_with_artwork: number | null;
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

  return {
    archiveTrackCounts,
    coverage,
  };
}
