import { db } from './db';

export interface DetectionResult {
    tracks: number;
    artists: number;
    albums: number;
}

const BATCH_SIZE = 100;
const MAX_ATTEMPTS = 3;

export interface QueueBatch {
    ids: string[];
    uris: (string | null)[];
}

/**
 * Scans the database for entities with missing enrichment data and inserts
 * them into the enrichment_queue table. Safe to call repeatedly (idempotent).
 */
export function detectAndEnqueue(lite: boolean = false): DetectionResult {
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    // 1. Detect Tracks
    let tracksRes;
    if (lite) {
        // GROUP BY album_id ensures only 1 track per album enters the queue
        tracksRes = db.query(`
            INSERT OR IGNORE INTO enrichment_queue (entity_type, entity_id, uri, status)
            SELECT 'track', id, uri, 'pending'
            FROM tracks
            WHERE (album_image IS NULL OR album_image = '')
              AND not_found = 0
              AND is_local = 0
              AND (last_sync_at IS NULL OR last_sync_at < $cutoff)
            GROUP BY album_id
        `).run({ $cutoff: oneDayAgo });
    } else {
        tracksRes = db.query(`
            INSERT OR IGNORE INTO enrichment_queue (entity_type, entity_id, uri, status)
            SELECT 'track', id, uri, 'pending'
            FROM tracks
            WHERE (album_image IS NULL OR album_image = '')
              AND not_found = 0
              AND is_local = 0
              AND (last_sync_at IS NULL OR last_sync_at < $cutoff)
        `).run({ $cutoff: oneDayAgo });
    }

    // 2. Detect Artists
    const artistsRes = db.query(`
        INSERT OR IGNORE INTO enrichment_queue (entity_type, entity_id, status)
        SELECT 'artist', id, 'pending'
        FROM artists
        WHERE (image IS NULL OR image = '')
          AND not_found = 0
          AND (last_sync_at IS NULL OR last_sync_at < $cutoff)
    `).run({ $cutoff: oneDayAgo });

    // 3. Detect Albums (from albums table)
    const albumsRes = db.query(`
        INSERT OR IGNORE INTO enrichment_queue (entity_type, entity_id, status)
        SELECT 'album', id, 'pending'
        FROM albums
        WHERE (image IS NULL OR image = '')
          AND not_found = 0
          AND (last_sync_at IS NULL OR last_sync_at < $cutoff)
    `).run({ $cutoff: oneDayAgo });

    // 4. Detect Albums (from play_history not yet in albums table)
    const phAlbumsRes = db.query(`
        INSERT OR IGNORE INTO enrichment_queue (entity_type, entity_id, status)
        SELECT DISTINCT 'album', ph.album_id, 'pending'
        FROM play_history ph
        WHERE ph.album_id IS NOT NULL
          AND ph.album_id != ''
          AND NOT EXISTS (
              SELECT 1 FROM albums a 
              WHERE a.id = ph.album_id 
                AND (a.not_found = 1 OR (a.last_sync_at IS NOT NULL AND a.last_sync_at > $cutoff))
          )
    `).run({ $cutoff: oneDayAgo });

    return {
        tracks: (tracksRes as any).changes || 0,
        artists: (artistsRes as any).changes || 0,
        albums: ((albumsRes as any).changes || 0) + ((phAlbumsRes as any).changes || 0),
    };
}

/**
 * Returns a list of pending items for manual enrichment inspection.
 * Does NOT claim them.
 */
export function getPendingItems(entityType: 'track' | 'artist' | 'album', limit: number = 100): string[] {
    const rows = db.query(`
        SELECT entity_id FROM enrichment_queue 
        WHERE entity_type = ? AND status = 'pending'
        ORDER BY enqueued_at ASC
        LIMIT ?
    `).all(entityType, limit) as { entity_id: string }[];
    return rows.map(r => r.entity_id);
}

/**
 * Claims the next batch of pending items for a given entity type.
 * Atomically marks them as 'processing' to prevent double-processing.
 */
export function claimNextBatch(entityType: 'track' | 'artist' | 'album'): QueueBatch {
    // Recover stale 'processing' items older than 10 minutes (handles crashes)
    db.query(`
        UPDATE enrichment_queue
        SET status = 'pending', updated_at = CURRENT_TIMESTAMP
        WHERE entity_type = $type
          AND status = 'processing'
          AND updated_at < datetime('now', '-10 minutes')
    `).run({ $type: entityType });

    return db.transaction(() => {
        const pending = db.query(`
            SELECT entity_id, uri
            FROM enrichment_queue
            WHERE entity_type = $type
              AND status = 'pending'
              AND attempts < $maxAttempts
            LIMIT $limit
        `).all({ $type: entityType, $maxAttempts: MAX_ATTEMPTS, $limit: BATCH_SIZE }) as { entity_id: string, uri: string | null }[];

        if (pending.length === 0) return { ids: [], uris: [] };

        const ids = pending.map(r => r.entity_id);
        const placeholders = ids.map(() => '?').join(', ');
        
        db.run(`
            UPDATE enrichment_queue
            SET status = 'processing', attempts = attempts + 1, updated_at = CURRENT_TIMESTAMP
            WHERE entity_type = ? AND entity_id IN (${placeholders})
        `, [entityType, ...ids]);

        return {
            ids: pending.map(r => r.entity_id),
            uris: pending.map(r => r.uri),
        };
    })();
}

/**
 * Marks a list of queue items as 'done'.
 */
export function markDone(entityType: 'track' | 'artist' | 'album', ids: string[]): void {
    if (ids.length === 0) return;
    const placeholders = ids.map(() => '?').join(', ');
    db.run(`
        UPDATE enrichment_queue
        SET status = 'done', updated_at = CURRENT_TIMESTAMP
        WHERE entity_type = ? AND entity_id IN (${placeholders})
    `, [entityType, ...ids]);
}

/**
 * Marks a list of queue items as 'failed'.
 */
export function markFailed(entityType: 'track' | 'artist' | 'album', ids: string[], message?: string): void {
    if (ids.length === 0) return;
    const placeholders = ids.map(() => '?').join(', ');
    db.run(`
        UPDATE enrichment_queue
        SET status = 'failed', error_message = ?, updated_at = CURRENT_TIMESTAMP
        WHERE entity_type = ? AND entity_id IN (${placeholders})
    `, [message || null, entityType, ...ids]);
}

/**
 * Returns a summary of the current queue state.
 */
export function getQueueStats() {
    const rows = db.query(`
        SELECT entity_type, status, COUNT(*) as count
        FROM enrichment_queue
        GROUP BY entity_type, status
    `).all() as { entity_type: string, status: string, count: number }[];

    const stats: Record<string, Record<string, number>> = {
        track: { pending: 0, processing: 0, done: 0, failed: 0 },
        artist: { pending: 0, processing: 0, done: 0, failed: 0 },
        album: { pending: 0, processing: 0, done: 0, failed: 0 },
    };

    for (const row of rows) {
        if (stats[row.entity_type]) {
            stats[row.entity_type][row.status] = row.count;
        }
    }
    return stats;
}
