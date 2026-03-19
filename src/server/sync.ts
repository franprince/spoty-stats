import { db } from './db';

const SPOTIFY_API = 'https://api.spotify.com/v1';

export async function syncRecentActivity(accessToken: string) {
    console.log('[SYNC] Starting recent activity sync...');

    // Find the most recent registered song's timestamp
    const latestQuery = db.query(`SELECT played_at FROM play_history ORDER BY played_at DESC LIMIT 1`);
    const latest = latestQuery.get() as { played_at: string } | null;

    let currentAfter = latest ? new Date(latest.played_at).getTime() : 0;

    let totalSynced = 0;
    let hasMore = true;

    // Prepare statements
    const upsertTrack = db.query(`
        INSERT OR REPLACE INTO tracks (id, name, artist_names, artist_ids, album_name, album_id, album_image, popularity, duration_ms, uri)
        VALUES ($id, $name, $artist_names, $artist_ids, $album_name, $album_id, $album_image, $popularity, $duration_ms, $uri)
    `);

    const upsertArtist = db.query(`
        INSERT OR IGNORE INTO artists (id, name)
        VALUES ($id, $name)
    `);

    const insertStmt = db.query(`
        INSERT OR IGNORE INTO play_history (played_at, track_id, track_name, artist_names, artist_ids, album_name, album_id, album_image, popularity, duration_ms)
        VALUES ($played_at, $track_id, $track_name, $artist_names, $artist_ids, $album_name, $album_id, $album_image, $popularity, $duration_ms)
    `);

    while (hasMore) {
        try {
            console.log(`[SYNC] Fetching history after: ${currentAfter || 'N/A'}`);

            const params = new URLSearchParams({ limit: '50' });
            if (currentAfter > 0) {
                // Spotify expects a Unix timestamp in milliseconds as an integer
                params.append('after', Math.floor(currentAfter).toString());
            }

            const res = await fetch(`${SPOTIFY_API}/me/player/recently-played?${params.toString()}`, {
                headers: { Authorization: `Bearer ${accessToken}` }
            });

            if (res.status === 429) {
                const retryAfter = res.headers.get('Retry-After');
                console.warn(`[SYNC] Rate limited. Waiting ${retryAfter} seconds...`);
                await new Promise(resolve => setTimeout(resolve, (parseInt(retryAfter || '5') + 1) * 1000));
                continue;
            }

            if (!res.ok) {
                console.error(`[SYNC] Spotify API error: ${res.status} ${res.statusText}`);
                break;
            }

            const data = await res.json();
            const items = data.items || [];

            if (items.length === 0) {
                console.log('[SYNC] Reached end of new history (empty response).');
                hasMore = false;
                break;
            }

            db.transaction(() => {
                for (const item of items) {
                    const track = item.track;
                    const artists = track.artists.map((a: any) => a.name).join(', ');
                    const artistIds = track.artists.map((a: any) => a.id).join(', ');
                    const image = track.album.images?.[0]?.url || null;

                    // Check if we already have this track within a 5-minute window
                    // to prevent duplicates from pause/resume or API reporting glitches.
                    // Most songs are 3-5 mins; a 5min window safely catches overlaps.
                    const playedAtTime = new Date(item.played_at).getTime();
                    const windowStart = new Date(playedAtTime - 300000).toISOString();
                    const windowEnd = new Date(playedAtTime + 300000).toISOString();

                    const existing = db.query(`
                        SELECT 1 FROM play_history 
                        WHERE track_name = $track_name 
                        AND artist_names = $artist_names 
                        AND played_at BETWEEN $window_start AND $window_end
                        LIMIT 1
                    `).get({
                        $track_name: track.name,
                        $artist_names: artists,
                        $window_start: windowStart,
                        $window_end: windowEnd
                    });

                    if (existing) {
                        // console.log(`[SYNC] Skipping duplicate: ${track.name} at ${item.played_at}`);
                        continue;
                    }

                    // Upsert artists
                    for (const artist of track.artists) {
                        const existingArtist = db.query(`SELECT name FROM artists WHERE id = ?`).get(artist.id) as any;
                        if (!existingArtist || existingArtist.name !== artist.name) {
                            upsertArtist.run({
                                $id: artist.id,
                                $name: artist.name
                            });
                        }
                    }

                    // Upsert into tracks table - DIFF AWARE
                    const existingTrack = db.query(`SELECT popularity, album_image FROM tracks WHERE id = ?`).get(track.id) as any;
                    const hasChanged = !existingTrack || 
                                     existingTrack.popularity !== track.popularity || 
                                     existingTrack.album_image !== image;

                    if (hasChanged) {
                        upsertTrack.run({
                            $id: track.id,
                            $name: track.name,
                            $artist_names: artists,
                            $artist_ids: artistIds,
                            $album_name: track.album.name,
                            $album_id: track.album.id,
                            $album_image: image,
                            $popularity: track.popularity,
                            $duration_ms: track.duration_ms,
                            $uri: track.uri
                        });
                    }

                    insertStmt.run({
                        $played_at: item.played_at,
                        $track_id: track.id,
                        $track_name: track.name,
                        $artist_names: artists,
                        $artist_ids: artistIds,
                        $album_name: track.album.name,
                        $album_id: track.album.id,
                        $album_image: image,
                        $popularity: track.popularity,
                        $duration_ms: track.duration_ms
                    });
                }
            })();

            totalSynced += items.length;

            if (data.cursors && data.cursors.after) {
                currentAfter = parseInt(data.cursors.after);
                // Graceful sleep to avoid slamming the API too hard
                await new Promise(resolve => setTimeout(resolve, 500));
            } else {
                hasMore = false;
            }

        } catch (e) {
            console.error(`[SYNC] Fatal error during sync:`, e);
            hasMore = false;
        }
    }

    console.log(`[SYNC] Complete! Synced ~${totalSynced} new items.`);
    return totalSynced;
}

export async function syncTopItems(accessToken: string) {
    console.log('[SYNC] Starting top items sync for metadata enrichment...');

    const upsertTrack = db.query(`
        INSERT OR REPLACE INTO tracks (id, name, artist_names, artist_ids, album_name, album_id, album_image, popularity, duration_ms)
        VALUES ($id, $name, $artist_names, $artist_ids, $album_name, $album_id, $album_image, $popularity, $duration_ms)
    `);

    const upsertArtist = db.query(`
        INSERT OR IGNORE INTO artists (id, name, image)
        VALUES ($id, $name, $image)
    `);

    try {
        // Sync Top Artists
        const artistsRes = await fetch(`${SPOTIFY_API}/me/top/artists?limit=50`, {
            headers: { Authorization: `Bearer ${accessToken}` }
        });
        if (artistsRes.ok) {
            const data = await artistsRes.json();
            db.transaction(() => {
                for (const artist of data.items || []) {
                    const existing = db.query(`SELECT name, image FROM artists WHERE id = ?`).get(artist.id) as any;
                    if (!existing || existing.image !== (artist.images?.[0]?.url || null)) {
                        upsertArtist.run({
                            $id: artist.id,
                            $name: artist.name,
                            $image: artist.images?.[0]?.url || null
                        });
                    }
                }
            })();
            console.log(`[SYNC] Synced ${data.items?.length || 0} top artists.`);
        }

        // Sync Top Tracks
        const tracksRes = await fetch(`${SPOTIFY_API}/me/top/tracks?limit=50`, {
            headers: { Authorization: `Bearer ${accessToken}` }
        });
        if (tracksRes.ok) {
            const data = await tracksRes.json();
            db.transaction(() => {
                for (const track of data.items || []) {
                    const artists = track.artists.map((a: any) => a.name).join(', ');
                    const artistIds = track.artists.map((a: any) => a.id).join(', ');
                    const image = track.album.images?.[0]?.url || null;

                    const existing = db.query(`SELECT popularity, album_image FROM tracks WHERE id = ?`).get(track.id) as any;
                    if (!existing || existing.popularity !== track.popularity || existing.album_image !== image) {
                        upsertTrack.run({
                            $id: track.id,
                            $name: track.name,
                            $artist_names: artists,
                            $artist_ids: artistIds,
                            $album_name: track.album.name,
                            $album_id: track.album.id,
                            $album_image: image,
                            $popularity: track.popularity,
                            $duration_ms: track.duration_ms,
                            $uri: track.uri
                        });
                    }
                }
            })();
            console.log(`[SYNC] Synced ${data.items?.length || 0} top tracks.`);
        }
    } catch (e) {
        console.error(`[SYNC] Error during top items sync:`, e);
    }
}
