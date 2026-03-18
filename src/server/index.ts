import { coolifyServe } from '../../modules/coolify-adapter';
import { join } from 'node:path';
import { initDb, db, getQueryStats } from './db';
import { syncRecentActivity, syncTopItems } from './sync';
import { calculateAndCacheDashboardStats, getCachedDashboardStats } from './dashboardStats';
import { enrichTracksViaPlaylist } from './playlistEnrich';
import {
    detectAndEnqueue,
    claimNextBatch,
    markDone,
    markFailed,
    getQueueStats
} from './enrichmentQueue';

// initDb will be called after coolifyServe to ensure DB_PATH is set

let isSyncing = false;
let isEnriching = false;

// Helpers to check status without exposing mutable variables directly
export const getWorkerStatus = () => ({
    isSyncing,
    isEnriching
});

const updateWeeklyChampions = (modifier: string) => {
    console.log('[STATS] Calculating finished weekly champions...');
    try {
        db.query(`
            INSERT OR REPLACE INTO weekly_champions (week, track_id, track_name, artist_names, album_image, play_count)
            WITH WeeklyStats AS (
                SELECT 
                    strftime('%Y-W%W', played_at, $modifier) as week,
                    track_id,
                    track_name,
                    artist_names,
                    album_image,
                    COUNT(*) as play_count
                FROM play_history
                GROUP BY week, track_id
            ),
            RankedWeekly AS (
                SELECT *,
                       ROW_NUMBER() OVER (PARTITION BY week ORDER BY play_count DESC) as rank
                FROM WeeklyStats
            )
            SELECT week, track_id, track_name, artist_names, album_image, play_count
            FROM RankedWeekly
            WHERE rank = 1 AND week < strftime('%Y-W%W', 'now', $modifier)
        `).run({ $modifier: modifier });
        console.log('[STATS] Weekly champions cache updated (finished weeks only).');
    } catch (e) {
        console.error('[STATS] Weekly champion calculation failed:', e);
    }
};

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const SSR_CACHE = new Map<string, { html: string, expires: number }>();
const REVALIDATE_TIME = 5 * 60 * 1000; // 5 minutes

// Initialize DB BEFORE starting the server
initDb();
updateWeeklyChampions('+00:00'); // Initial calculation of finished weeks
calculateAndCacheDashboardStats('+00:00'); // Check/Init cache

const INTERNAL_SECRET = process.env.INTERNAL_SECRET;
if (!INTERNAL_SECRET && process.env.NODE_ENV === 'production') {
    throw new Error('INTERNAL_SECRET environment variable must be set in production.');
}
const EFFECTIVE_SECRET = INTERNAL_SECRET || 'dev-secret-123';

export const SPOTIFY_API = process.env.SPOTIFY_API_URL || 'https://api.spotify.com/v1';

let rateLimitResetTime = 0;

export async function fetchWithRetry(url: string, options: any, retries = 3, attempt = 0): Promise<Response> {
    const now = Date.now();
    if (rateLimitResetTime > now) {
        const waitMs = rateLimitResetTime - now;
        console.warn(`[RATE-LIMIT] Global backoff active. Waiting ${Math.ceil(waitMs / 1000)}s...`);
        await new Promise(r => setTimeout(r, waitMs));
    }

    try {
        const res = await fetch(url, options);

        if (res.status === 429) {
            const retryAfter = parseInt(res.headers.get('Retry-After') || '5');
            rateLimitResetTime = Date.now() + (retryAfter * 1000) + 1000; // Add 1s buffer
            console.warn(`[RATE-LIMIT] 429 Received. Retrying in ${retryAfter}s...`);

            if (retries > 0) {
                await new Promise(r => setTimeout(r, retryAfter * 1000 + 1000));
                return fetchWithRetry(url, options, retries - 1, attempt + 1);
            }
        }

        return res;
    } catch (e) {
        if (retries > 0) {
            // Exponential backoff: 1s, 2s, 4s … capped at 30s
            const backoffMs = Math.min(1000 * Math.pow(2, attempt), 30_000);
            console.error(`[FETCH] Error: ${e}. Retry in ${backoffMs}ms (${retries} left)`);
            await new Promise(r => setTimeout(r, backoffMs));
            return fetchWithRetry(url, options, retries - 1, attempt + 1);
        }
        throw e;
    }
}

async function fetchWithCache(url: string, token: string, ttlSeconds: number) {
    const cached = db.query(`SELECT value, updated_at FROM spotify_cache WHERE key = ?`).get(url) as { value: string, updated_at: string } | undefined;

    if (cached) {
        const updatedAtStr = cached.updated_at.includes(' ') ? cached.updated_at.replace(' ', 'T') + 'Z' : cached.updated_at;
        const updatedAt = new Date(updatedAtStr).getTime();
        const age = (Date.now() - updatedAt) / 1000;
        if (age < ttlSeconds) {
            return JSON.parse(cached.value);
        }
    }

    const res = await fetchWithRetry(url, {
        headers: { Authorization: `Bearer ${token}` }
    });

    if (!res.ok) {
        if (cached) return JSON.parse(cached.value);
        throw new Error(`Spotify API error: ${res.status}`);
    }

    const data = await res.json();
    db.query(`INSERT OR REPLACE INTO spotify_cache (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)`).run(url, JSON.stringify(data));
    return data;
}


export async function enrichArtistsBatch(ids: string[], token: string, force: boolean = false) {
    if (ids.length === 0) return { results: [], fetched: 0, cached: 0, failed: 0 };
    const now = new Date().toISOString();
    const results: any[] = [];
    let fetched = 0;
    let cachedCount = 0;
    let failedCount = 0;

    const candidates = force ? ids : ids.filter(id => {
        const cached = db.query(`SELECT last_sync_at, not_found FROM artists WHERE id = ?`).get(id) as { last_sync_at: string, not_found: number } | undefined;
        if (cached) {
            if (cached.not_found) return false;
            const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).getTime();
            if (cached.last_sync_at && new Date(cached.last_sync_at).getTime() > oneDayAgo) return false;
        }
        return true;
    });

    if (candidates.length === 0) return { results: [], fetched: 0, cached: 0, failed: 0 };

    const trulyMissing: string[] = [];
    const foundIds = new Set();

    for (const id of candidates) {
        const cacheKey = `spotify:artist:${id}`;
        const cached = db.query(`SELECT value, updated_at FROM spotify_cache WHERE key = ?`).get(cacheKey) as { value: string, updated_at: string } | undefined;

        if (cached && !force) {
            const updatedAtStr = cached.updated_at.includes(' ') ? cached.updated_at.replace(' ', 'T') + 'Z' : cached.updated_at;
            const age = (Date.now() - new Date(updatedAtStr).getTime()) / 1000;
            if (age < 86400) {
                const artist = JSON.parse(cached.value);
                results.push(artist);
                foundIds.add(id);
                cachedCount++;
                continue;
            }
        }
        trulyMissing.push(id);
    }

    if (trulyMissing.length > 0) {
        console.log(`[ENRICH] Fetching ${trulyMissing.length} artists from Spotify individually...${force ? ' (FORCED)' : ''}`);
        
        // Fetch individually since batch endpoint is deprecated
        const fetchArtist = async (id: string) => {
            try {
                const res = await fetchWithRetry(`${SPOTIFY_API}/artists/${encodeURIComponent(id)}`, {
                    headers: { Authorization: `Bearer ${token}` }
                });

                if (res.status === 401) return { error: '401' };
                if (res.ok) return await res.json();
                return null;
            } catch (e) {
                console.error(`[ENRICH] Failed to fetch artist ${id}:`, e);
                return null;
            }
        };

        const batchResults = await Promise.all(trulyMissing.map(id => fetchArtist(id)));
        
        for (let i = 0; i < batchResults.length; i++) {
            const artist = batchResults[i];

            if (artist === '401' || (artist && artist.error === '401')) {
                console.error('[ENRICH] 401 Unauthorized: token expired. Aborting artist batch.');
                return { results, fetched, cached: cachedCount, failed: trulyMissing.length - i, tokenExpired: true };
            }

            if (artist && !artist.error) {
                results.push(artist);
                foundIds.add(artist.id);
                fetched++;
                db.query(`INSERT OR REPLACE INTO spotify_cache (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)`).run(`spotify:artist:${artist.id}`, JSON.stringify(artist));
            } else {
                failedCount++;
            }
        }
    }

    if (results.length > 0) {
        db.transaction(() => {
            for (const artist of results) {
                db.query(`INSERT OR IGNORE INTO artists (id, name) VALUES ($id, $name)`).run({ $id: artist.id, $name: artist.name });
                const sql = `
                    UPDATE artists 
                    SET image = ${force ? '$image' : 'COALESCE(image, $image)'}, 
                        popularity = ${force ? '$popularity' : 'COALESCE(popularity, $popularity)'}, 
                        followers = ${force ? '$followers' : 'COALESCE(followers, $followers)'},
                        genres = ${force ? '$genres' : 'COALESCE(genres, $genres)'},
                        external_url = ${force ? '$external_url' : 'COALESCE(external_url, $external_url)'},
                        href = ${force ? '$href' : 'COALESCE(href, $href)'},
                        uri = ${force ? '$uri' : 'COALESCE(uri, $uri)'},
                        raw_json = $raw_json,
                        last_sync_at = $now,
                        not_found = 0
                    WHERE id = $id
                `;

                db.query(sql).run({
                    $image: artist.images?.[0]?.url || null,
                    $popularity: artist.popularity || 0,
                    $followers: artist.followers?.total || 0,
                    $genres: JSON.stringify(artist.genres || []),
                    $external_url: artist.external_urls?.spotify || null,
                    $href: artist.href || null,
                    $uri: artist.uri || null,
                    $raw_json: JSON.stringify(artist),
                    $now: now,
                    $id: artist.id
                });
            }

            if (trulyMissing.length > 0) {
                for (const id of trulyMissing) {
                    if (!foundIds.has(id)) {
                        db.query(`INSERT OR REPLACE INTO artists (id, name, not_found, last_sync_at) VALUES ($id, $name, 1, $now)`)
                            .run({ $id: id, $name: 'Unknown', $now: now });
                    }
                }
            }
        })();
    }

    return { results, fetched, cached: cachedCount, failed: failedCount };
}

export async function enrichTracksBatch(ids: string[], token: string, force: boolean = false) {
    if (ids.length === 0) return { results: [], fetched: 0, cached: 0, failed: 0 };
    const now = new Date().toISOString();
    const results: any[] = [];
    let fetched = 0;
    let cachedCount = 0;
    let failedCount = 0;

    const candidates = force ? ids : ids.filter(id => {
        const cached = db.query(`SELECT last_sync_at, not_found FROM tracks WHERE id = ?`).get(id) as { last_sync_at: string, not_found: number } | undefined;
        if (cached) {
            if (cached.not_found) return false;
            const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).getTime();
            if (cached.last_sync_at && new Date(cached.last_sync_at).getTime() > oneDayAgo) return false;
        }
        return true;
    });

    if (candidates.length === 0) return { results: [], fetched: 0, cached: 0, failed: 0 };

    const trulyMissing: string[] = [];
    const foundIds = new Set();

    for (const id of candidates) {
        const cacheKey = `spotify:track:${id}`;
        const cached = db.query(`SELECT value, updated_at FROM spotify_cache WHERE key = ?`).get(cacheKey) as { value: string, updated_at: string } | undefined;

        if (cached && !force) {
            const updatedAtStr = cached.updated_at.includes(' ') ? cached.updated_at.replace(' ', 'T') + 'Z' : cached.updated_at;
            const age = (Date.now() - new Date(updatedAtStr).getTime()) / 1000;
            if (age < 86400) { // 24 hours
                const track = JSON.parse(cached.value);
                results.push(track);
                foundIds.add(id);
                cachedCount++;
                continue;
            }
        }
        trulyMissing.push(id);
    }

    if (trulyMissing.length > 0) {
        console.log(`[ENRICH] Batch fetching ${trulyMissing.length} tracks from Spotify...${force ? ' (FORCED)' : ''}`);
        try {
            const res = await fetchWithRetry(`${SPOTIFY_API}/tracks?ids=${trulyMissing.join(',')}`, {
                headers: { Authorization: `Bearer ${token}` }
            });

            if (res.ok) {
                const data = await res.json();
                for (const track of data.tracks || []) {
                    if (!track) continue;
                    results.push(track);
                    foundIds.add(track.id);
                    fetched++;
                    db.query(`INSERT OR REPLACE INTO spotify_cache (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)`).run(`spotify:track:${track.id}`, JSON.stringify(track));
                }
            } else {
                failedCount = trulyMissing.length;
            }
        } catch (e) {
            console.error(`[ENRICH] Batch tracks failed:`, e);
            failedCount = trulyMissing.length;
        }
    }

    if (results.length > 0) {
        db.transaction(() => {
            for (const track of results) {
                const albumImage = track.album?.images?.[0]?.url || null;
                const albumId = track.album?.id || null;
                const albumName = track.album?.name || null;
                const artistNames = track.artists?.map((a: any) => a.name).join(', ') || 'Unknown Artist';
                const artistIds = track.artists?.map((a: any) => a.id).join(', ') || null;

                db.query(`UPDATE tracks SET 
                    album_image = COALESCE(album_image, $image), 
                    album_id = COALESCE(album_id, $album_id), 
                    album_name = COALESCE(album_name, $album_name), 
                    artist_names = COALESCE(artist_names, $artist_names),
                    artist_ids = COALESCE(artist_ids, $artist_ids),
                    popularity = COALESCE(popularity, $popularity),
                    release_date = COALESCE(release_date, $release_date),
                    track_number = COALESCE(track_number, $track_number),
                    disc_number = COALESCE(disc_number, $disc_number),
                    explicit = COALESCE(explicit, $explicit),
                    uri = COALESCE(uri, $uri),
                    raw_json = $raw_json,
                    last_sync_at = $now,
                    not_found = 0
                    WHERE id = $id`).run({
                    $image: albumImage, $album_id: albumId, $album_name: albumName, $artist_names: artistNames, $artist_ids: artistIds,
                    $popularity: track.popularity, $release_date: track.album?.release_date, $track_number: track.track_number,
                    $disc_number: track.disc_number, $explicit: track.explicit ? 1 : 0, $uri: track.uri,
                    $raw_json: JSON.stringify(track), $now: now, $id: track.id
                });

                db.query(`UPDATE play_history SET 
                    album_image = COALESCE(album_image, $image), 
                    album_id = COALESCE(album_id, $album_id), 
                    album_name = COALESCE(album_name, $album_name),
                    artist_names = COALESCE(artist_names, $artist_names),
                    artist_ids = COALESCE(artist_ids, $artist_ids)
                    WHERE track_id = $id`).run({
                    $image: albumImage, $album_id: albumId, $album_name: albumName, $artist_names: artistNames, $artist_ids: artistIds, $id: track.id
                });
            }
            if (trulyMissing.length > 0) {
                for (const id of trulyMissing) {
                    if (!foundIds.has(id)) {
                        db.query(`UPDATE tracks SET not_found = 1, last_sync_at = ? WHERE id = ?`).run(now, id);
                    }
                }
            }
        })();
    }
    return { results, fetched, cached: cachedCount, failed: failedCount };
}

export async function enrichAlbumsBatch(ids: string[], token: string, force: boolean = false) {
    if (ids.length === 0) return { results: [], fetched: 0, cached: 0, failed: 0 };
    const now = new Date().toISOString();
    const results: any[] = [];
    let fetched = 0;
    let cachedCount = 0;
    let failedCount = 0;

    const candidates = force ? ids : ids.filter(id => {
        const cached = db.query(`SELECT last_sync_at, not_found FROM albums WHERE id = ?`).get(id) as { last_sync_at: string, not_found: number } | undefined;
        if (cached) {
            if (cached.not_found) return false;
            const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).getTime();
            if (cached.last_sync_at && new Date(cached.last_sync_at).getTime() > oneDayAgo) return false;
        }
        return true;
    });

    if (candidates.length === 0) return { results: [], fetched: 0, cached: 0, failed: 0 };

    const trulyMissing: string[] = [];
    const foundIds = new Set();

    for (const id of candidates) {
        const cacheKey = `spotify:album:${id}`;
        const cached = db.query(`SELECT value, updated_at FROM spotify_cache WHERE key = ?`).get(cacheKey) as { value: string, updated_at: string } | undefined;

        if (cached && !force) {
            const updatedAtStr = cached.updated_at.includes(' ') ? cached.updated_at.replace(' ', 'T') + 'Z' : cached.updated_at;
            const age = (Date.now() - new Date(updatedAtStr).getTime()) / 1000;
            if (age < 86400) { // 24 hours
                const album = JSON.parse(cached.value);
                results.push(album);
                foundIds.add(id);
                cachedCount++;
                continue;
            }
        }
        trulyMissing.push(id);
    }

    if (trulyMissing.length > 0) {
        console.log(`[ENRICH] Batch fetching ${trulyMissing.length} albums from Spotify...${force ? ' (FORCED)' : ''}`);
        try {
            const res = await fetchWithRetry(`${SPOTIFY_API}/albums?ids=${trulyMissing.join(',')}`, {
                headers: { Authorization: `Bearer ${token}` }
            });

            if (res.ok) {
                const data = await res.json();
                for (const album of data.albums || []) {
                    if (!album) continue;
                    results.push(album);
                    foundIds.add(album.id);
                    fetched++;
                    db.query(`INSERT OR REPLACE INTO spotify_cache (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)`).run(`spotify:album:${album.id}`, JSON.stringify(album));
                }
            } else {
                failedCount = trulyMissing.length;
            }
        } catch (e) {
            console.error(`[ENRICH] Batch albums failed:`, e);
            failedCount = trulyMissing.length;
        }
    }

    if (results.length > 0) {
        db.transaction(() => {
            for (const album of results) {
                const imageUrl = album.images?.[0]?.url || null;
                db.query(`INSERT OR REPLACE INTO albums (id, name, image, last_sync_at, not_found, raw_json) VALUES (?, ?, ?, ?, 0, ?)`).run(
                    album.id, album.name, imageUrl, now, JSON.stringify(album)
                );

                db.query(`UPDATE tracks SET album_image = COALESCE(album_image, $image), album_name = COALESCE(album_name, $album_name), release_date = COALESCE(release_date, $release_date) WHERE album_id = $album_id`)
                    .run({ $image: imageUrl, $album_name: album.name, $release_date: album.release_date, $album_id: album.id });
                db.query(`UPDATE play_history SET album_image = COALESCE(album_image, $image), album_name = COALESCE(album_name, $album_name) WHERE album_id = $album_id`)
                    .run({ $image: imageUrl, $album_name: album.name, $album_id: album.id });
            }
            if (trulyMissing.length > 0) {
                for (const id of trulyMissing) {
                    if (!foundIds.has(id)) {
                        db.query(`INSERT OR REPLACE INTO albums (id, name, not_found, last_sync_at) VALUES (?, ?, 1, ?)`).run(id, 'Unknown', now);
                    }
                }
            }
        })();
    }
    return { results, fetched, cached: cachedCount, failed: failedCount };
}

async function enrichArtist(artistId: string, token: string, force: boolean = false) {
    const { results } = await enrichArtistsBatch([artistId], token, force);
    const enriched = results.length > 0 ? results[0] : null;
    
    // If we've found a canonical ID that differs from our input ID, link them
    if (enriched && enriched.id !== artistId) {
        db.query(`INSERT OR IGNORE INTO artist_aliases (source_id, canonical_id) VALUES (?, ?)`).run(artistId, enriched.id);
    }
    
    return enriched;
}


async function runMetadataEnrichment(token: string) {
    if (isEnriching) return null;
    isEnriching = true;
    console.log('[ENRICH] Starting metadata enrichment pipeline...');

    const stats = {
        tracks: { total: 0, fetched: 0, cached: 0, failed: 0 },
        artists: { total: 0, fetched: 0, cached: 0, failed: 0 },
        albums: { total: 0, fetched: 0, cached: 0, failed: 0 }
    };

    try {
        // --- PHASE 1: DETECTION ---
        const detected = detectAndEnqueue();
        console.log(`[ENRICH] Detection complete. Enqueued: ${JSON.stringify(detected)}`);

        // --- PHASE 2: TRACKS ---
        const userRow = db.query(`SELECT id FROM users LIMIT 1`).get() as { id: string } | null;
        const now = new Date().toISOString();

        // Use a Set to track artists we need to enrich later
        const artistIdsToEnrich = new Set<string>();

        let trackBatch = claimNextBatch('track');
        while (trackBatch.ids.length > 0) {
            const batchSize = trackBatch.ids.length;
            stats.tracks.total += batchSize;

            // Strategy selection: use playlist strategy for anything with a URI if we have a user
            const withUri: { id: string, uri: string }[] = [];
            const withoutUri: string[] = [];

            for (let i = 0; i < batchSize; i++) {
                const id = trackBatch.ids[i];
                const uri = trackBatch.uris[i];
                if (uri && userRow) withUri.push({ id, uri });
                else withoutUri.push(id);
            }

            // Playlist Fetcher (Optimized)
            if (withUri.length > 0 && userRow) {
                console.log(`[ENRICH] Processing ${withUri.length} tracks via playlist strategy...`);
                const res = await enrichTracksViaPlaylist(withUri.map(t => t.uri), userRow.id, token);

                if (res.error) {
                    db.query(`INSERT OR REPLACE INTO user_settings (key, value) VALUES (?, ?)`).run('last_enrichment_error', res.error);
                } else {
                    db.query(`DELETE FROM user_settings WHERE key = 'last_enrichment_error'`).run();
                }

                const succeededIds = res.tracks.map((t: any) => t.id);
                const failedIds = withUri.filter(t => !succeededIds.includes(t.id)).map(t => t.id);

                db.transaction(() => {
                    for (const track of res.tracks) {
                        db.query(`UPDATE tracks SET 
                            album_image = COALESCE($image, album_image), 
                            album_id = COALESCE($album_id, album_id), 
                            album_name = COALESCE($album_name, album_name), 
                            artist_names = COALESCE($artist_names, artist_names),
                            artist_ids = COALESCE($artist_ids, artist_ids),
                            popularity = $popularity,
                            release_date = COALESCE($release_date, release_date),
                            track_number = COALESCE($track_number, track_number),
                            disc_number = COALESCE($disc_number, disc_number),
                            explicit = COALESCE($explicit, explicit),
                            uri = COALESCE($uri, uri),
                            raw_json = $raw_json,
                            last_sync_at = $now,
                            not_found = 0
                            WHERE id = $id`).run({
                            $image: track.album_image, $album_id: track.album_id, $album_name: track.album_name, $artist_names: track.artist_names, $artist_ids: track.artist_ids,
                            $popularity: track.popularity, $release_date: track.release_date, $track_number: track.track_number,
                            $disc_number: track.disc_number, $explicit: track.explicit, $uri: track.uri,
                            $raw_json: track.raw_json, $now: now, $id: track.id
                        });

                        db.query(`INSERT OR REPLACE INTO spotify_cache (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)`)
                            .run(`${SPOTIFY_API}/tracks/${track.id}`, track.raw_json);

                        db.query(`UPDATE play_history SET 
                            album_image = COALESCE(album_image, $image), 
                            album_id = COALESCE(album_id, $album_id), 
                            album_name = COALESCE(album_name, $album_name),
                            artist_names = COALESCE(artist_names, $artist_names),
                            artist_ids = COALESCE(artist_ids, $artist_ids)
                            WHERE track_id = $id`).run({
                            $image: track.album_image, $album_id: track.album_id, $album_name: track.album_name, $artist_names: track.artist_names, $artist_ids: track.artist_ids, $id: track.id
                        });
                    }

                    for (const album of res.albums) {
                        db.query(`INSERT OR REPLACE INTO albums (id, name, image, last_sync_at, not_found, raw_json) VALUES (?, ?, ?, ?, 0, ?)`).run(
                            album.id, album.name, album.image, now, album.raw_json
                        );
                        db.query(`INSERT OR REPLACE INTO spotify_cache (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)`)
                            .run(`${SPOTIFY_API}/albums/${album.id}`, album.raw_json);
                    }

                    markDone('track', succeededIds);
                    if (failedIds.length > 0) markFailed('track', failedIds);
                })();

                stats.tracks.fetched += succeededIds.length;
                stats.tracks.failed += failedIds.length;
                for (const aid of res.artistIds) artistIdsToEnrich.add(aid);
            }

            // Fallback Batch Fetcher
            if (withoutUri.length > 0) {
                console.log(`[ENRICH] Processing ${withoutUri.length} tracks via standard batch strategy...`);
                const res = await enrichTracksBatch(withoutUri, token);

                db.transaction(() => {
                    const succeededIds = res.results.map((t: any) => t.id);
                    const failedIds = withoutUri.filter(id => !succeededIds.includes(id));
                    markDone('track', succeededIds);
                    if (failedIds.length > 0) markFailed('track', failedIds);
                })();

                stats.tracks.fetched += res.fetched;
                stats.tracks.cached += res.cached;
                stats.tracks.failed += res.failed;
            }

            trackBatch = claimNextBatch('track');
        }

        // --- PHASE 3: ARTISTS ---
        // First enqueue any artists that were explicitly missing before we started
        // and any discovered during the track enrichment phase
        if (artistIdsToEnrich.size > 0) {
            db.transaction(() => {
                for (const aid of artistIdsToEnrich) {
                    db.run(`INSERT OR IGNORE INTO enrichment_queue (entity_type, entity_id, status) VALUES ('artist', ?, 'pending')`, [aid]);
                }
            })();
        }

        let artistBatch = claimNextBatch('artist');
        while (artistBatch.ids.length > 0) {
            stats.artists.total += artistBatch.ids.length;
            const res = await enrichArtistsBatch(artistBatch.ids, token);

            db.transaction(() => {
                const succeededIds = res.results.map((a: any) => a.id);
                const failedIds = artistBatch.ids.filter(id => !succeededIds.includes(id));
                markDone('artist', succeededIds);
                if (failedIds.length > 0) markFailed('artist', failedIds);
            })();

            stats.artists.fetched += res.fetched;
            stats.artists.cached += res.cached;
            stats.artists.failed += res.failed;
            artistBatch = claimNextBatch('artist');
        }

        // --- PHASE 4: ALBUMS ---
        let albumBatch = claimNextBatch('album');
        while (albumBatch.ids.length > 0) {
            stats.albums.total += albumBatch.ids.length;
            const res = await enrichAlbumsBatch(albumBatch.ids, token);

            db.transaction(() => {
                const succeededIds = res.results.map((a: any) => a.id);
                const failedIds = albumBatch.ids.filter(id => !succeededIds.includes(id));
                markDone('album', succeededIds);
                if (failedIds.length > 0) markFailed('album', failedIds);
            })();

            stats.albums.fetched += res.fetched;
            stats.albums.cached += res.cached;
            stats.albums.failed += res.failed;
            albumBatch = claimNextBatch('album');
        }

        console.log('[ENRICH] Enrichment pipeline completed.', stats);
        return stats;
    } catch (e) {
        console.error('[ENRICH] Enrichment pipeline failed:', e);
        return stats;
    } finally {
        isEnriching = false;
    }
}

// --- SERVER CONSOLIDATED TO PORT 3005 ---

// --- PUBLIC PROXY SERVER ---
// --- CONSOLIDATED SERVER (PORT 3005) ---
coolifyServe({
    port: Number(process.env.PORT) || 3005,
    hostname: '0.0.0.0',
    dataDir: 'data',
    staticDir: 'dist',
    skipIndexHtml: true,
    async fetch(req: Request) {
        const jsonResponse = (data: any, status = 200) => new Response(JSON.stringify(data), {
            status,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
        });

        try {
            const url = new URL(req.url);
            const pathname = url.pathname.replace(/\/$/, '') || '/';
            if (pathname.startsWith('/api/')) {
                console.log(`[REQ] ${req.method} ${pathname}${url.search}`);
            }

            if (req.method === 'OPTIONS') {
                return new Response(null, { headers: CORS_HEADERS });
            }

            const secret = req.headers.get('X-Internal-Secret');
            const isInternal = secret === EFFECTIVE_SECRET;
            const authHeader = req.headers.get('Authorization');
            const hasToken = authHeader?.startsWith('Bearer ');

            if (pathname === '/api/reset' && req.method === 'DELETE') {
                if (!isInternal) return jsonResponse({ error: 'Unauthorized (Internal Only)' }, 401);

                // Extra guard for production
                if (process.env.NODE_ENV === 'production' && !isInternal) {
                    return jsonResponse({ error: 'Reset is strictly restricted in production' }, 403);
                }

                try {
                    const { resetDb } = await import('./db');
                    resetDb();
                    return jsonResponse({ message: 'Database reset successfully' });
                } catch (err: any) {
                    return jsonResponse({ error: err.message }, 500);
                }
            }

            if (pathname === '/api/sync' && req.method === 'POST') {
                if (!isInternal && !hasToken) return jsonResponse({ error: 'Unauthorized' }, 401);
                const token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
                if (!token) return jsonResponse({ error: 'Missing token' }, 400);

                if (isSyncing) return jsonResponse({ message: 'Sync already in progress...' });
                isSyncing = true;

                const runSync = async (t: string, force = false) => {
                    try {
                        if (isSyncing === false) return; // Should never happen but for safety

                        const lastSync = db.query("SELECT value FROM user_settings WHERE key = 'last_sync'").get() as { value: string } | null;
                        const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();

                        if (!force && lastSync && lastSync.value > fiveMinutesAgo) {
                            console.log('[SYNC] Skipping sync: Last sync was less than 5 minutes ago.');
                            return;
                        }

                        // isSyncing already set to true by handler
                        await syncRecentActivity(t);
                        const now = new Date().toISOString();
                        db.query("INSERT OR REPLACE INTO user_settings (key, value) VALUES ('last_sync', ?)").run(now);

                        const lastMetaSync = db.query("SELECT value FROM user_settings WHERE key = 'last_metadata_sync'").get() as { value: string } | null;
                        // Use 1-hour gate so newly-heard artists get enriched quickly after a sync
                        const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();

                        if (!lastMetaSync || lastMetaSync.value < oneHourAgo) {
                            console.log('[SYNC] Triggering metadata enrichment sync...');
                            await syncTopItems(t);
                            db.query("INSERT OR REPLACE INTO user_settings (key, value) VALUES ('last_metadata_sync', ?)").run(now);
                        }
                        updateWeeklyChampions('+00:00');
                        calculateAndCacheDashboardStats('+00:00');
                    } catch (e) {
                        console.error('Sync failed:', e);
                    } finally {
                        isSyncing = false;
                    }
                };

                runSync(token);
                return jsonResponse({ message: 'Sync started...' });
            }

            if (pathname === '/api/stats/enrich-metadata' && req.method === 'POST') {
                if (!isInternal && !hasToken) return jsonResponse({ error: 'Unauthorized' }, 401);
                const token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
                if (!token) return jsonResponse({ error: 'Missing token' }, 400);

                const stats = await runMetadataEnrichment(token);
                if (!stats) return jsonResponse({ message: 'Enrichment already in progress', status: 'busy' }, 409);
                return jsonResponse({ message: `Enrichment completed.`, stats });
            }

            if (pathname === '/api/queue/status' && req.method === 'GET') {
                if (!isInternal && !hasToken) return jsonResponse({ error: 'Unauthorized' }, 401);
                return jsonResponse(getQueueStats());
            }

            if (pathname === '/api/admin/status' && req.method === 'GET') {
                if (!isInternal && !hasToken) return jsonResponse({ error: 'Unauthorized' }, 401);

                const lastSync = db.query("SELECT value FROM user_settings WHERE key = 'last_sync'").get() as { value: string } | null;
                const lastMetaSync = db.query("SELECT value FROM user_settings WHERE key = 'last_metadata_sync'").get() as { value: string } | null;
                const lastError = db.query("SELECT value FROM user_settings WHERE key = 'last_enrichment_error'").get() as { value: string } | null;

                return jsonResponse({
                    workers: {
                        syncing: isSyncing,
                        enriching: isEnriching
                    },
                    last_error: lastError?.value || null,
                    queue: getQueueStats(),
                    database: getQueryStats(),
                    timestamps: {
                        last_sync: lastSync?.value || null,
                        last_metadata_sync: lastMetaSync?.value || null
                    }
                });
            }

            if (pathname === '/api/import' && req.method === 'POST') {
                if (!isInternal && !hasToken) return jsonResponse({ error: 'Unauthorized' }, 401);
                const body = await req.json();

                let playsImported = 0;
                let tracksImported = 0;
                let artistsImported = 0;

                try {
                    const runImport = db.transaction(() => {
                        // 1. Play History
                        if (Array.isArray(body.play_history)) {
                            const stmt = db.prepare(`INSERT OR IGNORE INTO play_history (played_at, track_id, track_name, artist_names, artist_ids, album_name, album_id, album_image, popularity, duration_ms) VALUES ($played_at, $track_id, $track_name, $artist_names, $artist_ids, $album_name, $album_id, $album_image, $popularity, $duration_ms)`);
                            for (const item of body.play_history) {
                                stmt.run({
                                    $played_at: String(item.played_at), $track_id: String(item.track_id), $track_name: String(item.track_name),
                                    $artist_names: String(item.artist_names), $artist_ids: item.artist_ids ? String(item.artist_ids) : null,
                                    $album_name: item.album_name ? String(item.album_name) : null, $album_id: item.album_id ? String(item.album_id) : null,
                                    $album_image: item.album_image ? String(item.album_image) : null, $popularity: Number(item.popularity || 0), $duration_ms: Number(item.duration_ms || 0)
                                });
                                playsImported++;
                            }
                        }

                        // 2. Tracks Metadata
                        if (Array.isArray(body.tracks)) {
                            const stmt = db.prepare(`INSERT OR REPLACE INTO tracks (id, name, artist_names, artist_ids, album_name, album_id, album_image, popularity, duration_ms, release_date, track_number, disc_number, explicit, is_local, uri, raw_json) VALUES ($id, $name, $artist_names, $artist_ids, $album_name, $album_id, $album_image, $popularity, $duration_ms, $release_date, $track_number, $disc_number, $explicit, $is_local, $uri, $raw_json)`);
                            for (const item of body.tracks) {
                                stmt.run({
                                    $id: String(item.id), $name: String(item.name), $artist_names: String(item.artist_names), $artist_ids: item.artist_ids ? String(item.artist_ids) : null,
                                    $album_name: item.album_name ? String(item.album_name) : null, $album_id: item.album_id ? String(item.album_id) : null, $album_image: item.album_image ? String(item.album_image) : null,
                                    $popularity: Number(item.popularity || 0), $duration_ms: Number(item.duration_ms || 0), $release_date: item.release_date ? String(item.release_date) : null,
                                    $track_number: Number(item.track_number || 0), $disc_number: Number(item.disc_number || 0), $explicit: Number(item.explicit || 0),
                                    $is_local: Number(item.is_local || 0), $uri: item.uri ? String(item.uri) : null, $raw_json: item.raw_json ? String(item.raw_json) : null
                                });
                                tracksImported++;
                            }
                        }

                        // 3. Artists Metadata
                        if (Array.isArray(body.artists)) {
                            const stmt = db.prepare(`INSERT OR REPLACE INTO artists (id, name, image, popularity, followers, genres, external_url, href, uri, raw_json) VALUES ($id, $name, $image, $popularity, $followers, $genres, $external_url, $href, $uri, $raw_json)`);
                            for (const item of body.artists) {
                                stmt.run({
                                    $id: String(item.id), $name: String(item.name), $image: item.image ? String(item.image) : null, $popularity: Number(item.popularity || 0),
                                    $followers: Number(item.followers || 0), $genres: item.genres ? String(item.genres) : '[]', $external_url: item.external_url ? String(item.external_url) : null,
                                    $href: item.href ? String(item.href) : null, $uri: item.uri ? String(item.uri) : null, $raw_json: item.raw_json ? String(item.raw_json) : null
                                });
                                artistsImported++;
                            }
                        }

                        // 4. Aliases
                        if (Array.isArray(body.artist_aliases)) {
                            const stmt = db.prepare(`INSERT OR REPLACE INTO artist_aliases (source_id, canonical_id) VALUES ($source_id, $canonical_id)`);
                            for (const item of body.artist_aliases) { stmt.run({ $source_id: String(item.source_id), $canonical_id: String(item.canonical_id) }); }
                        }
                        if (Array.isArray(body.track_aliases)) {
                            const stmt = db.prepare(`INSERT OR REPLACE INTO track_aliases (source_id, canonical_id) VALUES ($source_id, $canonical_id)`);
                            for (const item of body.track_aliases) { stmt.run({ $source_id: String(item.source_id), $canonical_id: String(item.canonical_id) }); }
                        }

                        // 5. Playlists & Settings
                        if (Array.isArray(body.playlists)) {
                            const stmt = db.prepare(`INSERT OR REPLACE INTO playlists (id, name, url, owner_id) VALUES ($id, $name, $url, $owner_id)`);
                            for (const item of body.playlists) { stmt.run({ $id: String(item.id), $name: String(item.name), $url: String(item.url), $owner_id: String(item.owner_id) }); }
                        }
                        if (Array.isArray(body.user_settings)) {
                            const stmt = db.prepare(`INSERT OR REPLACE INTO user_settings (key, value) VALUES ($key, $value)`);
                            for (const item of body.user_settings) { stmt.run({ $key: String(item.key), $value: String(item.value) }); }
                        }

                        // 6. Users (needed for playlist strategy in tests)
                        if (Array.isArray(body.users)) {
                            for (const item of body.users) {
                                db.query(`INSERT OR REPLACE INTO users (id, display_name, email, raw_json) VALUES ($id, $display_name, $email, $raw_json)`).run({
                                    $id: String(item.id), $display_name: String(item.display_name), $email: String(item.email), $raw_json: item.raw_json ? String(item.raw_json) : '{}'
                                });
                            }
                        }

                        // 7. Extras
                        if (Array.isArray(body.artist_genres)) {
                            const stmt = db.prepare(`INSERT OR REPLACE INTO artist_genres (artist_name, genres) VALUES ($artist_name, $genres)`);
                            for (const item of body.artist_genres) { stmt.run({ $artist_name: String(item.artist_name), $genres: String(item.genres) }); }
                        }
                        if (Array.isArray(body.weekly_champions)) {
                            const stmt = db.prepare(`INSERT OR REPLACE INTO weekly_champions (week, track_id, track_name, artist_names, album_image, play_count) VALUES ($week, $track_id, $track_name, $artist_names, $album_image, $play_count)`);
                            for (const item of body.weekly_champions) {
                                stmt.run({
                                    $week: String(item.week), $track_id: String(item.track_id), $track_name: String(item.track_name),
                                    $artist_names: String(item.artist_names), $album_image: item.album_image ? String(item.album_image) : null, $play_count: Number(item.play_count || 0)
                                });
                            }
                        }
                    });
                    runImport();

                    return jsonResponse({ message: 'Import successful', playsImported, tracksImported, artistsImported });
                } catch (err: any) {
                    console.error('[IMPORT] Error:', err);
                    return jsonResponse({ error: 'Import failed: ' + err.message }, 500);
                }
            }


            if (pathname === '/api/export' && req.method === 'GET') {
                if (!isInternal && !hasToken) return jsonResponse({ error: 'Unauthorized' }, 401);

                const exportData: any = {
                    exported_at: new Date().toISOString(),
                    play_history: db.query(`SELECT * FROM play_history`).all(),
                    tracks: db.query(`SELECT * FROM tracks`).all(),
                    artists: db.query(`SELECT * FROM artists`).all(),
                    artist_aliases: db.query(`SELECT * FROM artist_aliases`).all(),
                    track_aliases: db.query(`SELECT * FROM track_aliases`).all(),
                    playlists: db.query(`SELECT * FROM playlists`).all(),
                    user_settings: db.query(`SELECT * FROM user_settings`).all(),
                    artist_genres: db.query(`SELECT * FROM artist_genres`).all(),
                    weekly_champions: db.query(`SELECT * FROM weekly_champions`).all(),
                };

                return jsonResponse(exportData);
            }

            // -- PUBLIC API ROUTES (Verify Spotify Token for protected calls) --

            // Spotify Profile Proxy (essential for login)
            if (pathname === '/api/spotify/me') {
                const authHeader = req.headers.get('Authorization');
                if (!authHeader) return jsonResponse({ error: 'Unauthorized' }, 401);
                const token = authHeader.replace('Bearer ', '');
                try {
                    const data = await fetchWithCache(`${SPOTIFY_API}/me`, token, 3600); // 1 hour cache
                    return jsonResponse(data);
                } catch (e: any) {
                    return jsonResponse({ error: e.message }, 500);
                }
            }

            // Artist Stats
            if (pathname === '/api/artist-stats') {
                const artistId = url.searchParams.get('id');
                const artistName = url.searchParams.get('name');
                const canonicalRes = db.query(`SELECT canonical_id FROM artist_aliases WHERE source_id = $id OR source_id = $name LIMIT 1`).get({ $id: artistId, $name: artistName }) as { canonical_id: string } | null;
                const resolvedId = canonicalRes?.canonical_id || artistId;

                // Simple but efficient ID matching
                const ids = [resolvedId];
                const aliases = db.query(`SELECT source_id FROM artist_aliases WHERE canonical_id = ?`).all(resolvedId) as { source_id: string }[];
                ids.push(...aliases.map(a => a.source_id));

                const stats = db.query(`
                    SELECT COUNT(*) as total_plays, SUM(duration_ms) as total_ms, MIN(played_at) as first_played, MAX(played_at) as last_played 
                    FROM play_history 
                    WHERE TRIM(SUBSTR(artist_ids, 1, INSTR(artist_ids || ',', ',') - 1)) IN (${ids.map(() => '?').join(', ')}) OR artist_names = ?
                `).get(...ids, artistName) as any;

                const topTracks = db.query(`
                    SELECT ph.track_id, ph.track_name, COALESCE(t.album_image, ph.album_image) as album_image, COUNT(*) as play_count 
                    FROM play_history ph 
                    LEFT JOIN tracks t ON ph.track_id = t.id 
                    WHERE TRIM(SUBSTR(ph.artist_ids, 1, INSTR(ph.artist_ids || ',', ',') - 1)) IN (${ids.map(() => '?').join(', ')}) OR ph.artist_names = ?
                    GROUP BY ph.track_id
                    ORDER BY play_count DESC LIMIT 20
                `).all(...ids, artistName);

                const albums = db.query(`
                    SELECT DISTINCT album_name as name, album_id as id, album_image as image 
                    FROM play_history 
                    WHERE (TRIM(SUBSTR(artist_ids, 1, INSTR(artist_ids || ',', ',') - 1)) IN (${ids.map(() => '?').join(', ')}) OR artist_names = ?)
                    AND album_name IS NOT NULL
                `).all(...ids, artistName) as any[];

                const forceRefresh = url.searchParams.get('force_refresh') === 'true';
                let artistInfo = db.query(`SELECT * FROM artists WHERE (id = $id AND $id IS NOT NULL) OR (name = $name AND $name IS NOT NULL) LIMIT 1`).get({ $id: resolvedId, $name: artistName }) as any;

                const token = req.headers.get('Authorization')?.replace('Bearer ', '');

                // Enrich if: forced refresh, no DB record at all, or record exists but image is still missing
                const needsEnrichment = forceRefresh || !artistInfo || (!artistInfo.image && !artistInfo.not_found);
                if (needsEnrichment && token && resolvedId && !resolvedId.startsWith('local:')) {
                    const enriched = await enrichArtist(resolvedId, token, forceRefresh);
                    if (enriched) {
                        artistInfo = db.query(`SELECT * FROM artists WHERE id = $id LIMIT 1`).get({ $id: enriched.id }) as any;
                    }
                }

                let finalArtist = artistInfo;
                if (artistInfo?.raw_json) {
                    try {
                        const raw = JSON.parse(artistInfo.raw_json);
                        finalArtist = { ...artistInfo, ...raw };
                        delete finalArtist.raw_json;
                    } catch (e) {
                        console.error('Failed to parse artist raw_json:', e);
                    }
                }

                return jsonResponse({
                    total_plays: Number(stats.total_plays || 0),
                    total_ms: Number(stats.total_ms || 0),
                    first_played: stats.first_played,
                    last_played: stats.last_played,
                    top_tracks: topTracks,
                    albums: albums.map(a => ({ ...a, images: a.image ? [{ url: a.image }] : [] })),
                    artist: finalArtist
                });
            }

            // History
            if (pathname === '/api/history') {
                const limit = parseInt(url.searchParams.get('limit') || '100');
                const from = url.searchParams.get('from');
                const to = url.searchParams.get('to');

                let query = `
                    SELECT ph.played_at, ph.track_id as id, ph.track_name as name, ph.artist_names, 
                           COALESCE(t.album_image, ph.album_image) as album_image 
                    FROM play_history ph 
                    LEFT JOIN tracks t ON ph.track_id = t.id
                `;

                const conditions = [];
                const params: any = { $limit: limit };

                if (from) {
                    conditions.push("ph.played_at >= $from");
                    params.$from = from;
                }
                if (to) {
                    conditions.push("ph.played_at <= $to");
                    params.$to = to;
                }

                if (conditions.length > 0) {
                    query += " WHERE " + conditions.join(" AND ");
                }

                query += " ORDER BY ph.played_at DESC LIMIT $limit + 1";

                const history = db.query(query).all(params) as any[];

                const has_more = history.length > limit;
                const itemsToReturn = has_more ? history.slice(0, limit) : history;

                // Map to Spotify recently-played structure for compatibility
                const items = itemsToReturn.map(h => ({
                    played_at: h.played_at,
                    track: {
                        id: h.id,
                        name: h.name,
                        album: { images: h.album_image ? [{ url: h.album_image }] : [] },
                        artists: h.artist_names.split(', ').map((name: string) => ({ name }))
                    }
                }));

                return jsonResponse({ items, has_more });
            }

            if (pathname === '/api/stats' || pathname === '/api/stats/summary') {
                const row = db.query(`SELECT COUNT(*) as total_plays, SUM(duration_ms) as total_ms, COUNT(DISTINCT track_id) as unique_tracks, COUNT(DISTINCT artist_names) as unique_artists, MIN(played_at) as first_play, MAX(played_at) as last_play FROM play_history`).get() as any;
                return jsonResponse({
                    total_plays: Number(row.total_plays),
                    total_ms: Number(row.total_ms),
                    unique_tracks: Number(row.unique_tracks),
                    unique_artists: Number(row.unique_artists),
                    first_play: row.first_play,
                    last_play: row.last_play
                });
            }
            if (pathname === '/api/activity-hourly') {
                const tz = (url.searchParams.get('tz') || '+00:00').replace(' ', '+');
                const mod = tz.includes(':') ? tz : `${tz} hours`;
                const rows = db.query(`
                    SELECT 
                        CAST(strftime('%H', played_at, $mod) AS INTEGER) as hour, 
                        ROUND(CAST(COUNT(*) AS REAL) / MAX((SELECT COUNT(DISTINCT date(played_at, $mod)) FROM play_history), 1), 1) as count 
                    FROM play_history 
                    GROUP BY hour 
                    ORDER BY hour ASC
                `).all({ $mod: mod }) as any[];
                return jsonResponse(Array.from({ length: 24 }, (_, i) => ({ hour: i, count: rows.find(r => r.hour === i)?.count || 0 })));
            }
            if (pathname === '/api/activity-stops') {
                return jsonResponse({ sessions: 0 }); // Placeholder
            }
            if (pathname === '/api/daily-timeline') {
                const tz = (url.searchParams.get('tz') || '+00:00').replace(' ', '+');
                const mod = tz.includes(':') ? tz : `${tz} hours`;
                const date = url.searchParams.get('date');

                const plays = db.query(`
                    SELECT 
                        played_at,
                        duration_ms,
                        track_name as track
                    FROM play_history 
                    WHERE date(played_at, $mod) = $date 
                    ORDER BY played_at ASC
                `).all({ $mod: mod, $date: date }) as any[];

                if (plays.length === 0) return jsonResponse([]);

                // Fetch one preceding play to detect skips at day boundaries
                const prevPlay = db.query(`
                    SELECT played_at, duration_ms
                    FROM play_history 
                    WHERE played_at < (SELECT MIN(played_at) FROM play_history WHERE date(played_at, $mod) = $date)
                    ORDER BY played_at DESC LIMIT 1
                `).get({ $mod: mod, $date: date }) as { played_at: string, duration_ms: number } | null;

                const events: { time: number, state: number, track?: string }[] = [];
                let lastSessionEnd = -1;
                let lastPlayedAtUTC = prevPlay ? new Date(prevPlay.played_at).getTime() : -1;

                plays.forEach((p) => {
                    const currentEndUTC = new Date(p.played_at).getTime();
                    const currentStartUTC = currentEndUTC - (p.duration_ms || 180000);

                    // Skip detection heuristic (approved plan)
                    if (lastPlayedAtUTC !== -1) {
                        const overlapMs = lastPlayedAtUTC - currentStartUTC;
                        const listenTimeMs = currentEndUTC - lastPlayedAtUTC;
                        const listenPercent = listenTimeMs / (p.duration_ms || 180000);

                        // If overlap > 10s or listened to < 50% of the song (and it wasn't a huge break)
                        // Note: If listenTimeMs is very large (e.g. > duration), it's not a skip.
                        if (overlapMs > 10000 || (listenTimeMs > 0 && listenPercent < 0.5)) {
                            return; // Skip this track
                        }
                    }

                    const res = db.query(`
                        SELECT (
                            strftime('%H', $played_at, $mod) * 60 + 
                            strftime('%M', $played_at, $mod) + 
                            strftime('%f', $played_at, $mod) / 60.0
                        ) as end_time
                    `).get({ $played_at: p.played_at, $mod: mod }) as { end_time: number };

                    const endTime = Number(res.end_time.toFixed(2));
                    const durationMins = Number(((p.duration_ms || 180000) / 60000).toFixed(2));
                    const startTime = Number(Math.max(0, endTime - durationMins).toFixed(2));

                    // If there is a gap (> 0.1 min / 6 seconds), ensure the previous session is closed
                    if (lastSessionEnd !== -1 && startTime > lastSessionEnd + 0.1) {
                        events.push({ time: lastSessionEnd, state: 0 });
                    }

                    events.push({ time: startTime, state: 1, track: p.track || 'Unknown Track' });
                    lastSessionEnd = endTime;
                    lastPlayedAtUTC = currentEndUTC;
                });

                if (lastSessionEnd !== -1) {
                    events.push({ time: Number(lastSessionEnd.toFixed(2)), state: 0 });
                }

                // Add boundaries for 24h view
                if (events.length > 0) {
                    if (events[0].time > 0) events.unshift({ time: 0, state: 0 });
                    if (events[events.length - 1].time < 1440) events.push({ time: 1440, state: 0 });
                }

                return jsonResponse(events);
            }

            // Playlists & Settings
            if (pathname === '/api/playlists') {
                if (req.method === 'GET') return jsonResponse(db.query(`SELECT * FROM playlists`).all());
                const body = await req.json();
                db.run(`INSERT OR REPLACE INTO playlists (id, name, url, owner_id) VALUES (?, ?, ?, ?)`, [body.id, body.name, body.url, body.ownerId]);
                return jsonResponse({ message: 'Saved' });
            }
            if (pathname === '/api/settings') {
                if (req.method === 'GET') return jsonResponse(db.query(`SELECT key, value FROM user_settings`).all().reduce((acc: any, s: any) => ({ ...acc, [s.key]: s.value }), {}));
                const body = await req.json();
                db.run(`INSERT OR REPLACE INTO user_settings (key, value) VALUES (?, ?)`, [body.key, body.value?.toString()]);
                return jsonResponse({ message: 'Saved' });
            }

            // Stats Summary & Components
            if (pathname.startsWith('/api/stats/')) {
                if (pathname === '/api/stats/summary') {
                    // Already handled above, but keeping for completeness
                }
                if (pathname === '/api/stats/top-items') {
                    const type = url.searchParams.get('type') || 'tracks';
                    const limit = parseInt(url.searchParams.get('limit') || '50');
                    const range = url.searchParams.get('time_range') || 'long_term';
                    const token = req.headers.get('Authorization')?.replace('Bearer ', '');

                    let dateFilter = "";
                    if (range === 'short_term') dateFilter = "WHERE played_at > date('now', '-4 weeks')";
                    else if (range === 'medium_term') dateFilter = "WHERE played_at > date('now', '-6 months')";

                    if (type === 'artists') {
                        const artists = db.query(`
                            SELECT 
                                COALESCE(aa.canonical_id, TRIM(SUBSTR(ph.artist_ids, 1, INSTR(ph.artist_ids || ',', ',') - 1))) as resolved_id,
                                MIN(ph.artist_names) as resolved_name,
                                MIN(ph.album_image) as resolved_image,
                                COUNT(*) as play_count 
                            FROM play_history ph 
                            LEFT JOIN artist_aliases aa ON aa.source_id = TRIM(SUBSTR(ph.artist_ids, 1, INSTR(ph.artist_ids || ',', ',') - 1))
                            ${dateFilter}
                            GROUP BY 1
                            ORDER BY play_count DESC LIMIT ?
                        `).all(limit) as any[];

                        const items = artists.map(a => ({
                            name: a.resolved_name,
                            id: a.resolved_id?.split(', ')[0] || a.resolved_id,
                            album_image: a.resolved_image,
                            images: a.resolved_image ? [{ url: a.resolved_image }] : []
                        }));

                        if (token && items.some(a => !a.album_image)) {
                            runMetadataEnrichment(token);
                        }
                        return jsonResponse({ items });
                    }

                    if (type === 'albums') {
                        const albums = db.query(`
                            SELECT ph.album_name as name, ph.album_id as id, ph.artist_names,
                                   COALESCE(t.album_image, ph.album_image) as album_image,
                                   COUNT(*) as play_count
                            FROM play_history ph
                            LEFT JOIN tracks t ON ph.track_id = t.id
                            ${dateFilter}
                            WHERE ph.album_name IS NOT NULL
                            GROUP BY ph.album_name, ph.artist_names
                            ORDER BY play_count DESC LIMIT ?
                        `).all(limit) as any[];

                        const items = albums.map(a => ({
                            ...a,
                            images: a.album_image ? [{ url: a.album_image }] : []
                        }));

                        if (token && items.some(a => !a.album_image)) {
                            runMetadataEnrichment(token);
                        }

                        return jsonResponse({ items });
                    }

                    const tracks = db.query(`
                        SELECT ph.track_id as id, ph.track_name as name, ph.artist_names, 
                               COALESCE(t.album_image, ph.album_image) as album_image, 
                               COALESCE(t.popularity, ph.popularity) as popularity,
                               COUNT(*) as play_count 
                        FROM play_history ph 
                        LEFT JOIN tracks t ON ph.track_id = t.id 
                        ${dateFilter}
                        GROUP BY ph.track_id 
                        ORDER BY play_count DESC LIMIT ?
                    `).all(limit) as any[];

                    const items = tracks.map(t => ({
                        ...t,
                        album: { images: t.album_image ? [{ url: t.album_image }] : [] },
                        artists: t.artist_names.split(', ').map((name: string) => ({ name }))
                    }));

                    if (token && items.some(t => !t.album_image)) {
                        runMetadataEnrichment(token);
                    }
                    return jsonResponse({ items });
                }
                if (pathname === '/api/stats/genres') {
                    const artistGenres = db.query(`SELECT genres FROM artists WHERE genres IS NOT NULL`).all() as { genres: string }[];
                    const counts: Record<string, number> = {};
                    artistGenres.forEach(r => JSON.parse(r.genres || '[]').forEach((g: string) => counts[g] = (counts[g] || 0) + 1));
                    return jsonResponse(Object.entries(counts).sort(([, a], [, b]) => b - a).slice(0, 20).map(([name, count]) => ({ name, count })));
                }
                if (pathname === '/api/stats/diversity') {
                    const row = db.query(`SELECT COUNT(*) as total, COUNT(DISTINCT artist_names) as artists FROM play_history`).get() as any;
                    const score = Math.min(100, Math.round((Number(row.artists) / Math.sqrt(Number(row.total || 1))) * 10));
                    return jsonResponse({ total_plays: row.total, unique_artists: row.artists, diversity_score: score });
                }
                if (pathname === '/api/stats/time-analysis') {
                    const tz = (url.searchParams.get('tz') || '+00:00').replace(' ', '+');
                    const mod = tz.includes(':') ? tz : `${tz} hours`;
                    // Group by Year-Month for a better trend visualization
                    const monthly = db.query(`SELECT strftime('%Y-%m', played_at, ?) as month, COUNT(*) as count FROM play_history GROUP BY month ORDER BY month ASC`).all(mod);
                    const weekday = db.query(`
                        SELECT 
                            CAST(strftime('%w', played_at, ?) AS INTEGER) as day, 
                            ROUND(CAST(COUNT(*) AS REAL) / COUNT(DISTINCT date(played_at, ?)), 1) as count 
                        FROM play_history 
                        GROUP BY day 
                        ORDER BY day ASC
                    `).all(mod, mod);
                    return jsonResponse({ monthly, weekday });
                }
                if (pathname === '/api/stats/top-track-race') {
                    const tz = (url.searchParams.get('tz') || '+00:00').replace(' ', '+');
                    const mod = tz.includes(':') ? tz : `${tz} hours`;
                    const dailyCounts = db.query(`
                        SELECT date(ph.played_at, $modifier) as day, ph.track_id, ph.track_name, COALESCE(t.album_image, ph.album_image) as album_image, COUNT(*) as play_count
                        FROM play_history ph LEFT JOIN tracks t ON ph.track_id = t.id
                        GROUP BY day, ph.track_id ORDER BY day ASC
                    `).all({ $modifier: mod }) as any[];

                    const tracksMetadata: Record<string, { name: string, image: string }> = {};
                    const runningTotals: Record<string, number> = {};
                    const contenders = new Set<string>();

                    // Group daily counts by day first for O(N) processing
                    const dataByDay: Record<string, any[]> = {};
                    for (const row of dailyCounts) {
                        if (!dataByDay[row.day]) dataByDay[row.day] = [];
                        dataByDay[row.day].push(row);
                        tracksMetadata[row.track_id] = { name: row.track_name, image: row.album_image };
                    }

                    const allDays = Object.keys(dataByDay).sort();

                    // Pass 1: Identify top 5 contenders for EACH day to build a global set of interest
                    // This is more efficient than filtering O(N^2)
                    for (const day of allDays) {
                        for (const row of dataByDay[day]) {
                            runningTotals[row.track_id] = (runningTotals[row.track_id] || 0) + row.play_count;
                        }
                        // Identify top IDs at this point in time
                        Object.entries(runningTotals)
                            .sort(([, a], [, b]) => b - a)
                            .slice(0, 5)
                            .forEach(([id]) => contenders.add(id));
                    }

                    // Pass 2: Build final results for the identified top contenders
                    const finalRunningTotals: Record<string, number> = {};
                    const result = allDays.map(day => {
                        const dayData: any = { day };
                        for (const row of dataByDay[day]) {
                            finalRunningTotals[row.track_id] = (finalRunningTotals[row.track_id] || 0) + row.play_count;
                        }
                        contenders.forEach(id => { dayData[id] = finalRunningTotals[id] || 0; });
                        return dayData;
                    });

                    return jsonResponse({
                        data: result,
                        tracks: Array.from(contenders).map(id => ({
                            id,
                            name: tracksMetadata[id].name,
                            image: tracksMetadata[id].image
                        }))
                    });
                }
                if (pathname === '/api/stats/weekly-top-track') {
                    const tz = (url.searchParams.get('tz') || '+00:00').replace(' ', '+');
                    const mod = tz.includes(':') ? tz : `${tz} hours`;
                    const results = db.query(`
                        WITH WeeklyStats AS (
                            SELECT strftime('%Y-W%W', ph.played_at, $modifier) as week, ph.track_id, ph.track_name, ph.artist_names, COALESCE(t.album_image, ph.album_image) as album_image, COUNT(*) as play_count
                            FROM play_history ph LEFT JOIN tracks t ON ph.track_id = t.id GROUP BY week, ph.track_id
                        ), RankedWeekly AS ( SELECT *, ROW_NUMBER() OVER (PARTITION BY week ORDER BY play_count DESC) as rank FROM WeeklyStats )
                        SELECT week, track_id, track_name, artist_names, album_image, play_count FROM RankedWeekly WHERE rank = 1 ORDER BY week ASC
                    `).all({ $modifier: mod });
                    return jsonResponse(results);
                }
                if (pathname === '/api/stats/weekly-podium') {
                    const weeklyPodium = db.query(`
                        SELECT wc.track_id, wc.track_name, wc.artist_names, COALESCE(t.album_image, wc.album_image) as album_image, COUNT(*) as win_count
                        FROM weekly_champions wc LEFT JOIN tracks t ON wc.track_id = t.id GROUP BY wc.track_id ORDER BY win_count DESC LIMIT 10
                    `).all();
                    return jsonResponse(weeklyPodium);
                }

                if (pathname === '/api/stats/dashboard') {
                    const tz = (url.searchParams.get('tz') || '+00:00').replace(' ', '+');
                    let stats = getCachedDashboardStats();
                    if (!stats) {
                        stats = { data: calculateAndCacheDashboardStats(tz) || {}, last_calculated_at: new Date().toISOString() };
                    }
                    return jsonResponse(stats);
                }

                if (pathname === '/api/stats/refresh' && req.method === 'POST') {
                    const tz = (url.searchParams.get('tz') || '+00:00').replace(' ', '+');
                    const stats = calculateAndCacheDashboardStats(tz, true);
                    return jsonResponse({ message: 'Refreshed successfully', data: stats });
                }
            }

            // -- SSR HANDLING --
            if (!pathname.startsWith('/api/') && !pathname.includes('.')) {
                const cookieHeader = req.headers.get('Cookie') || '';
                const token = cookieHeader.match(/spotify_access_token=([^;]+)/)?.[1];
                const cacheKey = `ssr:${token || 'guest'}:${url.pathname}`;
                const cached = SSR_CACHE.get(cacheKey);
                if (cached && cached.expires > Date.now()) return new Response(cached.html, { headers: { ...CORS_HEADERS, 'Content-Type': 'text/html' } });

                const { render } = await import('../entry-server');
                const baseUrl = `http://127.0.0.1:${process.env.PORT || 3005}`;
                const { html: renderedHtml, dehydratedState } = await render(url.pathname, token ?? null, baseUrl);
                const template = await Bun.file(join(process.cwd(), 'dist', 'index.html')).text().catch(() => `<!DOCTYPE html><html><head></head><body><div id="root"></div></body></html>`);

                const finalHtml = template
                    .replace('<div id="root"></div>', `<div id="root">${renderedHtml}</div>`)
                    .replace('</head>', `<script>window.__INITIAL_TOKEN__ = ${JSON.stringify(token ?? null)}; window.__REACT_QUERY_STATE__ = ${JSON.stringify(dehydratedState)};</script></head>`);

                SSR_CACHE.set(cacheKey, { html: finalHtml, expires: Date.now() + REVALIDATE_TIME });
                return new Response(finalHtml, { headers: { ...CORS_HEADERS, 'Content-Type': 'text/html' } });
            }

            return new Response("Not Found", { status: 404 });

        } catch (fatal: any) {
            console.error('[FATAL SERVER ERROR]', fatal);
            return jsonResponse({ error: fatal.message }, 500);
        }
    },
});

console.log(`🚀 Spoty Stats ready on http://0.0.0.0:${process.env.PORT || 3005}`);
